import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import multer from 'multer';
import {
  AdminUser, AuditLog, Booking, CommissionRule, Complaint, Coupon,
  Customer, FinancialLedger, Notification, Payment, PayoutRequest, Permission,
  PlatformSetting, Refund, Review, Role, Service, ServiceArea, ServiceCategory,
  Settlement, SupportTicket, Worker, WorkerDocument, WorkerEarning,
  SubscriptionPlan, Promotion, CmsPage, OperationalAlert, ComplianceRecord,
} from '../models/index.js';
import { authenticate, requirePermission } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { refundSchema, settlementSchema } from '../validators/schemas.js';
import { asyncHandler, HttpError } from '../utils/errors.js';
import { writeAudit } from '../services/audit.js';
import { approvePayout, capturePayment, createRefund, processRefund, settlePayout } from '../services/finance.js';
import { getCloudinary, uploadPrivateFile, uploadServiceImage } from '../config/cloudinary.js';
import { env } from '../config/env.js';
import { createHandler, dashboard, detailHandler, listHandler, updateHandler } from '../controllers/adminController.js';

const router = Router();
router.use(authenticate);
const protect = (permission) => requirePermission(permission);
const idParams = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) });
const documentUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(req, file, callback) {
    if (!['image/jpeg', 'image/png', 'application/pdf'].includes(file.mimetype)) {
      return callback(new HttpError(400, 'Only JPEG, PNG, and PDF documents are accepted'));
    }
    callback(null, true);
  },
});
const serviceImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter(req, file, callback) {
    if (!['image/jpeg', 'image/png'].includes(file.mimetype)) {
      return callback(new HttpError(400, 'Only JPEG and PNG service images are accepted'));
    }
    callback(null, true);
  },
});

function isSupportedDocument(buffer, mimetype) {
  if (mimetype === 'application/pdf') return buffer.subarray(0, 5).toString() === '%PDF-';
  if (mimetype === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  return mimetype === 'image/png' && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
}

router.get('/dashboard', protect('dashboard:read'), dashboard);

router.route('/customers')
  .get(protect('customers:read'), listHandler(Customer, ['name', 'email', 'phone']))
  .post(protect('customers:manage'), createHandler(Customer, 'Customer'));
router.get('/customers/:id', protect('customers:read'), detailHandler(Customer));
router.get('/customers/:id/bookings', protect('customers:read'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid customer ID');
  res.json({ data: await Booking.find({ customer: req.params.id }).sort({ createdAt: -1 }) });
}));
router.get('/customers/:id/payments', protect('payments:read'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid customer ID');
  res.json({ data: await Payment.find({ customer: req.params.id }).sort({ createdAt: -1 }) });
}));
router.patch('/customers/:id/status', protect('customers:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !['active', 'suspended'].includes(req.body?.status)) throw new HttpError(400, 'Invalid customer ID or status');
  const data = await Customer.findByIdAndUpdate(req.params.id, { $set: { status: req.body.status } }, { returnDocument: 'after', runValidators: true });
  if (!data) throw new HttpError(404, 'Customer not found');
  await writeAudit({ actor: req.admin.id, action: `customer.${req.body.status}`, resourceType: 'Customer', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));

router.get('/workers', protect('workers:read'), listHandler(Worker, ['name', 'email', 'phone'], ['skills', 'serviceAreas']));
router.get('/workers/:id', protect('workers:read'), detailHandler(Worker, ['skills', 'serviceAreas']));
router.post('/workers/:id/documents', protect('workers:verify'), documentUpload.single('document'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !req.file || typeof req.body?.type !== 'string' || !req.body.type.trim()) {
    throw new HttpError(400, 'Worker ID, document file, and document type are required');
  }
  if (!isSupportedDocument(req.file.buffer, req.file.mimetype)) throw new HttpError(400, 'Document content does not match its declared file type');
  if (!(await Worker.exists({ _id: req.params.id }))) throw new HttpError(404, 'Worker not found');
  const uploaded = await uploadPrivateFile(req.file);
  const data = await WorkerDocument.create({
    worker: req.params.id,
    type: req.body.type.trim().slice(0, 80),
    cloudinaryPublicId: uploaded.publicId,
    secureUrl: uploaded.secureUrl,
    resourceType: uploaded.resourceType,
    format: uploaded.format,
  });
  await writeAudit({ actor: req.admin.id, action: 'worker.document_upload', resourceType: 'WorkerDocument', resourceId: data.id, ip: req.ip, metadata: { workerId: req.params.id, type: data.type } });
  res.status(201).json({ data: { id: data.id, worker: data.worker, type: data.type, status: data.status } });
}));
router.get('/workers/:id/earnings', protect('finance:read'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid worker ID');
  const [earnings, ledger] = await Promise.all([
    WorkerEarning.find({ worker: req.params.id }).sort({ createdAt: -1 }),
    FinancialLedger.aggregate([{ $match: { accountType: 'worker', accountId: new mongoose.Types.ObjectId(req.params.id) } }, { $group: { _id: null, balancePaise: { $sum: '$amountPaise' } } }]),
  ]);
  res.json({ data: { earnings, balancePaise: ledger[0]?.balancePaise || 0 } });
}));
router.get('/workers/:id/documents', protect('workers:verify'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid worker ID');
  const docs = await WorkerDocument.find({ worker: req.params.id }).select('+cloudinaryPublicId');
  const cloudinary = getCloudinary();
  res.json({ data: docs.map((doc) => ({
    id: doc.id, type: doc.type, status: doc.status, reviewNote: doc.reviewNote,
    url: cloudinary.utils.private_download_url(doc.cloudinaryPublicId, doc.format, {
      resource_type: doc.resourceType,
      type: 'authenticated',
      expires_at: Math.floor(Date.now() / 1000) + 300,
    }),
  })) });
}));
router.post('/workers/:id/documents/:documentId/access', protect('workers:verify'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !z.string().regex(/^[a-f\d]{24}$/i).safeParse(req.params.documentId).success) {
    throw new HttpError(400, 'Valid worker and document IDs are required');
  }
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (reason.length < 3) throw new HttpError(400, 'A reason is required for private document access');
  const document = await WorkerDocument.findOne({ _id: req.params.documentId, worker: req.params.id }).select('+cloudinaryPublicId');
  if (!document) throw new HttpError(404, 'Worker document not found');
  const cloudinary = getCloudinary();
  await writeAudit({
    actor: req.admin.id,
    action: 'worker.document_unmask',
    resourceType: 'WorkerDocument',
    resourceId: document.id,
    ip: req.ip,
    metadata: { workerId: req.params.id, reason, documentType: document.type },
  });
  res.json({
    data: {
      id: document.id,
      url: cloudinary.utils.private_download_url(document.cloudinaryPublicId, document.format, {
        resource_type: document.resourceType,
        type: 'authenticated',
        expires_at: Math.floor(Date.now() / 1000) + 300,
      }),
      expiresInSeconds: 300,
    },
  });
}));
router.patch('/workers/:id/verification', protect('workers:verify'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !['approved', 'rejected'].includes(req.body?.status)) throw new HttpError(400, 'Invalid worker ID or verification status');
  const worker = await Worker.findById(req.params.id);
  if (!worker) throw new HttpError(404, 'Worker not found');
  worker.verificationStatus = req.body.status;
  worker.verificationReviewedBy = req.admin.id;
  worker.verificationReviewedAt = new Date();
  worker.verificationNote = String(req.body.note || '').slice(0, 1000);
  if (req.body.status === 'approved' && worker.status === 'pending') worker.status = 'active';
  if (req.body.status === 'rejected') worker.status = 'rejected';
  await worker.save();
  await WorkerDocument.updateMany(
    { worker: worker.id, status: 'pending' },
    { $set: { status: req.body.status, reviewedBy: req.admin.id, reviewedAt: new Date(), reviewNote: worker.verificationNote } },
  );
  await writeAudit({ actor: req.admin.id, action: `worker.verification.${req.body.status}`, resourceType: 'Worker', resourceId: worker.id, ip: req.ip });
  res.json({ data: worker });
}));
router.patch('/workers/:id/status', protect('workers:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !['active', 'suspended'].includes(req.body?.status)) throw new HttpError(400, 'Invalid worker ID or status');
  const worker = await Worker.findById(req.params.id);
  if (!worker) throw new HttpError(404, 'Worker not found');
  if (req.body.status === 'active' && worker.verificationStatus !== 'approved') throw new HttpError(409, 'Worker verification must be approved before activation');
  worker.status = req.body.status;
  const data = await worker.save();
  await writeAudit({ actor: req.admin.id, action: `worker.${req.body.status}`, resourceType: 'Worker', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));
router.patch('/workers/:id/profile', protect('workers:manage'), asyncHandler(async (req, res) => {
  const schema = z.object({
    skills: z.array(z.string().regex(/^[a-f\d]{24}$/i)).optional(),
    serviceAreas: z.array(z.string().regex(/^[a-f\d]{24}$/i)).optional(),
    availability: z.array(z.object({
      day: z.number().int().min(0).max(6),
      start: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      end: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    })).optional(),
  }).refine((value) => Object.keys(value).length > 0);
  const parsed = schema.safeParse(req.body);
  if (!idParams.safeParse(req.params).success || !parsed.success) throw new HttpError(400, 'Invalid worker profile', parsed.success ? undefined : parsed.error.flatten());
  const worker = await Worker.findByIdAndUpdate(req.params.id, { $set: parsed.data }, { returnDocument: 'after', runValidators: true });
  if (!worker) throw new HttpError(404, 'Worker not found');
  await writeAudit({ actor: req.admin.id, action: 'worker.profile_update', resourceType: 'Worker', resourceId: worker.id, ip: req.ip, metadata: { fields: Object.keys(parsed.data) } });
  res.json({ data: worker });
}));

router.route('/services')
  .get(protect('services:read'), listHandler(Service, ['name', 'description']))
  .post(protect('services:manage'), createHandler(Service, 'Service'));
router.get('/services/:id', protect('services:read'), detailHandler(Service, ['category', 'coverageAreas']));
router.post('/services/:id/images', protect('services:manage'), serviceImageUpload.single('image'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !req.file) throw new HttpError(400, 'Service ID and image file are required');
  if (!isSupportedDocument(req.file.buffer, req.file.mimetype) || req.file.mimetype === 'application/pdf') {
    throw new HttpError(400, 'Image content does not match its declared file type');
  }
  const service = await Service.findById(req.params.id);
  if (!service) throw new HttpError(404, 'Service not found');
  const uploaded = await uploadServiceImage(req.file);
  service.imageUrls.push(uploaded.secureUrl);
  await service.save();
  await writeAudit({ actor: req.admin.id, action: 'service.image_upload', resourceType: 'Service', resourceId: service.id, ip: req.ip });
  res.status(201).json({ data: { serviceId: service.id, imageUrl: uploaded.secureUrl } });
}));
router.patch('/services/:id', protect('services:manage'), updateHandler(Service, 'Service'));
router.delete('/services/:id', protect('services:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid service ID');
  const data = await Service.findByIdAndUpdate(req.params.id, { $set: { isActive: false } }, { returnDocument: 'after' });
  if (!data) throw new HttpError(404, 'Service not found');
  await writeAudit({ actor: req.admin.id, action: 'Service.archive', resourceType: 'Service', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));
router.route('/categories')
  .get(protect('services:read'), listHandler(ServiceCategory, ['name', 'slug']))
  .post(protect('services:manage'), createHandler(ServiceCategory, 'ServiceCategory'));
router.patch('/categories/:id', protect('services:manage'), updateHandler(ServiceCategory, 'ServiceCategory'));
router.route('/service-areas')
  .get(protect('services:read'), listHandler(ServiceArea, ['state', 'city', 'area', 'pinCode']))
  .post(protect('services:manage'), createHandler(ServiceArea, 'ServiceArea'));
router.patch('/service-areas/:id', protect('services:manage'), updateHandler(ServiceArea, 'ServiceArea'));

router.route('/bookings')
  .get(protect('bookings:read'), listHandler(Booking, [], ['customer', 'worker', 'service']))
  .post(protect('bookings:manage'), createHandler(Booking, 'Booking'));
router.get('/bookings/:id', protect('bookings:read'), detailHandler(Booking, ['customer', 'worker', 'service']));
router.patch('/bookings/:id/status', protect('bookings:manage'), asyncHandler(async (req, res) => {
  const allowed = ['requested', 'confirmed', 'in_progress', 'completed', 'cancelled', 'disputed'];
  if (!idParams.safeParse(req.params).success || !allowed.includes(req.body?.status)) throw new HttpError(400, 'Invalid booking ID or status');
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw new HttpError(404, 'Booking not found');
  const transitions = {
    requested: ['confirmed', 'cancelled'], confirmed: ['in_progress', 'cancelled', 'disputed'],
    in_progress: ['completed', 'cancelled', 'disputed'], completed: ['disputed'], cancelled: [], disputed: ['completed', 'cancelled'],
  };
  if (!transitions[booking.status].includes(req.body.status)) throw new HttpError(409, 'Invalid booking status transition');
  booking.status = req.body.status;
  if (req.body.status === 'cancelled') booking.cancellationReason = String(req.body.reason || '').slice(0, 500);
  await booking.save();
  await writeAudit({ actor: req.admin.id, action: `booking.${req.body.status}`, resourceType: 'Booking', resourceId: booking.id, ip: req.ip });
  res.json({ data: booking });
}));
router.post('/bookings/:id/assign', protect('bookings:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !idParams.safeParse({ id: req.body?.workerId }).success) throw new HttpError(400, 'Valid booking and worker IDs are required');
  const [booking, worker] = await Promise.all([Booking.findById(req.params.id), Worker.findById(req.body.workerId)]);
  if (!booking || !worker) throw new HttpError(404, 'Booking or worker not found');
  if (worker.status !== 'active' || worker.verificationStatus !== 'approved') throw new HttpError(409, 'Worker must be active and verified');
  const wasAssigned = Boolean(booking.worker);
  booking.worker = worker.id;
  await booking.save();
  const assignment = await BookingAssignment.create({ booking: booking.id, worker: worker.id, assignedBy: req.admin.id, status: wasAssigned ? 'reassigned' : 'assigned' });
  await writeAudit({ actor: req.admin.id, action: wasAssigned ? 'booking.reassign' : 'booking.assign', resourceType: 'Booking', resourceId: booking.id, ip: req.ip });
  res.status(201).json({ data: { booking, assignment } });
}));
router.patch('/bookings/:id/reschedule', protect('bookings:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !req.body?.scheduledAt || Number.isNaN(new Date(req.body.scheduledAt).getTime())) throw new HttpError(400, 'Valid booking ID and scheduledAt are required');
  const booking = await Booking.findByIdAndUpdate(req.params.id, { $set: { scheduledAt: new Date(req.body.scheduledAt) } }, { returnDocument: 'after', runValidators: true });
  if (!booking) throw new HttpError(404, 'Booking not found');
  await writeAudit({ actor: req.admin.id, action: 'booking.reschedule', resourceType: 'Booking', resourceId: booking.id, ip: req.ip });
  res.json({ data: booking });
}));
router.patch('/bookings/:id/extra-charges', protect('bookings:manage'), asyncHandler(async (req, res) => {
  const amountPaise = req.body?.amountPaise;
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!idParams.safeParse(req.params).success || !Number.isSafeInteger(amountPaise) || amountPaise <= 0 || reason.length < 3) {
    throw new HttpError(400, 'A positive integer-paise amount and reason are required');
  }
  const booking = await Booking.findById(req.params.id);
  if (!booking) throw new HttpError(404, 'Booking not found');
  if (await Payment.exists({ booking: booking.id, status: { $in: ['captured', 'partially_refunded', 'refunded'] } })) {
    throw new HttpError(409, 'Extra charges cannot change after payment capture');
  }
  booking.extraChargesPaise += amountPaise;
  if (!Number.isSafeInteger(booking.extraChargesPaise)) throw new HttpError(400, 'Extra charge total exceeds the supported amount');
  await booking.save();
  await writeAudit({ actor: req.admin.id, action: 'booking.extra_charge', resourceType: 'Booking', resourceId: booking.id, ip: req.ip, metadata: { amountPaise, reason } });
  res.json({ data: booking });
}));

router.get('/payments', protect('payments:read'), listHandler(Payment, [], ['booking', 'customer']));
router.post('/payments', protect('finance:manage'), asyncHandler(async (req, res) => {
  const schema = z.object({
    bookingId: z.string().regex(/^[a-f\d]{24}$/i),
    method: z.enum(['online', 'cash']),
    amountPaise: z.number().int().positive().safe(),
    gatewayReference: z.string().trim().min(1).max(160).optional(),
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid payment record', parsed.error.flatten());
  if (parsed.data.method === 'online' && !parsed.data.gatewayReference) {
    throw new HttpError(400, 'Online payment requires the verified gateway transaction reference');
  }
  if (parsed.data.method === 'online' && (!env.PLATFORM_MERCHANT_ACCOUNT_NAME || !env.PLATFORM_MERCHANT_ACCOUNT_REFERENCE)) {
    throw new HttpError(503, 'Platform merchant account is not configured');
  }
  const booking = await Booking.findById(parsed.data.bookingId);
  if (!booking) throw new HttpError(404, 'Booking not found');
  if (booking.amountPaise + booking.extraChargesPaise !== parsed.data.amountPaise) {
    throw new HttpError(409, 'Payment amount must match the booking total');
  }
  const data = await Payment.create({
    booking: booking.id, customer: booking.customer,
    method: parsed.data.method, amountPaise: parsed.data.amountPaise,
    gatewayReference: parsed.data.gatewayReference,
    merchantAccountReference: parsed.data.method === 'online' ? env.PLATFORM_MERCHANT_ACCOUNT_REFERENCE : undefined,
  });
  await writeAudit({ actor: req.admin.id, action: 'payment.record', resourceType: 'Payment', resourceId: data.id, ip: req.ip, metadata: { method: data.method, amountPaise: data.amountPaise } });
  res.status(201).json({ data });
}));
router.post('/payments/:id/capture', protect('finance:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid payment ID');
  res.json({ data: await capturePayment(req.params.id, req.admin.id, req.ip) });
}));
router.post('/payments/:id/reconcile-cash', protect('finance:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid payment ID');
  const payment = await Payment.findOneAndUpdate(
    { _id: req.params.id, method: 'cash', status: 'captured', reconciliationStatus: 'pending' },
    { $set: { reconciliationStatus: 'reconciled' } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!payment) throw new HttpError(409, 'Cash payment is missing or already reconciled');
  await writeAudit({ actor: req.admin.id, action: 'payment.cash_reconcile', resourceType: 'Payment', resourceId: payment.id, ip: req.ip });
  res.json({ data: payment });
}));
router.post('/refunds', protect('refunds:manage'), validate(refundSchema), asyncHandler(async (req, res) => {
  const data = await createRefund(req.validated.body);
  await writeAudit({ actor: req.admin.id, action: 'refund.create', resourceType: 'Refund', resourceId: data.id, ip: req.ip });
  res.status(201).json({ data });
}));
router.get('/refunds', protect('refunds:read'), listHandler(Refund, [], ['payment']));
router.post('/refunds/:id/process', protect('refunds:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid refund ID');
  res.json({ data: await processRefund(req.params.id, req.admin.id, req.body?.gatewayReference) });
}));

router.get('/commission-rules', protect('finance:read'), listHandler(CommissionRule, ['name']));
router.post('/commission-rules', protect('finance:manage'), createHandler(CommissionRule, 'CommissionRule'));
router.patch('/commission-rules/:id', protect('finance:manage'), updateHandler(CommissionRule, 'CommissionRule'));
router.get('/ledger', protect('finance:read'), listHandler(FinancialLedger));
router.post('/ledger/adjustments', protect('finance:manage'), asyncHandler(async (req, res) => {
  const parsed = z.object({
    accountType: z.enum(['platform', 'platform_clearing', 'worker', 'customer']),
    accountId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    booking: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    payment: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    amountPaise: z.number().int().safe().refine((value) => value !== 0),
    description: z.string().trim().min(3).max(500),
  }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid ledger adjustment', parsed.error.flatten());
  if (['worker', 'customer'].includes(parsed.data.accountType) && !parsed.data.accountId) {
    throw new HttpError(400, 'Worker and customer adjustments require an account ID');
  }
  const data = await FinancialLedger.create({
    ...parsed.data,
    entryKey: `adjustment:${randomUUID()}`,
    entryType: 'adjustment',
  });
  await writeAudit({ actor: req.admin.id, action: 'ledger.adjustment', resourceType: 'FinancialLedger', resourceId: data.id, ip: req.ip, metadata: { amountPaise: data.amountPaise, accountType: data.accountType } });
  res.status(201).json({ data });
}));
router.post('/ledger/:id/reverse', protect('finance:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid ledger entry ID');
  const original = await FinancialLedger.findById(req.params.id);
  if (!original) throw new HttpError(404, 'Ledger entry not found');
  if (original.entryType === 'reversal' || await FinancialLedger.exists({ reversesEntry: original.id })) {
    throw new HttpError(409, 'Ledger entry has already been reversed or is itself a reversal');
  }
  const [data] = await FinancialLedger.create([{
    entryKey: `reversal:${randomUUID()}`,
    accountType: original.accountType,
    accountId: original.accountId,
    booking: original.booking,
    payment: original.payment,
    entryType: 'reversal',
    amountPaise: -original.amountPaise,
    description: `Reversal of ${original.entryKey}`,
    reversesEntry: original.id,
  }]);
  await writeAudit({ actor: req.admin.id, action: 'ledger.reverse', resourceType: 'FinancialLedger', resourceId: data.id, ip: req.ip, metadata: { reversesEntry: original.id } });
  res.status(201).json({ data });
}));
router.get('/payouts', protect('payouts:read'), listHandler(PayoutRequest, [], ['worker']));
router.post('/payouts', protect('payouts:manage'), asyncHandler(async (req, res) => {
  const parsed = z.object({
    workerId: z.string().regex(/^[a-f\d]{24}$/i),
    amountPaise: z.number().int().positive().safe(),
  }).safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Valid worker ID and positive integer-paise amount are required', parsed.error.flatten());
  if (!(await Worker.exists({ _id: parsed.data.workerId }))) throw new HttpError(404, 'Worker not found');
  if (await PayoutRequest.exists({ worker: parsed.data.workerId, status: { $in: ['requested', 'approved', 'partially_settled', 'held'] } })) {
    throw new HttpError(409, 'An active payout request already exists for this worker');
  }
  const data = await PayoutRequest.create({ worker: parsed.data.workerId, amountPaise: parsed.data.amountPaise });
  await writeAudit({ actor: req.admin.id, action: 'payout.request', resourceType: 'PayoutRequest', resourceId: data.id, ip: req.ip, metadata: { amountPaise: data.amountPaise } });
  res.status(201).json({ data });
}));
router.post('/payouts/:id/approve', protect('payouts:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid payout ID');
  const data = await approvePayout(req.params.id, req.admin.id);
  await writeAudit({ actor: req.admin.id, action: 'payout.approve', resourceType: 'PayoutRequest', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));
router.post('/payouts/:id/reject', protect('payouts:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid payout ID');
  const data = await PayoutRequest.findOneAndUpdate({ _id: req.params.id, status: 'requested' }, { $set: { status: 'rejected', reviewedBy: req.admin.id } }, { returnDocument: 'after' });
  if (!data) throw new HttpError(409, 'Payout is missing or no longer awaiting review');
  await writeAudit({ actor: req.admin.id, action: 'payout.reject', resourceType: 'PayoutRequest', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));
router.post('/payouts/:id/hold', protect('payouts:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || typeof req.body?.reason !== 'string' || req.body.reason.trim().length < 3) throw new HttpError(400, 'Valid payout ID and hold reason required');
  const data = await PayoutRequest.findOneAndUpdate({ _id: req.params.id, status: { $in: ['requested', 'approved', 'partially_settled'] } }, { $set: { status: 'held', holdReason: req.body.reason.trim() } }, { returnDocument: 'after' });
  if (!data) throw new HttpError(409, 'Payout cannot be held in its current state');
  await writeAudit({ actor: req.admin.id, action: 'payout.hold', resourceType: 'PayoutRequest', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));
router.post('/payouts/:id/release', protect('payouts:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid payout ID');
  const payout = await PayoutRequest.findOne({ _id: req.params.id, status: 'held' });
  if (!payout) throw new HttpError(409, 'Payout is not on hold');
  payout.status = payout.settledPaise ? 'partially_settled' : 'approved';
  payout.holdReason = undefined;
  await payout.save();
  await writeAudit({ actor: req.admin.id, action: 'payout.release', resourceType: 'PayoutRequest', resourceId: payout.id, ip: req.ip });
  res.json({ data: payout });
}));
router.post('/payouts/:id/settlements', protect('payouts:manage'), validate(settlementSchema), asyncHandler(async (req, res) => {
  const key = req.get('idempotency-key');
  if (!key || key.length > 128) throw new HttpError(400, 'An Idempotency-Key header is required');
  const data = await settlePayout({ payoutId: req.params.id, ...req.validated.body, idempotencyKey: key, adminId: req.admin.id });
  res.status(201).json({ data });
}));
router.post('/payouts/:id/settlements/failed', protect('payouts:manage'), validate(settlementSchema), asyncHandler(async (req, res) => {
  const key = req.get('idempotency-key');
  if (!key || key.length > 128) throw new HttpError(400, 'An Idempotency-Key header is required');
  const payout = await PayoutRequest.findById(req.params.id);
  if (!payout) throw new HttpError(404, 'Payout not found');
  if (!['approved', 'partially_settled'].includes(payout.status)) throw new HttpError(409, 'Payout must be approved before recording a failed settlement');
  try {
    const data = await Settlement.create({
      idempotencyKey: key,
      payoutRequest: payout.id,
      worker: payout.worker,
      amountPaise: req.validated.body.amountPaise,
      method: req.validated.body.method,
      reference: req.validated.body.reference,
      status: 'failed',
      processedBy: req.admin.id,
    });
    await writeAudit({ actor: req.admin.id, action: 'payout.settlement_failed', resourceType: 'Settlement', resourceId: data.id, ip: req.ip, metadata: { reference: data.reference } });
    res.status(201).json({ data });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'Duplicate settlement or reference number');
    throw error;
  }
}));
router.get('/settlements', protect('payouts:read'), listHandler(Settlement));

router.get('/complaints', protect('support:read'), listHandler(Complaint, ['subject', 'description']));
router.patch('/complaints/:id', protect('support:manage'), updateHandler(Complaint, 'Complaint'));
router.post('/complaints/:id/replies', protect('support:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || typeof req.body?.message !== 'string' || req.body.message.trim().length < 1) throw new HttpError(400, 'Valid complaint ID and reply are required');
  const data = await Complaint.findByIdAndUpdate(req.params.id, { $push: { replies: { admin: req.admin.id, message: req.body.message.trim().slice(0, 5000) } } }, { returnDocument: 'after', runValidators: true });
  if (!data) throw new HttpError(404, 'Complaint not found');
  await writeAudit({ actor: req.admin.id, action: 'complaint.reply', resourceType: 'Complaint', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));
router.get('/support-tickets', protect('support:read'), listHandler(SupportTicket, ['subject', 'description']));
router.patch('/support-tickets/:id', protect('support:manage'), updateHandler(SupportTicket, 'SupportTicket'));
router.post('/support-tickets/:id/replies', protect('support:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || typeof req.body?.message !== 'string' || !req.body.message.trim()) throw new HttpError(400, 'Valid ticket ID and reply are required');
  const data = await SupportTicket.findByIdAndUpdate(req.params.id, { $push: { replies: { admin: req.admin.id, message: req.body.message.trim().slice(0, 5000) } } }, { returnDocument: 'after' });
  if (!data) throw new HttpError(404, 'Support ticket not found');
  await writeAudit({ actor: req.admin.id, action: 'support.reply', resourceType: 'SupportTicket', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));

router.route('/subscriptions')
  .get(protect('settings:read'), listHandler(SubscriptionPlan, ['name']))
  .post(protect('settings:manage'), createHandler(SubscriptionPlan, 'SubscriptionPlan'));
router.patch('/subscriptions/:id', protect('settings:manage'), updateHandler(SubscriptionPlan, 'SubscriptionPlan'));

router.route('/promotions')
  .get(protect('settings:read'), listHandler(Promotion, ['name', 'partner', 'zone']))
  .post(protect('settings:manage'), createHandler(Promotion, 'Promotion'));
router.patch('/promotions/:id', protect('settings:manage'), updateHandler(Promotion, 'Promotion'));

router.route('/cms')
  .get(protect('settings:read'), listHandler(CmsPage, ['title', 'slug']))
  .post(protect('settings:manage'), createHandler(CmsPage, 'CmsPage'));
router.patch('/cms/:id', protect('settings:manage'), updateHandler(CmsPage, 'CmsPage'));

router.route('/risk-alerts')
  .get(protect('dashboard:read'), listHandler(OperationalAlert, ['title', 'description']))
  .post(protect('dashboard:read'), asyncHandler(async (req, res) => {
    if (req.admin.role?.name !== 'Super Admin' && !req.admin.role?.permissions?.includes('*')) {
      throw new HttpError(403, 'Permission denied');
    }
    const schema = z.object({
      type: z.string().trim().min(2).max(80),
      title: z.string().trim().min(3).max(160),
      description: z.string().trim().min(3).max(1000),
      severity: z.enum(['low', 'normal', 'high', 'critical']).default('normal'),
      workerId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, 'Invalid risk alert', parsed.error.flatten());
    const data = await OperationalAlert.create({
      type: parsed.data.type,
      title: parsed.data.title,
      description: parsed.data.description,
      severity: parsed.data.severity,
      worker: parsed.data.workerId,
    });
    await writeAudit({ actor: req.admin.id, action: 'risk_alert.create', resourceType: 'OperationalAlert', resourceId: data.id, ip: req.ip });
    res.status(201).json({ data });
  }));
router.patch('/risk-alerts/:id', protect('dashboard:read'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !['open', 'acknowledged', 'resolved'].includes(req.body?.status)) {
    throw new HttpError(400, 'Valid alert ID and status are required');
  }
  const data = await OperationalAlert.findById(req.params.id);
  if (!data) throw new HttpError(404, 'Risk alert not found');
  data.status = req.body.status;
  if (req.body.status === 'acknowledged' || req.body.status === 'resolved') {
    data.acknowledgedBy = req.admin.id;
    data.acknowledgedAt = new Date();
  }
  await data.save();
  await writeAudit({ actor: req.admin.id, action: `risk_alert.${req.body.status}`, resourceType: 'OperationalAlert', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));

router.route('/compliance')
  .get(protect('settings:read'), listHandler(ComplianceRecord, ['obligation', 'owner']))
  .post(protect('settings:manage'), createHandler(ComplianceRecord, 'ComplianceRecord'));
router.patch('/compliance/:id', protect('settings:manage'), updateHandler(ComplianceRecord, 'ComplianceRecord'));
router.post('/compliance/:id/approve', protect('settings:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid compliance record ID');
  const data = await ComplianceRecord.findById(req.params.id);
  if (!data) throw new HttpError(404, 'Compliance record not found');
  data.approvedBy = req.admin.id;
  data.approvedAt = new Date();
  data.status = req.body?.status && ['compliant', 'scheduled', 'exception'].includes(req.body.status) ? req.body.status : 'compliant';
  await data.save();
  await writeAudit({ actor: req.admin.id, action: 'compliance.approve', resourceType: 'ComplianceRecord', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));

router.get('/reviews', protect('reviews:read'), listHandler(Review, ['comment'], ['worker']));
router.patch('/reviews/:id/status', protect('reviews:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !['published', 'hidden', 'flagged'].includes(req.body?.status)) throw new HttpError(400, 'Invalid review status');
  const data = await Review.findByIdAndUpdate(req.params.id, { $set: { status: req.body.status } }, { returnDocument: 'after', runValidators: true });
  if (!data) throw new HttpError(404, 'Review not found');
  await writeAudit({ actor: req.admin.id, action: `review.${req.body.status}`, resourceType: 'Review', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));
router.get('/notifications', protect('notifications:read'), listHandler(Notification, ['title', 'body']));
router.post('/notifications', protect('notifications:manage'), createHandler(Notification, 'Notification'));
router.route('/coupons')
  .get(protect('settings:read'), listHandler(Coupon, ['code']))
  .post(protect('settings:manage'), createHandler(Coupon, 'Coupon'));
router.patch('/coupons/:id', protect('settings:manage'), updateHandler(Coupon, 'Coupon'));
router.get('/settings', protect('settings:read'), listHandler(PlatformSetting, ['key']));
router.put('/settings/:key', protect('settings:manage'), asyncHandler(async (req, res) => {
  if (!/^[a-zA-Z0-9._-]{1,100}$/.test(req.params.key) || !Object.hasOwn(req.body || {}, 'value')) throw new HttpError(400, 'Valid setting key and value are required');
  const data = await PlatformSetting.findOneAndUpdate(
    { key: req.params.key }, { $set: { value: req.body.value, updatedBy: req.admin.id } },
    { returnDocument: 'after', upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await writeAudit({ actor: req.admin.id, action: 'setting.update', resourceType: 'PlatformSetting', resourceId: data.id, ip: req.ip, metadata: { key: data.key } });
  res.json({ data });
}));
router.get('/audit-logs', protect('audit:read'), listHandler(AuditLog, ['action', 'resourceType', 'resourceId']));
router.get('/reports/financial', protect('finance:read'), asyncHandler(async (req, res) => {
  const from = req.query.from ? new Date(req.query.from) : new Date(0);
  const to = req.query.to ? new Date(req.query.to) : new Date();
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) throw new HttpError(400, 'Invalid date range');
  const rows = await FinancialLedger.aggregate([
    { $match: { createdAt: { $gte: from, $lte: to } } },
    { $group: { _id: { accountType: '$accountType', entryType: '$entryType' }, count: { $sum: 1 }, amountPaise: { $sum: '$amountPaise' } } },
    { $sort: { '_id.accountType': 1, '_id.entryType': 1 } },
  ]);
  res.json({ data: rows, range: { from: from.toISOString(), to: to.toISOString() } });
}));
router.get('/roles', protect('staff:manage'), listHandler(Role, ['name']));
router.get('/permissions', protect('staff:manage'), listHandler(Permission, ['key', 'description']));
router.patch('/roles/:id/permissions', protect('staff:manage'), asyncHandler(async (req, res) => {
  const parsed = z.object({ permissions: z.array(z.string().regex(/^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$/).max(64)).max(100) }).safeParse(req.body);
  if (!idParams.safeParse(req.params).success || !parsed.success) throw new HttpError(400, 'Invalid role permissions', parsed.success ? undefined : parsed.error.flatten());
  const role = await Role.findById(req.params.id);
  if (!role) throw new HttpError(404, 'Role not found');
  if (role.name === 'Super Admin') throw new HttpError(409, 'Super Admin permissions are fixed');
  const known = new Set((await Permission.find({ key: { $in: parsed.data.permissions } }).distinct('key')));
  if (parsed.data.permissions.some((permission) => !known.has(permission))) throw new HttpError(400, 'One or more permissions are unknown');
  role.permissions = [...new Set(parsed.data.permissions)];
  await role.save();
  await writeAudit({ actor: req.admin.id, action: 'role.permissions_update', resourceType: 'Role', resourceId: role.id, ip: req.ip, metadata: { permissionCount: role.permissions.length } });
  res.json({ data: role });
}));
router.get('/staff', protect('staff:manage'), listHandler(AdminUser, ['name', 'email']));
router.post('/staff', protect('staff:manage'), asyncHandler(async (req, res) => {
  const schema = z.object({ name: z.string().trim().min(1).max(120), email: z.string().email(), password: z.string().min(12).max(128), roleId: z.string().regex(/^[a-f\d]{24}$/i) });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) throw new HttpError(400, 'Invalid staff data', parsed.error.flatten());
  const role = await Role.findById(parsed.data.roleId);
  if (!role || role.name === 'Super Admin') throw new HttpError(400, 'A non-super-admin role is required');
  const admin = new AdminUser({ name: parsed.data.name, email: parsed.data.email, role: role.id });
  await admin.setPassword(parsed.data.password);
  await admin.save();
  await writeAudit({ actor: req.admin.id, action: 'staff.create', resourceType: 'AdminUser', resourceId: admin.id, ip: req.ip });
  res.status(201).json({ data: { id: admin.id, name: admin.name, email: admin.email, role } });
}));
router.patch('/staff/:id/role', protect('staff:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || !idParams.safeParse({ id: req.body?.roleId }).success) throw new HttpError(400, 'Valid staff and role IDs are required');
  const role = await Role.findById(req.body.roleId);
  if (!role || role.name === 'Super Admin') throw new HttpError(400, 'A non-super-admin role is required');
  const data = await AdminUser.findByIdAndUpdate(req.params.id, { $set: { role: role.id } }, { returnDocument: 'after' }).select('-passwordHash');
  if (!data) throw new HttpError(404, 'Staff member not found');
  await writeAudit({ actor: req.admin.id, action: 'staff.role_change', resourceType: 'AdminUser', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));
router.patch('/staff/:id/status', protect('staff:manage'), asyncHandler(async (req, res) => {
  if (!idParams.safeParse(req.params).success || typeof req.body?.isActive !== 'boolean') throw new HttpError(400, 'Valid staff ID and isActive flag required');
  if (req.params.id === req.admin.id && !req.body.isActive) throw new HttpError(409, 'You cannot deactivate your own account');
  const data = await AdminUser.findByIdAndUpdate(req.params.id, { $set: { isActive: req.body.isActive }, $inc: { tokenVersion: 1 } }, { returnDocument: 'after' }).select('-passwordHash');
  if (!data) throw new HttpError(404, 'Staff member not found');
  await writeAudit({ actor: req.admin.id, action: `staff.${req.body.isActive ? 'enable' : 'disable'}`, resourceType: 'AdminUser', resourceId: data.id, ip: req.ip });
  res.json({ data });
}));

export default router;

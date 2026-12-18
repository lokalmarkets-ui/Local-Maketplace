import { z } from 'zod';
import {
  Booking, Customer, FinancialLedger, PayoutRequest, Payment, Worker,
} from '../models/index.js';
import { HttpError, asyncHandler } from '../utils/errors.js';
import { writeAudit } from '../services/audit.js';

const pageParams = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().optional(),
  status: z.string().optional(),
  verificationStatus: z.enum(['pending', 'approved', 'rejected']).optional(),
});
const idParams = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i) });

export function listHandler(Model, searchFields = [], populatePaths = []) {
  return asyncHandler(async (req, res) => {
    const parsed = pageParams.safeParse(req.query);
    if (!parsed.success) throw new HttpError(400, 'Invalid pagination or filter parameters', parsed.error.flatten());
    const { page, limit, q, status, verificationStatus } = parsed.data;
    const filter = {};
    if (status) filter.status = status;
    if (verificationStatus) filter.verificationStatus = verificationStatus;
    if (q && searchFields.length) {
      const escaped = q.slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.$or = searchFields.map((field) => ({ [field]: { $regex: escaped, $options: 'i' } }));
    }
    let query = Model.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit);
    for (const path of populatePaths) query = query.populate(path);
    const [data, total] = await Promise.all([query, Model.countDocuments(filter)]);
    res.json({ data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
  });
}

export function detailHandler(Model, populate = []) {
  return asyncHandler(async (req, res) => {
    if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid resource ID');
    let query = Model.findById(req.params.id);
    for (const path of populate) query = query.populate(path);
    const data = await query;
    if (!data) throw new HttpError(404, 'Resource not found');
    res.json({ data });
  });
}

export function createHandler(Model, resourceType) {
  return asyncHandler(async (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) throw new HttpError(400, 'A JSON object is required');
    const [data] = await Model.create([req.body]);
    await writeAudit({ actor: req.admin.id, action: `${resourceType}.create`, resourceType, resourceId: data.id, ip: req.ip });
    res.status(201).json({ data });
  });
}

export function updateHandler(Model, resourceType) {
  return asyncHandler(async (req, res) => {
    if (!idParams.safeParse(req.params).success) throw new HttpError(400, 'Invalid resource ID');
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || !Object.keys(req.body).length) throw new HttpError(400, 'A non-empty JSON object is required');
    const data = await Model.findByIdAndUpdate(req.params.id, { $set: req.body }, { returnDocument: 'after', runValidators: true });
    if (!data) throw new HttpError(404, 'Resource not found');
    await writeAudit({ actor: req.admin.id, action: `${resourceType}.update`, resourceType, resourceId: data.id, ip: req.ip, metadata: { fields: Object.keys(req.body) } });
    res.json({ data });
  });
}

export const dashboard = asyncHandler(async (req, res) => {
  const end = req.query.to ? new Date(req.query.to) : new Date();
  const start = req.query.from ? new Date(req.query.from) : new Date(end.getTime() - 29 * 86400000);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) throw new HttpError(400, 'Invalid date range');
  const [customers, workers, bookings, bookingStatuses, collections, commissions, pendingEarnings, pendingPayouts, revenue] = await Promise.all([
    Customer.countDocuments(),
    Worker.countDocuments(),
    Booking.countDocuments(),
    Booking.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Payment.aggregate([{ $match: { status: { $in: ['captured', 'partially_refunded', 'refunded'] }, createdAt: { $gte: start, $lte: end } } }, { $group: { _id: null, amountPaise: { $sum: '$amountPaise' }, refundedPaise: { $sum: '$refundedPaise' } } }]),
    FinancialLedger.aggregate([{ $match: { accountType: 'platform', entryType: { $in: ['commission', 'adjustment'] }, createdAt: { $gte: start, $lte: end } } }, { $group: { _id: null, amountPaise: { $sum: '$amountPaise' } } }]),
    FinancialLedger.aggregate([{ $match: { accountType: 'worker', entryType: { $in: ['earning', 'refund', 'adjustment', 'payout'] } } }, { $group: { _id: null, amountPaise: { $sum: '$amountPaise' } } }]),
    PayoutRequest.countDocuments({ status: 'requested' }),
    FinancialLedger.aggregate([{ $match: { accountType: 'platform', entryType: 'commission', createdAt: { $gte: start, $lte: end } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, amountPaise: { $sum: '$amountPaise' } } }, { $sort: { _id: 1 } }]),
  ]);
  res.json({ data: {
    customers, workers, verifiedWorkers: await Worker.countDocuments({ verificationStatus: 'approved' }),
    pendingWorkers: await Worker.countDocuments({ verificationStatus: 'pending' }), bookings,
    bookingStatuses: Object.fromEntries(bookingStatuses.map((row) => [row._id, row.count])),
    collectionsPaise: (collections[0]?.amountPaise || 0) - (collections[0]?.refundedPaise || 0),
    platformCommissionPaise: commissions[0]?.amountPaise || 0,
    workerPendingEarningsPaise: pendingEarnings[0]?.amountPaise || 0,
    pendingPayouts, revenue,
    range: { from: start.toISOString(), to: end.toISOString() },
  } });
});

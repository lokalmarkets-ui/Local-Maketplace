import mongoose from 'mongoose';
import bcrypt from 'bcrypt';

const { Schema, model } = mongoose;
const objectId = Schema.Types.ObjectId;
const common = { timestamps: true, versionKey: false };
const money = { type: Number, min: 0, validate: Number.isSafeInteger };
const modelOf = (name, schema) => mongoose.models[name] || model(name, schema);

const permissionSchema = new Schema({
  key: { type: String, required: true, unique: true, trim: true, lowercase: true },
  description: { type: String, trim: true },
}, common);
export const Permission = modelOf('Permission', permissionSchema);

const roleSchema = new Schema({
  name: { type: String, required: true, unique: true, trim: true },
  permissions: [{ type: String, trim: true, lowercase: true }],
  isSystem: { type: Boolean, default: false },
}, common);
export const Role = modelOf('Role', roleSchema);

const adminSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  role: { type: objectId, ref: 'Role', required: true, index: true },
  isActive: { type: Boolean, default: true, index: true },
  tokenVersion: { type: Number, default: 0 },
  passwordResetHash: { type: String, select: false },
  passwordResetExpiresAt: { type: Date, select: false },
  lastLoginAt: Date,
}, common);
adminSchema.methods.verifyPassword = function (password) { return bcrypt.compare(password, this.passwordHash); };
adminSchema.methods.setPassword = async function (password) { this.passwordHash = await bcrypt.hash(password, 12); };
export const AdminUser = modelOf('AdminUser', adminSchema);

const customerSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, lowercase: true, trim: true, sparse: true, unique: true },
  phone: { type: String, trim: true, sparse: true, unique: true },
  status: { type: String, enum: ['active', 'suspended'], default: 'active', index: true },
  addresses: [{ label: String, line1: String, city: String, state: String, pinCode: String }],
}, common);
export const Customer = modelOf('Customer', customerSchema);

const workerSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, lowercase: true, trim: true, sparse: true, unique: true },
  phone: { type: String, trim: true, sparse: true, unique: true },
  status: { type: String, enum: ['pending', 'active', 'suspended', 'rejected'], default: 'pending', index: true },
  verificationStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  verificationReviewedBy: { type: objectId, ref: 'AdminUser' },
  verificationReviewedAt: Date,
  verificationNote: String,
  skills: [{ type: objectId, ref: 'ServiceCategory' }],
  serviceAreas: [{ type: objectId, ref: 'ServiceArea' }],
  availability: [{ day: Number, start: String, end: String }],
  ratingAverage: { type: Number, min: 0, max: 5, default: 0 },
  financialVersion: { type: Number, default: 0 },
}, common);
export const Worker = modelOf('Worker', workerSchema);

const workerDocumentSchema = new Schema({
  worker: { type: objectId, ref: 'Worker', required: true, index: true },
  type: { type: String, required: true },
  cloudinaryPublicId: { type: String, required: true, select: false },
  secureUrl: { type: String, required: true, select: false },
  format: { type: String, required: true },
  resourceType: { type: String, enum: ['image', 'raw'], required: true },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  reviewedBy: { type: objectId, ref: 'AdminUser' },
  reviewedAt: Date,
  reviewNote: String,
}, common);
export const WorkerDocument = modelOf('WorkerDocument', workerDocumentSchema);

const serviceCategorySchema = new Schema({
  name: { type: String, required: true, trim: true },
  slug: { type: String, required: true, lowercase: true, unique: true },
  parent: { type: objectId, ref: 'ServiceCategory', default: null, index: true },
  isActive: { type: Boolean, default: true, index: true },
  commissionRule: { type: objectId, ref: 'CommissionRule' },
}, common);
serviceCategorySchema.index({ name: 1, parent: 1 }, { unique: true });
export const ServiceCategory = modelOf('ServiceCategory', serviceCategorySchema);

const serviceSchema = new Schema({
  name: { type: String, required: true, trim: true },
  category: { type: objectId, ref: 'ServiceCategory', required: true, index: true },
  description: String,
  pricingType: { type: String, enum: ['fixed', 'hourly', 'daily', 'multi_day'], required: true },
  pricePaise: { ...money, required: true },
  durationMinutes: { type: Number, min: 1 },
  imageUrls: [String],
  isActive: { type: Boolean, default: true, index: true },
  coverageAreas: [{ type: objectId, ref: 'ServiceArea' }],
}, common);
serviceSchema.index({ name: 'text', description: 'text' });
export const Service = modelOf('Service', serviceSchema);

const serviceAreaSchema = new Schema({
  state: { type: String, required: true, trim: true, index: true },
  city: { type: String, required: true, trim: true, index: true },
  area: { type: String, trim: true },
  pinCode: { type: String, required: true, trim: true, index: true },
  isActive: { type: Boolean, default: true },
}, common);
serviceAreaSchema.index({ state: 1, city: 1, area: 1, pinCode: 1 }, { unique: true });
export const ServiceArea = modelOf('ServiceArea', serviceAreaSchema);

const bookingSchema = new Schema({
  customer: { type: objectId, ref: 'Customer', required: true, index: true },
  service: { type: objectId, ref: 'Service', required: true, index: true },
  worker: { type: objectId, ref: 'Worker', index: true },
  status: { type: String, enum: ['requested', 'confirmed', 'in_progress', 'completed', 'cancelled', 'disputed'], default: 'requested', index: true },
  scheduledAt: { type: Date, required: true, index: true },
  amountPaise: { ...money, required: true },
  extraChargesPaise: { ...money, default: 0 },
  address: { line1: String, city: String, state: String, pinCode: String },
  cancellationReason: String,
  disputeStatus: { type: String, enum: ['none', 'open', 'resolved'], default: 'none' },
}, common);
bookingSchema.index({ status: 1, scheduledAt: -1 });
export const Booking = modelOf('Booking', bookingSchema);

const bookingAssignmentSchema = new Schema({
  booking: { type: objectId, ref: 'Booking', required: true, index: true },
  worker: { type: objectId, ref: 'Worker', required: true },
  assignedBy: { type: objectId, ref: 'AdminUser', required: true },
  status: { type: String, enum: ['assigned', 'reassigned', 'declined', 'completed'], default: 'assigned' },
  assignedAt: { type: Date, default: Date.now },
}, common);
export const BookingAssignment = modelOf('BookingAssignment', bookingAssignmentSchema);

const paymentSchema = new Schema({
  booking: { type: objectId, ref: 'Booking', required: true, index: true },
  customer: { type: objectId, ref: 'Customer', required: true, index: true },
  method: { type: String, enum: ['online', 'cash'], required: true },
  status: { type: String, enum: ['pending', 'captured', 'failed', 'partially_refunded', 'refunded', 'disputed'], default: 'pending', index: true },
  amountPaise: { ...money, required: true },
  refundedPaise: { ...money, default: 0 },
  gatewayReference: { type: String, sparse: true, unique: true },
  merchantAccountReference: { type: String },
  collectedIntoPlatform: { type: Boolean, default: false },
  reconciliationStatus: { type: String, enum: ['pending', 'reconciled', 'exception'], default: 'pending' },
}, common);
paymentSchema.index({ createdAt: -1, status: 1 });
export const Payment = modelOf('Payment', paymentSchema);

const refundSchema = new Schema({
  payment: { type: objectId, ref: 'Payment', required: true, index: true },
  amountPaise: { ...money, required: true },
  reason: { type: String, required: true },
  status: { type: String, enum: ['pending', 'processed', 'failed'], default: 'pending', index: true },
  gatewayReference: String,
  processedBy: { type: objectId, ref: 'AdminUser' },
}, common);
export const Refund = modelOf('Refund', refundSchema);

const commissionRuleSchema = new Schema({
  name: { type: String, required: true },
  type: { type: String, enum: ['fixed', 'percentage'], required: true },
  value: {
    type: Number,
    required: true,
    min: 0,
    validate: {
      validator(value) {
        return Number.isSafeInteger(value) && (this.type !== 'percentage' || value <= 10000);
      },
      message: 'Fixed commission must be paise; percentage commission must be basis points up to 10000',
    },
  },
  category: { type: objectId, ref: 'ServiceCategory', default: null, index: true },
  isActive: { type: Boolean, default: true, index: true },
  effectiveFrom: { type: Date, default: Date.now },
  effectiveTo: Date,
}, common);
export const CommissionRule = modelOf('CommissionRule', commissionRuleSchema);

const ledgerSchema = new Schema({
  entryKey: { type: String, required: true, unique: true },
  accountType: { type: String, enum: ['platform', 'platform_clearing', 'worker', 'customer'], required: true, index: true },
  accountId: { type: objectId, index: true },
  booking: { type: objectId, ref: 'Booking', index: true },
  payment: { type: objectId, ref: 'Payment' },
  entryType: { type: String, enum: ['payment', 'commission', 'earning', 'refund', 'payout', 'adjustment', 'reversal', 'cash_reconciliation'], required: true },
  amountPaise: { type: Number, required: true, validate: Number.isSafeInteger },
  currency: { type: String, default: 'INR', immutable: true },
  description: { type: String, required: true },
  reversesEntry: { type: objectId, ref: 'FinancialLedger' },
}, { ...common, versionKey: false });
ledgerSchema.index({ reversesEntry: 1 }, { unique: true, sparse: true });
function makeAppendOnly(schema, name) {
  const reject = () => { throw new Error(`${name} records are immutable`); };
  schema.pre('save', function () { if (!this.isNew) reject(); });
  for (const operation of ['findOneAndUpdate', 'findOneAndReplace', 'updateOne', 'updateMany', 'replaceOne', 'findOneAndDelete', 'deleteOne', 'deleteMany']) {
    schema.pre(operation, reject);
  }
}
makeAppendOnly(ledgerSchema, 'Ledger');
export const FinancialLedger = modelOf('FinancialLedger', ledgerSchema);

const workerEarningSchema = new Schema({
  worker: { type: objectId, ref: 'Worker', required: true, index: true },
  booking: { type: objectId, ref: 'Booking', required: true, index: true },
  payment: { type: objectId, ref: 'Payment' },
  grossPaise: { ...money, required: true },
  commissionPaise: { ...money, required: true },
  earnedPaise: { ...money, required: true },
  settledPaise: { ...money, default: 0 },
  status: { type: String, enum: ['pending', 'partially_settled', 'settled', 'held'], default: 'pending', index: true },
}, common);
workerEarningSchema.index({ worker: 1, booking: 1 }, { unique: true });
makeAppendOnly(workerEarningSchema, 'Worker earning');
export const WorkerEarning = modelOf('WorkerEarning', workerEarningSchema);

const payoutSchema = new Schema({
  worker: { type: objectId, ref: 'Worker', required: true, index: true },
  amountPaise: { ...money, required: true },
  status: { type: String, enum: ['requested', 'approved', 'rejected', 'partially_settled', 'settled', 'held'], default: 'requested', index: true },
  settledPaise: { ...money, default: 0 },
  holdReason: String,
  requestedAt: { type: Date, default: Date.now },
  reviewedBy: { type: objectId, ref: 'AdminUser' },
}, common);
export const PayoutRequest = modelOf('PayoutRequest', payoutSchema);

const settlementSchema = new Schema({
  idempotencyKey: { type: String, required: true, unique: true },
  payoutRequest: { type: objectId, ref: 'PayoutRequest', required: true, index: true },
  worker: { type: objectId, ref: 'Worker', required: true, index: true },
  amountPaise: { ...money, required: true },
  method: { type: String, enum: ['bank', 'upi'], required: true },
  reference: { type: String, required: true, trim: true },
  status: { type: String, enum: ['processed', 'failed'], default: 'processed' },
  processedBy: { type: objectId, ref: 'AdminUser', required: true },
  processedAt: { type: Date, default: Date.now },
}, common);
settlementSchema.index({ worker: 1, reference: 1 }, { unique: true });
makeAppendOnly(settlementSchema, 'Settlement');
export const Settlement = modelOf('Settlement', settlementSchema);

const complaintSchema = new Schema({
  customer: { type: objectId, ref: 'Customer', index: true },
  worker: { type: objectId, ref: 'Worker', index: true },
  booking: { type: objectId, ref: 'Booking', index: true },
  subject: { type: String, required: true },
  description: { type: String, required: true },
  status: { type: String, enum: ['open', 'investigating', 'resolved', 'closed'], default: 'open', index: true },
  priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal', index: true },
  replies: [{ admin: { type: objectId, ref: 'AdminUser' }, message: String, createdAt: { type: Date, default: Date.now } }],
}, common);
export const Complaint = modelOf('Complaint', complaintSchema);

const supportSchema = new Schema({
  customer: { type: objectId, ref: 'Customer', index: true },
  subject: { type: String, required: true },
  description: { type: String, required: true },
  status: { type: String, enum: ['open', 'in_progress', 'resolved', 'closed'], default: 'open', index: true },
  priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal', index: true },
  replies: [{ admin: { type: objectId, ref: 'AdminUser' }, message: String, createdAt: { type: Date, default: Date.now } }],
}, common);
export const SupportTicket = modelOf('SupportTicket', supportSchema);

const reviewSchema = new Schema({
  booking: { type: objectId, ref: 'Booking', required: true, unique: true },
  customer: { type: objectId, ref: 'Customer', required: true, index: true },
  worker: { type: objectId, ref: 'Worker', required: true, index: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  comment: String,
  status: { type: String, enum: ['published', 'hidden', 'flagged'], default: 'published', index: true },
}, common);
export const Review = modelOf('Review', reviewSchema);

const couponSchema = new Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true },
  discountType: { type: String, enum: ['fixed', 'percentage'], required: true },
  value: { type: Number, required: true, min: 1 },
  maxDiscountPaise: money,
  startsAt: Date,
  endsAt: Date,
  usageLimit: { type: Number, min: 1 },
  isActive: { type: Boolean, default: true },
}, common);
export const Coupon = modelOf('Coupon', couponSchema);

const notificationSchema = new Schema({
  recipientType: { type: String, enum: ['admin', 'customer', 'worker', 'all'], required: true },
  recipient: { type: objectId },
  title: { type: String, required: true },
  body: { type: String, required: true },
  channel: { type: String, enum: ['in_app', 'email', 'sms'], default: 'in_app' },
  status: { type: String, enum: ['queued', 'sent', 'failed'], default: 'queued', index: true },
  sentAt: Date,
}, common);
export const Notification = modelOf('Notification', notificationSchema);

const settingSchema = new Schema({
  key: { type: String, required: true, unique: true },
  value: { type: Schema.Types.Mixed, required: true },
  updatedBy: { type: objectId, ref: 'AdminUser' },
}, common);
export const PlatformSetting = modelOf('PlatformSetting', settingSchema);

const auditSchema = new Schema({
  actor: { type: objectId, ref: 'AdminUser', index: true },
  action: { type: String, required: true, index: true },
  resourceType: { type: String, required: true, index: true },
  resourceId: { type: String, index: true },
  ip: String,
  metadata: { type: Schema.Types.Mixed, default: {} },
}, { ...common, versionKey: false });
makeAppendOnly(auditSchema, 'Audit log');
export const AuditLog = modelOf('AuditLog', auditSchema);

const subscriptionPlanSchema = new Schema({
  name: { type: String, required: true, unique: true, trim: true },
  monthlyPaise: { ...money, required: true },
  annualPaise: { ...money, required: true },
  entitlements: [{ type: String, trim: true }],
  activeBusinesses: { type: Number, default: 0, min: 0, validate: Number.isSafeInteger },
  status: { type: String, enum: ['default', 'active', 'inactive'], default: 'active', index: true },
}, common);
export const SubscriptionPlan = modelOf('SubscriptionPlan', subscriptionPlanSchema);

const promotionSchema = new Schema({
  name: { type: String, required: true, trim: true },
  partner: { type: String, required: true, trim: true },
  placement: { type: String, required: true, trim: true },
  zone: { type: String, required: true, trim: true },
  startsAt: { type: Date, required: true },
  endsAt: { type: Date, required: true },
  status: { type: String, enum: ['draft', 'live', 'paused', 'ended'], default: 'draft', index: true },
}, common);
promotionSchema.index({ startsAt: 1, endsAt: 1, status: 1 });
export const Promotion = modelOf('Promotion', promotionSchema);

const cmsPageSchema = new Schema({
  title: { type: String, required: true, trim: true },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  languages: [{ type: String, trim: true }],
  content: { type: String, default: '' },
  status: { type: String, enum: ['draft', 'published', 'archived'], default: 'draft', index: true },
}, common);
export const CmsPage = modelOf('CmsPage', cmsPageSchema);

const operationalAlertSchema = new Schema({
  type: { type: String, required: true, trim: true },
  title: { type: String, required: true, trim: true },
  description: { type: String, required: true, trim: true },
  severity: { type: String, enum: ['low', 'normal', 'high', 'critical'], default: 'normal', index: true },
  status: { type: String, enum: ['open', 'acknowledged', 'resolved'], default: 'open', index: true },
  worker: { type: objectId, ref: 'Worker', index: true },
  acknowledgedBy: { type: objectId, ref: 'AdminUser' },
  acknowledgedAt: Date,
}, common);
export const OperationalAlert = modelOf('OperationalAlert', operationalAlertSchema);

const complianceRecordSchema = new Schema({
  obligation: { type: String, required: true, trim: true },
  owner: { type: String, required: true, trim: true },
  dueDate: { type: Date, required: true, index: true },
  status: { type: String, enum: ['compliant', 'scheduled', 'overdue', 'exception'], default: 'scheduled', index: true },
  approvalRequired: { type: Boolean, default: true },
  approvedBy: { type: objectId, ref: 'AdminUser' },
  approvedAt: Date,
  evidenceKey: { type: String, trim: true },
}, common);
export const ComplianceRecord = modelOf('ComplianceRecord', complianceRecordSchema);

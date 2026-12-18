import mongoose from 'mongoose';
import {
  Booking, CommissionRule, FinancialLedger, Payment, PayoutRequest,
  Refund, Settlement, Worker, WorkerEarning,
} from '../models/index.js';
import { writeAudit } from './audit.js';
import { HttpError } from '../utils/errors.js';
import { env } from '../config/env.js';

const paise = (value) => Number.isSafeInteger(value) && value >= 0;

export async function calculateCommission(amountPaise, categoryId, session) {
  if (!paise(amountPaise)) throw new HttpError(400, 'Amount must be an integer number of paise');
  const now = new Date();
  const rules = await CommissionRule.find({
    isActive: true,
    effectiveFrom: { $lte: now },
    $and: [
      { $or: [{ effectiveTo: null }, { effectiveTo: { $gt: now } }] },
      { $or: [{ category: categoryId }, { category: null }] },
    ],
  }).sort({ category: -1, createdAt: -1 }).session(session);
  const rule = rules[0];
  if (!rule) throw new HttpError(409, 'No active commission rule is configured');
  const commissionPaise = rule.type === 'fixed'
    ? Math.min(amountPaise, rule.value)
    : Math.min(amountPaise, Math.floor((amountPaise * rule.value) / 10000));
  return { commissionPaise, rule };
}

export async function capturePayment(paymentId, adminId, ip) {
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const payment = await Payment.findById(paymentId).session(session);
      if (!payment || payment.status !== 'pending') throw new HttpError(409, 'Payment is missing or not pending');
      if (payment.method === 'online' && (
        !payment.gatewayReference
        || !payment.merchantAccountReference
        || payment.merchantAccountReference !== env.PLATFORM_MERCHANT_ACCOUNT_REFERENCE
      )) {
        throw new HttpError(409, 'Verify the gateway transaction and platform merchant account before capture');
      }
      const booking = await Booking.findById(payment.booking).populate('service').session(session);
      if (!booking) throw new HttpError(404, 'Booking not found');
      const { commissionPaise } = await calculateCommission(payment.amountPaise, booking.service.category, session);
      const workerId = booking.worker;
      if (!workerId) throw new HttpError(409, 'Assign a worker before capturing payment');

      payment.status = 'captured';
      payment.collectedIntoPlatform = payment.method === 'online';
      payment.reconciliationStatus = payment.method === 'cash' ? 'pending' : 'reconciled';
      await payment.save({ session });

      await FinancialLedger.create([
        { entryKey: `payment:${payment.id}`, accountType: 'platform_clearing', booking: booking.id, payment: payment.id, entryType: 'payment', amountPaise: payment.amountPaise, description: `${payment.method} payment recorded in platform books` },
        { entryKey: `commission:${payment.id}`, accountType: 'platform', booking: booking.id, payment: payment.id, entryType: 'commission', amountPaise: commissionPaise, description: 'Platform commission earned' },
        { entryKey: `earning:${payment.id}`, accountType: 'worker', accountId: workerId, booking: booking.id, payment: payment.id, entryType: 'earning', amountPaise: payment.amountPaise - commissionPaise, description: 'Worker earning accrued' },
      ], { session, ordered: true });
      await WorkerEarning.create([{
        worker: workerId, booking: booking.id, payment: payment.id,
        grossPaise: payment.amountPaise, commissionPaise,
        earnedPaise: payment.amountPaise - commissionPaise,
      }], { session, ordered: true });
      await writeAudit({
        actor: adminId, action: 'payment.capture', resourceType: 'Payment',
        resourceId: payment.id, ip, metadata: { method: payment.method, amountPaise: payment.amountPaise },
      }, session);
      result = payment;
    });
  } finally {
    await session.endSession();
  }
  return result;
}

export async function processRefund(refundId, adminId, gatewayReference) {
  if (typeof gatewayReference !== 'string' || gatewayReference.trim().length < 3) {
    throw new HttpError(400, 'Record the completed refund transaction reference before processing');
  }
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const refund = await Refund.findById(refundId).session(session);
      if (!refund || refund.status !== 'pending') throw new HttpError(409, 'Refund is missing or not pending');
      const payment = await Payment.findById(refund.payment).session(session);
      if (!payment || !['captured', 'partially_refunded'].includes(payment.status)) {
        throw new HttpError(409, 'Payment is not refundable');
      }
      if (payment.refundedPaise + refund.amountPaise > payment.amountPaise) {
        throw new HttpError(409, 'Refund exceeds the unrefunded payment amount');
      }
      const originalEarning = await WorkerEarning.findOne({ payment: payment.id }).session(session);
      if (!originalEarning) throw new HttpError(409, 'No earning exists for this payment');
      const earningRefund = Math.floor((refund.amountPaise * originalEarning.earnedPaise) / originalEarning.grossPaise);
      const commissionRefund = refund.amountPaise - earningRefund;

      payment.refundedPaise += refund.amountPaise;
      payment.status = payment.refundedPaise === payment.amountPaise ? 'refunded' : 'partially_refunded';
      await payment.save({ session });
      refund.status = 'processed';
      refund.processedBy = adminId;
      refund.gatewayReference = gatewayReference.trim().slice(0, 160);
      await refund.save({ session });
      await FinancialLedger.create([
        { entryKey: `refund:${refund.id}:customer`, accountType: 'platform_clearing', booking: originalEarning.booking, payment: payment.id, entryType: 'refund', amountPaise: -refund.amountPaise, description: `Customer refund ${refund.id}` },
        { entryKey: `refund:${refund.id}:worker`, accountType: 'worker', accountId: originalEarning.worker, booking: originalEarning.booking, payment: payment.id, entryType: 'refund', amountPaise: -earningRefund, description: `Worker earning reversal for refund ${refund.id}` },
        { entryKey: `refund:${refund.id}:commission`, accountType: 'platform', booking: originalEarning.booking, payment: payment.id, entryType: 'adjustment', amountPaise: -commissionRefund, description: `Commission reversal for refund ${refund.id}` },
      ], { session, ordered: true });
      await writeAudit({
        actor: adminId, action: 'refund.process', resourceType: 'Refund',
        resourceId: refund.id, metadata: { amountPaise: refund.amountPaise },
      }, session);
      result = refund;
    });
  } finally {
    await session.endSession();
  }
  return result;
}

export async function settlePayout({ payoutId, amountPaise, method, reference, idempotencyKey, adminId }) {
  if (!paise(amountPaise) || amountPaise === 0) throw new HttpError(400, 'Settlement amount must be positive integer paise');
  const session = await mongoose.startSession();
  let result;
  try {
    await session.withTransaction(async () => {
      const existing = await Settlement.findOne({ idempotencyKey }).session(session);
      if (existing) {
        if (
          existing.payoutRequest.toString() !== payoutId
          || existing.amountPaise !== amountPaise
          || existing.method !== method
          || existing.reference !== reference
          || existing.status !== 'processed'
        ) {
          throw new HttpError(409, 'Idempotency key was already used for a different settlement');
        }
        result = existing;
        return;
      }
      const payout = await PayoutRequest.findById(payoutId).session(session);
      if (!payout || !['approved', 'partially_settled'].includes(payout.status)) {
        throw new HttpError(409, 'Payout must be approved and not held');
      }
      const remaining = payout.amountPaise - payout.settledPaise;
      if (amountPaise > remaining) throw new HttpError(409, 'Settlement exceeds payout balance');
      const worker = await Worker.findById(payout.worker).session(session);
      if (!worker) throw new HttpError(404, 'Worker not found');
      worker.financialVersion += 1;
      await worker.save({ session });

      const balanceRows = await FinancialLedger.aggregate([
        { $match: { accountType: 'worker', accountId: payout.worker } },
        { $group: { _id: null, balance: { $sum: '$amountPaise' } } },
      ]).session(session);
      const reservedRows = await PayoutRequest.aggregate([
        { $match: { worker: payout.worker, _id: { $ne: payout._id }, status: { $in: ['approved', 'partially_settled'] } } },
        { $group: { _id: null, reserved: { $sum: { $subtract: ['$amountPaise', '$settledPaise'] } } } },
      ]).session(session);
      const available = (balanceRows[0]?.balance || 0) - (reservedRows[0]?.reserved || 0);
      if (amountPaise > available) throw new HttpError(409, 'Insufficient unsettled worker earnings');

      [result] = await Settlement.create([{
        idempotencyKey, payoutRequest: payout.id, worker: payout.worker,
        amountPaise, method, reference, processedBy: adminId,
      }], { session, ordered: true });
      payout.settledPaise += amountPaise;
      payout.status = payout.settledPaise === payout.amountPaise ? 'settled' : 'partially_settled';
      await payout.save({ session });
      await FinancialLedger.create([{
        entryKey: `settlement:${result.id}`,
        accountType: 'worker',
        accountId: payout.worker,
        entryType: 'payout',
        amountPaise: -amountPaise,
        description: `${method} settlement ${reference}`,
      }], { session, ordered: true });
      await writeAudit({
        actor: adminId, action: 'payout.settle', resourceType: 'Settlement',
        resourceId: result.id, metadata: { amountPaise, reference },
      }, session);
    });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'Duplicate settlement or reference number');
    throw error;
  } finally {
    await session.endSession();
  }
  return result;
}

export async function approvePayout(payoutId, adminId) {
  const payout = await PayoutRequest.findOneAndUpdate(
    { _id: payoutId, status: 'requested' },
    { $set: { status: 'approved', reviewedBy: adminId } },
    { returnDocument: 'after', runValidators: true },
  );
  if (!payout) throw new HttpError(409, 'Payout is missing or no longer awaiting review');
  return payout;
}

export async function createRefund({ paymentId, amountPaise, reason }) {
  if (!paise(amountPaise) || amountPaise === 0) throw new HttpError(400, 'Refund amount must be positive integer paise');
  const payment = await Payment.findById(paymentId);
  if (!payment) throw new HttpError(404, 'Payment not found');
  if (!['captured', 'partially_refunded'].includes(payment.status) || payment.refundedPaise + amountPaise > payment.amountPaise) {
    throw new HttpError(409, 'Refund amount exceeds refundable balance or payment is not refundable');
  }
  return Refund.create({ payment: paymentId, amountPaise, reason });
}

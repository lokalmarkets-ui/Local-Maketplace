import { Resend } from 'resend';
import { env } from '../config/env.js';
import { HttpError } from '../utils/errors.js';

export function isPasswordResetEmailConfigured() {
  return Boolean(env.RESEND_API_KEY && env.PASSWORD_RESET_FROM_EMAIL);
}

export async function sendPasswordResetEmail(email, token) {
  if (!isPasswordResetEmailConfigured()) {
    throw new HttpError(503, 'Password reset email is not configured');
  }

  const resend = new Resend(env.RESEND_API_KEY);
  const text = `Your Lokal Admin password reset token is: ${token}\n\nThis token expires in 15 minutes. If you did not request this, you can ignore this email.`;
  const html = `<p>Your Lokal Admin password reset token is:</p><p><strong>${token}</strong></p><p>This token expires in 15 minutes. If you did not request this, you can ignore this email.</p>`;
  let result;
  try {
    result = await resend.emails.send({
      from: env.PASSWORD_RESET_FROM_EMAIL,
      to: email,
      subject: 'Reset your Lokal Admin password',
      text,
      html,
    });
  } catch {
    throw new HttpError(502, 'Password reset email delivery failed');
  }

  if (result.error) throw new HttpError(502, 'Password reset email delivery failed');
}

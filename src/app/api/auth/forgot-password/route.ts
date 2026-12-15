import { NextRequest, NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import { sendEmail } from '../../../../../lib/sendEmail';
import prisma from '../../../../../lib/prisma';
import { createResetToken, hashResetToken } from '../../../../../lib/resetToken';

const RESET_TOKEN_LIFETIME_MS = 60 * 60 * 1000; // 1 hour

export async function POST(req: NextRequest) {
  const { email } = await req.json();
  if (!email || typeof email !== 'string') {
    return NextResponse.json({ error: 'Email is required' }, { status: 400 });
  }

  // Development only: a link to view the test email in the browser
  let previewUrl: string | false | null = null;

  // Only send an email if the account exists, but give the same response
  // either way, so the endpoint does not reveal who has an account.
  const user = await prisma.user.findUnique({ where: { email } });
  if (user) {
    const token = createResetToken();
    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetToken: hashResetToken(token),
        resetTokenExpiry: new Date(Date.now() + RESET_TOKEN_LIFETIME_MS),
      },
    });

    const resetUrl = `${process.env.NEXTAUTH_URL || 'http://localhost:3000'}/login/reset-password?token=${token}`;
    try {
      const info = await sendEmail({
        to: email,
        subject: 'Reset your password',
        html: `
          <div style="font-family: Arial, sans-serif; max-width: 480px; margin: auto; border: 1px solid #eee; border-radius: 8px; padding: 24px;">
            <h2 style="color: #2563eb;">NetWorthy Password Reset</h2>
            <p>Hello,</p>
            <p>We received a request to reset your password. Click the button below to set a new password:</p>
            <a href="${resetUrl}" style="display: inline-block; background: #2563eb; color: #fff; padding: 12px 24px; border-radius: 4px; text-decoration: none; font-weight: bold;">Reset Password</a>
            <p style="margin-top: 24px; font-size: 12px; color: #888;">This link expires in 1 hour. If you did not request this, you can safely ignore this email.</p>
            <p style="font-size: 12px; color: #888;">&copy; ${new Date().getFullYear()} NetWorthy</p>
          </div>
        `,
      });
      if (process.env.NODE_ENV === 'development') {
        previewUrl = nodemailer.getTestMessageUrl(info);
      }
    } catch (err) {
      console.error('Error sending password reset email:', err);
    }
  }

  return NextResponse.json({ success: true, previewUrl });
}

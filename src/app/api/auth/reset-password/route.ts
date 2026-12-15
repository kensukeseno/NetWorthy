import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import prisma from '../../../../../lib/prisma';
import { hashResetToken } from '../../../../../lib/resetToken';

export async function POST(req: NextRequest) {
  const { token, password } = await req.json();

  if (
    !token ||
    !password ||
    typeof token !== 'string' ||
    typeof password !== 'string'
  ) {
    return NextResponse.json(
      { error: 'Token and password are required' },
      { status: 400 },
    );
  }

  // The database stores only the hash of the token
  const user = await prisma.user.findFirst({
    where: {
      resetToken: hashResetToken(token),
      resetTokenExpiry: { gte: new Date() },
    },
  });

  if (!user) {
    return NextResponse.json(
      { error: 'Invalid or expired token' },
      { status: 400 },
    );
  }

  // Set the new password and clear the token, so the link works only once
  await prisma.user.update({
    where: { id: user.id },
    data: {
      password: await bcrypt.hash(password, 10),
      resetToken: null,
      resetTokenExpiry: null,
    },
  });

  return NextResponse.json({ success: true });
}

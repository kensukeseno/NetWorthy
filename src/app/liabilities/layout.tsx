'use client';
import AppShell from '@/components/AppShell';

export default function LiabilitiesLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppShell>{children}</AppShell>;
}

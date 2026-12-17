'use client';
import AppShell from '@/components/AppShell';

export default function AssetsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AppShell>{children}</AppShell>;
}

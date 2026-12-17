'use client';
import { useSession } from 'next-auth/react';
import { redirect } from 'next/navigation';
import SideBar from '@/components/SideBar';
import Header from '@/components/Header';
import { ItemsProvider, useItemActions } from '@/components/items/ItemsContext';

function ShellContent({
  children,
  welcome,
}: {
  children: React.ReactNode;
  welcome: boolean;
}) {
  const { openAdd } = useItemActions();
  return (
    <>
      <div className="fixed top-0 left-0 w-[20%]">
        <SideBar />
      </div>
      <div className="relative flex flex-col p-5 top-0 left-[20%] w-[80%]">
        <Header hideWelcome={!welcome} onClick={openAdd} />
        {children}
      </div>
    </>
  );
}

// The frame shared by every signed-in page: sign-in check, sidebar, header,
// and the panels for adding, updating, editing and deleting items.
export default function AppShell({
  children,
  welcome = false,
}: {
  children: React.ReactNode;
  welcome?: boolean;
}) {
  const { status } = useSession();

  if (status === 'unauthenticated') {
    redirect('/login');
  }
  if (status === 'loading') return <p>Loading...</p>;

  return (
    <ItemsProvider>
      <ShellContent welcome={welcome}>{children}</ShellContent>
    </ItemsProvider>
  );
}

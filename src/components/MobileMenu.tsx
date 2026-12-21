'use client';
import { Fragment, useEffect, useState } from 'react';
import { Dialog, Transition } from '@headlessui/react';
import { Bars3Icon, XMarkIcon } from '@heroicons/react/24/outline';
import { usePathname } from 'next/navigation';
import SideBar from '@/components/SideBar';

// On phones the sidebar is hidden. A menu button opens it as a drawer.
export default function MobileMenu() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  // Close the drawer after choosing a page
  useEffect(() => setOpen(false), [pathname]);

  return (
    <div className="md:hidden flex flex-row items-center gap-2 px-3 py-2 border-b border-gray-200">
      <button
        aria-label="Open menu"
        className="p-1 text-gray-600"
        onClick={() => setOpen(true)}
      >
        <Bars3Icon className="h-6 w-6" />
      </button>
      <span>
        <span className="text-blue-500">NET</span>
        <span className="text-gray-400">WORTHY</span>
      </span>

      <Transition.Root show={open} as={Fragment}>
        <Dialog as="div" className="relative z-50 md:hidden" onClose={setOpen}>
          <div className="fixed inset-0 bg-black/40" aria-hidden="true" />
          <div className="fixed inset-y-0 left-0 flex">
            <Transition.Child
              as={Fragment}
              enter="transform transition ease-in-out duration-300"
              enterFrom="-translate-x-full"
              enterTo="translate-x-0"
              leave="transform transition ease-in-out duration-300"
              leaveFrom="translate-x-0"
              leaveTo="-translate-x-full"
            >
              <Dialog.Panel className="w-64 max-w-[80vw] bg-white shadow-xl relative">
                <button
                  aria-label="Close menu"
                  className="absolute top-3 right-3 p-1 text-gray-500"
                  onClick={() => setOpen(false)}
                >
                  <XMarkIcon className="h-6 w-6" />
                </button>
                <Dialog.Title className="sr-only">Menu</Dialog.Title>
                <SideBar />
              </Dialog.Panel>
            </Transition.Child>
          </div>
        </Dialog>
      </Transition.Root>
    </div>
  );
}

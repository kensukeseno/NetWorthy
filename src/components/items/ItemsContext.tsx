'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  AddItemPanel,
  BalancePanel,
  DeletePanel,
  EditPanel,
} from './ItemPanels';
import { ItemDetailPanel } from './ItemDetailPanel';
import type { Item, Kind } from './shared';

type Target = { kind: Kind; item: Item } | null;

interface ItemActions {
  openAdd: () => void;
  openDetail: (kind: Kind, item: Item) => void;
  openBalance: (kind: Kind, item: Item) => void;
  openEdit: (kind: Kind, item: Item) => void;
  openDelete: (kind: Kind, item: Item) => void;
}

const ItemsContext = createContext<ItemActions | null>(null);

export function useItemActions(): ItemActions {
  const actions = useContext(ItemsContext);
  if (!actions) throw new Error('useItemActions must be used inside AppShell');
  return actions;
}

// Holds the open/closed state of the four panels so any page can open them
export function ItemsProvider({ children }: { children: React.ReactNode }) {
  const [adding, setAdding] = useState(false);
  const [detail, setDetail] = useState<{ kind: Kind; id: string; item: Item } | null>(null);
  const [balance, setBalance] = useState<Target>(null);
  const [edit, setEdit] = useState<Target>(null);
  const [remove, setRemove] = useState<Target>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Success messages disappear on their own
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const done = useCallback((message: string) => setNotice(message), []);

  const actions: ItemActions = {
    openAdd: () => setAdding(true),
    openDetail: (kind, item) => setDetail({ kind, id: item.id, item }),
    openBalance: (kind, item) => setBalance({ kind, item }),
    openEdit: (kind, item) => setEdit({ kind, item }),
    openDelete: (kind, item) => setRemove({ kind, item }),
  };

  return (
    <ItemsContext.Provider value={actions}>
      {notice && (
        <div
          role="status"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] bg-green-600 text-white px-4 py-2 rounded shadow"
        >
          {notice}
        </div>
      )}
      {children}
      <ItemDetailPanel target={detail} onClose={() => setDetail(null)} />
      <AddItemPanel isOpen={adding} onClose={() => setAdding(false)} onDone={done} />
      <BalancePanel target={balance} onClose={() => setBalance(null)} onDone={done} />
      <EditPanel target={edit} onClose={() => setEdit(null)} onDone={done} />
      <DeletePanel
        target={remove}
        onClose={() => setRemove(null)}
        // A deleted item has no history to show, so close its panel too
        onDone={(message) => {
          done(message);
          setDetail(null);
        }}
      />
    </ItemsContext.Provider>
  );
}

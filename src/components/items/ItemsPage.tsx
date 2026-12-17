'use client';
import { useQuery } from 'urql';
import { useItemActions } from './ItemsContext';
import ItemsTable from './ItemsTable';
import { ITEM_FIELDS, Item, Kind, errorMessage } from './shared';

// The list page for one kind of item (Assets or Liabilities)
export default function ItemsPage({ kind }: { kind: Kind }) {
  const { openAdd } = useItemActions();
  const field = kind === 'asset' ? 'assets' : 'liabilities';
  const title = kind === 'asset' ? 'Assets' : 'Liabilities';
  const [{ data, fetching, error }, refetch] = useQuery({
    query: `query { ${field} { ${ITEM_FIELDS(kind)} } }`,
  });
  const items: Item[] = data?.[field] ?? [];

  return (
    <div className="flex flex-col gap-4 mt-5">
      <h1 className="text-2xl font-bold text-gray-900">{title}</h1>
      {fetching && !data && <p>Loading…</p>}
      {error && (
        <div role="alert" className="text-red-600">
          Could not load your {title.toLowerCase()}: {errorMessage(error)}{' '}
          <button
            className="underline"
            onClick={() => refetch({ requestPolicy: 'network-only' })}
          >
            Try again
          </button>
        </div>
      )}
      {data && items.length === 0 && (
        <div className="border border-dashed border-gray-300 rounded p-8 text-center text-gray-600">
          <p className="mb-3">
            You have no {title.toLowerCase()} yet.
          </p>
          <button
            onClick={openAdd}
            className="text-white bg-blue-600 px-4 py-2 rounded-md hover:bg-blue-700"
          >
            Add your first {kind}
          </button>
        </div>
      )}
      {items.length > 0 && (
        <ItemsTable rows={items.map((item) => ({ kind, item }))} />
      )}
    </div>
  );
}

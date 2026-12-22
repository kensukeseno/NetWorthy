'use client';
import { useItemActions } from './ItemsContext';
import { Item, Kind, formatDate, formatMoney } from './shared';

export interface Row {
  kind: Kind;
  item: Item;
}

export default function ItemsTable({
  rows,
  showKind = false,
}: {
  rows: Row[];
  showKind?: boolean;
}) {
  const { openDetail, openBalance, openEdit, openDelete } = useItemActions();
  const link = 'text-blue-600 hover:underline';

  const actions = (kind: Kind, item: Item) => (
    <>
      <button className={link} onClick={() => openBalance(kind, item)}>
        Update balance
      </button>
      <button className={link} onClick={() => openEdit(kind, item)}>
        Edit
      </button>
      <button
        className="text-red-600 hover:underline"
        onClick={() => openDelete(kind, item)}
      >
        Delete
      </button>
    </>
  );

  return (
    <>
      {/* Phones: one card per item, because the table is too wide */}
      <ul className="md:hidden flex flex-col gap-3">
        {rows.map(({ kind, item }) => (
          <li
            key={`${kind}-${item.id}`}
            className="border border-gray-200 rounded-md p-3 text-sm"
          >
            <div className="flex flex-row justify-between gap-2">
              <div className="min-w-0">
                <button
                  className="font-medium break-words text-left text-blue-700 hover:underline"
                  onClick={() => openDetail(kind, item)}
                >
                  {item.name}
                </button>
                <div className="text-gray-500">
                  {showKind && `${kind === 'asset' ? 'Asset' : 'Liability'} · `}
                  {item.category.name}
                </div>
              </div>
              <div className="text-right font-semibold whitespace-nowrap">
                {formatMoney(item.value, item.currency.code)}
              </div>
            </div>
            {item.notes && (
              <p className="text-xs text-gray-500 mt-1 break-words">
                {item.notes}
              </p>
            )}
            <div className="text-xs text-gray-500 mt-2">
              Acquired {formatDate(item.acquiredAt)} · Updated{' '}
              {formatDate(item.balanceDate)}
            </div>
            <div className="flex flex-row flex-wrap gap-x-4 gap-y-1 mt-2">
              {actions(kind, item)}
            </div>
          </li>
        ))}
      </ul>

      {/* Larger screens: the table */}
      <table className="hidden md:table w-full text-left text-sm">
        <thead className="border-b border-gray-200 text-gray-600">
          <tr>
            <th className="py-2 pr-2">Name</th>
            {showKind && <th className="py-2 pr-2">Type</th>}
            <th className="py-2 pr-2">Category</th>
            <th className="py-2 pr-2 text-right">Amount</th>
            <th className="py-2 pr-2">Currency</th>
            <th className="py-2 pr-2">Date acquired</th>
            <th className="py-2 pr-2">Last updated</th>
            <th className="py-2" />
          </tr>
        </thead>
        <tbody>
          {rows.map(({ kind, item }) => (
            <tr key={`${kind}-${item.id}`} className="border-b border-gray-100">
              <td className="py-2 pr-2">
                <button
                className="font-medium text-left text-blue-700 hover:underline"
                onClick={() => openDetail(kind, item)}
              >
                {item.name}
              </button>
                {item.notes && (
                  <div
                    className="text-xs text-gray-500 max-w-xs truncate"
                    title={item.notes}
                  >
                    {item.notes}
                  </div>
                )}
              </td>
              {showKind && (
                <td className="py-2 pr-2">
                  {kind === 'asset' ? 'Asset' : 'Liability'}
                </td>
              )}
              <td className="py-2 pr-2">{item.category.name}</td>
              <td className="py-2 pr-2 text-right">
                {formatMoney(item.value, item.currency.code)}
              </td>
              <td className="py-2 pr-2">{item.currency.code}</td>
              <td className="py-2 pr-2">{formatDate(item.acquiredAt)}</td>
              <td className="py-2 pr-2">{formatDate(item.balanceDate)}</td>
              <td className="py-2 whitespace-nowrap flex gap-3">
                {actions(kind, item)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

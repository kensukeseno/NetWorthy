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
  const { openBalance, openEdit, openDelete } = useItemActions();
  const link = 'text-blue-600 hover:underline';

  return (
    <table className="w-full text-left text-sm">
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
              <div className="font-medium">{item.name}</div>
              {item.notes && (
                <div className="text-xs text-gray-500 max-w-xs truncate" title={item.notes}>
                  {item.notes}
                </div>
              )}
            </td>
            {showKind && (
              <td className="py-2 pr-2">{kind === 'asset' ? 'Asset' : 'Liability'}</td>
            )}
            <td className="py-2 pr-2">{item.category.name}</td>
            <td className="py-2 pr-2 text-right">
              {formatMoney(item.value, item.currency.code)}
            </td>
            <td className="py-2 pr-2">{item.currency.code}</td>
            <td className="py-2 pr-2">{formatDate(item.acquiredAt)}</td>
            <td className="py-2 pr-2">{formatDate(item.balanceDate)}</td>
            <td className="py-2 whitespace-nowrap flex gap-3">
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
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

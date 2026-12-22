'use client';
import { useMemo, useState } from 'react';
import { useQuery } from 'urql';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { SlideInModal } from '@/reusable/SlideInModal';
import { useItemActions } from './ItemsContext';
import {
  Item,
  Kind,
  errorMessage,
  formatDate,
  formatMoney,
} from './shared';

const HISTORY_QUERY = `
  query ItemHistory($kind: ItemKind!, $id: String!) {
    itemHistory(kind: $kind, id: $id) {
      name currency displayCurrency ratesError
      points { date value converted }
    }
  }
`;

type Range = '1y' | '3y' | 'all';
type Mode = 'own' | 'display';

interface Point {
  time: number;
  value: number;
  recorded: boolean; // a balance someone entered, as opposed to a carried-forward value
}

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const shortDate = (time: number) =>
  new Date(time).toLocaleDateString(undefined, {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
  });

export function ItemDetailPanel({
  target,
  onClose,
}: {
  target: { kind: Kind; id: string; item: Item } | null;
  onClose: () => void;
}) {
  return (
    <SlideInModal isOpen={target !== null} onClose={onClose} title="Balance history">
      {target && <DetailBody key={target.id} kind={target.kind} id={target.id} item={target.item} />}
    </SlideInModal>
  );
}

function DetailBody({ kind, id, item }: { kind: Kind; id: string; item: Item }) {
  const { openBalance, openEdit, openDelete } = useItemActions();
  const [mode, setMode] = useState<Mode>('own');
  const [range, setRange] = useState<Range>('all');

  // Changing an item, a balance or the display currency makes this stale
  const context = useMemo(
    () => ({ additionalTypenames: ['Asset', 'Liability', 'User'] }),
    [],
  );
  const [history] = useQuery({
    query: HISTORY_QUERY,
    variables: { kind: kind.toUpperCase(), id },
    context,
  });

  const data = history.data?.itemHistory;
  const now = useMemo(() => Date.now(), []);

  const view = useMemo(() => {
    if (!data) return null;
    const showOwn = mode === 'own' || data.currency === data.displayCurrency;
    const all: Point[] = [];
    let leftOut = 0;
    for (const p of data.points as { date: string; value: string; converted: string | null }[]) {
      const raw = showOwn ? p.value : p.converted;
      if (raw === null) {
        leftOut += 1;
        continue; // no exchange rate: leave the point out, never show it as zero
      }
      all.push({ time: new Date(p.date).getTime(), value: Number(raw), recorded: true });
    }
    const currency = showOwn ? data.currency : data.displayCurrency;

    // Keep the chosen range. The value at its start is the last balance before it.
    const cutoff = range === 'all' ? -Infinity : now - (range === '1y' ? 1 : 3) * YEAR_MS;
    const visible = all.filter((p) => p.time >= cutoff);
    const before = all.filter((p) => p.time < cutoff).pop();
    if (before && Number.isFinite(cutoff)) {
      visible.unshift({ time: cutoff, value: before.value, recorded: false });
    }
    // A step line: the last balance holds until today
    const last = visible[visible.length - 1];
    const chart = last && last.time < now ? [...visible, { time: now, value: last.value, recorded: false }] : visible;

    const values = all.map((p) => p.value);
    const first = all[0];
    const latest = all[all.length - 1];
    return {
      currency,
      all,
      chart,
      leftOut,
      latest,
      change: first && latest ? latest.value - first.value : 0,
      percent: first && first.value !== 0 ? ((latest.value - first.value) / first.value) * 100 : null,
      high: values.length ? Math.max(...values) : 0,
      low: values.length ? Math.min(...values) : 0,
    };
  }, [data, mode, range, now]);

  if (history.error) {
    return <p role="alert" className="text-red-600">Could not load the history: {errorMessage(history.error)}</p>;
  }
  if (!data || !view) return <p>Loading…</p>;

  const color = kind === 'asset' ? '#16A34A' : '#EA580C';
  const money = (v: number) => formatMoney(v, view.currency);
  const sameCurrency = data.currency === data.displayCurrency;
  const pill = (active: boolean) =>
    `px-3 py-1 text-sm border border-gray-300 ${active ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700'}`;

  return (
    <div className="flex-1 overflow-y-auto flex flex-col gap-4">
      <div>
        <h3 className="text-lg font-semibold break-words">{data.name}</h3>
        <p className="text-sm text-gray-500">
          {kind === 'asset' ? 'Asset' : 'Liability, amount owed'} · {view.currency}
        </p>
      </div>

      {data.ratesError && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">{data.ratesError}</p>
      )}
      {view.leftOut > 0 && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
          {view.leftOut} balance{view.leftOut > 1 ? 's are' : ' is'} left out because there is no exchange rate for
          {view.leftOut > 1 ? ' those dates' : ' that date'}.
        </p>
      )}

      <div className="flex flex-row flex-wrap gap-3 items-center justify-between">
        {!sameCurrency ? (
          <div role="group" aria-label="Currency" className="flex flex-row rounded-md overflow-hidden">
            <button className={pill(mode === 'own')} onClick={() => setMode('own')}>
              {data.currency} (item)
            </button>
            <button className={pill(mode === 'display')} onClick={() => setMode('display')}>
              {data.displayCurrency} (display)
            </button>
          </div>
        ) : (
          <span />
        )}
        <div role="group" aria-label="Range" className="flex flex-row rounded-md overflow-hidden">
          {(['1y', '3y', 'all'] as Range[]).map((r) => (
            <button key={r} className={pill(range === r)} onClick={() => setRange(r)}>
              {r === 'all' ? 'All' : r === '1y' ? '1 year' : '3 years'}
            </button>
          ))}
        </div>
      </div>

      {view.all.length === 0 ? (
        <p className="text-gray-600">There are no balances to show in {view.currency}.</p>
      ) : view.all.length === 1 ? (
        <div className="border border-dashed border-gray-300 rounded p-4 text-gray-600">
          <p className="text-2xl font-semibold text-gray-900">{money(view.latest.value)}</p>
          <p>
            Only one balance so far, from {formatDate(new Date(view.latest.time).toISOString())}. Use Update balance to
            record more and see a trend.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm shrink-0">
            <Stat label={kind === 'asset' ? 'Current' : 'Owed now'} value={money(view.latest.value)} />
            <Stat
              label="Since first balance"
              value={`${view.change >= 0 ? '+' : '\u2212'}${money(Math.abs(view.change))}`}
              note={view.percent === null ? undefined : `${view.percent >= 0 ? '+' : '\u2212'}${Math.abs(view.percent).toFixed(1)}%`}
            />
            <Stat label="Highest" value={money(view.high)} />
            <Stat label="Lowest" value={money(view.low)} />
          </div>
          <div className="w-full h-64 shrink-0">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={view.chart} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#eeeeee" />
                <XAxis
                  dataKey="time"
                  type="number"
                  scale="time"
                  domain={['dataMin', 'dataMax']}
                  tickFormatter={shortDate}
                  tick={{ fontSize: 12, fill: '#666' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={['auto', 'auto']}
                  tick={{ fontSize: 12, fill: '#666' }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                  tickFormatter={(v) => new Intl.NumberFormat('en-US', { notation: 'compact' }).format(v)}
                />
                <Tooltip
                  formatter={(v) => money(Number(v))}
                  labelFormatter={(t) => formatDate(new Date(Number(t)).toISOString())}
                />
                <Line
                  type="stepAfter"
                  dataKey="value"
                  name={kind === 'asset' ? 'Balance' : 'Amount owed'}
                  stroke={color}
                  strokeWidth={2}
                  isAnimationActive={false}
                  dot={(props: { cx?: number; cy?: number; payload?: Point; index?: number }) =>
                    props.payload?.recorded && props.cx !== undefined && props.cy !== undefined ? (
                      <circle key={props.index} cx={props.cx} cy={props.cy} r={3} fill={color} />
                    ) : (
                      <g key={props.index} />
                    )
                  }
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}

      {data.points.length > 0 && (
        <table className="w-full text-left text-sm shrink-0">
          <thead className="border-b border-gray-200 text-gray-600">
            <tr>
              <th className="py-1">Date</th>
              <th className="py-1 text-right">{kind === 'asset' ? 'Balance' : 'Amount owed'}</th>
            </tr>
          </thead>
          <tbody>
            {[...data.points].reverse().map((p: { date: string; value: string; converted: string | null }) => {
              const raw = mode === 'own' || sameCurrency ? p.value : p.converted;
              return (
                <tr key={p.date} className="border-b border-gray-100">
                  <td className="py-1">{formatDate(p.date)}</td>
                  <td className="py-1 text-right">
                    {raw === null ? <span className="text-gray-500">no exchange rate</span> : money(Number(raw))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <div className="flex flex-row flex-wrap gap-4 pt-2 border-t border-gray-200">
        <button className="text-blue-600 hover:underline" onClick={() => openBalance(kind, item)}>
          Update balance
        </button>
        <button className="text-blue-600 hover:underline" onClick={() => openEdit(kind, item)}>
          Edit
        </button>
        <button className="text-red-600 hover:underline" onClick={() => openDelete(kind, item)}>
          Delete
        </button>
      </div>
    </div>
  );
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="border border-gray-200 rounded p-2">
      <div className="text-gray-500">{label}</div>
      <div className="font-semibold break-words">{value}</div>
      {note && <div className="text-gray-500">{note}</div>}
    </div>
  );
}

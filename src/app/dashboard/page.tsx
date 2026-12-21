'use client';
import Summary from '@/app/dashboard/Summary';
import Graph from '@/app/dashboard/Graph';
import CurrencyButton from '@/app/dashboard/CurrencyButton';
import { useMemo, useRef, useState } from 'react';
import { useQuery } from 'urql';
import { DatePick } from './DatePicker';
import ItemsTable, { Row } from '@/components/items/ItemsTable';
import { useItemActions } from '@/components/items/ItemsContext';
import { ITEM_FIELDS, Item, errorMessage } from '@/components/items/shared';

type Period = 'year' | 'month' | 'day';
type Filter = 'all' | 'asset' | 'liability';

const DAY = 1000 * 60 * 60 * 24;

const HISTORY_QUERY = `
  query History($scale: HistoryScale!, $from: DateTime!, $to: DateTime!) {
    history(scale: $scale, from: $from, to: $to) {
      currency excluded ratesError
      points { date asset liability networth }
    }
  }
`;

const ITEMS_QUERY = `
  query DashboardItems {
    assets { ${ITEM_FIELDS('asset')} }
    liabilities { ${ITEM_FIELDS('liability')} }
  }
`;

// The API works in whole days (midnight UTC), so send the picked calendar day
const toUtcDay = (d: Date) =>
  new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString();

export default function DashBoard() {
  const { openAdd } = useItemActions();

  // Use a ref so the current time never changes between renders
  const nowRef = useRef(new Date());
  const now = nowRef.current;

  const [xMax, setXMax] = useState<Date>(now);
  const [xMin, setXMin] = useState<Date>(new Date(now.getTime() - DAY * 365)); // one year by default
  const [dataset, setDataset] = useState<'all' | 'networth' | 'asset' | 'liability'>('all');
  const [period, setPeriod] = useState<Period>('month');
  const [filter, setFilter] = useState<Filter>('all');

  // One request returns the whole graph. Adding, changing or deleting an item
  // refreshes it, because those operations return Assets and Liabilities.
  const [history] = useQuery({
    query: HISTORY_QUERY,
    variables: {
      scale: period.toUpperCase(),
      from: toUtcDay(xMin),
      to: toUtcDay(xMax),
    },
    context: useMemo(() => ({ additionalTypenames: ['Asset', 'Liability', 'User'] }), []),
  });
  const [items] = useQuery({ query: ITEMS_QUERY });

  const graphData = useMemo(
    () =>
      (history.data?.history.points ?? []).map(
        (p: { date: string; asset: string; liability: string; networth: string }) => ({
          date: new Date(p.date).getTime(),
          asset: Number(p.asset),
          liability: Number(p.liability),
          networth: Number(p.networth),
        }),
      ),
    [history.data],
  );

  const assets: Item[] = items.data?.assets ?? [];
  const liabilities: Item[] = items.data?.liabilities ?? [];
  const hasItems = assets.length + liabilities.length > 0;

  // The newest balance changes first
  const rows: Row[] = useMemo(() => {
    const all: Row[] = [
      ...assets.map((item) => ({ kind: 'asset' as const, item })),
      ...liabilities.map((item) => ({ kind: 'liability' as const, item })),
    ];
    return all
      .filter((r) => filter === 'all' || r.kind === filter)
      .sort((a, b) => b.item.balanceDate.localeCompare(a.item.balanceDate))
      .slice(0, 10);
  }, [assets, liabilities, filter]);

  const excluded: string[] = history.data?.history.excluded ?? [];
  const ratesError: string | null = history.data?.history.ratesError ?? null;

  function handlePeriodChange(next: Period) {
    setPeriod(next);
    const span = { month: 365, year: 365 * 5, day: 30 }[next]; // days shown
    setXMin(new Date(xMax.getTime() - DAY * span));
  }

  return (
    <div className="flex flex-col gap-4 md:gap-5 mt-3 md:mt-5">
      <Summary />
      {(excluded.length > 0 || ratesError) && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
          {ratesError}
          {ratesError && excluded.length > 0 && ' '}
          {excluded.length > 0 &&
            `Not included in the totals and the graph, because there is no exchange rate for them: ${excluded.join(', ')}.`}
        </p>
      )}

      {items.error && (
        <p role="alert" className="text-red-600">
          Could not load your items: {errorMessage(items.error)}
        </p>
      )}

      {items.data && !hasItems ? (
        <div className="border border-dashed border-gray-300 rounded p-8 text-center text-gray-600">
          <p className="mb-3">
            Add your first asset or liability to start tracking your net worth.
          </p>
          <button
            onClick={openAdd}
            className="text-white bg-blue-600 px-4 py-2 rounded-md hover:bg-blue-700"
          >
            Add an item
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-col md:flex-row gap-2 md:justify-between">
            <div className="flex flex-row flex-wrap gap-2">
              <DatePick setXMax={setXMax} setXMin={setXMin} xMax={xMax} xMin={xMin} />
              <select
                value={period}
                onChange={(e) => handlePeriodChange(e.target.value as Period)}
                className="p-1 border-2 border-gray-200 rounded-md"
              >
                <option value="year">Yearly</option>
                <option value="month">Monthly</option>
                <option value="day">Daily</option>
              </select>
              <select
                value={dataset}
                onChange={(e) => setDataset(e.target.value as typeof dataset)}
                className="p-1 border-2 border-gray-200 rounded-md"
              >
                <option value="all">All Net Worth</option>
                <option value="networth">Total Networth</option>
                <option value="asset">Total Assets</option>
                <option value="liability">Total Liabilities</option>
              </select>
            </div>
            <CurrencyButton />
          </div>
          {history.error ? (
            <p role="alert" className="text-red-600">
              Could not load the graph: {errorMessage(history.error)}
            </p>
          ) : history.fetching && !history.data ? (
            <p>Loading graph…</p>
          ) : (
            <Graph
              xMax={xMax}
              xMin={xMin}
              dataset={dataset}
              currency={history.data?.history.currency ?? 'USD'}
              historyData={graphData}
            />
          )}

          <div className="flex flex-col gap-2">
            <div className="flex flex-row justify-between items-center">
              <h2 className="text-lg font-semibold">Recently updated</h2>
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value as Filter)}
                className="p-1 border-2 border-gray-200 rounded-md"
              >
                <option value="all">All</option>
                <option value="asset">Assets</option>
                <option value="liability">Liabilities</option>
              </select>
            </div>
            {items.fetching && !items.data ? (
              <p>Loading…</p>
            ) : rows.length === 0 ? (
              <p className="text-gray-600">Nothing to show for this filter.</p>
            ) : (
              <ItemsTable rows={rows} showKind />
            )}
          </div>
        </>
      )}
    </div>
  );
}

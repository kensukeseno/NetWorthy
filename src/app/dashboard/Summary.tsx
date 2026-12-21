'use client';
import React, { useMemo } from 'react';
import { useQuery } from 'urql';
import { useSession } from 'next-auth/react';
import { formatMoney } from '@/components/items/shared';

interface Metric {
  title: string;
  value: string;
  bgColor: string;
  textColor: string;
}

// Today's totals, already converted to the user's display currency by the server
const GET_SUMMARY = `
  query Summary {
    summary { currency points { asset liability networth } }
  }
`;

export default function Summary() {
  const { data: session, status } = useSession();
  const skip = status === 'loading' || !session?.user?.email;

  // Changing an item or the display currency makes the totals stale
  const context = useMemo(
    () => ({ additionalTypenames: ['Asset', 'Liability', 'User'] }),
    [],
  );
  const [{ data, fetching, error }] = useQuery({
    query: GET_SUMMARY,
    pause: skip,
    context,
  });

  if (status === 'loading') return <div>Loading session...</div>;
  if (!session?.user?.email) return <div>No user session found.</div>;
  if (fetching && !data) return <div>Loading data...</div>;
  if (error) return <div>Error: {error.message}</div>;

  const { currency, points } = data.summary;
  const today = points[0];

  const metrics: Metric[] = [
    {
      title: 'Your Total Networth',
      value: today.networth,
      bgColor: 'bg-blue-600',
      textColor: 'text-white',
    },
    {
      title: 'Your Total Assets',
      value: today.asset,
      bgColor: 'bg-green-600',
      textColor: 'text-white',
    },
    {
      title: 'Your Liabilities',
      value: today.liability,
      bgColor: 'bg-orange-600',
      textColor: 'text-white',
    },
  ];

  return (
    <div className="flex flex-col md:flex-row gap-3 md:gap-4 w-full max-w-6xl mx-auto">
      {metrics.map((metric, index) => (
        <div
          key={index}
          className={`${metric.bgColor} ${metric.textColor} ${index == 0 ? 'md:flex-2' : 'md:flex-1'} rounded-sm p-3 content-center`}
        >
          <div className=" flex flex-row flex-wrap items-center justify-between">
            <div>
              <h3 className="text-lg font-medium opacity-90">{metric.title}</h3>
              <p className="text-sm opacity-75">as of today</p>
            </div>
            <p className="text-2xl font-bold tracking-tight">
              {formatMoney(metric.value, currency)}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

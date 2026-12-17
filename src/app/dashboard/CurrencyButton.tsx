'use client';
import { useQuery, useMutation } from 'urql';
import Select from 'react-select';
import { useState } from 'react';
import { errorMessage } from '@/components/items/shared';

const GET_CURRENCIES = `
  query GetCurrencies {
    currencies { id code country }
    me { id displayCurrency { id code } }
  }
`;

const SET_DISPLAY_CURRENCY = `
  mutation SetDisplayCurrency($id: Int!) {
    setDisplayCurrency(currencyId: $id) { id displayCurrency { id code } }
  }
`;

interface Option {
  value: number;
  code: string;
  label: React.ReactNode;
}

// Chooses the currency that totals and the graph are shown in.
// The choice is saved on the account.
export default function CurrencyDropdown() {
  const [{ data, fetching, error }] = useQuery({ query: GET_CURRENCIES });
  const [saving, save] = useMutation(SET_DISPLAY_CURRENCY);
  const [saveError, setSaveError] = useState<string | null>(null);

  if (fetching && !data) return <div>Loading currencies...</div>;
  if (error) return <div>Error: {error.message}</div>;

  const options: Option[] = (data?.currencies ?? []).map(
    (currency: { id: number; code: string; country: string }) => ({
      value: currency.id,
      code: currency.code,
      label: (
        <div className="flex items-center gap-2 ">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`https://cdnjs.cloudflare.com/ajax/libs/flag-icon-css/3.5.0/flags/4x3/${currency.country}.svg`}
            alt={currency.code}
            className="w-4 h-4"
          />
          <span>{currency.code}</span>
        </div>
      ),
    }),
  );
  // No saved choice means US dollars
  const currentCode = data?.me?.displayCurrency?.code ?? 'USD';
  const current = options.find((o) => o.code === currentCode) ?? options[0];

  return (
    <div className="flex flex-col items-end">
      <Select
        aria-label="Display currency"
        options={options}
        value={current}
        isDisabled={saving.fetching}
        onChange={async (option) => {
          if (!option) return;
          setSaveError(null);
          const result = await save({ id: option.value });
          if (result.error) setSaveError(errorMessage(result.error));
        }}
      />
      {saveError && (
        <p role="alert" className="text-sm text-red-600">
          {saveError}
        </p>
      )}
    </div>
  );
}

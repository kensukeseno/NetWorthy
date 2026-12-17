'use client';
import { useState } from 'react';
import { useMutation, useQuery } from 'urql';
import { SlideInModal } from '@/reusable/SlideInModal';
import InputField from '@/reusable/InputField';
import SelectField from '@/reusable/SelectField';
import {
  Item,
  Kind,
  errorMessage,
  formatDate,
  formatMoney,
  isoToYmd,
  kindLabel,
  todayYmd,
  ymdToIso,
} from './shared';

const Cap = (kind: Kind) => (kind === 'asset' ? 'Asset' : 'Liability');

const OPTIONS_QUERY = `
  query ItemOptions {
    currencies { id code country }
    assetTypes { id name }
    liabilityTypes { id name }
  }
`;

// Categories and currencies for the select boxes
function useOptions(kind: Kind) {
  const [{ data, fetching, error }] = useQuery({ query: OPTIONS_QUERY });
  const categories = (kind === 'asset' ? data?.assetTypes : data?.liabilityTypes) ?? [];
  return {
    fetching,
    error,
    categories: categories.map((c: { id: number; name: string }) => ({
      value: c.id,
      label: c.name,
    })),
    currencies: (data?.currencies ?? []).map(
      (c: { id: number; code: string; country: string }) => ({
        value: c.id,
        label: `${c.code} (${c.country})`,
      }),
    ),
  };
}

const cancelButton = 'border border-neutral-300 px-3 py-1 rounded-[5px]';
const primaryButton =
  'text-white bg-indigo-500 px-3 py-1 rounded-[5px] disabled:opacity-50';

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-red-600 mb-2">
      {message}
    </p>
  );
}

// ---------- Add ----------

export function AddItemPanel({
  isOpen,
  onClose,
  onDone,
}: {
  isOpen: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  // The form is rebuilt each time the panel opens, so old input never lingers
  return (
    <SlideInModal isOpen={isOpen} onClose={onClose} title="Add New Item">
      {isOpen && <AddItemForm onClose={onClose} onDone={onDone} />}
    </SlideInModal>
  );
}

function AddItemForm({
  onClose,
  onDone,
}: {
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [kind, setKind] = useState<Kind>('asset');
  const [name, setName] = useState('');
  const [typeId, setTypeId] = useState('');
  const [value, setValue] = useState('');
  const [currencyId, setCurrencyId] = useState('');
  const [date, setDate] = useState(todayYmd());
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const options = useOptions(kind);

  const [asset, addAsset] = useMutation(
    `mutation($data: AssetCreateInput!) { addAsset(data: $data) { id } }`,
  );
  const [liability, addLiability] = useMutation(
    `mutation($data: LiabilityCreateInput!) { addLiability(data: $data) { id } }`,
  );
  const saving = asset.fetching || liability.fetching;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError('Enter a name.');
    if (!typeId) return setError('Choose a category.');
    if (value.trim() === '' || Number(value) < 0 || !Number.isFinite(Number(value)))
      return setError('Enter an amount of zero or more.');
    if (!currencyId) return setError('Choose a currency.');
    if (!date) return setError('Choose the date.');

    const data = {
      name: name.trim(),
      typeId: Number(typeId),
      value: value.trim(),
      currencyId: Number(currencyId),
      acquiredAt: ymdToIso(date),
      notes: notes.trim() || null,
    };
    const result =
      kind === 'asset' ? await addAsset({ data }) : await addLiability({ data });
    if (result.error) return setError(errorMessage(result.error));
    onDone(`Added ${data.name}.`);
    onClose();
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <p>
        Fields with an asterisk (<span className="text-red-500">*</span>) are
        required.
      </p>
      <form onSubmit={submit} className="flex flex-col gap-2 mt-2">
        <fieldset className="flex flex-row gap-4">
          <legend className="font-semibold text-gray-700 mb-1">
            Type<span className="text-red-500">*</span>
          </legend>
          {(['asset', 'liability'] as Kind[]).map((k) => (
            <label key={k} className="flex items-center gap-1">
              <input
                type="radio"
                name="kind"
                checked={kind === k}
                onChange={() => {
                  setKind(k);
                  setTypeId(''); // categories differ between assets and liabilities
                }}
              />
              {Cap(k)}
            </label>
          ))}
        </fieldset>
        <InputField
          label="Item Name"
          placeholder='e.g., "Amex Credit Card"'
          required
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <SelectField
          label="Category"
          placeholder="Select a category"
          required
          options={options.categories}
          value={typeId}
          onChange={(e) => setTypeId(e.target.value)}
        />
        <InputField
          label="Amount"
          placeholder="Enter amount"
          type="number"
          step="0.01"
          min="0"
          required
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <SelectField
          label="Currency"
          placeholder="Select a currency"
          required
          options={options.currencies}
          value={currencyId}
          onChange={(e) => setCurrencyId(e.target.value)}
        />
        <InputField
          label={kind === 'asset' ? 'Date Acquired' : 'Date Incurred'}
          type="date"
          required
          max={todayYmd()}
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <label className="font-semibold text-gray-700">Notes</label>
        <textarea
          className="border border-neutral-300 rounded-xs text-black p-2"
          maxLength={1000}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />
        {options.error && (
          <FormError message="Could not load categories and currencies. Close this panel and try again." />
        )}
        <FormError message={error} />
        <div className="flex flex-row gap-2 justify-end">
          <button type="button" className={cancelButton} onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className={primaryButton}
            disabled={saving || options.fetching}
          >
            {saving ? 'Saving…' : 'Submit'}
          </button>
        </div>
      </form>
    </div>
  );
}

// ---------- Update balance ----------

export function BalancePanel({
  target,
  onClose,
  onDone,
}: {
  target: { kind: Kind; item: Item } | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  return (
    <SlideInModal
      isOpen={target !== null}
      onClose={onClose}
      title={target ? `Update balance: ${target.item.name}` : ''}
    >
      {target && (
        <BalanceForm
          key={target.item.id}
          kind={target.kind}
          item={target.item}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </SlideInModal>
  );
}

function BalanceForm({
  kind,
  item,
  onClose,
  onDone,
}: {
  kind: Kind;
  item: Item;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [value, setValue] = useState('');
  const [date, setDate] = useState(todayYmd());
  const [error, setError] = useState<string | null>(null);
  const [{ fetching }, update] = useMutation(
    `mutation($id: String!, $value: Decimal!, $date: DateTime!) {
      update${Cap(kind)}Balance(id: $id, value: $value, date: $date) { id }
    }`,
  );

  const latestDay = isoToYmd(item.balanceDate);
  const latest = formatMoney(item.value, item.currency.code);
  const isOlder = date !== '' && date < latestDay;
  const replacesDay = date !== '' && date === latestDay;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (value.trim() === '' || Number(value) < 0 || !Number.isFinite(Number(value)))
      return setError('Enter an amount of zero or more.');
    if (!date) return setError('Choose the date.');
    const result = await update({ id: item.id, value: value.trim(), date: ymdToIso(date) });
    if (result.error) return setError(errorMessage(result.error));
    onDone(`Updated the balance of ${item.name}.`);
    onClose();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <p>
        Latest balance: <strong>{latest}</strong> on{' '}
        {formatDate(item.balanceDate)}
      </p>
      <InputField
        label="New balance"
        type="number"
        step="0.01"
        min="0"
        required
        autoFocus
        placeholder={`Amount in ${item.currency.code}`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
      />
      <InputField
        label="As of"
        type="date"
        required
        min={isoToYmd(item.acquiredAt)}
        max={todayYmd()}
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      {isOlder && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
          This is older than your latest balance ({formatDate(item.balanceDate)}:{' '}
          {latest}). Today&apos;s balance will stay {latest}.
        </p>
      )}
      {replacesDay && (
        <p className="text-sm text-blue-700 bg-blue-50 border border-blue-200 rounded p-2">
          There is already a balance for this day. It will be replaced.
        </p>
      )}
      <FormError message={error} />
      <div className="flex flex-row gap-2 justify-end">
        <button type="button" className={cancelButton} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={primaryButton} disabled={fetching}>
          {fetching ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}

// ---------- Edit details ----------

export function EditPanel({
  target,
  onClose,
  onDone,
}: {
  target: { kind: Kind; item: Item } | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  return (
    <SlideInModal
      isOpen={target !== null}
      onClose={onClose}
      title={target ? `Edit ${kindLabel(target.kind)}: ${target.item.name}` : ''}
    >
      {target && (
        <EditForm
          key={target.item.id}
          kind={target.kind}
          item={target.item}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </SlideInModal>
  );
}

function EditForm({
  kind,
  item,
  onClose,
  onDone,
}: {
  kind: Kind;
  item: Item;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [name, setName] = useState(item.name);
  const [typeId, setTypeId] = useState(String(item.category.id));
  const [currencyId, setCurrencyId] = useState(String(item.currency.id));
  const [date, setDate] = useState(isoToYmd(item.acquiredAt));
  const [notes, setNotes] = useState(item.notes ?? '');
  const [error, setError] = useState<string | null>(null);
  const options = useOptions(kind);
  const [{ fetching }, update] = useMutation(
    `mutation($id: String!, $data: ItemUpdateInput!) {
      update${Cap(kind)}(id: $id, data: $data) { id }
    }`,
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError('Enter a name.');
    if (!date) return setError('Choose the date.');
    const result = await update({
      id: item.id,
      data: {
        name: name.trim(),
        typeId: Number(typeId),
        currencyId: Number(currencyId),
        acquiredAt: ymdToIso(date),
        notes: notes.trim() || null,
      },
    });
    if (result.error) return setError(errorMessage(result.error));
    onDone(`Saved ${name.trim()}.`);
    onClose();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <p className="text-sm text-gray-600">
        This changes the details only. To change the amount, use Update balance.
      </p>
      <InputField
        label="Item Name"
        required
        maxLength={100}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <SelectField
        label="Category"
        required
        options={options.categories}
        value={typeId}
        onChange={(e) => setTypeId(e.target.value)}
      />
      <SelectField
        label="Currency"
        required
        options={options.currencies}
        value={currencyId}
        onChange={(e) => setCurrencyId(e.target.value)}
      />
      {Number(currencyId) !== item.currency.id && (
        <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
          Changing the currency does not convert the amounts. Every balance
          keeps its number and is read in the new currency.
        </p>
      )}
      <InputField
        label={kind === 'asset' ? 'Date Acquired' : 'Date Incurred'}
        type="date"
        required
        max={todayYmd()}
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
      <label className="font-semibold text-gray-700">Notes</label>
      <textarea
        className="border border-neutral-300 rounded-xs text-black p-2"
        maxLength={1000}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
      />
      <FormError message={error} />
      <div className="flex flex-row gap-2 justify-end">
        <button type="button" className={cancelButton} onClick={onClose}>
          Cancel
        </button>
        <button
          type="submit"
          className={primaryButton}
          disabled={fetching || options.fetching}
        >
          {fetching ? 'Saving…' : 'Save'}
        </button>
      </div>
    </form>
  );
}

// ---------- Delete ----------

export function DeletePanel({
  target,
  onClose,
  onDone,
}: {
  target: { kind: Kind; item: Item } | null;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  return (
    <SlideInModal
      isOpen={target !== null}
      onClose={onClose}
      title={target ? `Delete ${kindLabel(target.kind)}` : ''}
    >
      {target && (
        <DeleteForm
          key={target.item.id}
          kind={target.kind}
          item={target.item}
          onClose={onClose}
          onDone={onDone}
        />
      )}
    </SlideInModal>
  );
}

function DeleteForm({
  kind,
  item,
  onClose,
  onDone,
}: {
  kind: Kind;
  item: Item;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [{ fetching }, remove] = useMutation(
    `mutation($id: String!) { delete${Cap(kind)}(id: $id) { id } }`,
  );

  async function confirm() {
    setError(null);
    const result = await remove({ id: item.id });
    if (result.error) return setError(errorMessage(result.error));
    onDone(`Deleted ${item.name}.`);
    onClose();
  }

  return (
    <div className="flex flex-col gap-3">
      <p>
        Delete <strong>{item.name}</strong> and all of its balance history?
        This cannot be undone, and your past net worth will change.
      </p>
      <FormError message={error} />
      <div className="flex flex-row gap-2 justify-end">
        <button type="button" className={cancelButton} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="text-white bg-red-600 px-3 py-1 rounded-[5px] disabled:opacity-50"
          onClick={confirm}
          disabled={fetching}
        >
          {fetching ? 'Deleting…' : 'Delete'}
        </button>
      </div>
    </div>
  );
}

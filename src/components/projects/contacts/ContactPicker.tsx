import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { inputClass } from './ContactCard';

export interface Choice {
  value: string;
  name: string;
  email: string;
  subtitle: string;
}

export function ContactPicker({
  choices,
  busy,
  onSelect,
  onCreate,
}: {
  choices: Choice[];
  busy: boolean;
  onSelect: (value: string) => void;
  onCreate?: () => void;
}) {
  const [query, setQuery] = useState('');
  const results = choices.filter((item) =>
    [item.value, item.name, item.email, item.subtitle]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase())
  );
  return (
    <>
      <input
        type="search"
        autoFocus
        aria-label="Search people"
        placeholder="Search by name, email or number"
        className={inputClass}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <div className="divide-dark-700 my-3 max-h-72 divide-y overflow-y-auto">
        {results.map((item) => (
          <button
            type="button"
            className="hover:bg-dark-700 block w-full cursor-pointer rounded-lg p-3 text-left disabled:opacity-50"
            key={item.value}
            disabled={busy}
            onClick={() => onSelect(item.value)}
          >
            <span className="block font-medium wrap-anywhere">{item.name}</span>
            <span className="block text-sm wrap-anywhere text-gray-400">
              {[item.subtitle, item.email, item.value].filter(Boolean).join(' · ')}
            </span>
          </button>
        ))}
        {!results.length && <p className="py-4 text-gray-400">No matches</p>}
      </div>
      {onCreate ? (
        <Button disabled={busy} onClick={onCreate}>
          Add new person
        </Button>
      ) : (
        <p className="text-sm text-gray-400">
          Managers must already be in Business Central User Setup.
        </p>
      )}
    </>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { bcClient } from '@/services/bc/bcClient';
import { isTeamMember } from '@/utils/teamMember';
import { parseResourceParam } from '@/utils/teammateParam';

interface Person {
  number: string;
  name: string;
}

interface PickerProps {
  username: string;
  resourceNo?: string;
  teamView: boolean;
  onChange: (value: string) => void;
}

// Keep the report independent of the time entry screen's selected teammate.
// The report loader checks eligibility again for every requested resource.
export function ReportPersonPicker({ username, resourceNo, teamView, onChange }: PickerProps) {
  const [people, setPeople] = useState<Person[]>();
  const [failed, setFailed] = useState(false);
  const [denied, setDenied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    const client = bcClient.forCurrentCompany();
    Promise.all([client.getResources(), client.getResourceForCurrentUser(username)])
      .then(([resources, own]) => {
        if (!active) return;
        setPeople(
          resources
            .filter(
              (person) =>
                isTeamMember(person) &&
                !!person.number &&
                (teamView || person.number !== own?.number)
            )
            .map((person) => ({
              number: person.number,
              name:
                (person.displayName || person.name || person.number) +
                (person.number === own?.number ? ' (you)' : ''),
            }))
            .sort((a, b) => a.name.localeCompare(b.name))
        );
      })
      .catch((error: unknown) => {
        if (!active) return;
        if (error instanceof Error && /^BC (?:Custom )?API Error \(403\)/.test(error.message)) {
          setDenied(true);
        } else setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [username, teamView, attempt]);

  if (denied)
    return teamView ? <span role="status">You don’t have permission to list people.</span> : null;
  if (failed)
    return (
      <button
        type="button"
        className="text-dark-300 text-sm underline"
        onClick={() => {
          setFailed(false);
          setAttempt((n) => n + 1);
        }}
      >
        Retry loading people
      </button>
    );
  const current = people?.find(
    (person) => person.number.toUpperCase() === parseResourceParam(resourceNo)
  );
  const disabled = !people?.length || (teamView && people.length === 1 && !!current);
  return (
    <label className="text-dark-300 flex items-center gap-2 text-sm">
      Person
      <select
        className="bg-dark-800 border-dark-600 focus:border-brand h-10 w-52 rounded-lg border px-2 text-white disabled:opacity-60"
        disabled={disabled}
        value={current?.number ?? ''}
        onChange={(event) => onChange(event.target.value)}
      >
        {!people ? (
          <option value="">Loading people…</option>
        ) : (
          <>
            {!teamView && <option value="">My report</option>}
            {teamView && !current && (
              <option disabled value="">
                Select a person
              </option>
            )}
            {people.map((person) => (
              <option key={person.number} value={person.number}>
                {person.name} · {person.number}
              </option>
            ))}
          </>
        )}
      </select>
    </label>
  );
}

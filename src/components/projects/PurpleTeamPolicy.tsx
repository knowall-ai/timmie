'use client';

import { useEffect, useState } from 'react';
import { bcClient } from '@/services/bc/bcClient';
import { activeCompanyKey } from '@/hooks/companyScope';

const policies = {
  Off: 'Off',
  Investigate: 'Investigate',
  InvestigateAndFix: 'Investigate and fix',
};

type Policy = keyof typeof policies;

export function PurpleTeamPolicy({ projectId }: { projectId: string }) {
  const [record, setRecord] = useState<Awaited<ReturnType<typeof bcClient.getPurplePolicy>>>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const company = activeCompanyKey();
  useEffect(() => {
    let live = true;
    bcClient.getPurplePolicy(projectId).then(
      (data) => {
        if (live && company === activeCompanyKey()) setRecord(data);
      },
      () => {
        if (live) setFailed(true);
      }
    );
    return () => {
      live = false;
    };
  }, [projectId, company]);

  async function save(value: Policy) {
    if (
      !record?.canEditPurpleTeamPolicy ||
      !record['@odata.etag'] ||
      saving ||
      company !== activeCompanyKey()
    )
      return;
    setSaving(true);
    try {
      const updated = await bcClient.savePurplePolicy(projectId, value, record['@odata.etag']);
      if (updated.purpleTeamPolicy !== value) throw new Error('Policy not confirmed');
      setRecord(updated);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  if (failed)
    return (
      <p role="alert" className="mt-3 text-sm text-amber-400">
        Purple Team setting unavailable. Refresh the project to check it.
      </p>
    );
  const value = record?.purpleTeamPolicy;
  if (!value || !Object.prototype.hasOwnProperty.call(policies, value)) return null;
  return (
    <label className="mt-3 flex flex-wrap items-center gap-2 text-sm text-gray-400 print:hidden">
      Purple Team
      {record.canEditPurpleTeamPolicy && record['@odata.etag'] ? (
        <select
          className="rounded-md border border-gray-600 bg-gray-800 px-3 py-1.5 text-white disabled:opacity-60"
          value={value}
          disabled={saving}
          onChange={(event) => void save(event.target.value as Policy)}
        >
          {Object.entries(policies).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      ) : (
        <span className="text-white">{policies[value]}</span>
      )}
      {saving && <span role="status">Saving…</span>}
    </label>
  );
}

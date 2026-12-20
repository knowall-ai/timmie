'use client';

import { useEffect, useState, useId } from 'react';
import { bcClient } from '@/services/bc/bcClient';
import { AdvisoryChart } from './AdvisoryChart';
import { activeCompanyKey } from '@/hooks/companyScope';

const policies = {
  Off: 'Off',
  Investigate: 'Investigate',
  InvestigateAndFix: 'Investigate and fix',
};

type Policy = keyof typeof policies;

const descriptions: Record<Policy, string> = {
  Off: 'Monitoring only. No agent audits, investigations, retests or fixes.',
  Investigate:
    'Allows weekly audits, investigations and retests within budget. Fixes require approval.',
  InvestigateAndFix:
    'Allows weekly audits, investigations, retests and eligible fixes within budget. Pull requests still require review.',
};

export function PurpleTeamPolicy({ projectId }: { projectId: string }) {
  const descriptionId = useId();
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
  if (!record?.purpleTeamEnabled) return null;
  const value = record?.purpleTeamPolicy;
  if (!value || !Object.prototype.hasOwnProperty.call(policies, value)) return null;
  return (
    <>
      <label className="border-dark-700 mt-4 flex flex-wrap items-center gap-3 border-t pt-4 text-sm font-medium text-white print:hidden">
        Purple Team
        {record.canEditPurpleTeamPolicy && record['@odata.etag'] ? (
          <select
            aria-describedby={descriptionId}
            className="border-dark-600 bg-dark-700 rounded-md border px-3 py-1.5 text-white disabled:opacity-60"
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
      <p id={descriptionId} className="text-dark-300 mt-2 text-sm print:hidden" aria-live="polite">
        {descriptions[value]}
      </p>
      <AdvisoryChart projectId={projectId} portal={record.purpleTeamUrl ?? ''} />
    </>
  );
}

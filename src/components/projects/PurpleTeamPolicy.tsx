'use client';

import { useEffect, useState, useId } from 'react';
import { bcClient } from '@/services/bc/bcClient';
import { Card } from '@/components/ui/Card';
import { ShieldCheckIcon } from '@heroicons/react/24/outline';
import { AdvisoryChart } from './AdvisoryChart';
import { activeCompanyKey } from '@/hooks/companyScope';

const policies = {
  Off: 'Off',
  Investigate: 'Investigate',
  InvestigateAndFix: 'Investigate and fix',
};

const levels = {
  Inherit: 'Portal default',
  Critical: 'Critical only',
  High: 'High and above',
  Medium: 'Medium and above',
  Low: 'Low and above',
};
type Level = keyof typeof levels;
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

  async function save(value: Policy, level?: Level) {
    if (
      !record?.canEditPurpleTeamPolicy ||
      !record['@odata.etag'] ||
      saving ||
      company !== activeCompanyKey()
    )
      return;
    setSaving(true);
    try {
      const updated =
        level === undefined
          ? await bcClient.savePurplePolicy(projectId, value, record['@odata.etag'])
          : await bcClient.savePurplePolicy(projectId, value, record['@odata.etag'], level);
      if (level !== undefined && updated.purpleTeamFixSeverity !== level)
        throw new Error('Severity not confirmed');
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
  const level = record.purpleTeamFixSeverity;
  const value = record?.purpleTeamPolicy;
  if (!value || !Object.prototype.hasOwnProperty.call(policies, value)) return null;
  return (
    <Card variant="bordered" className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <ShieldCheckIcon aria-hidden="true" className="h-6 w-6 text-purple-400" />
          Purple Team
        </h2>
        <label className="flex flex-wrap items-center gap-3 text-sm font-medium text-white print:hidden">
          <span className="sr-only">Purple Team</span>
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
      </div>
      <p id={descriptionId} className="text-dark-300 mt-2 text-sm print:hidden" aria-live="polite">
        {descriptions[value]}
      </p>
      {value === 'InvestigateAndFix' &&
        level &&
        Object.prototype.hasOwnProperty.call(levels, level) && (
          <label className="mt-3 flex flex-wrap items-center gap-3 text-sm font-medium text-white print:hidden">
            Minimum severity for automatic fixes
            {record.canEditPurpleTeamPolicy && record['@odata.etag'] ? (
              <select
                className="border-dark-600 bg-dark-700 rounded-md border px-3 py-1.5 text-white disabled:opacity-60"
                value={level}
                disabled={saving}
                onChange={(event) => void save(value, event.target.value as Level)}
              >
                {Object.entries(levels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            ) : (
              <span>{levels[level]}</span>
            )}
          </label>
        )}
      <AdvisoryChart projectId={projectId} portal={record.purpleTeamUrl ?? ''} />
    </Card>
  );
}

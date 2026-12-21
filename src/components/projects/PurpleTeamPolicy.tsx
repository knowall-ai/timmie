'use client';

import { useEffect, useState, useId } from 'react';
import { bcClient } from '@/services/bc/bcClient';
import { Card } from '@/components/ui/Card';
import { ShieldCheckIcon, InformationCircleIcon } from '@heroicons/react/24/outline';
import { AdvisoryChart } from './AdvisoryChart';
import { activeCompanyKey } from '@/hooks/companyScope';

const policies = {
  Off: 'Monitoring only',
  Investigate: 'Automatic investigation',
  InvestigateAndFix: 'Automatic investigation and fixes',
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
    'Weekly audits, investigations and retests run automatically within budget. Fixes require manual approval.',
  InvestigateAndFix:
    'Weekly audits, investigations, retests and eligible fixes run automatically within budget. Pull requests still require review.',
};

export function PurpleTeamPolicy({ projectId }: { projectId: string }) {
  const [expanded, setExpanded] = useState(true);
  const [help, setHelp] = useState(false);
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
      <Card variant="bordered" className="p-5">
        <h2 className="font-semibold">Purple Team</h2>
        <p role="alert" className="mt-3 text-sm text-amber-400">
          Purple Team setting unavailable. Refresh the project to check it.
        </p>
      </Card>
    );
  if (!record?.purpleTeamEnabled) return null;
  const level = record.purpleTeamFixSeverity;
  const value = record?.purpleTeamPolicy;
  if (!value || !Object.prototype.hasOwnProperty.call(policies, value)) return null;
  const steps = Object.keys(policies) as Policy[];
  const editable = !!(record.canEditPurpleTeamPolicy && record['@odata.etag']);
  return (
    <Card variant="bordered" className="p-4 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-white">
          <ShieldCheckIcon aria-hidden className="h-6 w-6 text-purple-400" />
          Purple Team
        </h2>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="rounded-md border border-slate-600 px-3 py-1.5 text-sm text-white hover:bg-slate-700 print:hidden"
        >
          {expanded ? 'Settings' : policies[value] + ' · Settings'}
        </button>
      </div>
      {expanded && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-5 rounded-xl bg-purple-400/[.07] p-4 ring-1 ring-purple-300/15 print:hidden">
          <div className="@container min-w-0 flex-1 basis-96">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium text-white">
              Project activity
              <button
                type="button"
                aria-label="Explain this setting"
                aria-expanded={help}
                aria-controls={descriptionId}
                onClick={() => setHelp(!help)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setHelp(false);
                }}
                className="peer text-purple-300"
              >
                <InformationCircleIcon className="h-5 w-5" />
              </button>
              <p
                id={descriptionId}
                className={
                  (help ? 'block ' : 'hidden peer-hover:block ') +
                  'order-last basis-full rounded-lg bg-slate-950 p-3 text-xs leading-5 text-white shadow-xl'
                }
              >
                {descriptions[value]}
              </p>
              {saving && <span role="status">Saving…</span>}
            </div>
            {editable ? (
              <div
                role="group"
                aria-label="Project activity"
                aria-describedby={descriptionId}
                className="mt-2 grid max-w-3xl grid-cols-1 gap-1 rounded-xl border border-slate-600 bg-slate-900/80 p-1 @min-[24rem]:grid-cols-[1fr_1.35fr_1.8fr]"
              >
                {steps.map((policy) => (
                  <button
                    key={policy}
                    type="button"
                    aria-pressed={value === policy}
                    aria-disabled={saving}
                    className="min-h-10 rounded-lg border border-transparent px-1 py-1.5 text-xs font-medium text-balance text-slate-300 hover:bg-slate-700 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-purple-200 aria-disabled:cursor-wait aria-pressed:border-purple-400 aria-pressed:bg-purple-400/25 aria-pressed:font-semibold aria-pressed:text-white sm:text-sm"
                    onClick={() => {
                      if (value !== policy && !saving) void save(policy);
                    }}
                  >
                    {policies[policy]}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-sm text-white">{policies[value]}</p>
            )}
          </div>
          {value === 'InvestigateAndFix' && level && Object.hasOwn(levels, level) && (
            <label className="grid gap-2 text-sm text-slate-300">
              Minimum severity for automatic fixes
              {editable ? (
                <select
                  className="rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
                  value={level}
                  disabled={saving}
                  onChange={(e) => void save(value, e.target.value as Level)}
                >
                  {Object.entries(levels).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              ) : (
                <span>{levels[level]}</span>
              )}
            </label>
          )}
        </div>
      )}
      <AdvisoryChart projectId={projectId} portal={record.purpleTeamUrl ?? ''} />
    </Card>
  );
}

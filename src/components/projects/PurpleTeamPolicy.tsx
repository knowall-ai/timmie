'use client';

import { useEffect, useState, useId } from 'react';
import { bcClient } from '@/services/bc/bcClient';
import { Card } from '@/components/ui/Card';
import { ShieldCheckIcon, InformationCircleIcon } from '@heroicons/react/24/outline';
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
  const [expanded, setExpanded] = useState(true);
  const [preview, setPreview] = useState<number | null>(null);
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
  const position = preview ?? steps.indexOf(value);
  const editable = !!(record.canEditPurpleTeamPolicy && record['@odata.etag']);
  const commit = (i: number) => {
    setPreview(null);
    if (steps[i] && steps[i] !== value) void save(steps[i]);
  };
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
          className="rounded-md border border-slate-600 px-3 py-1.5 text-sm text-white hover:bg-slate-700"
        >
          {expanded ? 'Settings' : policies[value] + ' · Settings'}
        </button>
      </div>
      {expanded && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-5 rounded-xl bg-purple-400/[.07] p-4 ring-1 ring-purple-300/15">
          <div className="min-w-0 flex-1 basis-72">
            <div className="relative flex items-center gap-2 text-sm font-medium text-white">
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
                  'absolute top-7 left-0 z-20 w-72 max-w-full rounded-lg bg-slate-950 p-3 text-xs leading-5 text-white shadow-xl'
                }
              >
                {descriptions[value]}
              </p>
              {saving && <span role="status">Saving…</span>}
            </div>
            {editable && (
              <div className="mt-3 max-w-sm">
                <input
                  aria-label="Project activity slider"
                  aria-valuetext={policies[steps[position]]}
                  aria-describedby={descriptionId}
                  type="range"
                  min={0}
                  max={2}
                  step={1}
                  value={position}
                  disabled={saving}
                  className="h-1.5 w-full cursor-grab appearance-none rounded-full bg-slate-600 accent-purple-400 active:cursor-grabbing [&::-moz-range-thumb]:h-6 [&::-moz-range-thumb]:w-3 [&::-moz-range-thumb]:rounded [&::-moz-range-thumb]:bg-purple-300 [&::-webkit-slider-thumb]:h-6 [&::-webkit-slider-thumb]:w-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded [&::-webkit-slider-thumb]:bg-purple-300 [&::-webkit-slider-thumb]:shadow-md"
                  onChange={(e) => setPreview(+e.target.value)}
                  onPointerUp={(e) => commit(+e.currentTarget.value)}
                  onPointerCancel={() => setPreview(null)}
                  onKeyUp={(e) => {
                    if (preview !== null) commit(+e.currentTarget.value);
                  }}
                  onBlur={() => setPreview(null)}
                />
                <div className="mt-2 grid grid-cols-3 text-xs">
                  {steps.map((p, i) => (
                    <button
                      type="button"
                      key={p}
                      onClick={() => commit(i)}
                      disabled={saving}
                      aria-pressed={position === i}
                      className={
                        'first:text-left last:text-right ' +
                        (position === i ? 'font-semibold text-purple-200' : 'text-slate-300')
                      }
                    >
                      {policies[p]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="flex max-w-full flex-wrap gap-4">
            {editable ? (
              <label className="grid gap-1 text-xs text-slate-300">
                <span aria-hidden>Activity</span>
                <select
                  aria-label="Purple Team"
                  aria-describedby={descriptionId}
                  className="rounded-md border border-slate-600 bg-slate-800 px-3 py-2 text-sm text-white"
                  value={value}
                  disabled={saving}
                  onChange={(e) => void save(e.target.value as Policy)}
                >
                  {steps.map((p) => (
                    <option key={p} value={p}>
                      {policies[p]}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span>{policies[value]}</span>
            )}
            {value === 'InvestigateAndFix' && level && Object.hasOwn(levels, level) && (
              <label className="grid gap-1 text-xs text-slate-300">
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
        </div>
      )}
      <AdvisoryChart projectId={projectId} portal={record.purpleTeamUrl ?? ''} />
    </Card>
  );
}

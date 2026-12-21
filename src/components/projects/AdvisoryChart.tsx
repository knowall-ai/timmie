'use client';

import { ContractSecurity, useChartControls, validReport, type Report } from './ContractSecurity';
import { useEffect, useState } from 'react';
import {
  ExclamationTriangleIcon,
  ExclamationCircleIcon,
  InformationCircleIcon,
  QuestionMarkCircleIcon,
} from '@heroicons/react/24/outline';
import { trustedPortal } from '@/services/purple';
import { bcClient } from '@/services/bc/bcClient';

const levels = {
  critical: [ExclamationTriangleIcon, 'text-red-400', 'Critical', 'bg-red-400'],
  high: [ExclamationCircleIcon, 'text-orange-400', 'High', 'bg-orange-400'],
  medium: [ExclamationTriangleIcon, 'text-amber-300', 'Medium', 'bg-amber-300'],
  low: [InformationCircleIcon, 'text-sky-400', 'Low', 'bg-sky-400'],
  none: [QuestionMarkCircleIcon, 'text-gray-400', 'Unscored', 'bg-gray-400'],
} as const;
const severities = Object.keys(levels) as (keyof typeof levels)[];

interface Month {
  month: string;
  advisories: null | { id: string; severity: keyof typeof levels }[];
}
const label = (month: string) =>
  new Date(month + '-01').toLocaleDateString('en-GB', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  });

export function AdvisoryChart({ projectId, portal }: { projectId: string; portal: string }) {
  return (
    <PortalReport
      key={JSON.stringify([portal, projectId, bcClient.companyId, bcClient.environment])}
      portal={portal}
      projectId={projectId}
    />
  );
}
function PortalReport({ projectId, portal }: { projectId: string; portal: string }) {
  const [basis, setBasis] = useState<Report['basis']>('published');
  const controls = useChartControls();
  const [report, setReport] = useState<Report>();
  const [months, setMonths] = useState<Month[] | null>();
  const [hasLoaded, setHasLoaded] = useState(false);
  const [denied, setDenied] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const url = new URL('/api/timmie/advisories', trustedPortal(portal) ?? '');
      if (url.protocol !== 'https:') throw new Error('HTTPS required');
      url.search = new URLSearchParams({
        project: projectId,
        company: bcClient.companyId,
        environment: bcClient.environment,
      }).toString();
      url.searchParams.set('basis', basis);
      const get = () =>
        fetch(url, {
          credentials: 'include',
          cache: 'no-store',
          signal: controller.signal,
          redirect: 'error',
          referrerPolicy: 'no-referrer',
        });
      let response = await get();
      if (response.status === 400 && !controller.signal.aborted) {
        url.searchParams.delete('basis');
        response = await get();
      }
      if (response.status === 403 && !controller.signal.aborted) {
        setReport(undefined);
        setDenied(true);
        return;
      }
      if (!response.ok) throw new Error('Report unavailable');
      const data = await response.json();
      if (validReport(data) && data.basis === basis) {
        if (!controller.signal.aborted) {
          setReport(data);
          setHasLoaded(true);
        }
        return;
      }
      const legacy: Month[] = data;
      if (
        !Array.isArray(data) ||
        data.length !== 6 ||
        !legacy.every(
          (d) =>
            /^\d{4}-(0[1-9]|1[0-2])$/.test(d.month) &&
            (d.advisories === null ||
              (Array.isArray(d.advisories) &&
                d.advisories.every(
                  (a) => /^CVE-\d{4}-\d{4,}$/.test(a.id) && Object.hasOwn(levels, a.severity)
                )))
        )
      )
        throw new Error('Invalid report');
      if (!controller.signal.aborted) {
        setReport(undefined);
        setMonths(data);
      }
    }
    load().catch(() => {
      if (!controller.signal.aborted) {
        setReport(undefined);
        setMonths(null);
      }
    });
    return () => controller.abort();
  }, [projectId, portal, basis]);
  if (report)
    return (
      <ContractSecurity
        report={report}
        portal={trustedPortal(portal)!}
        controls={controls}
        basis={basis}
        onBasis={setBasis}
      />
    );
  const recover = (denied ? hasLoaded : months === null) && (
    <button
      type="button"
      className="ml-2 underline"
      onClick={() => {
        setDenied(false);
        setMonths(undefined);
        setBasis(basis === 'published' ? 'matched' : 'published');
      }}
    >
      {basis === 'published' ? 'Show first project match' : 'Show advisory publication'}
    </button>
  );
  if (denied)
    return (
      <p role="status" className="mt-3 text-sm text-amber-300">
        CVE history unavailable. Ask your administrator to check Purple Team reporting access for
        this project.{recover}
      </p>
    );
  if (!months)
    return (
      <p role="status" className="mt-3 text-sm text-gray-400">
        {months === undefined
          ? 'Loading CVE history…'
          : 'CVE history unavailable. Check your Purple Team sign-in and project reporting access.'}
        {recover}
      </p>
    );
  const step = Math.max(
    1,
    Math.ceil(Math.max(...months.map((g) => g.advisories?.length ?? 0)) / 4)
  );
  return (
    <section className="mt-6" aria-label="New CVEs by month">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-semibold text-white">New CVEs by month</h3>
        <p className="text-dark-400 text-xs">
          First matched across linked repositories · Last 6 months
        </p>
      </div>
      <div className="flex h-48">
        <div className="flex w-10 flex-col justify-between pr-2 text-right text-xs text-gray-500">
          {[4, 3, 2, 1, 0].map((n) => (
            <span key={n}>{n * step}</span>
          ))}
        </div>
        <div className="relative flex flex-1">
          <div className="absolute inset-0 flex flex-col justify-between">
            {[4, 3, 2, 1, 0].map((n) => (
              <div key={n} className="border-dark-600 border-t" />
            ))}
          </div>
          {months.map(({ month, advisories }, i) => {
            const count = advisories?.length ?? 0;
            const segments = severities
              .map((severity) => ({
                severity,
                count: advisories?.filter((a) => a.severity === severity).length ?? 0,
              }))
              .filter((segment) => segment.count > 0);
            const breakdown = segments.map((s) => s.count + ' ' + levels[s.severity][2]).join(', ');
            return (
              <div
                key={month}
                className="group relative flex min-w-0 flex-1 items-end justify-center"
                onMouseEnter={() => setActive(i)}
                onMouseLeave={() => setActive(null)}
              >
                <button
                  className="flex h-full w-full items-end justify-center focus-visible:outline-lime-400"
                  type="button"
                  aria-label={
                    label(month) +
                    ', ' +
                    (advisories
                      ? count + ' new CVEs' + (breakdown ? ', ' + breakdown : '')
                      : 'no history')
                  }
                  aria-expanded={active === i}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                  onClick={() => setActive(i)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setActive(null);
                  }}
                >
                  {count ? (
                    <span
                      aria-hidden="true"
                      className="flex w-3/5 max-w-10 flex-col overflow-hidden rounded-t group-hover:brightness-110"
                      style={{ height: (count / (step * 4)) * 100 + '%' }}
                    >
                      {segments.map((segment) => (
                        <span
                          key={segment.severity}
                          className={levels[segment.severity][3]}
                          style={{ flex: segment.count }}
                        />
                      ))}
                    </span>
                  ) : (
                    <span className="mb-1 text-xs text-gray-400">{advisories ? '0' : '—'}</span>
                  )}
                </button>
                {active === i && (
                  <div
                    role="tooltip"
                    className={
                      'absolute bottom-2 z-10 max-h-48 w-56 max-w-[60vw] overflow-auto rounded-lg border border-slate-600 bg-slate-950 p-3 text-xs text-white shadow-lg ' +
                      (i < 3 ? 'left-0' : 'right-0')
                    }
                  >
                    <strong>
                      {label(month)} · {advisories ? count + ' CVEs' : 'No history'}
                    </strong>
                    {advisories?.map((a) => {
                      const [Icon, color, title] = levels[a.severity];
                      return (
                        <div className="mt-2 flex items-center gap-2" key={a.id}>
                          <Icon className={'h-4 w-4 shrink-0 ' + color} aria-hidden="true" />
                          <span className="break-all">{a.id}</span>
                          <span className={'ml-auto ' + color}>{title}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-2 ml-10 flex text-center text-xs text-gray-400">
        {months.map((g) => (
          <span key={g.month} className="min-w-0 flex-1 max-sm:whitespace-pre-line">
            {label(g.month).replace(' ', '\n')}
          </span>
        ))}
      </div>
      <ul
        aria-label="Severity"
        className="mt-4 flex flex-wrap justify-center gap-x-5 gap-y-2 text-xs text-gray-300"
      >
        {severities.map((severity) => {
          const [, , title, fill] = levels[severity];
          return (
            <li key={severity} className="flex items-center gap-1.5">
              <span aria-hidden="true" className={'size-2.5 rounded-sm ' + fill} />
              {title}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

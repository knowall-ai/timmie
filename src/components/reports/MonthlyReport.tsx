'use client';

import { useEffect, useState } from 'react';
import { teamConfig } from '@/config';
import Image from 'next/image';
import { format } from 'date-fns';
import {
  CheckCircleIcon,
  ClockIcon,
  ChevronDownIcon,
  UserCircleIcon,
} from '@heroicons/react/24/outline';
import { useCompanyBillableDefault, useResourcePhotos } from '@/hooks';
import { loadMonthlyReport, type Hours, type MonthlyReportData } from '@/services/bc/monthlyReport';
import {
  cn,
  formatTime,
  getBillableTargetBand,
  BILLABLE_TARGET_BAND_LABELS,
  hasBillableTargetFields,
  resolveBillableTargetIfKnown,
  TIMESHEET_STATUS_COLORS,
} from '@/utils';

function Dial({
  hours,
  target,
  large = false,
}: {
  hours: Hours;
  target?: number;
  large?: boolean;
}) {
  const percent = hours.worked ? (hours.billable / hours.worked) * 100 : 0;
  const band =
    target === undefined ? null : getBillableTargetBand(percent, target, hours.worked > 0);
  const colour = band
    ? { on: 'text-green-400', near: 'text-amber-400', off: 'text-red-400', none: 'text-dark-400' }[
        band
      ]
    : 'text-sky-400';
  const label = hours.worked ? `${Math.round(percent)}% billable` : 'No hours worked';
  const { onTarget, nearTarget } = teamConfig.billableTarget.bands;
  const arc = 'M10 80 A70 70 0 0 1 150 80';
  return (
    <div
      className={cn('shrink-0 text-center', large ? 'w-44 print:w-48' : 'w-28 print:w-36', colour)}
      role="img"
      aria-label={band ? label + ', ' + BILLABLE_TARGET_BAND_LABELS[band] : label}
    >
      <svg viewBox="0 0 160 91" aria-hidden="true" className="w-full">
        <g fill="none" strokeWidth="14">
          {target === undefined || !hours.worked ? (
            <path d={arc} className="stroke-dark-600" />
          ) : (
            <>
              <path d={arc} className="stroke-green-400" />
              <path
                d={arc}
                className="stroke-amber-400"
                pathLength="100"
                strokeDasharray={Math.max(0, target - onTarget) + ' 100'}
              />
              <path
                d={arc}
                className="stroke-red-400"
                pathLength="100"
                strokeDasharray={Math.max(0, target - nearTarget) + ' 100'}
              />
            </>
          )}
        </g>
        {target !== undefined && (
          <path
            d="M0 80 H21"
            stroke="white"
            strokeWidth="3"
            transform={`rotate(${target * 1.8} 80 80)`}
          />
        )}
        {hours.worked > 0 && (
          <g transform={`rotate(${percent * 1.8} 80 80)`}>
            <path d="M15 80 L80 75 V85 Z" fill="white" />
            <circle cx="80" cy="80" r="7" fill="white" />
            <circle cx="80" cy="80" r="4" fill="currentColor" />
          </g>
        )}
      </svg>
      <p className={cn('leading-tight font-bold', large ? 'text-2xl' : 'text-lg')}>
        {hours.worked ? Math.round(percent) + '%' : '—'}{' '}
        <span className="text-dark-300 text-xs font-normal">billable</span>
      </p>
    </div>
  );
}

function leaveHours(h: Hours) {
  return h.holiday + h.sick + h.other;
}

function Week({
  week,
  capacity,
  target,
}: {
  week: MonthlyReportData['weeks'][number];
  capacity: number;
  target?: number;
}) {
  const { days, status, worked, billable } = week;
  const leave = leaveHours(week);
  const expected = Math.max(0, capacity - leave);
  const balance = Math.round((worked - expected) * 60);
  const Icon = status === 'Approved' ? CheckCircleIcon : ClockIcon;
  const [expanded, setExpanded] = useState(false);
  return (
    <li className="bg-dark-900 border-dark-700 break-inside-avoid rounded-xl border">
      <div className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-4 sm:grid-cols-[12rem_1fr_auto] sm:px-6 print:grid-cols-[14rem_1fr_auto] print:py-6">
        <div>
          <h3 className="text-lg font-semibold print:text-xl">
            {format(days[0].date, 'd MMM')} – {format(days[days.length - 1].date, 'd MMM')}
          </h3>
          <p className="text-dark-300 text-sm print:text-base">Timesheet {week.number}</p>
          <span
            className={cn(
              'mt-2 inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold print:text-sm',
              TIMESHEET_STATUS_COLORS[status]
            )}
          >
            <Icon className="size-4" />
            {status}
          </span>
        </div>
        <div className="text-dark-300 space-y-1 text-sm max-sm:col-span-2 max-sm:row-start-2 print:text-lg">
          <p>
            <strong className="text-white">{formatTime(worked)} worked</strong> ·{' '}
            {formatTime(billable)} billable · {formatTime(worked - billable)} non-billable
            {leave > 0 && ' · ' + formatTime(leave) + ' leave'}
          </p>
          {capacity > 0 && (
            <p>
              {formatTime(expected)} expected ·{' '}
              {balance === 0
                ? 'Balanced'
                : formatTime(Math.abs(balance) / 60) + (balance > 0 ? ' over' : ' under')}
            </p>
          )}
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`Daily breakdown for ${week.number}`}
            className="text-brand mt-2 flex items-center gap-1 text-xs font-medium print:hidden"
            onClick={() => setExpanded(!expanded)}
          >
            <ChevronDownIcon className={cn('size-4', expanded && 'rotate-180')} />
            {expanded ? 'Hide days' : 'Show days'}
          </button>
        </div>
        <Dial hours={week} target={target} />
      </div>
      {expanded && (
        <div className="px-4 pb-4 sm:px-6 print:hidden">
          <div className="grid grid-cols-7 gap-1">
            {days.map((day) => (
              <div
                key={day.key}
                className={cn(
                  'rounded-md py-1.5 text-center text-xs max-sm:text-[10px]',
                  day.inMonth ? 'bg-dark-800' : 'bg-dark-950 text-dark-400'
                )}
                title={day.inMonth ? format(day.date, 'd MMMM') : 'Outside report month'}
              >
                <div className={day.inMonth ? 'text-dark-400' : ''}>
                  {format(day.date, 'EEE d')}
                </div>
                <div className="mt-1 font-medium">
                  {day.worked ? formatTime(day.worked) : !leaveHours(day) ? '–' : null}
                </div>
                {leaveHours(day) > 0 && (
                  <div className={day.inMonth ? 'text-sky-300' : ''}>
                    {formatTime(leaveHours(day))} leave
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </li>
  );
}

export function MonthlyReport({
  username,
  month,
  photo: ownPhoto,
  resourceNo,
}: {
  resourceNo?: string;
  username: string;
  month: Date;
  photo: string | null;
}) {
  const [data, setData] = useState<MonthlyReportData | null>();
  const [brokenPhoto, setBrokenPhoto] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    loadMonthlyReport(username, month, resourceNo)
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [username, month, resourceNo, attempt]);
  const teamView = resourceNo !== undefined;
  const photos = useResourcePhotos(teamView && data ? [data.resource] : [], username);
  const known = !!data && hasBillableTargetFields([data.resource]);
  const companyTarget = useCompanyBillableDefault(known);
  if (failed)
    return (
      <p role="alert">
        Couldn’t load this report from Business Central.{' '}
        <button
          className="underline"
          onClick={() => {
            setFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          Retry
        </button>
      </p>
    );
  if (data === undefined) return <p role="status">Loading monthly report…</p>;
  if (!data)
    return (
      <p role="alert">
        {teamView
          ? 'This team member is unavailable in the selected company.'
          : 'No Business Central resource is linked to your account.'}
      </p>
    );
  const { resource, weeks, capacity } = data;
  const photo = teamView ? photos[resource.id] : ownPhoto;
  const target = known ? resolveBillableTargetIfKnown(resource, companyTarget)?.percent : undefined;
  const name = resource.displayName || resource.name || resource.number;

  const days = (hours: number) => Number((hours / capacity.hoursPerDay).toFixed(2));
  return (
    <article className="space-y-5 text-white print:space-y-6">
      <section className="bg-dark-900 border-dark-700 break-inside-avoid overflow-hidden rounded-2xl border">
        <div className="flex flex-wrap items-center justify-between gap-4 p-5 sm:px-7">
          <div className="flex min-w-0 items-center gap-4 sm:flex-1">
            <div className="bg-dark-800 ring-brand/60 ring-offset-dark-900 grid size-16 shrink-0 place-items-center overflow-hidden rounded-full ring-2 ring-offset-4 sm:size-24">
              {photo && photo !== brokenPhoto ? (
                <Image
                  unoptimized
                  src={photo}
                  alt={`${name}’s profile photo`}
                  width={96}
                  height={96}
                  loading="eager"
                  onError={() => setBrokenPhoto(photo)}
                  className="size-full object-cover"
                />
              ) : (
                <UserCircleIcon aria-hidden="true" className="text-brand size-full" />
              )}
            </div>
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <p className="text-brand text-xs font-semibold tracking-widest uppercase">
                Monthly report for
              </p>
              <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{name}</h1>
              <p className="text-lg font-medium">{format(month, 'MMMM yyyy')}</p>
              <p className="text-dark-300 mt-2 text-sm">
                {formatTime(data.billable)} billable of {formatTime(data.worked)} worked
              </p>
            </div>
          </div>
          <div className="flex flex-col items-center max-sm:mx-auto">
            <Dial large hours={data} target={target} />
            <p className="mt-1 text-sm">
              {target === undefined ? 'Target unavailable' : `Target ${target}%`}
            </p>
          </div>
        </div>
        <dl className="bg-dark-800 grid grid-cols-2 gap-4 p-5 sm:grid-cols-4 sm:px-7">
          {(
            [
              ['Billable days', data.billable],
              ['Sick days', data.sick],
              ['Holiday days', data.holiday],
              ['Other leave days', data.other],
            ] as const
          ).map(([label, h]) => (
            <div key={label}>
              <dt className="text-dark-300 text-sm">{label}</dt>
              <dd className="text-2xl font-semibold">
                {days(h)}{' '}
                <span className="text-dark-400 text-sm font-normal">/ {formatTime(h)}</span>
              </dd>
            </div>
          ))}
        </dl>
      </section>
      {data.incomplete && (
        <p role="alert" className="text-amber-400">
          Some project or task details are unavailable. Leave and billable figures may be
          inaccurate.
        </p>
      )}
      <div>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">Weekly timesheets</h2>
          <p className="text-dark-300 text-sm">
            {weeks.filter((w) => w.status === 'Approved').length} of {weeks.length} approved
          </p>
        </div>
        <p className="text-dark-400 mt-1 text-sm">
          Weekly figures include the full week. Monthly totals cover only this month. Leave reduces
          expected hours and is excluded from billability.
        </p>
      </div>
      {weeks.length ? (
        <ul className="space-y-3 print:space-y-4">
          {weeks.map((week) => (
            <Week key={week.number} week={week} capacity={capacity.hours} target={target} />
          ))}
        </ul>
      ) : (
        <p>No timesheets for this month.</p>
      )}
      <p className="text-dark-400 text-xs">
        Days are based on {formatTime(capacity.hoursPerDay)} per day
        {data.defaultDay ? ' (default)' : ''}.{' '}
        {capacity.hours > 0 &&
          'Weekly capacity is ' + formatTime(capacity.hours) + ' before leave.'}{' '}
        {target !== undefined && 'The white mark shows your billable target.'}
      </p>
    </article>
  );
}

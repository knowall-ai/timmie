'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { format } from 'date-fns';
import { CheckCircleIcon, ClockIcon } from '@heroicons/react/24/outline';
import { useCompanyBillableDefault } from '@/hooks';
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
  return (
    <div
      className={cn('shrink-0 text-center', large ? 'w-40' : 'w-24', colour)}
      role="img"
      aria-label={band ? label + ', ' + BILLABLE_TARGET_BAND_LABELS[band] : label}
    >
      <svg viewBox="0 0 120 68" aria-hidden="true">
        <path
          d="M10 58 A50 50 0 0 1 110 58"
          fill="none"
          strokeWidth="9"
          className="stroke-dark-700"
          strokeLinecap="round"
        />
        {percent > 0 && (
          <path
            d="M10 58 A50 50 0 0 1 110 58"
            fill="none"
            strokeWidth="9"
            stroke="currentColor"
            pathLength="100"
            strokeDasharray={percent + ' 100'}
            strokeLinecap="round"
          />
        )}
        {target !== undefined && (
          <path
            d="M2 58 H19"
            stroke="white"
            strokeWidth="2"
            transform={`rotate(${target * 1.8} 60 58)`}
          />
        )}
        <text x="60" y="56" textAnchor="middle" fill="currentColor" fontSize="23" fontWeight="bold">
          {hours.worked ? Math.round(percent) + '%' : '—'}
        </text>
      </svg>
      <p className="text-dark-300 text-xs">Billable</p>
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
  return (
    <li className="bg-dark-900 grid break-inside-avoid items-center gap-3 px-4 py-4 sm:grid-cols-[10rem_1fr_auto] sm:px-5">
      <div className="flex items-center justify-between sm:block">
        <div>
          <h3 className="font-semibold">
            {format(days[0].date, 'd MMM')} – {format(days[days.length - 1].date, 'd MMM')}
          </h3>
          <p className="text-dark-400 text-xs">{week.number}</p>
        </div>
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold sm:mt-2',
            TIMESHEET_STATUS_COLORS[status]
          )}
        >
          <Icon className="size-4" />
          {status}
        </span>
      </div>
      <div className="min-w-0 space-y-2">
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
              <div className={day.inMonth ? 'text-dark-400' : ''}>{format(day.date, 'EEE d')}</div>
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
        <p className="text-dark-300 text-xs leading-5">
          <strong className="text-white">{formatTime(worked)} worked</strong> ·{' '}
          {formatTime(billable)} billable · {formatTime(worked - billable)} non-billable
          {leave > 0 && ' · ' + formatTime(leave) + ' leave'}
        </p>
        {capacity > 0 && (
          <p className="text-dark-400 text-xs">
            {formatTime(expected)} expected ·{' '}
            {balance === 0
              ? 'Balanced'
              : formatTime(Math.abs(balance) / 60) + (balance > 0 ? ' over' : ' under')}
          </p>
        )}
      </div>
      <div className="max-sm:justify-self-center">
        <Dial hours={week} target={target} />
      </div>
    </li>
  );
}

export function MonthlyReport({
  username,
  month,
  photo,
}: {
  username: string;
  month: Date;
  photo: string | null;
}) {
  const [data, setData] = useState<MonthlyReportData | null>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    loadMonthlyReport(username, month)
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [username, month, attempt]);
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
  if (!data) return <p>No Business Central resource is linked to your account.</p>;
  const { resource, weeks, capacity } = data;
  const target = known ? resolveBillableTargetIfKnown(resource, companyTarget)?.percent : undefined;
  const name = resource.displayName || resource.name;
  const days = (hours: number) => Number((hours / capacity.hoursPerDay).toFixed(2));
  return (
    <article className="space-y-5 text-white">
      <section className="bg-dark-900 border-dark-700 overflow-hidden rounded-2xl border">
        <div className="flex flex-wrap items-center justify-between gap-4 p-5 sm:px-7">
          <div className="flex items-center gap-4">
            {photo ? (
              <Image
                unoptimized
                src={photo}
                alt=""
                width={64}
                height={64}
                className="rounded-full"
              />
            ) : (
              <span className="bg-brand/10 text-brand grid size-16 shrink-0 place-items-center rounded-full text-xl font-bold">
                {name
                  .split(' ')
                  .map((n) => n[0])
                  .slice(0, 2)
                  .join('')}
              </span>
            )}
            <div>
              <p className="text-dark-300 text-sm">{name} · Monthly report</p>
              <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{format(month, 'MMMM yyyy')}</h1>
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
          Weeks include grey days. Monthly totals exclude them. Leave reduces expected hours and is
          excluded from billability.
        </p>
      </div>
      {weeks.length ? (
        <ul className="divide-dark-700 border-dark-700 divide-y overflow-hidden rounded-xl border">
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

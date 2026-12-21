'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowTopRightOnSquareIcon } from '@heroicons/react/24/outline';

const tones: Record<string, string> = {
  critical: '#ff354f',
  high: '#ff7900',
  medium: '#ffcc00',
  low: '#009cff',
  none: '#64748b',
};
const palette = [
  '#c4b5fd',
  '#38bdf8',
  '#34d399',
  '#fbbf24',
  '#fb7185',
  '#a78bfa',
  '#2dd4bf',
  '#f97316',
  '#e879f9',
  '#94a3b8',
];
const models = { expected: '#d8b4fe', linear: '#6ee7b7', exponential: '#fdba74' };
type Model = keyof typeof models;
const names = Object.keys(models) as Model[];
type Entry = {
  id: string;
  severity: string;
  cases: { repo: string; status: string; ref: string; link?: string }[];
};
export type Report = {
  version: 2;
  basis: 'published' | 'matched';
  start: string | null;
  end: string | null;
  months: { month: string; complete: boolean; future: boolean; entries: Entry[] }[];
  priority: Entry[];
  missingDates: number;
  outsideRange?: number;
  summary: { text: string; at: string };
  forecast: null | { offset: number; pooled: boolean; points: Record<Model, number | null>[] };
};
export function validReport(data: unknown): data is Report {
  const r = data as Report;
  const item = (x: Entry) =>
    /^CVE-\d{4}-\d{4,}$/.test(x.id) &&
    Object.hasOwn(tones, x.severity) &&
    Array.isArray(x.cases) &&
    x.cases.length > 0 &&
    x.cases.every(
      (c) =>
        typeof c.repo === 'string' &&
        typeof c.status === 'string' &&
        (c.link === undefined ||
          (typeof c.link === 'string' && /^[A-Za-z0-9_-]{22}$/.test(c.link))) &&
        /^CASE-[0-9A-F]{6,10}$/.test(c.ref)
    );
  return (
    r?.version === 2 &&
    ['matched', 'published'].includes(r.basis) &&
    [r.start, r.end].every((d) => d === null || /^\d{4}-\d{2}-\d{2}$/.test(d)) &&
    Array.isArray(r.months) &&
    r.months.length > 0 &&
    r.months.length <= 240 &&
    r.months.every(
      (m) =>
        /^\d{4}-(0[1-9]|1[012])$/.test(m.month) &&
        typeof m.complete === 'boolean' &&
        typeof m.future === 'boolean' &&
        Array.isArray(m.entries) &&
        m.entries.every(item)
    ) &&
    Array.isArray(r.priority) &&
    r.priority.every(item) &&
    typeof r.summary.text === 'string' &&
    Number.isFinite(Date.parse(r.summary.at)) &&
    Number.isInteger(r.missingDates) &&
    r.missingDates >= 0 &&
    (r.outsideRange === undefined || (Number.isInteger(r.outsideRange) && r.outsideRange >= 0)) &&
    (r.forecast === null ||
      (Number.isInteger(r.forecast.offset) &&
        r.forecast.offset >= 0 &&
        Array.isArray(r.forecast.points) &&
        r.forecast.offset + r.forecast.points.length === r.months.length &&
        r.forecast.points.every((p) =>
          names.every((n) => p[n] === null || (Number.isFinite(p[n]) && p[n]! >= 0))
        )))
  );
}
const label = (s: string) =>
  s === 'none' ? 'Unscored' : s.charAt(0).toUpperCase() + s.slice(1).replace(/([A-Z])/g, ' $1');
const date = (s: string) =>
  new Date(s).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
const groups = ['Severity', 'Repository', 'Status'] as const;
type Group = (typeof groups)[number];
function groupFor(entry: Entry, group: Group) {
  if (group === 'Severity') return entry.severity;
  const values = new Set(entry.cases.map((c) => (group === 'Repository' ? c.repo : c.status)));
  return values.size === 1
    ? [...values][0]
    : group === 'Repository'
      ? 'Multiple repositories'
      : 'Mixed statuses';
}
const monthName = (month: string, format: 'long' | 'short' | 'narrow') =>
  new Date(month + '-01').toLocaleDateString('en-GB', {
    month: format,
    timeZone: 'UTC',
    ...(format === 'long' ? { year: 'numeric' } : {}),
  });

export function useChartControls() {
  const [group, setGroup] = useState<Group>('Severity');
  const [hidden, setHidden] = useState<Model[]>(['linear', 'exponential']);
  return { group, setGroup, hidden, setHidden };
}

export function ContractSecurity({
  controls,
  basis,
  report: r,
  portal,
  onBasis,
}: {
  controls: ReturnType<typeof useChartControls>;
  basis: Report['basis'];
  report: Report;
  portal: string;
  onBasis: (value: Report['basis']) => void;
}) {
  const { group, setGroup, hidden, setHidden } = controls;
  const [preview, setPreview] = useState<number | null>(null);
  const [pinned, setPinned] = useState<number | null>(null);
  function close() {
    setPreview(null);
    setPinned(null);
  }
  const selected = pinned ?? preview;
  const hover = selected !== null && r.months[selected] ? selected : null;
  const portalLink = (path: string, text: string) => (
    <a
      href={portal + path}
      className="underline decoration-slate-500 underline-offset-2 hover:text-lime-300"
      target="_blank"
      rel="noopener noreferrer"
    >
      {text}
    </a>
  );
  const advisoryLink = (a: Entry) => portalLink('/advisories/' + encodeURIComponent(a.id), a.id);
  const caseLinks = (a: Entry) =>
    [...new Map(a.cases.map((c) => [c.ref, c])).values()].map((c) => (
      <div key={c.ref} className="mt-1 flex flex-wrap justify-between gap-1 text-slate-300">
        <span>{c.link ? portalLink('/r/' + c.link, c.ref) : c.ref}</span>
        <span>{label(c.status)}</span>
      </div>
    ));
  const severity = (a: Entry) => (
    <span className="text-slate-200">
      <span aria-hidden="true" style={{ color: tones[a.severity] }}>
        ◆
      </span>{' '}
      {label(a.severity)}
    </span>
  );
  const { months, forecast } = r;
  const series =
    group === 'Severity'
      ? Object.keys(tones)
      : [...new Set(months.flatMap((m) => m.entries.map((a) => groupFor(a, group))))].sort();
  const title = (key: string) => (group === 'Repository' ? key : label(key));
  const color = (key: string, i: number) =>
    group === 'Severity' ? tones[key] : palette[i % palette.length];
  const point = (i: number) => forecast?.points[i - forecast.offset];
  const top = Math.max(
    4,
    ...months.map((m, i) =>
      Math.max(
        m.entries.length,
        ...names.map((n) => (hidden.includes(n) && n !== 'expected' ? 0 : (point(i)?.[n] ?? 0)))
      )
    )
  );
  const max = Math.ceil(top / 4) * 4;
  const n = months.length;
  // Measure the plot itself: the priorities panel and page gutters also take space.
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!plot.current || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(plot.current);
    return () => observer.disconnect();
  }, []);
  const column = width / n;
  const compact = column < 39;
  const stride = width ? Math.max(1, Math.ceil(14 / column)) : 1;
  const yearTick = (month: string) =>
    month.endsWith('-01') && Number(month.slice(0, 4)) % Math.ceil(stride / 12) === 0;
  const yearsOnly = stride > 1 && months.some((m) => yearTick(m.month));
  const floating = width >= 480 && pinned === null;
  const bar = (i: number) =>
    months[i].future
      ? point(i)?.expected
      : months[i].entries.length || (months[i].complete ? 0 : null);
  const desc = (i: number) =>
    bar(i) == null
      ? months[i].future
        ? 'No projection'
        : 'Coverage unverified'
      : (months[i].future ? 'Expected ' : '') +
        bar(i) +
        ' CVEs' +
        (!months[i].complete && !months[i].future ? ' recorded · partial coverage' : '');
  return (
    <section className="mt-6 text-slate-200">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold text-white">New CVEs by month</h3>
          <p className="mt-1 text-xs text-slate-400">
            {r.start && r.end
              ? date(r.start) + ' – ' + date(r.end)
              : 'Last 12 months · Contract dates unavailable'}
          </p>
        </div>
        <div
          role="group"
          aria-label="Stack columns"
          className="flex flex-wrap gap-1 rounded-lg bg-slate-950/40 p-1 text-xs print:hidden"
        >
          {groups.map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={group === k}
              onClick={() => setGroup(k)}
              className={
                'rounded-md px-2.5 py-2 ' +
                (group === k ? 'bg-slate-600 text-white' : 'text-slate-300 hover:bg-slate-700')
              }
            >
              By {k.toLowerCase()}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="min-w-0">
          <label className="text-xs text-slate-400 print:hidden">
            Group dates by{' '}
            <select
              className="rounded bg-slate-800 p-1 text-slate-200"
              value={basis}
              onChange={(e) => {
                close();
                onBasis(e.target.value as Report['basis']);
              }}
            >
              <option value="matched">First project match</option>
              <option value="published">Advisory publication</option>
            </select>
          </label>
          {basis !== r.basis && (
            <p role="status" className="text-xs">
              Updating dates… Previous chart shown.
            </p>
          )}
          {r.basis === 'published' && !!r.outsideRange && (
            <p className="text-xs text-slate-400">
              {r.outsideRange} published outside the displayed period.
            </p>
          )}
          {r.missingDates > 0 && (
            <p className="text-xs text-amber-300">
              {r.missingDates} omitted without a confirmed publication date.
            </p>
          )}
          <div className="relative pt-6 pb-2">
            <div ref={plot} className="relative mr-1 mb-10 ml-7 h-52">
              {[0, 1, 2, 3, 4].map((v) => (
                <div
                  key={v}
                  className="absolute w-full border-t border-slate-600/60"
                  style={{ bottom: v * 25 + '%' }}
                >
                  <span className="absolute -left-7 -translate-y-1/2 text-xs text-slate-400">
                    {(v * max) / 4}
                  </span>
                </div>
              ))}
              <div className="absolute inset-0 flex">
                {months.map((m, i) => {
                  const value = bar(i);
                  return (
                    <button
                      type="button"
                      key={m.month}
                      aria-label={monthName(m.month, 'long') + ' · ' + desc(i)}
                      className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-end hover:bg-white/5 focus-visible:outline-purple-300"
                      onPointerEnter={(event) => {
                        if (event.pointerType === 'mouse') setPreview(i);
                      }}
                      onPointerLeave={(event) => {
                        if (event.pointerType === 'mouse') setPreview(null);
                      }}
                      onFocus={() => setPreview(i)}
                      onBlur={() => setPreview(null)}
                      aria-expanded={pinned === i}
                      onClick={() => {
                        setPreview(null);
                        setPinned((p) => (p === i ? null : i));
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') close();
                      }}
                    >
                      {(!compact || !value) && column >= String(value ?? '—').length * 7 + 2 && (
                        <span className="mb-1 text-xs font-medium">{value ?? '—'}</span>
                      )}
                      <span
                        className={
                          'flex w-3/5 max-w-11 shrink-0 flex-col overflow-hidden rounded-t ' +
                          (m.future && value && column < 5
                            ? 'bg-purple-400/50'
                            : m.future && value
                              ? 'border border-dashed border-purple-300/80 bg-purple-400/15'
                              : '')
                        }
                        style={{ height: ((value ?? 0) * 100) / max + '%' }}
                      >
                        {series.map((key, j) => {
                          const count = m.entries.filter((x) => groupFor(x, group) === key).length;
                          return count ? (
                            <span
                              key={key}
                              style={{ backgroundColor: color(key, j), flexGrow: count }}
                            />
                          ) : null;
                        })}
                      </span>
                      {(yearsOnly ? yearTick(m.month) : i % stride === 0) && (
                        <span
                          aria-hidden="true"
                          className="absolute top-full mt-2 text-xs text-slate-400"
                        >
                          {monthName(m.month, compact ? 'narrow' : 'short')}
                          {(!compact ||
                            (m.month.endsWith('-01') &&
                              months[0].month.slice(0, 4) !== months[n - 1].month.slice(0, 4))) && (
                            <>
                              <br />
                              {compact ? '’' + m.month.slice(2, 4) : m.month.slice(0, 4)}
                            </>
                          )}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              {forecast && (
                <svg
                  aria-hidden="true"
                  viewBox={'0 0 ' + n * 100 + ' 100'}
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  {names.map((key, k) =>
                    hidden.includes(key) ? null : (
                      <path
                        key={key}
                        stroke={models[key]}
                        fill="none"
                        strokeWidth="2"
                        strokeDasharray={['', '6 4', '2 4'][k]}
                        vectorEffect="non-scaling-stroke"
                        d={forecast.points
                          .map((p, i) =>
                            p[key] == null
                              ? ''
                              : (i === 0 || forecast.points[i - 1][key] === null ? 'M' : 'L') +
                                (i + forecast.offset + 0.5) * 100 +
                                ' ' +
                                (100 - (100 * p[key]!) / max)
                          )
                          .join(' ')}
                      />
                    )
                  )}
                </svg>
              )}
            </div>
            {hover !== null && (
              <div
                key={months[hover].month}
                role={pinned === null ? 'tooltip' : 'region'}
                aria-label="Month details"
                className={
                  'rounded-xl bg-slate-950 p-3 text-xs break-words print:hidden ' +
                  (floating ? 'pointer-events-none absolute top-6 z-10 w-56 shadow-xl' : 'mt-2')
                }
                style={floating ? (hover < n / 2 ? { right: 0 } : { left: 28 }) : undefined}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') close();
                }}
              >
                {pinned !== null && (
                  <button type="button" className="float-right ml-2 underline" onClick={close}>
                    Close
                  </button>
                )}
                <strong>
                  {monthName(months[hover].month, 'long')} · {desc(hover)}
                </strong>
                {months[hover].future &&
                  names.slice(1).map(
                    (key) =>
                      !hidden.includes(key) &&
                      point(hover)?.[key] != null && (
                        <div key={key} style={{ color: models[key] }}>
                          {label(key)} · {point(hover)?.[key]}
                        </div>
                      )
                  )}
                <div
                  className="max-h-52 overflow-y-auto overscroll-contain"
                  tabIndex={pinned !== null ? 0 : undefined}
                >
                  {months[hover].entries.map((a) => (
                    <div key={a.id} className="mt-1">
                      {severity(a)} {pinned === null ? a.id : advisoryLink(a)}{' '}
                      {group !== 'Severity' && title(groupFor(a, group))}
                      {pinned !== null && caseLinks(a)}
                    </div>
                  ))}
                </div>
              </div>
            )}{' '}
          </div>{' '}
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs">
            {series.map((k, i) => (
              <span key={k} className="break-all">
                <span style={{ color: color(k, i) }}>■</span> {title(k)}
              </span>
            ))}
          </div>
          {forecast ? (
            <>
              <div className="mt-3 flex flex-wrap justify-center gap-3 text-xs">
                {names.map((k, i) => (
                  <button
                    type="button"
                    key={k}
                    aria-pressed={!hidden.includes(k)}
                    className="aria-pressed:font-bold"
                    style={{ color: hidden.includes(k) ? '#94a3b8' : models[k] }}
                    onClick={() =>
                      setHidden(hidden.includes(k) ? hidden.filter((x) => x !== k) : [...hidden, k])
                    }
                  >
                    {['━', '╌', '┈'][i]} {label(k)}
                  </button>
                ))}
              </div>
              <details className="mt-2 text-xs text-slate-400">
                <summary className="cursor-pointer">How the forecast works</summary>Ghost columns
                show expected CVEs.{' '}
                {forecast.pooled
                  ? 'Expected blends 25% project and 75% portfolio log growth.'
                  : 'Expected uses the project exponential trend alone.'}{' '}
                Compare with a straight line or exponential count model. Unstable projections are
                omitted.
              </details>
            </>
          ) : (
            <p className="mt-3 text-xs text-slate-400">
              {r.missingDates
                ? 'Waiting for confirmed publication dates.'
                : 'Forecast needs three complete months through last month and a future contract month.'}
            </p>
          )}
          <p className="mt-1 text-xs text-slate-400">
            {r.basis === 'published'
              ? 'Publication dates for currently linked CVEs. Historical scan coverage may vary.'
              : 'First recorded match across linked repositories.'}{' '}
            Each CVE counts once. A dash means unavailable.
          </p>
        </div>
        <aside className="min-w-0 lg:border-l lg:border-slate-600 lg:pl-5">
          <h3 className="font-semibold text-white">Top CVEs</h3>
          {!r.priority.length && <p className="mt-3 text-sm">No open cases recorded.</p>}
          {r.priority.map((a) => (
            <div key={a.id} className="border-b border-slate-600/60 py-2.5 text-xs">
              <div className="flex flex-wrap justify-between gap-1">
                <b>{advisoryLink(a)}</b>
                {severity(a)}
              </div>
              {caseLinks(a)}
            </div>
          ))}
          <a
            className="mt-3 inline-flex items-center gap-1 text-sm text-lime-300"
            target="_blank"
            rel="noopener noreferrer"
            href={portal + '/advisories'}
          >
            More in Purple Team <ArrowTopRightOnSquareIcon className="h-4 w-4" />
          </a>
        </aside>
      </div>
      <div className="mt-5 flex items-start gap-3 rounded-xl bg-slate-950/25 p-4 text-sm">
        <span
          aria-hidden
          className="h-11 w-11 shrink-0 rounded-full bg-cover bg-center"
          style={{ backgroundImage: 'url(/poppie.jpg)' }}
        />
        <div>
          <strong className="text-purple-200">Poppie’s project summary</strong>
          <p className="mt-1">{r.summary.text}</p>
          <small className="text-slate-400">
            Automated from case records · {date(r.summary.at)}
          </small>
        </div>
      </div>
    </section>
  );
}

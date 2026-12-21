'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { RESOURCE_PARAM } from '@/utils/teammateParam';
import { addMonths, format, startOfMonth } from 'date-fns';
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { Layout } from '@/components/layout';
import { MonthlyReport } from '@/components/reports/MonthlyReport';
import { ReportPersonPicker } from './ReportPersonPicker';
import { PrintButton } from '@/components/reports/PrintButton';
import { useCompanyPath, useCompanyStore } from '@/hooks';
import { useAuth, useProfilePhoto } from '@/services/auth';

const validMonth = /^[1-9]\d{3}-(0[1-9]|1[012])$/;
const firstMonth = '1000-01';
const lastMonth = '9999-12';

export function MonthlyReportPage({ teamView = false }: { teamView?: boolean }) {
  const toHref = useCompanyPath();
  const { account, isAuthenticated } = useAuth();
  const search = useSearchParams();
  const company = useCompanyStore((state) => state.companyVersion);
  const scope = JSON.stringify([company, account?.username]);
  const [choice, setChoice] = useState<{ scope: string; number: string }>();
  const resourceNo = teamView
    ? (search.get(RESOURCE_PARAM) ?? undefined)
    : choice?.scope === scope
      ? choice.number
      : undefined;

  const { photoUrl } = useProfilePhoto(isAuthenticated && resourceNo === undefined);
  // Personal reports retain local month selection. Only Team links carry selectors.
  const [personalMonth, setPersonalMonth] = useState(() =>
    format(startOfMonth(new Date()), 'yyyy-MM')
  );
  const selected = teamView ? search.get('month') : personalMonth;
  const month = useMemo(
    () => (selected && validMonth.test(selected) ? new Date(selected + '-01T00:00:00') : null),
    [selected]
  );
  const validParams = teamView
    ? Array.from(search.keys()).length === 2 && !!resourceNo?.trim()
    : !search.has(RESOURCE_PARAM) && !search.has('month');
  if (!month || !validParams) {
    return (
      <Layout>
        <p role="alert">
          Invalid monthly report link.{' '}
          <Link className="underline" href={toHref(teamView ? '/team' : '/reports')}>
            Return to {teamView ? 'Team' : 'Reports'}
          </Link>
        </p>
      </Layout>
    );
  }
  function selectPerson(number: string) {
    if (!teamView) {
      setChoice(number ? { scope, number } : undefined);
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set(RESOURCE_PARAM, number);
    window.history.replaceState(null, '', url);
  }
  function setMonth(value: string) {
    if (!validMonth.test(value)) return;
    if (!teamView) {
      setPersonalMonth(value);
      return;
    }
    const url = new URL(window.location.href);
    url.searchParams.set('month', value);
    window.history.replaceState(null, '', url);
  }
  return (
    <Layout>
      <div className="mx-auto max-w-5xl space-y-5 print:max-w-none">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link
            href={toHref(teamView ? '/team' : '/reports')}
            className="text-dark-300 text-sm hover:text-white"
          >
            ← {teamView ? 'Team' : 'Reports'}
          </Link>
          {account && (
            <ReportPersonPicker
              key={scope}
              username={account.username}
              resourceNo={resourceNo}
              teamView={teamView}
              onChange={selectPerson}
            />
          )}
          <div className="flex items-center gap-2">
            <button
              aria-label="Previous month"
              disabled={selected === firstMonth}
              onClick={() => setMonth(format(addMonths(month, -1), 'yyyy-MM'))}
              className="hover:text-brand p-2 disabled:opacity-40"
            >
              <ChevronLeftIcon className="size-5" />
            </button>
            <input
              aria-label="Report month"
              type="month"
              className="bg-dark-800 w-44 rounded-lg p-2 text-sm [color-scheme:dark]"
              min={firstMonth}
              max={lastMonth}
              value={selected ?? ''}
              onChange={(event) => setMonth(event.target.value)}
            />
            <button
              aria-label="Next month"
              disabled={selected === lastMonth}
              onClick={() => setMonth(format(addMonths(month, 1), 'yyyy-MM'))}
              className="hover:text-brand p-2 disabled:opacity-40"
            >
              <ChevronRightIcon className="size-5" />
            </button>
          </div>
          <PrintButton label="Print / Save as PDF" />
        </div>
        {account && (
          <MonthlyReport
            key={JSON.stringify([company, account.username, resourceNo, month.getTime()])}
            resourceNo={resourceNo}
            username={account.username}
            photo={photoUrl}
            month={month}
          />
        )}
      </div>
    </Layout>
  );
}

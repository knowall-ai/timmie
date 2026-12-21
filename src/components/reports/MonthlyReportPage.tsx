'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { RESOURCE_PARAM } from '@/utils/teammateParam';
import { addMonths, format, startOfMonth } from 'date-fns';
import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { Layout } from '@/components/layout';
import { MonthlyReport } from '@/components/reports/MonthlyReport';
import { PrintButton } from '@/components/reports/PrintButton';
import { useCompanyPath, useCompanyStore } from '@/hooks';
import { useAuth, useProfilePhoto } from '@/services/auth';

export function MonthlyReportPage({ teamView = false }: { teamView?: boolean }) {
  const toHref = useCompanyPath();
  const { account, isAuthenticated } = useAuth();
  const search = useSearchParams();
  const resourceNo = search.get(RESOURCE_PARAM) ?? undefined;

  const { photoUrl } = useProfilePhoto(isAuthenticated && !teamView);
  const company = useCompanyStore((state) => state.companyVersion);
  const selected = search.get('month');
  const month = useMemo(
    () =>
      selected === null
        ? startOfMonth(new Date())
        : /^[1-9]\d{3}-(0[1-9]|1[012])$/.test(selected)
          ? new Date(selected + '-01T00:00:00')
          : null,
    [selected]
  );
  if (
    !month ||
    search.getAll('month').length > 1 ||
    search.getAll(RESOURCE_PARAM).length !== (teamView ? 1 : 0) ||
    (teamView && selected === null)
  ) {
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
  function setMonth(date: Date) {
    const url = new URL(window.location.href);
    url.searchParams.set('month', format(date, 'yyyy-MM'));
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
          <div className="flex items-center gap-2">
            <button
              aria-label="Previous month"
              onClick={() => setMonth(addMonths(month, -1))}
              className="hover:text-brand p-2"
            >
              <ChevronLeftIcon className="size-5" />
            </button>
            <input
              aria-label="Report month"
              type="month"
              className="bg-dark-800 w-44 rounded-lg p-2 text-sm [color-scheme:dark]"
              value={format(month, 'yyyy-MM')}
              onChange={(e) => {
                const value = e.target.value;
                if (/^[1-9]\d{3}-(0[1-9]|1[012])$/.test(value))
                  setMonth(new Date(value + '-01T00:00:00'));
              }}
            />
            <button
              aria-label="Next month"
              onClick={() => setMonth(addMonths(month, 1))}
              className="hover:text-brand p-2"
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

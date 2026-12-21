'use client';

import Link from 'next/link';
import { useCompanyPath } from '@/hooks';
import { Layout } from '@/components/layout';
import { ReportsPanel } from '@/components/reports';

// Sign-in and company sync are handled by the [environment]/[companyId] layout
export default function ReportsPage() {
  const toHref = useCompanyPath();
  return (
    <Layout>
      <div className="space-y-6">
        {/* The printed report has its own heading, with the period and filters */}
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <div>
            <h1 className="text-2xl font-bold text-white">Reports</h1>
            <p className="text-dark-400 mt-1">View time tracking reports and analytics</p>
          </div>
          <Link
            href={toHref('/reports/monthly')}
            className="bg-brand text-brand-foreground hover:bg-brand-hover rounded-lg px-4 py-2 text-sm font-semibold"
          >
            My monthly report
          </Link>
        </div>
        <ReportsPanel />
      </div>
    </Layout>
  );
}

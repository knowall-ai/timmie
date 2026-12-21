import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MonthlyReportPage } from '@/components/reports/MonthlyReportPage';

vi.mock('@/components/layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/hooks', () => ({
  useCompanyPath: () => (path: string) => path,
  useCompanyStore: () => 1,
}));
vi.mock('@/services/auth', () => ({
  useAuth: () => ({ account: { username: 'demo@example.invalid' } }),
  useProfilePhoto: () => ({ photoUrl: null }),
}));
vi.mock('@/components/reports/MonthlyReport', () => ({
  MonthlyReport: ({ resourceNo }: { resourceNo?: string }) => <p>{resourceNo ?? 'self'}</p>,
}));

describe('monthly report links', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));
  it.each([
    '?resource=A&month=2026-13',
    '?resource=A',
    '?month=2026-12',
    '?resource=A&resource=B&month=2026-12',
    '?resource=A&month=2026-11&month=2026-12',
  ])('rejects an ambiguous or incomplete team link %s', (query) => {
    window.history.replaceState(null, '', query);
    render(<MonthlyReportPage teamView />);
    expect(screen.getByRole('alert')).toHaveTextContent('Invalid monthly report link');
    expect(screen.queryByText('self')).toBeNull();
  });
  it('opens a selected teammate and month', () => {
    window.history.replaceState(null, '', '?resource=A&month=2026-11');
    render(<MonthlyReportPage teamView />);
    expect(screen.getByText('A')).toBeVisible();
    expect(screen.getByLabelText('Report month')).toHaveValue('2026-11');
  });
  it('opens a personal report without parameters', () => {
    render(<MonthlyReportPage />);
    expect(screen.getByText('self')).toBeVisible();
  });
});

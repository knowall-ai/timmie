import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MonthlyReportPage } from '@/components/reports/MonthlyReportPage';

let companyVersion = 1;
const getOwn = vi.fn(async () => ({ number: 'ME' }));
const getResources = vi.fn(async () =>
  ['ME', 'A', 'B&C', 'PRIVATE', 'BLOCKED'].map((number) => ({
    number,
    name: 'Demo ' + number,
    type: 'Person',
    useTimeSheet: true,
    timeSheetOwnerUserId: 'OWNER',
    privacyBlocked: number === 'PRIVATE',
    blocked: number === 'BLOCKED',
  }))
);
vi.mock('@/services/bc/bcClient', () => ({
  bcClient: {
    forCurrentCompany: () => ({
      getResources,
      getResourceForCurrentUser: getOwn,
    }),
  },
}));

vi.mock('@/components/layout', () => ({
  Layout: ({ children }: { children: React.ReactNode }) => children,
}));
vi.mock('@/hooks', () => ({
  useCompanyPath: () => (path: string) => path,
  useCompanyStore: () => companyVersion,
}));
vi.mock('@/services/auth', () => ({
  useAuth: () => ({ account: { username: 'demo@example.invalid' } }),
  useProfilePhoto: () => ({ photoUrl: null }),
}));
vi.mock('@/components/reports/MonthlyReport', () => ({
  MonthlyReport: ({ resourceNo }: { resourceNo?: string }) => <p>{resourceNo ?? 'self'}</p>,
}));

describe('monthly report links', () => {
  afterEach(() => {
    companyVersion = 1;
    window.history.replaceState(null, '', '/');
  });
  it('switches personal reports for the same month and clears the choice on company change', async () => {
    const view = render(<MonthlyReportPage />);
    const picker = screen.getByRole('combobox', { name: 'Person' });
    await screen.findByRole('option', { name: /Demo A/ });
    expect(screen.getAllByRole('option')).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Report month'), { target: { value: '2026-02' } });
    fireEvent.change(picker, { target: { value: 'A' } });
    expect(screen.getByText('A')).toBeVisible();
    expect(screen.getByLabelText('Report month')).toHaveValue('2026-02');
    expect(window.location.search).toBe('');
    fireEvent.change(picker, { target: { value: '' } });
    expect(screen.getByText('self')).toBeVisible();
    fireEvent.change(picker, { target: { value: 'A' } });
    companyVersion++;
    view.rerender(<MonthlyReportPage />);
    expect(screen.getByText('self')).toBeVisible();
    await screen.findByRole('option', { name: 'My report' });
  });
  it('preserves the Team month and encodes the selected resource', async () => {
    window.history.replaceState(null, '', '?resource=A&month=2026-12');
    render(<MonthlyReportPage teamView />);
    await screen.findByRole('option', { name: /Demo B&C/ });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'B&C' } });
    expect(window.location.search).toBe('?resource=B%26C&month=2026-12');
  });
  it('keeps my report usable when listing people fails temporarily and supports retry', async () => {
    getResources.mockRejectedValueOnce(new Error('offline'));
    render(<MonthlyReportPage />);
    const retry = await screen.findByRole('button', { name: 'Retry loading people' });
    expect(screen.getByText('self')).toBeVisible();
    fireEvent.click(retry);
    await waitFor(() => expect(screen.getByRole('combobox')).toBeEnabled());
  });
  it.each([
    '?resource=A&month=2026-13',
    '?resource=A&month=2026-11&unexpected=1',
    '?resource=&month=2026-11',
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
  it('opens a selected teammate and month', async () => {
    window.history.replaceState(null, '', '?resource=A&month=2026-11');
    render(<MonthlyReportPage teamView />);
    expect(screen.getByText('A')).toBeVisible();
    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('A'));
    expect(screen.getByLabelText('Report month')).toHaveValue('2026-11');
  });
  it.each([
    ['1000-01', 'Previous month'],
    ['9999-12', 'Next month'],
  ])('stays within the supported range at %s', async (month, label) => {
    window.history.replaceState(null, '', '?resource=A&month=' + month);
    render(<MonthlyReportPage teamView />);
    expect(screen.getByRole('button', { name: label })).toBeDisabled();
    await screen.findByRole('option', { name: /Demo A/ });
  });
  it('keeps personal month changes local', async () => {
    render(<MonthlyReportPage />);
    expect(screen.getByText('self')).toBeVisible();
    fireEvent.change(screen.getByLabelText('Report month'), { target: { value: '2026-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByLabelText('Report month')).toHaveValue('2025-12');
    await screen.findByRole('option', { name: 'My report' });
    expect(window.location.search).toBe('');
  });
  it('hides the picker on a permanent permission denial', async () => {
    getResources.mockRejectedValueOnce(new Error('BC Custom API Error (403): Forbidden'));
    render(<MonthlyReportPage />);
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull());
    expect(screen.queryByText('Retry loading people')).toBeNull();
    expect(screen.getByText('self')).toBeVisible();
  });
  it('waits for the own resource before listing people', async () => {
    getOwn.mockRejectedValueOnce(new Error('offline'));
    render(<MonthlyReportPage />);
    expect(await screen.findByText('Retry loading people')).toBeVisible();
    expect(screen.queryByRole('combobox')).toBeNull();
  });
  it('ignores unrelated parameters on personal links', async () => {
    window.history.replaceState(null, '', '?source=bookmark');
    render(<MonthlyReportPage />);
    await screen.findByRole('option', { name: 'My report' });
    expect(screen.getByText('self')).toBeVisible();
  });
  it.each(['?resource=A', '?month=2026-12'])(
    'rejects team selectors on personal links %s',
    (query) => {
      window.history.replaceState(null, '', query);
      render(<MonthlyReportPage />);
      expect(screen.getByRole('alert')).toBeVisible();
    }
  );
});

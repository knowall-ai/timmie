import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { SettingsPanel } from '@/components/settings/SettingsPanel';
const getCompanyInfo = vi.hoisted(() => vi.fn());
vi.mock('@/services/bc/bcClient', () => ({ bcClient: { getCompanyInfo } }));
vi.mock('@/services/auth', () => ({ useAuth: () => ({}), useProfilePhoto: () => ({}) }));
vi.mock('@/hooks', () => ({
  useCompanyStore: () => ({}),
  useSettingsStore: () => ({ requireTimesheetComments: false }),
}));
vi.mock('@/components/settings/ConnectedAccountsSettings', () => ({
  ConnectedAccountsSettings: () => null,
}));
vi.mock('@/components/settings/PurpleIntegration', () => ({ PurpleIntegration: () => null }));
vi.mock('@/components/settings/LicenceAccessSettings', () => ({
  LicenceAccessSettings: () => null,
}));
vi.mock('@/components/targets', () => ({ CompanyBillableTargetSettings: () => null }));
vi.mock('@/components/ui', () => ({
  Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
it('shows the verified connection first', async () => {
  getCompanyInfo.mockResolvedValueOnce({ displayName: 'CRONUS UK Ltd.' });
  render(<SettingsPanel />);
  await screen.findByText('Connected to Business Central');
  expect(screen.getAllByRole('heading')[0]).toHaveTextContent('Connection Status');
});
it.each(['empty', 'failed'])('avoids a green status on an %s lookup', async (mode) => {
  if (mode === 'empty') getCompanyInfo.mockResolvedValueOnce(null);
  else getCompanyInfo.mockRejectedValueOnce(new Error());
  render(<SettingsPanel />);
  await screen.findByText('Could not verify the Business Central connection');
  expect(screen.queryByText('Connected to Business Central')).toBeNull();
});

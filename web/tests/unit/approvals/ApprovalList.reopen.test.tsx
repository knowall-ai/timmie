import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { BCTimeSheet } from '@/types';

const mocks = vi.hoisted(() => ({
  reopen: vi.fn(),
  push: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  companyId: 'company-1',
  store: {} as Record<string, unknown>,
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('react-hot-toast', () => ({ default: { success: mocks.success, error: mocks.error } }));
vi.mock('@/hooks', () => ({
  useApprovalStore: Object.assign(() => mocks.store, { getState: () => mocks.store }),
  useCompanyStore: () => ({ companyVersion: 0 }),
  useCompanyBillableDefault: () => null,
}));
vi.mock('@/hooks/useCompanyPath', () => ({
  useCompanyPath: () => (path: string) => `/production/company-1${path}`,
}));
vi.mock('@/services/auth', () => ({ useAuth: () => ({ account: null }) }));
vi.mock('@/services/auth/resourceIdentity', () => ({
  resolveResourceIdentity: async () => ({ photoUrl: null }),
}));
vi.mock('@/services/bc/bcClient', () => ({
  bcClient: {
    environment: 'production',
    get companyId() {
      return mocks.companyId;
    },
    getTimeSheetLines: async () => [],
    getAllTimeSheetDetails: async () => [],
  },
}));
vi.mock('@/components/ui', () => ({
  Card: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  ExtensionPreviewWrapper: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock('@/components/approvals/ApprovalFilters', () => ({ ApprovalFilters: () => null }));
vi.mock('@/components/approvals/ApprovalCard', () => ({
  ApprovalCard: ({ onReopen }: { onReopen: () => void }) => (
    <button onClick={onReopen}>Reopen to correct</button>
  ),
}));

import { ApprovalList } from '@/components/approvals/ApprovalList';

const sheet: BCTimeSheet = {
  id: 'sheet-1',
  number: 'TS001',
  resourceNo: 'R&01',
  startingDate: '2026-12-07',
  endingDate: '2026-12-13',
  openExists: false,
  submittedExists: false,
  rejectedExists: false,
  approvedExists: true,
  canApprove: true,
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.companyId = 'company-1';
  mocks.reopen.mockResolvedValue(true);
  mocks.store = {
    allApprovals: [sheet],
    pendingApprovals: [sheet],
    resources: [],
    filters: {},
    selectedTimeSheet: null,
    selectedLines: [],
    permissionChecked: true,
    isApprover: true,
    checkApprovalPermission: vi.fn(),
    fetchApprovals: vi.fn(),
    reopenTimeSheet: mocks.reopen,
  };
});
describe('Approvals reopening navigation', () => {
  it('opens the exact resource and week for correction after reopening succeeds', async () => {
    render(<ApprovalList />);
    fireEvent.click(screen.getByRole('button', { name: 'Reopen to correct' }));
    await waitFor(() =>
      expect(mocks.push).toHaveBeenCalledWith(
        '/production/company-1/time?week=2026-12-07&resource=R%2601'
      )
    );
    expect(mocks.reopen).toHaveBeenCalledWith(sheet.id);
    expect(mocks.success).toHaveBeenCalled();
  });
  it('shows the BC error and stays on Approvals if reopening fails', async () => {
    mocks.reopen.mockImplementation(async () => {
      mocks.store.error = 'Posted time cannot be reopened.';
      return false;
    });
    render(<ApprovalList />);
    fireEvent.click(screen.getByRole('button', { name: 'Reopen to correct' }));
    await waitFor(() =>
      expect(mocks.error).toHaveBeenCalledWith('Posted time cannot be reopened.')
    );
    expect(mocks.push).not.toHaveBeenCalled();
  });
  it('does not navigate back to an old company after a switch during reopening', async () => {
    mocks.reopen.mockImplementation(async () => {
      mocks.companyId = 'company-2';
      return true;
    });
    render(<ApprovalList />);
    fireEvent.click(screen.getByRole('button', { name: 'Reopen to correct' }));
    await waitFor(() => expect(mocks.reopen).toHaveBeenCalled());
    expect(mocks.push).not.toHaveBeenCalled();
    expect(mocks.success).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import type { BCTimeSheet } from '@/types';

vi.mock('@/hooks', () => ({
  useTimesheetReview: () => ({ notesByLine: new Map(), status: 'unavailable' }),
}));
vi.mock('@/hooks/useCompanyPath', () => ({ useCompanyPath: () => (path: string) => path }));
vi.mock('@/services/auth/resourceIdentity', () => ({
  resolveResourceIdentity: async () => ({ photoUrl: null }),
}));
vi.mock('@/components/review', () => ({
  PoppieReviewPanel: () => null,
  PoppieVerdictChip: () => null,
  PoppieLineNotesPopover: () => null,
}));

import { ApprovalCard } from '@/components/approvals/ApprovalCard';

const sheet: BCTimeSheet = {
  id: 'sheet-1',
  number: 'TS001',
  resourceNo: 'R001',
  startingDate: '2026-12-07',
  endingDate: '2026-12-13',
  openExists: false,
  submittedExists: false,
  rejectedExists: false,
  approvedExists: true,
  canApprove: true,
};
const onReopen = vi.fn();
function show(overrides: Partial<BCTimeSheet> = {}, processing = false) {
  return render(
    <ApprovalCard
      timeSheet={{ ...sheet, ...overrides }}
      lines={[]}
      isExpanded={false}
      isProcessing={false}
      isAnyProcessing={processing}
      onToggleExpand={vi.fn()}
      onApprove={vi.fn()}
      onReject={vi.fn()}
      onReopen={onReopen}
    />
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});
describe('Approvals: reopen to correct', () => {
  it('offers reopening an approved sheet to its approver', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Reopen to correct' }));
    expect(onReopen).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: /^Approve$/ })).not.toBeInTheDocument();
  });
  it.each([false, undefined])('hides reopening when canApprove is %s', (canApprove) => {
    show({ canApprove });
    expect(screen.queryByRole('button', { name: 'Reopen to correct' })).not.toBeInTheDocument();
  });
  it.each([
    { approvedExists: false, openExists: true },
    { approvedExists: false, submittedExists: true },
    { approvedExists: false, rejectedExists: true },
    { approvedExists: true, submittedExists: true },
  ])('hides reopening for a sheet that is not fully approved: %j', (status) => {
    show(status);
    expect(screen.queryByRole('button', { name: 'Reopen to correct' })).not.toBeInTheDocument();
  });
  it('disables reopening while another card is processing', () => {
    show({}, true);
    fireEvent.click(screen.getByRole('button', { name: 'Reopen to correct' }));
    expect(onReopen).not.toHaveBeenCalled();
  });
});

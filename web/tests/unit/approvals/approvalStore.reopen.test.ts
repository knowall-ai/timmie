import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { BCTimeSheet } from '@/types';

const client = vi.hoisted(() => ({
  environment: 'production',
  companyId: 'company-1',
  reopenTimeSheet: vi.fn(),
  getAllApproverTimesheets: vi.fn(),
  getResources: vi.fn(),
}));
vi.mock('@/services/bc/bcClient', () => ({ bcClient: client }));
vi.mock('@/services/bc', () => ({
  bcClient: client,
  ExtensionNotInstalledError: class extends Error {},
}));

import { useApprovalStore } from '@/hooks/useApprovalStore';
import { bumpCompanyGeneration } from '@/hooks/companyScope';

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
beforeEach(() => {
  vi.resetAllMocks();
  client.companyId = 'company-1';
  useApprovalStore.getState().resetForCompanySwitch();
  useApprovalStore.setState({
    allApprovals: [sheet],
    pendingApprovals: [sheet],
    selectedTimeSheet: sheet,
  });
  client.reopenTimeSheet.mockResolvedValue(undefined);
  client.getAllApproverTimesheets.mockResolvedValue([
    { ...sheet, approvedExists: false, openExists: true },
  ]);
  client.getResources.mockResolvedValue([]);
});

describe('reopening from Approvals', () => {
  it('reopens the chosen sheet, refreshes status and clears the old selected lines', async () => {
    useApprovalStore.setState({ filters: { status: 'Approved' } });
    expect(await useApprovalStore.getState().reopenTimeSheet(sheet.id)).toBe(true);
    expect(client.reopenTimeSheet).toHaveBeenCalledOnce();
    expect(client.reopenTimeSheet).toHaveBeenCalledWith(sheet.id);
    expect(useApprovalStore.getState()).toMatchObject({
      isProcessing: false,
      processingId: null,
      selectedTimeSheet: null,
      selectedLines: [],
      pendingApprovals: [],
    });
  });
  it.each([false, undefined])(
    'refuses a sheet without explicit permission (%s)',
    async (canApprove) => {
      useApprovalStore.setState({ allApprovals: [{ ...sheet, canApprove }] });
      expect(await useApprovalStore.getState().reopenTimeSheet(sheet.id)).toBe(false);
      expect(client.reopenTimeSheet).not.toHaveBeenCalled();
    }
  );
  it('refuses an unapproved sheet or an unknown id', async () => {
    useApprovalStore.setState({
      allApprovals: [{ ...sheet, approvedExists: false, openExists: true }],
    });
    expect(await useApprovalStore.getState().reopenTimeSheet(sheet.id)).toBe(false);
    expect(await useApprovalStore.getState().reopenTimeSheet('missing')).toBe(false);
    expect(client.reopenTimeSheet).not.toHaveBeenCalled();
  });
  it('preserves the Business Central refusal and allows retrying', async () => {
    client.reopenTimeSheet.mockRejectedValue(new Error('Posted time cannot be reopened.'));
    expect(await useApprovalStore.getState().reopenTimeSheet(sheet.id)).toBe(false);
    expect(useApprovalStore.getState()).toMatchObject({
      error: 'Posted time cannot be reopened.',
      isProcessing: false,
      processingId: null,
    });
    expect(client.getAllApproverTimesheets).not.toHaveBeenCalled();
  });
  it('does not refresh or touch the new company after switching during reopen', async () => {
    client.reopenTimeSheet.mockImplementation(async () => {
      bumpCompanyGeneration();
      useApprovalStore.getState().resetForCompanySwitch();
    });
    expect(await useApprovalStore.getState().reopenTimeSheet(sheet.id)).toBe(false);
    expect(client.getAllApproverTimesheets).not.toHaveBeenCalled();
    expect(useApprovalStore.getState()).toMatchObject({ allApprovals: [], error: null });
  });
  it('blocks duplicate actions while reopening', async () => {
    let finish!: () => void;
    client.reopenTimeSheet.mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    const first = useApprovalStore.getState().reopenTimeSheet(sheet.id);
    expect(await useApprovalStore.getState().reopenTimeSheet(sheet.id)).toBe(false);
    expect(client.reopenTimeSheet).toHaveBeenCalledOnce();
    finish();
    expect(await first).toBe(true);
  });
});

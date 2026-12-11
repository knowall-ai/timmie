import { describe, it, expect, vi, beforeEach } from 'vitest';

const svc = vi.hoisted(() => ({
  getTeammateEntries: vi.fn(),
  getCurrentTimesheet: vi.fn(),
  getCurrentVersionStamp: vi.fn(() => '2026-10-05T10:00:00Z'),
  createEntry: vi.fn(),
  createEntryOnOwnTimesheet: vi.fn(),
  reopenTimesheet: vi.fn(),
}));

vi.mock('@/services/bc', () => {
  class Named extends Error {}
  return {
    timeEntryService: svc,
    NoResourceError: Named,
    NoTimesheetError: class extends Error {},
    TimesheetNotEditableError: class extends Error {},
    ExtensionNotInstalledError: class extends Error {},
    bcClient: {
      environment: 'Sandbox',
      companyId: 'company-1',
      getTimesheetDisplayStatus: (ts: { approvedExists?: boolean }) =>
        ts.approvedExists ? 'Approved' : 'Open',
    },
  };
});
vi.mock('@/services/bc/bcClient', () => ({
  bcClient: { environment: 'Sandbox', companyId: 'company-1' },
}));

import { useTimeEntriesStore } from '@/hooks/useTimeEntriesStore';
import type { Teammate } from '@/types';

const teammate = { id: 'user-2', resourceNo: 'R002', displayName: 'Alex' } as Teammate;
const newEntry = {
  projectId: 'PR001',
  taskId: '100',
  userId: 'me',
  date: '2026-10-07',
  hours: 1,
  isBillable: true,
  isRunning: false,
};

describe('useTimeEntriesStore with a teammate timesheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTimeEntriesStore.setState({ entries: [], viewingTeammateTimesheet: false });
  });

  it('loads the teammate timesheet with its status, so its approver can reopen it', async () => {
    svc.getTeammateEntries.mockResolvedValue([]);
    svc.getCurrentTimesheet.mockReturnValue({
      id: 'ts-2',
      number: 'TS002',
      approvedExists: true,
      canApprove: true,
    });
    await useTimeEntriesStore.getState().fetchTeammateEntries(teammate);
    const state = useTimeEntriesStore.getState();
    expect(state.currentTimesheet?.number).toBe('TS002');
    expect(state.timesheetStatus).toBe('Approved');
    expect(state.viewingTeammateTimesheet).toBe(true);
  });

  it("sends the timer's entry to the user's own timesheet, not the teammate's on screen", async () => {
    useTimeEntriesStore.setState({ viewingTeammateTimesheet: true });
    svc.createEntryOnOwnTimesheet.mockResolvedValue({ ...newEntry, id: 'x' });
    await useTimeEntriesStore
      .getState()
      .addEntry(newEntry, { ownTimesheetEmail: 'me@example.com' });
    expect(svc.createEntryOnOwnTimesheet).toHaveBeenCalledWith(newEntry, 'me@example.com');
    expect(svc.createEntry).not.toHaveBeenCalled();
    expect(useTimeEntriesStore.getState().entries).toEqual([]);
  });

  it("adds an approver's entry to the teammate timesheet on screen", async () => {
    useTimeEntriesStore.setState({ viewingTeammateTimesheet: true });
    svc.createEntry.mockResolvedValue({ ...newEntry, id: 'line_2026-10-07' });
    await useTimeEntriesStore.getState().addEntry(newEntry);
    expect(svc.createEntry).toHaveBeenCalled();
    expect(svc.createEntryOnOwnTimesheet).not.toHaveBeenCalled();
  });

  it("keeps BC's refusal when reopening fails", async () => {
    svc.reopenTimesheet.mockRejectedValue(new Error('already posted'));
    await expect(useTimeEntriesStore.getState().reopenTimesheet()).rejects.toThrow(
      'already posted'
    );
    expect(useTimeEntriesStore.getState().error).toBe('already posted');
  });
});

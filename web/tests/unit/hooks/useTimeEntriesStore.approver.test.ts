import { describe, it, expect, vi, beforeEach } from 'vitest';

const svc = vi.hoisted(() => ({
  getTeammateEntries: vi.fn(),
  getWeekEntries: vi.fn(),
  getCurrentTimesheet: vi.fn(),
  getCurrentVersionStamp: vi.fn(() => '2026-10-05T10:00:00Z'),
  createEntry: vi.fn(),
  createEntryOnOwnTimesheet: vi.fn(),
  moveEntryDate: vi.fn(),
  deleteEntry: vi.fn(),
  getCachedEntries: vi.fn(),
  copyFromPreviousWeek: vi.fn(),
  reopenTimesheet: vi.fn(),
  clearCurrent: vi.fn(),
}));

vi.mock('@/services/bc', () => ({
  timeEntryService: svc,
  NoResourceError: class extends Error {},
  NoTimesheetError: class extends Error {},
  TimesheetNotEditableError: class extends Error {},
  ExtensionNotInstalledError: class extends Error {},
  bcClient: {
    environment: 'Sandbox',
    companyId: 'company-1',
    getTimesheetDisplayStatus: (ts: { approvedExists?: boolean }) =>
      ts.approvedExists ? 'Approved' : 'Open',
  },
}));
vi.mock('@/services/bc/bcClient', () => ({
  bcClient: { environment: 'Sandbox', companyId: 'company-1' },
}));

import { useTimeEntriesStore } from '@/hooks/useTimeEntriesStore';
import type { BCTimeSheet, Teammate } from '@/types';

const teammate = { id: 'user-2', resourceNo: 'R002', displayName: 'Alex' } as Teammate;
const theirSheet = {
  id: 'ts-2',
  number: 'TS002',
  resourceNo: 'R002',
  startingDate: '2026-10-05',
  endingDate: '2026-10-11',
  approvedExists: true,
  canApprove: true,
} as BCTimeSheet;
const mySheet = {
  id: 'ts-1',
  number: 'TS001',
  resourceNo: 'R001',
  startingDate: '2026-10-05',
  endingDate: '2026-10-11',
} as BCTimeSheet;
const newEntry = {
  projectId: 'PR001',
  taskId: '100',
  userId: 'me',
  date: '2026-10-07',
  hours: 1,
  isBillable: true,
  isRunning: false,
};
const week = new Date('2026-10-05T00:00:00');

describe('useTimeEntriesStore with a teammate timesheet', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useTimeEntriesStore.getState().clearEntries();
    useTimeEntriesStore.setState({ currentWeekStart: week });
  });

  it('loads the teammate timesheet with its status, so its approver can reopen it', async () => {
    svc.getTeammateEntries.mockResolvedValue([]);
    svc.getCurrentTimesheet.mockReturnValue(theirSheet);
    await useTimeEntriesStore.getState().fetchTeammateEntries(teammate);
    const state = useTimeEntriesStore.getState();
    expect(state.currentTimesheet?.number).toBe('TS002');
    expect(state.timesheetStatus).toBe('Approved');
    expect(state.viewedTeammate?.resourceNo).toBe('R002');
  });

  it("doesn't add a copied week to the teammate's entries when they're opened meanwhile", async () => {
    let finish: (v: unknown[]) => void = () => {};
    svc.copyFromPreviousWeek.mockReturnValueOnce(new Promise((r) => (finish = r)));
    const copying = useTimeEntriesStore.getState().copyPreviousWeek('me@example.com');
    svc.getTeammateEntries.mockResolvedValue([{ id: 'theirs' }]);
    svc.getCurrentTimesheet.mockReturnValue(theirSheet);
    await useTimeEntriesStore.getState().fetchTeammateEntries(teammate);
    finish([{ id: 'mine' }]);
    await copying;
    expect(useTimeEntriesStore.getState().entries).toEqual([{ id: 'theirs' }]);
  });

  it('reloads the week when you come back to it before the copy finishes', async () => {
    let finish: (v: unknown[]) => void = () => {};
    svc.copyFromPreviousWeek.mockReturnValueOnce(new Promise((r) => (finish = r)));
    svc.getCurrentTimesheet.mockReturnValue(mySheet);
    const store = useTimeEntriesStore.getState();
    const copying = store.copyPreviousWeek('me@example.com');
    svc.getWeekEntries.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'copied' }]);
    await store.fetchWeekEntries('me@example.com', week);
    expect(useTimeEntriesStore.getState().entries).toEqual([]);
    finish([{ id: 'copied' }]);
    await copying;
    expect(useTimeEntriesStore.getState().entries).toEqual([{ id: 'copied' }]);
  });

  it("drops the teammate's timesheet as soon as you switch back to your own", async () => {
    useTimeEntriesStore.setState({
      viewedTeammate: teammate,
      currentTimesheet: theirSheet,
      timesheetStatus: 'Open',
      entries: [{ ...newEntry, id: 'theirs', createdAt: '', updatedAt: '' }],
    });
    let finish: (v: unknown[]) => void = () => {};
    svc.getWeekEntries.mockReturnValue(new Promise((r) => (finish = r)));
    const load = useTimeEntriesStore.getState().fetchWeekEntries('me@example.com', week);
    const during = useTimeEntriesStore.getState();
    expect(during.currentTimesheet).toBeNull();
    expect(during.entries).toEqual([]);
    expect(during.viewedTeammate).toBeNull();
    svc.getCurrentTimesheet.mockReturnValue(mySheet);
    finish([]);
    await load;
    expect(useTimeEntriesStore.getState().currentTimesheet?.number).toBe('TS001');
  });

  it("forgets the teammate's timesheet when your own fails to load", async () => {
    useTimeEntriesStore.setState({ viewedTeammate: teammate, currentTimesheet: theirSheet });
    svc.getWeekEntries.mockRejectedValue(new Error('offline'));
    await useTimeEntriesStore.getState().fetchWeekEntries('me@example.com', week);
    expect(useTimeEntriesStore.getState().currentTimesheet).toBeNull();
  });

  it("doesn't total last week's entries under a week that fails to load", async () => {
    useTimeEntriesStore.setState({
      entries: [{ ...newEntry, id: 'old', createdAt: '', updatedAt: '' }],
    });
    svc.getWeekEntries.mockRejectedValue(new Error('offline'));
    await useTimeEntriesStore.getState().fetchWeekEntries('me@example.com', week);
    expect(useTimeEntriesStore.getState().entries).toEqual([]);
  });

  it("sends the timer's entry to your own timesheet while a teammate's is on screen", async () => {
    useTimeEntriesStore.setState({ viewedTeammate: teammate, currentTimesheet: theirSheet });
    svc.getCurrentTimesheet.mockReturnValue(theirSheet);
    svc.createEntryOnOwnTimesheet.mockResolvedValue({ ...newEntry, id: 'x' });
    await useTimeEntriesStore
      .getState()
      .addEntry(newEntry, { ownTimesheetEmail: 'me@example.com' });
    expect(svc.createEntryOnOwnTimesheet).toHaveBeenCalledWith(newEntry, 'me@example.com');
    expect(svc.createEntry).not.toHaveBeenCalled();
  });

  it("adds the timer's entry through your own week on screen", async () => {
    useTimeEntriesStore.setState({ currentTimesheet: mySheet });
    svc.getCurrentTimesheet.mockReturnValue(mySheet);
    svc.createEntry.mockResolvedValue({ ...newEntry, id: 'line_2026-10-07' });
    await useTimeEntriesStore
      .getState()
      .addEntry(newEntry, { ownTimesheetEmail: 'me@example.com' });
    expect(svc.createEntry).toHaveBeenCalled();
    expect(useTimeEntriesStore.getState().entries).toHaveLength(1);
  });

  it("sends the timer's entry to your own timesheet when another week is on screen", async () => {
    useTimeEntriesStore.setState({ currentTimesheet: mySheet });
    svc.getCurrentTimesheet.mockReturnValue(mySheet);
    svc.createEntryOnOwnTimesheet.mockResolvedValue({ ...newEntry, id: 'x' });
    await useTimeEntriesStore
      .getState()
      .addEntry({ ...newEntry, date: '2026-10-14' }, { ownTimesheetEmail: 'me@example.com' });
    expect(svc.createEntryOnOwnTimesheet).toHaveBeenCalled();
    expect(svc.createEntry).not.toHaveBeenCalled();
  });

  it("refuses the timer's entry without your email rather than use the one on screen", async () => {
    useTimeEntriesStore.setState({ viewedTeammate: teammate, currentTimesheet: theirSheet });
    await expect(
      useTimeEntriesStore.getState().addEntry(newEntry, { ownTimesheetEmail: '' })
    ).rejects.toThrow();
    expect(svc.createEntry).not.toHaveBeenCalled();
    expect(useTimeEntriesStore.getState().error).toBeTruthy();
  });

  it("adds an approver's entry to the teammate timesheet on screen", async () => {
    useTimeEntriesStore.setState({ viewedTeammate: teammate, currentTimesheet: theirSheet });
    svc.createEntry.mockResolvedValue({ ...newEntry, id: 'line_2026-10-07' });
    await useTimeEntriesStore.getState().addEntry(newEntry);
    expect(svc.createEntry).toHaveBeenCalled();
    expect(svc.createEntryOnOwnTimesheet).not.toHaveBeenCalled();
  });

  it("reloads the teammate's week after reopening, so line statuses follow", async () => {
    useTimeEntriesStore.setState({ viewedTeammate: teammate, currentTimesheet: theirSheet });
    svc.reopenTimesheet.mockResolvedValue(undefined);
    svc.getCurrentTimesheet.mockReturnValue({ ...theirSheet, approvedExists: false });
    svc.getTeammateEntries.mockResolvedValue([]);
    await useTimeEntriesStore.getState().reopenTimesheet();
    expect(svc.getTeammateEntries).toHaveBeenCalledWith(week, teammate);
    expect(useTimeEntriesStore.getState().timesheetStatus).toBe('Open');
  });

  it("keeps BC's refusal when reopening fails", async () => {
    svc.reopenTimesheet.mockRejectedValue(new Error('already posted'));
    await expect(useTimeEntriesStore.getState().reopenTimesheet()).rejects.toThrow(
      'already posted'
    );
    expect(useTimeEntriesStore.getState().error).toBe('already posted');
  });
});

describe('useTimeEntriesStore when a week loads while an entry is saved', () => {
  const nextWeek = new Date('2026-10-12T00:00:00');
  const saved = { ...newEntry, id: 'line_2026-10-07' };

  beforeEach(() => {
    vi.resetAllMocks();
    useTimeEntriesStore.getState().clearEntries();
    useTimeEntriesStore.setState({ currentWeekStart: week, currentTimesheet: mySheet });
    svc.getCurrentTimesheet.mockReturnValue(mySheet);
  });

  it("doesn't put the entry in the list of the week loaded meanwhile", async () => {
    let finish: (v: unknown) => void = () => {};
    svc.createEntry.mockReturnValue(new Promise((r) => (finish = r)));
    const adding = useTimeEntriesStore.getState().addEntry(newEntry);
    svc.getWeekEntries.mockResolvedValue([]);
    await useTimeEntriesStore.getState().fetchWeekEntries('me@example.com', nextWeek);
    finish(saved);
    await adding;
    expect(useTimeEntriesStore.getState().entries).toEqual([]);
    expect(svc.getWeekEntries).toHaveBeenCalledTimes(1);
  });

  it('reloads the week when you come back to it before the entry is saved', async () => {
    let finish: (v: unknown) => void = () => {};
    svc.createEntry.mockReturnValue(new Promise((r) => (finish = r)));
    const adding = useTimeEntriesStore.getState().addEntry(newEntry);
    svc.getWeekEntries.mockResolvedValueOnce([]).mockResolvedValueOnce([saved]);
    await useTimeEntriesStore.getState().fetchWeekEntries('me@example.com', week);
    finish(saved);
    await adding;
    expect(useTimeEntriesStore.getState().entries).toEqual([saved]);
  });

  it.each([
    ['reloads your own week when it was opened while the timer saved', week, 2],
    ['leaves another of your weeks alone when the timer saves', nextWeek, 1],
  ])('%s', async (_name, opened, loads) => {
    let finish: (v: unknown) => void = () => {};
    useTimeEntriesStore.setState({ viewedTeammate: teammate, currentTimesheet: theirSheet });
    svc.createEntryOnOwnTimesheet.mockReturnValue(new Promise((r) => (finish = r)));
    const adding = useTimeEntriesStore
      .getState()
      .addEntry(newEntry, { ownTimesheetEmail: 'me@example.com' });
    svc.getWeekEntries.mockResolvedValue([]);
    await useTimeEntriesStore.getState().fetchWeekEntries('me@example.com', opened);
    finish(saved);
    await adding;
    expect(svc.getWeekEntries).toHaveBeenCalledTimes(loads);
  });

  it("doesn't relabel another person's entries when a move finishes late", async () => {
    let finish: (v?: unknown) => void = () => {};
    svc.moveEntryDate.mockReturnValue(new Promise((r) => (finish = r)));
    const moving = useTimeEntriesStore.getState().moveEntryDate('line_2026-10-07', '2026-10-08');
    svc.getTeammateEntries.mockResolvedValue([{ id: 'theirs' }]);
    await useTimeEntriesStore.getState().fetchTeammateEntries(teammate, week);
    finish();
    await moving;
    expect(svc.getCachedEntries).not.toHaveBeenCalled();
    expect(useTimeEntriesStore.getState().entries).toEqual([{ id: 'theirs' }]);
  });

  it('shows time someone else added to the line an entry was removed from', async () => {
    useTimeEntriesStore.setState({ viewedTeammate: teammate });
    svc.deleteEntry.mockResolvedValue({ reload: true });
    svc.getTeammateEntries.mockResolvedValue([{ id: 'added' }]);
    await useTimeEntriesStore.getState().deleteEntry('line_2026-10-07');
    expect(useTimeEntriesStore.getState().entries).toEqual([{ id: 'added' }]);
  });

  it("reports a teammate's week that fails to load, rather than show it as empty", async () => {
    svc.getTeammateEntries.mockRejectedValue(new Error('offline'));
    await useTimeEntriesStore.getState().fetchTeammateEntries(teammate, week);
    const state = useTimeEntriesStore.getState();
    expect(state.error).toBe('offline');
    expect(state.currentTimesheet).toBeNull();
    expect(state.isLoading).toBe(false);
  });
});

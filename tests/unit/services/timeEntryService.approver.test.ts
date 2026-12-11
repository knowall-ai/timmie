import { describe, it, expect, vi, beforeEach } from 'vitest';

const getTimeSheets = vi.fn();
const getTimeSheetLines = vi.fn();
const getAllTimeSheetDetails = vi.fn();
const getProjects = vi.fn();
const getResourceByEmail = vi.fn();
const getTimeSheet = vi.fn();
const reopenTimeSheet = vi.fn();
const createTimeSheetLine = vi.fn();
const setHoursForDate = vi.fn();

const deleteTimeSheetLine = vi.fn();
const { getTimesheetDisplayStatus } =
  await vi.importActual<typeof import('@/utils/timesheetStatus')>('@/utils/timesheetStatus');

vi.mock('@/services/bc/bcClient', () => ({
  bcClient: {
    environment: 'Sandbox',
    companyId: 'company-1',
    getTimeSheets: (...args: unknown[]) => getTimeSheets(...args),
    getTimeSheetLines: (...args: unknown[]) => getTimeSheetLines(...args),
    getAllTimeSheetDetails: (...args: unknown[]) => getAllTimeSheetDetails(...args),
    getProjects: (...args: unknown[]) => getProjects(...args),
    getResourceByEmail: (...args: unknown[]) => getResourceByEmail(...args),
    getTimeSheet: (...args: unknown[]) => getTimeSheet(...args),
    reopenTimeSheet: (...args: unknown[]) => reopenTimeSheet(...args),
    createTimeSheetLine: (...args: unknown[]) => createTimeSheetLine(...args),
    setHoursForDate: (...args: unknown[]) => setHoursForDate(...args),
    deleteTimeSheetLine: (...args: unknown[]) => deleteTimeSheetLine(...args),
    getTimesheetDisplayStatus: (ts: Parameters<typeof getTimesheetDisplayStatus>[0]) =>
      getTimesheetDisplayStatus(ts),
  },
}));

import { timeEntryService } from '@/services/bc/timeEntryService';
import type { Teammate } from '@/types';

const teammate = { id: 'user-2', resourceNo: 'R002' } as Teammate;
const week = new Date('2026-10-05T00:00:00');

describe('timeEntryService with a teammate timesheet on screen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getTimeSheetLines.mockResolvedValue([]);
    getAllTimeSheetDetails.mockResolvedValue([]);
    getProjects.mockResolvedValue([]);
  });

  it('makes the teammate timesheet current, so its approver can act on it', async () => {
    getTimeSheets.mockResolvedValue([
      { id: 'ts-2', number: 'TS002', resourceNo: 'R002', approvedExists: true, canApprove: true },
    ]);
    await timeEntryService.getTeammateEntries(week, teammate);
    expect(timeEntryService.getCurrentTimesheet()?.number).toBe('TS002');
  });

  it('clears the current timesheet when the teammate timesheet fails to load', async () => {
    getTimeSheets.mockResolvedValue([{ id: 'ts-2', number: 'TS002', openExists: true }]);
    await timeEntryService.getTeammateEntries(week, teammate);
    getTimeSheets.mockRejectedValue(new Error('offline'));
    await timeEntryService.getTeammateEntries(week, teammate);
    expect(timeEntryService.getCurrentTimesheet()).toBeNull();
  });

  it("puts the timer's time on the user's own timesheet, leaving the one shown alone", async () => {
    getTimeSheets.mockResolvedValueOnce([{ id: 'ts-2', number: 'TS002', openExists: true }]);
    await timeEntryService.getTeammateEntries(week, teammate);

    getResourceByEmail.mockResolvedValue({ number: 'R001' });
    getTimeSheets.mockResolvedValueOnce([{ id: 'ts-1', number: 'TS001', openExists: true }]);
    createTimeSheetLine.mockResolvedValue({ id: 'line-9', lineNo: 9 });

    const entry = await timeEntryService.createEntryOnOwnTimesheet(
      {
        projectId: 'PR001',
        taskId: '100',
        userId: 'me',
        date: '2026-10-07',
        hours: 1.5,
        isBillable: true,
        isRunning: false,
      },
      'me@example.com'
    );

    expect(getResourceByEmail).toHaveBeenCalledWith('me@example.com');
    expect(createTimeSheetLine).toHaveBeenCalledWith(
      expect.objectContaining({ timeSheetNo: 'TS001', jobNo: 'PR001' })
    );
    expect(setHoursForDate).toHaveBeenCalledWith('line-9', '2026-10-07', 1.5);
    expect(entry.bcTimeSheetNo).toBe('TS001');
    expect(timeEntryService.getCurrentTimesheet()?.number).toBe('TS002');
  });

  it("refuses the timer's time when the user's own timesheet is approved", async () => {
    getResourceByEmail.mockResolvedValue({ number: 'R001' });
    getTimeSheets.mockResolvedValue([{ id: 'ts-1', number: 'TS001', approvedExists: true }]);
    await expect(
      timeEntryService.createEntryOnOwnTimesheet(
        {
          projectId: 'PR001',
          taskId: '100',
          userId: 'me',
          date: '2026-10-07',
          hours: 1,
          isBillable: true,
          isRunning: false,
        },
        'me@example.com'
      )
    ).rejects.toThrow();
    expect(createTimeSheetLine).not.toHaveBeenCalled();
  });

  it('keeps the newest load current when an older one finishes last', async () => {
    let finishOld: (v: unknown[]) => void = () => {};
    getTimeSheets
      .mockReturnValueOnce(new Promise((r) => (finishOld = r)))
      .mockResolvedValueOnce([{ id: 'ts-3', number: 'TS003', openExists: true }]);
    const older = timeEntryService.getTeammateEntries(week, teammate);
    await timeEntryService.getTeammateEntries(week, {
      id: 'user-3',
      resourceNo: 'R003',
    } as Teammate);
    finishOld([{ id: 'ts-2', number: 'TS002', openExists: true }]);
    await older;
    expect(timeEntryService.getCurrentTimesheet()?.number).toBe('TS003');
  });

  it("doesn't put a reopened timesheet back over the one opened meanwhile", async () => {
    getTimeSheets.mockResolvedValueOnce([{ id: 'ts-2', number: 'TS002', approvedExists: true }]);
    await timeEntryService.getTeammateEntries(week, teammate);
    reopenTimeSheet.mockResolvedValue(undefined);
    let finishRefresh: (v: unknown) => void = () => {};
    getTimeSheet.mockReturnValue(new Promise((r) => (finishRefresh = r)));
    const reopening = timeEntryService.reopenTimesheet();
    await Promise.resolve();
    getTimeSheets.mockResolvedValueOnce([{ id: 'ts-3', number: 'TS003', openExists: true }]);
    await timeEntryService.getTeammateEntries(week, {
      id: 'user-3',
      resourceNo: 'R003',
    } as Teammate);
    finishRefresh({ id: 'ts-2', number: 'TS002', openExists: true });
    await reopening;
    expect(reopenTimeSheet).toHaveBeenCalledWith('ts-2');
    expect(timeEntryService.getCurrentTimesheet()?.number).toBe('TS003');
  });

  it('treats a failed status refresh after a reopen as done', async () => {
    getTimeSheets.mockResolvedValueOnce([{ id: 'ts-2', number: 'TS002', approvedExists: true }]);
    await timeEntryService.getTeammateEntries(week, teammate);
    reopenTimeSheet.mockResolvedValue(undefined);
    getTimeSheet.mockRejectedValue(new Error('offline'));
    await expect(timeEntryService.reopenTimesheet()).resolves.toBeUndefined();
  });

  describe('a partly approved timesheet whose rejected lines were reopened', () => {
    const approvedLine = {
      id: 'line-1',
      lineNo: 1,
      type: 'Job',
      jobNo: 'PR1',
      jobTaskNo: '100',
      status: 'Approved',
    };
    const openLine = {
      id: 'line-2',
      lineNo: 2,
      type: 'Job',
      jobNo: 'PR2',
      jobTaskNo: '100',
      status: 'Open',
    };
    const detail = (lineNo: number, date: string) => ({
      id: `d-${lineNo}-${date}`,
      timeSheetNo: 'TS002',
      timeSheetLineNo: lineNo,
      date,
      quantity: 2,
    });

    beforeEach(async () => {
      getTimeSheets.mockResolvedValueOnce([
        { id: 'ts-2', number: 'TS002', openExists: true, approvedExists: true },
      ]);
      getTimeSheetLines.mockResolvedValueOnce([approvedLine, openLine]);
      getAllTimeSheetDetails.mockResolvedValueOnce([
        detail(1, '2026-10-05'),
        detail(2, '2026-10-05'),
        detail(2, '2026-10-06'),
      ]);
      await timeEntryService.getTeammateEntries(week, teammate);
    });

    it('can be edited and submitted again', () => {
      expect(timeEntryService.isTimesheetEditable()).toBe(true);
    });

    it("refuses changes to its approved line's time", async () => {
      await expect(
        timeEntryService.updateEntry('line-1_2026-10-05', { hours: 3 })
      ).rejects.toThrow();
      await expect(timeEntryService.deleteEntry('line-1_2026-10-05')).rejects.toThrow();
      expect(setHoursForDate).not.toHaveBeenCalled();
    });

    it('changes its reopened line', async () => {
      await timeEntryService.updateEntry('line-2_2026-10-05', { hours: 3 });
      expect(setHoursForDate).toHaveBeenCalledWith('line-2', '2026-10-05', 3);
    });

    it("doesn't delete a line when another week loads while its day is being cleared", async () => {
      let finish: (v?: unknown) => void = () => {};
      setHoursForDate.mockReturnValueOnce(new Promise((r) => (finish = r)));
      const deleting = timeEntryService.deleteEntry('line-2_2026-10-05');
      timeEntryService.clearCurrent();
      finish();
      await deleting;
      expect(deleteTimeSheetLine).not.toHaveBeenCalled();
    });
  });
});

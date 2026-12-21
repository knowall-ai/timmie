import { describe, it, expect, vi, beforeEach } from 'vitest';

const getTimeSheets = vi.fn();
const getTimeSheetLines = vi.fn();
const getAllTimeSheetDetails = vi.fn();
const getProjects = vi.fn();
const getResourceByEmail = vi.fn();
const getTimeSheet = vi.fn();
const reopenTimeSheet = vi.fn();
const submitTimeSheet = vi.fn();
const createTimeSheetLine = vi.fn();
const setHoursForDate = vi.fn();

const deleteTimeSheetLine = vi.fn();
const { getTimesheetDisplayStatus } =
  await vi.importActual<typeof import('@/utils/timesheetStatus')>('@/utils/timesheetStatus');

const company = vi.hoisted(() => ({ id: 'company-1' }));
vi.mock('@/services/bc/bcClient', () => ({
  bcClient: {
    environment: 'Sandbox',
    get companyId() {
      return company.id;
    },
    getTimeSheets: (...args: unknown[]) => getTimeSheets(...args),
    getTimeSheetLines: (...args: unknown[]) => getTimeSheetLines(...args),
    getAllTimeSheetDetails: (...args: unknown[]) => getAllTimeSheetDetails(...args),
    getProjects: (...args: unknown[]) => getProjects(...args),
    getResourceByEmail: (...args: unknown[]) => getResourceByEmail(...args),
    getTimeSheet: (...args: unknown[]) => getTimeSheet(...args),
    submitTimeSheet: (...args: unknown[]) => submitTimeSheet(...args),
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
    company.id = 'company-1';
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
    await expect(timeEntryService.getTeammateEntries(week, teammate)).rejects.toThrow('offline');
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

  it("doesn't save the timer's time to another company switched to meanwhile", async () => {
    getResourceByEmail.mockResolvedValue({ number: 'R001' });
    getTimeSheets.mockImplementationOnce(async () => {
      company.id = 'company-2';
      return [{ id: 'ts-1', number: 'TS001', openExists: true }];
    });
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
    ).rejects.toThrow('company was switched');
    expect(createTimeSheetLine).not.toHaveBeenCalled();
  });

  it.each([
    ['BC Custom API Error (400): refused', 'refused'],
    ['BC Custom API Error (504): timed out', "didn't confirm"],
    ['Failed to fetch', "didn't confirm"],
    ['Bad JSON: "BC Custom API Error (400)"', "didn't confirm"],
  ])('says whether the time may have been saved after "%s"', async (failure, shown) => {
    getResourceByEmail.mockResolvedValue({ number: 'R001' });
    getTimeSheets.mockResolvedValue([{ id: 'ts-1', number: 'TS001', openExists: true }]);
    createTimeSheetLine.mockResolvedValue({ id: 'line-9', lineNo: 9 });
    setHoursForDate.mockRejectedValueOnce(new Error(failure));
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
    ).rejects.toThrow(shown);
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

    it('counts approved time when replacing hours, without counting the old value twice', async () => {
      setHoursForDate.mockResolvedValue(undefined);
      await timeEntryService.updateEntry('line-2_2026-10-05', { hours: 21.75 });
      await expect(
        timeEntryService.updateEntry('line-2_2026-10-05', { hours: 22 })
      ).rejects.toThrow('less than 24');
      expect(setHoursForDate).toHaveBeenCalledTimes(1);
      await expect(
        timeEntryService.moveEntryDate('line-2_2026-10-06', '2026-10-05')
      ).rejects.toThrow('less than 24');
      expect(setHoursForDate).toHaveBeenCalledTimes(1);
    });

    it('blocks a new entry before creating its line', async () => {
      await expect(
        timeEntryService.createEntry({
          projectId: 'PR2',
          taskId: '100',
          userId: 'me',
          date: '2026-10-05',
          hours: 20,
          isBillable: true,
          isRunning: false,
        })
      ).rejects.toThrow('less than 24');
      expect(createTimeSheetLine).not.toHaveBeenCalled();
    });

    it.each([24, 25])(
      'checks fresh totals before submit including other lines at %i hours',
      async (total) => {
        getAllTimeSheetDetails.mockResolvedValueOnce([
          detail(1, '2026-10-05'),
          { ...detail(9, '2026-10-05'), quantity: total - 2 },
        ]);
        await expect(timeEntryService.submitTimesheet()).rejects.toThrow('less than 24');
        expect(submitTimeSheet).not.toHaveBeenCalled();
      }
    );

    it('allows overtime below 24 hours on separate days', async () => {
      getAllTimeSheetDetails.mockResolvedValueOnce(
        ['2026-10-05', '2026-10-06'].map((date) => ({ ...detail(1, date), quantity: 23.75 }))
      );
      await timeEntryService.submitTimesheet();
      expect(submitTimeSheet).toHaveBeenCalledWith('ts-2');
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

  describe('removing the last hours on a line', () => {
    const line = {
      id: 'line-1',
      timeSheetNo: 'TS002',
      lineNo: 1,
      type: 'Job',
      jobNo: 'PR1',
      jobTaskNo: '100',
      status: 'Open',
      '@odata.etag': 'loaded',
    };
    const detail = (date: string) => ({
      id: date,
      timeSheetNo: 'TS002',
      timeSheetLineNo: 1,
      date,
      quantity: 2,
    });
    const remove = () => timeEntryService.deleteEntry('line-1_2026-10-05');

    beforeEach(async () => {
      setHoursForDate.mockResolvedValue(undefined);
      deleteTimeSheetLine.mockResolvedValue(undefined);
      getTimeSheets.mockResolvedValueOnce([{ id: 'ts-2', number: 'TS002', openExists: true }]);
      getTimeSheetLines
        .mockResolvedValueOnce([line])
        .mockResolvedValueOnce([{ ...line, '@odata.etag': 'fresh' }]);
      getAllTimeSheetDetails.mockResolvedValueOnce([detail('2026-10-05')]);
      await timeEntryService.getTeammateEntries(week, teammate);
    });

    it('deletes the empty line, as just read from BC', async () => {
      await remove();
      expect(deleteTimeSheetLine).toHaveBeenCalledWith('line-1', 'fresh');
      expect(timeEntryService._currentTimesheetLines).toEqual([]);
    });

    it('keeps the line when its owner has added time to it meanwhile', async () => {
      getAllTimeSheetDetails.mockResolvedValueOnce([detail('2026-10-06')]);
      await expect(remove()).resolves.toEqual({ reload: true });
      expect(deleteTimeSheetLine).not.toHaveBeenCalled();
    });

    it('keeps the line when it changes just before the delete', async () => {
      deleteTimeSheetLine.mockRejectedValue(new Error('BC Custom API Error (412): changed'));
      await expect(remove()).resolves.toEqual({ reload: true });
      expect(timeEntryService._currentTimesheetLines).toHaveLength(1);
    });

    it('keeps an entry being saved at the same time', async () => {
      let finish: (v?: unknown) => void = () => {};
      createTimeSheetLine.mockResolvedValue({ ...line, id: 'line-2', lineNo: 2 });
      setHoursForDate.mockReturnValueOnce(new Promise((r) => (finish = r)));
      const adding = timeEntryService.createEntry({
        projectId: 'PR1',
        taskId: '100',
        userId: 'user-2',
        date: '2026-10-07',
        hours: 3,
        isBillable: true,
        isRunning: false,
      });
      await vi.waitFor(() => expect(setHoursForDate).toHaveBeenCalledTimes(1));
      await remove();
      finish();
      await adding;
      expect(timeEntryService.getCachedEntries('user-2').map((e) => e.id)).toEqual([
        'line-2_2026-10-07',
      ]);
    });
  });

  describe('copying the previous week', () => {
    const mine = { id: 'ts-1', number: 'TS001', resourceNo: 'R001', openExists: true };
    const lastWeek = { id: 'ts-0', number: 'TS000', resourceNo: 'R001', approvedExists: true };
    const line = (id: string, lineNo: number, status: string) => ({
      id,
      lineNo,
      type: 'Job',
      jobNo: 'PR1',
      jobTaskNo: '100',
      status,
    });
    const hours = (lineNo: number, date: string) => ({
      id: `d-${lineNo}-${date}`,
      timeSheetLineNo: lineNo,
      date,
      quantity: 8,
    });
    const previousWeek = new Date('2026-09-28T00:00:00');
    const copy = () => timeEntryService.copyFromPreviousWeek(previousWeek, week, 'me@example.com');

    // This week's lines and hours, then last week's: 8 hours on Monday and Tuesday
    const open = async (lines: unknown[], details: unknown[]) => {
      getResourceByEmail.mockResolvedValue({ number: 'R001' });
      getTimeSheets.mockResolvedValueOnce([mine]).mockResolvedValueOnce([lastWeek]);
      getTimeSheetLines
        .mockResolvedValueOnce(lines)
        .mockResolvedValueOnce([line('old-1', 1, 'Approved')]);
      getAllTimeSheetDetails
        .mockResolvedValueOnce(details)
        .mockResolvedValueOnce([hours(1, '2026-09-28'), hours(1, '2026-09-29')]);
      createTimeSheetLine.mockResolvedValue(line('new-9', 9, 'Open'));
      setHoursForDate.mockResolvedValue(undefined);
      await timeEntryService.getEntries(week, week, 'me@example.com');
    };

    it("writes nothing when a teammate's timesheet is opened meanwhile", async () => {
      await open([], []);
      let finish: (v: unknown) => void = () => {};
      getResourceByEmail.mockReturnValueOnce(new Promise((r) => (finish = r)));
      const copying = copy();
      timeEntryService.clearCurrent();
      timeEntryService._setCurrent(
        timeEntryService._loadSeq,
        { id: 'ts-2', number: 'TS002', resourceNo: 'R002', openExists: true } as never,
        [],
        [],
        new Map()
      );
      finish({ number: 'R001' });
      await expect(copying).resolves.toEqual([]);
      expect(createTimeSheetLine).not.toHaveBeenCalled();
      expect(setHoursForDate).not.toHaveBeenCalled();
    });

    it("refuses to copy onto a teammate's timesheet", async () => {
      getTimeSheets.mockResolvedValueOnce([{ ...mine, number: 'TS002', resourceNo: 'R002' }]);
      await timeEntryService.getTeammateEntries(week, teammate);
      getResourceByEmail.mockResolvedValue({ number: 'R001' });
      await expect(copy()).rejects.toThrow('your own timesheet');
      expect(createTimeSheetLine).not.toHaveBeenCalled();
    });

    it('checks the whole copy before writing a valid Monday and an invalid Tuesday', async () => {
      await open(
        [{ ...line('ok-1', 1, 'Approved'), jobNo: 'PR2' }],
        [{ ...hours(1, '2026-10-06'), quantity: 16 }]
      );
      await expect(copy()).rejects.toThrow('less than 24');
      expect(createTimeSheetLine).not.toHaveBeenCalled();
      expect(setHoursForDate).not.toHaveBeenCalled();
    });

    it('adds only the days without approved time', async () => {
      await open([line('ok-1', 1, 'Approved')], [hours(1, '2026-10-05')]);
      const copied = await copy();
      expect(createTimeSheetLine).toHaveBeenCalledTimes(1);
      expect(setHoursForDate.mock.calls).toEqual([['new-9', '2026-10-06', 8]]);
      expect(copied).toHaveLength(1);
    });

    it('copies both of two lines for the same project, task and day', async () => {
      await open([], []);
      getTimeSheetLines.mockReset().mockResolvedValueOnce([
        { ...line('old-1', 1, 'Approved'), description: 'Design' },
        { ...line('old-2', 2, 'Approved'), description: 'Review' },
      ]);
      getAllTimeSheetDetails.mockReset().mockResolvedValueOnce([
        { ...hours(1, '2026-09-28'), quantity: 2 },
        { ...hours(2, '2026-09-28'), quantity: 3 },
      ]);
      createTimeSheetLine
        .mockResolvedValueOnce(line('new-1', 11, 'Open'))
        .mockResolvedValueOnce(line('new-2', 12, 'Open'));
      const copied = await copy();
      expect(setHoursForDate.mock.calls).toEqual([
        ['new-1', '2026-10-05', 2],
        ['new-2', '2026-10-05', 3],
      ]);
      expect(createTimeSheetLine.mock.calls.map(([l]) => l.description)).toEqual([
        'Design',
        'Review',
      ]);
      expect(copied.map((e) => e.hours)).toEqual([2, 3]);
    });

    it.each([
      ['reuses an open line with the same notes', undefined, 'open-1', 0],
      ['leaves an open line with other notes alone', 'Support', 'new-9', 1],
    ])('%s', async (_name, description, target, created) => {
      await open([{ ...line('open-1', 1, 'Open'), description }], [hours(1, '2026-10-05')]);
      await copy();
      expect(createTimeSheetLine).toHaveBeenCalledTimes(created);
      expect(setHoursForDate.mock.calls).toEqual([[target, '2026-10-06', 8]]);
    });

    it('adds no line when all of its time is approved already', async () => {
      await open([line('ok-1', 1, 'Approved')], [hours(1, '2026-10-05'), hours(1, '2026-10-06')]);
      await copy();
      expect(createTimeSheetLine).not.toHaveBeenCalled();
      expect(setHoursForDate).not.toHaveBeenCalled();
    });
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const client = vi.hoisted(() => ({
  isExtensionInstalled: vi.fn(async () => true),
  getResources: vi.fn(),
  getTimeSheetsFrom: vi.fn(),
  getTimeSheetLinesForJob: vi.fn(),
  getTimeSheetDetailsForJob: vi.fn(),
  getJobPlanningLines: vi.fn(),
  getResourceUnitsOfMeasure: vi.fn(async () => []),
  getTimeEntries: vi.fn(async () => []),
  getJobTasks: vi.fn(async (): Promise<unknown[]> => []),
}));
vi.mock('@/services/bc/bcClient', () => ({ bcClient: client }));

import { projectDetailsService } from '@/services/bc/projectDetailsService';

// A Contoso demo project: Person A has spent 4h on task 100 in October. The plan has
// work this week and earlier (not counted), and work after this week (counted),
// some on a task and by a person with no time yet, and some in November.
const planLine = (
  jobTaskNo: string,
  number: string,
  planningDate: string,
  quantity: number,
  extra: Record<string, unknown> = {}
) => ({
  jobNo: 'PR00010',
  jobTaskNo,
  number,
  planningDate,
  quantity,
  type: 'Resource',
  lineType: 'Budget',
  unitOfMeasureCode: 'HOUR',
  unitCost: 0,
  unitPrice: 0,
  totalCost: 0,
  totalPrice: 0,
  ...extra,
});

beforeEach(() => {
  vi.clearAllMocks();
  // Wednesday 14 October 2026: this ISO week runs 12-18 October
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 14, 12));

  client.getResources.mockResolvedValue([
    { number: 'R0010', name: 'Contoso Person A' },
    { number: 'R0020', name: 'Contoso Person B' },
  ]);
  client.getTimeSheetsFrom.mockResolvedValue([{ number: 'TS001', resourceNo: 'R0010' }]);
  client.getTimeSheetLinesForJob.mockResolvedValue([
    {
      timeSheetNo: 'TS001',
      lineNo: 10000,
      type: 'Job',
      jobNo: 'PR00010',
      jobTaskNo: '100',
      totalQuantity: 4,
      status: 'Approved',
      chargeable: true,
    },
  ]);
  client.getTimeSheetDetailsForJob.mockResolvedValue([
    { timeSheetNo: 'TS001', timeSheetLineNo: 10000, date: '2026-10-05', quantity: 4 },
  ]);
  client.getJobPlanningLines.mockResolvedValue([
    // Not counted: earlier, this week, not a Budget line, not a Resource line
    planLine('100', 'R0010', '2026-10-01', 5),
    planLine('100', 'R0010', '2026-10-14', 8),
    planLine('100', 'R0020', '2026-11-09', 10, { lineType: 'Billable' }),
    planLine('100', 'MACHINE', '2026-11-09', 10, { type: 'Item' }),
    // Counted: 6 + 3 + 7 + 2 = 18
    planLine('100', 'R0010', '2026-10-26', 6),
    planLine('200', 'R0020', '2026-10-30', 3),
    planLine('200', 'R0010', '2026-11-02', 7),
    planLine('100', 'R0010', '2026-11-03', 2, {
      lineType: 'Both_x0020_Budget_x0020_and_x0020_Billable',
    }),
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

const sum = <T>(rows: T[] | undefined, value: (row: T) => number) =>
  (rows ?? []).reduce((total, row) => total + value(row), 0);

describe('project analytics Planned column', () => {
  it('splits the future planned hours by task, person and month', async () => {
    const a = await projectDetailsService.getProjectAnalytics('PR00010');

    expect(a.futurePlannedHours).toBe(18);

    const task = (no: string) => a.taskBreakdown.find((t) => t.taskNo === no)!;
    expect(task('100')).toMatchObject({ hours: 4, futurePlannedHours: 8 });
    // Task 200 has planned work but no time yet, so it gets a row of its own
    expect(task('200')).toMatchObject({ hours: 0, futurePlannedHours: 10 });
    expect(task('200').teamMembers).toEqual([
      expect.objectContaining({ resourceNo: 'R0010', hours: 0, futurePlannedHours: 7 }),
      expect.objectContaining({
        resourceNo: 'R0020',
        name: 'Contoso Person B',
        hours: 0,
        futurePlannedHours: 3,
      }),
    ]);

    const person = (no: string) => a.teamBreakdown.find((m) => m.resourceNo === no)!;
    expect(person('R0010')).toMatchObject({ hours: 4, futurePlannedHours: 15 });
    // Person B has logged nothing yet but has planned work
    expect(person('R0020')).toMatchObject({
      name: 'Contoso Person B',
      hours: 0,
      futurePlannedHours: 3,
    });
    expect(person('R0020').tasks).toEqual([
      expect.objectContaining({ taskNo: '200', futurePlannedHours: 3 }),
    ]);

    // By planning date's month: November has no time yet, but planned work
    expect(a.monthBreakdown.map((m) => [m.month, m.hours, m.futurePlannedHours])).toEqual([
      ['2026-10', 4, 9],
      ['2026-11', 0, 9],
    ]);
    const november = a.monthBreakdown[1];
    expect(november.tasks).toEqual([
      expect.objectContaining({ taskNo: '200', futurePlannedHours: 7 }),
      expect.objectContaining({ taskNo: '100', futurePlannedHours: 2 }),
    ]);
  });

  it("adds up to the Planned card's hours in every grouping, and each row to its child rows", async () => {
    const a = await projectDetailsService.getProjectAnalytics('PR00010');

    // The table's footer total, in each grouping, is the Planned card's figure
    const planned = a.futurePlannedHours;
    expect(sum(a.taskBreakdown, (t) => t.futurePlannedHours)).toBeCloseTo(planned);
    expect(sum(a.teamBreakdown, (m) => m.futurePlannedHours)).toBeCloseTo(planned);
    expect(sum(a.monthBreakdown, (m) => m.futurePlannedHours)).toBeCloseTo(planned);
    expect(sum(a.futurePlannedByResource, (r) => r.hours)).toBeCloseTo(planned);

    for (const t of a.taskBreakdown) {
      expect(sum(t.teamMembers, (m) => m.futurePlannedHours)).toBeCloseTo(t.futurePlannedHours);
    }
    for (const m of a.teamBreakdown) {
      expect(sum(m.tasks, (t) => t.futurePlannedHours)).toBeCloseTo(m.futurePlannedHours);
    }
    for (const m of a.monthBreakdown) {
      expect(sum(m.tasks, (t) => t.futurePlannedHours)).toBeCloseTo(m.futurePlannedHours);
    }

    // Rows added for planned work bring no time: the Spent Total is unchanged
    for (const rows of [a.taskBreakdown, a.teamBreakdown, a.monthBreakdown]) {
      expect(sum(rows, (r: { hours: number }) => r.hours)).toBe(a.hoursSpent);
    }
  });

  it("names a task with planned work but no time from BC's task list", async () => {
    client.getJobTasks.mockResolvedValue([
      { jobTaskNo: '100', description: 'Design', jobTaskType: 'Posting' },
      { jobTaskNo: '200', description: 'Build', jobTaskType: 'Posting' },
    ]);
    const a = await projectDetailsService.getProjectAnalytics('PR00010');

    expect(a.taskBreakdown.find((t) => t.taskNo === '200')?.description).toBe('Build');
    const personB = a.teamBreakdown.find((m) => m.resourceNo === 'R0020');
    expect(personB?.tasks?.[0].description).toBe('Build');
  });

  it('adds no row for a planned line with no hours', async () => {
    client.getJobPlanningLines.mockResolvedValue([
      planLine('100', 'R0010', '2026-10-26', 6),
      planLine('300', 'R0020', '2026-12-07', 0),
    ]);
    const a = await projectDetailsService.getProjectAnalytics('PR00010');

    expect(a.futurePlannedHours).toBe(6);
    expect(a.taskBreakdown.map((t) => t.taskNo)).toEqual(['100']);
    expect(a.teamBreakdown.map((m) => m.resourceNo)).toEqual(['R0010']);
    expect(a.monthBreakdown.map((m) => m.month)).toEqual(['2026-10']);
  });

  it('keeps task and person codes containing "|" apart', async () => {
    // BC codes can contain "|": ("A|B", "C") and ("A", "B|C") must not share a child row
    client.getResources.mockResolvedValue([
      { number: 'C', name: 'Contoso Person C' },
      { number: 'B|C', name: 'Contoso Person D' },
    ]);
    client.getJobPlanningLines.mockResolvedValue([
      planLine('A|B', 'C', '2026-10-26', 5),
      planLine('A', 'B|C', '2026-10-27', 2),
    ]);
    const a = await projectDetailsService.getProjectAnalytics('PR00010');

    const task = (no: string) => a.taskBreakdown.find((t) => t.taskNo === no)!;
    expect(task('A|B').teamMembers).toEqual([
      expect.objectContaining({ resourceNo: 'C', futurePlannedHours: 5 }),
    ]);
    expect(task('A').teamMembers).toEqual([
      expect.objectContaining({ resourceNo: 'B|C', futurePlannedHours: 2 }),
    ]);

    const person = (no: string) => a.teamBreakdown.find((m) => m.resourceNo === no)!;
    expect(person('C').tasks).toEqual([
      expect.objectContaining({ taskNo: 'A|B', futurePlannedHours: 5 }),
    ]);
    expect(person('B|C').tasks).toEqual([
      expect.objectContaining({ taskNo: 'A', futurePlannedHours: 2 }),
    ]);

    const october = a.monthBreakdown.find((m) => m.month === '2026-10')!;
    expect(october.futurePlannedHours).toBe(7);
    expect(
      Object.fromEntries((october.tasks ?? []).map((t) => [t.taskNo, t.futurePlannedHours]))
    ).toMatchObject({ 'A|B': 5, A: 2 });
  });

  it('shows no planned hours and adds no rows when nothing is planned after this week', async () => {
    client.getJobPlanningLines.mockResolvedValue([planLine('100', 'R0010', '2026-10-14', 8)]);
    const a = await projectDetailsService.getProjectAnalytics('PR00010');

    expect(a.futurePlannedHours).toBe(0);
    expect(a.taskBreakdown).toEqual([
      expect.objectContaining({ taskNo: '100', hours: 4, futurePlannedHours: 0 }),
    ]);
    expect(a.teamBreakdown).toEqual([
      expect.objectContaining({ resourceNo: 'R0010', hours: 4, futurePlannedHours: 0 }),
    ]);
    expect(a.monthBreakdown).toEqual([
      expect.objectContaining({ month: '2026-10', hours: 4, futurePlannedHours: 0 }),
    ]);
  });
  it('names planned-only internal tasks and falls back to their codes', async () => {
    client.getJobPlanningLines.mockResolvedValue([planLine('200', 'R0010', '2026-10-26', 5)]);
    client.getJobTasks
      .mockResolvedValueOnce([{ jobTaskNo: '200', description: 'Build' }])
      .mockRejectedValueOnce(new Error('offline'));
    for (const description of ['Build', '200']) {
      const a = await projectDetailsService.getProjectAnalytics('PR00010', true);
      expect(a.taskBreakdown.find((t) => t.taskNo === '200')?.description).toBe(description);
    }
  });
});

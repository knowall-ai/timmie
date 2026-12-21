import { describe, expect, it, vi } from 'vitest';
import { loadMonthlyReport } from '@/services/bc/monthlyReport';
import { bumpCompanyGeneration } from '@/hooks/companyScope';
import { bcClient } from '@/services/bc/bcClient';

vi.mock('@/services/bc/projectService', () => ({
  projectService: {
    getProjectsByNumber: async () =>
      new Map([
        ['C', { billToCustomerNo: 'Contoso' }],
        ['I', { billToCustomerNo: '' }],
      ]),
  },
}));

vi.mock('@/services/bc/bcClient', () => ({
  bcClient: {
    forCurrentCompany() {
      return this;
    },
    getResources: vi.fn(async () => [
      { number: 'other', type: 'Person', useTimeSheet: true, timeSheetOwnerUserId: 'DEMO' },
      {
        number: 'private',
        type: 'Person',
        useTimeSheet: true,
        timeSheetOwnerUserId: 'DEMO',
        privacyBlocked: true,
      },
    ]),
    getResourceForCurrentUser: vi.fn(async () => ({
      number: 'me',
      weeklyCapacitySet: true,
      weeklyCapacityHours: 30,
    })),
    getResourceUnitsOfMeasure: async () => [
      { resourceNo: 'me', code: 'DAY', qtyPerUnitOfMeasure: 7.5 },
    ],
    getTimeSheetsStartingBetween: vi.fn(async () => [
      {
        number: 'last',
        resourceNo: 'me',
        startingDate: '2026-12-28',
        endingDate: '2027-01-03',
        approvedExists: true,
        openExists: true,
      },
      {
        number: 'other',
        resourceNo: 'other',
        startingDate: '2026-11-30',
        endingDate: '2026-12-06',
      },
      {
        number: 'first',
        resourceNo: 'me',
        startingDate: '2026-11-30',
        endingDate: '2026-12-06',
        approvedExists: true,
      },
    ]),
    getJobTasks: vi.fn(async () =>
      ['Admin', 'Absence - Holiday', 'Absence - Sickness', 'Absence - General leave'].map(
        (description, i) => ({ jobTaskNo: String(i), description })
      )
    ),
    getTimeSheetLines: vi.fn(async () => [
      { lineNo: 1, type: 'Job', jobNo: 'C' },
      ...[0, 1, 2, 3].map((i) => ({
        lineNo: i + 2,
        type: 'Job',
        jobNo: 'I',
        jobTaskNo: String(i),
      })),
      { lineNo: 6, type: 'Absence', description: 'Sick leave' },
      { lineNo: 7, type: 'Job', jobNo: 'C', chargeable: false },
    ]),
    getAllTimeSheetDetails: vi.fn(async (no: string) => {
      const row = (date: string, timeSheetLineNo: number, quantity: number) => ({
        date,
        timeSheetLineNo,
        quantity,
      });
      return no === 'first'
        ? [
            row('2026-11-30', 2, 7),
            row('2026-12-01', 1, 6),
            row('2026-12-02', 3, 7.5),
            row('2026-12-03', 4, 3.75),
            row('2026-12-04', 5, 1),
          ]
        : [
            row('2026-12-28', 6, 2),
            row('2026-12-29', 7, 2),
            row('2026-12-30', 2, 1),
            row('2026-12-31', 1, 3),
            row('2027-01-01', 1, 8),
          ];
    }),
  },
}));

describe('personal monthly report', () => {
  it('retains whole weeks and approvals but counts only in-month work and leave in the totals', async () => {
    const data = await loadMonthlyReport('demo@example.invalid', new Date(2026, 11, 1));
    expect(bcClient.getTimeSheetsStartingBetween).toHaveBeenCalledWith(
      '2026-11-25',
      '2026-12-31',
      'me'
    );
    expect(bcClient.getTimeSheetLines).toHaveBeenCalledTimes(2);
    expect(bcClient.getJobTasks).toHaveBeenCalledTimes(1);
    expect(data).toMatchObject({
      worked: 12,
      billable: 9,
      holiday: 7.5,
      sick: 5.75,
      other: 1,
      capacity: { hours: 30, hoursPerDay: 7.5 },
      incomplete: false,
    });
    expect(data?.weeks).toMatchObject([
      { number: 'first', status: 'Approved', worked: 13, billable: 6 },
      { number: 'last', status: 'Mixed', worked: 14, billable: 11 },
    ]);
    expect(data?.weeks[0].days.map((d) => d.inMonth)).toEqual([
      false,
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(data?.weeks[1].days.map((d) => d.inMonth)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
    ]);
  });
  it('never requests unfiltered sheets without a linked resource', async () => {
    vi.clearAllMocks();
    vi.mocked(bcClient.getResourceForCurrentUser).mockResolvedValueOnce(null);
    expect(await loadMonthlyReport('demo@example.invalid', new Date())).toBeNull();
    expect(bcClient.getTimeSheetsStartingBetween).not.toHaveBeenCalled();
  });
});

describe('monthly reports from Team', () => {
  it('stops before loading sheets when the company changes during resource lookup', async () => {
    vi.clearAllMocks();
    const pending = loadMonthlyReport('demo@example.invalid', new Date(), 'OTHER');
    bumpCompanyGeneration();
    await expect(pending).rejects.toThrow(/Company changed/);
    expect(bcClient.getTimeSheetsStartingBetween).not.toHaveBeenCalled();
  });
  it.each(['getResources', 'getTimeSheetsStartingBetween'] as const)(
    'stops when Business Central denies %s without falling back to self',
    async (method) => {
      vi.clearAllMocks();
      const denied = new Error('BC Custom API Error (403)');
      vi.mocked(bcClient[method]).mockRejectedValueOnce(denied);
      await expect(
        loadMonthlyReport('demo@example.invalid', new Date(2026, 11, 1), 'OTHER')
      ).rejects.toBe(denied);
      expect(bcClient.getResourceForCurrentUser).not.toHaveBeenCalled();
      expect(bcClient.getTimeSheetLines).not.toHaveBeenCalled();
      expect(bcClient.getAllTimeSheetDetails).not.toHaveBeenCalled();
    }
  );
  it('only requests details from the selected resource’s visible sheets', async () => {
    vi.clearAllMocks();
    const report = await loadMonthlyReport('demo@example.invalid', new Date(2026, 11, 1), 'OTHER');
    expect(bcClient.getResourceForCurrentUser).not.toHaveBeenCalled();
    expect(bcClient.getTimeSheetsStartingBetween).toHaveBeenCalledWith(
      '2026-11-25',
      '2026-12-31',
      'other'
    );
    expect(report?.weeks.map((w) => w.number)).toEqual(['other']);
    expect(bcClient.getTimeSheetLines).toHaveBeenCalledTimes(1);
    expect(bcClient.getTimeSheetLines).toHaveBeenCalledWith('other');
  });
  it.each(['', 'unknown', 'private'])(
    'rejects unavailable resource "%s" without falling back to self',
    async (value) => {
      vi.clearAllMocks();
      expect(await loadMonthlyReport('demo@example.invalid', new Date(), value)).toBeNull();
      expect(bcClient.getResourceForCurrentUser).not.toHaveBeenCalled();
      expect(bcClient.getTimeSheetsStartingBetween).not.toHaveBeenCalled();
    }
  );
});

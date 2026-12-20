import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MonthlyReport } from '@/components/reports/MonthlyReport';
import { PrintButton } from '@/components/reports/PrintButton';

vi.mock('@/hooks', () => ({ useCompanyBillableDefault: () => 80 }));
vi.mock('@/services/bc/monthlyReport', () => ({
  loadMonthlyReport: async () => {
    const hours = { worked: 10, billable: 8, holiday: 0, other: 0, sick: 0 };
    return {
      ...hours,
      resource: { name: 'Alex Demo', billableTargetSet: false },
      capacity: { hours: 10, hoursPerDay: 5 },
      weeks: [0, 1].map((i) => ({
        ...hours,
        number: 'TS-' + i,
        status: i ? 'Open' : 'Approved',
        worked: i ? 0 : 10,
        billable: i ? 0 : 8,
        days: Array.from({ length: 7 }, (_, day) => ({
          ...hours,
          key: String(day),
          inMonth: true,
          date: new Date(2026, 11, 7 + i * 7 + day),
        })),
      })),
    };
  },
}));

describe('Monthly report presentation', () => {
  it('shows the owner and every weekly gauge before expanding any days', async () => {
    render(
      <MonthlyReport
        month={new Date(2026, 11, 1)}
        username="demo@example.invalid"
        photo="/avatar.png"
      />
    );
    expect(await screen.findByRole('heading', { name: 'Alex Demo' })).toBeVisible();
    const photo = screen.getByAltText('Alex Demo’s profile photo');
    expect(photo).toBeVisible();
    expect(screen.getAllByRole('img', { name: /80% billable/ })).toHaveLength(2);
    const cards = screen.getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText('Approved')).toBeVisible();
    expect(within(cards[1]).getByRole('img', { name: /No hours worked/ })).toBeVisible();
    expect(screen.queryByText('Mon 7')).toBeNull();
    const toggle = within(cards[0]).getByRole('button');
    fireEvent.click(toggle);
    expect(screen.getByText('Mon 7')).toBeVisible();
    expect(within(cards[1]).getByRole('button')).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(screen.queryByText('Mon 7')).toBeNull();
    fireEvent.error(photo);
    expect(screen.queryByAltText('Alex Demo’s profile photo')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Alex Demo' })).toBeVisible();
  });
  it('opens the browser print dialog for PDF output', () => {
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    render(<PrintButton label="Print / Save as PDF" />);
    fireEvent.click(screen.getByRole('button', { name: 'Print / Save as PDF' }));
    expect(print).toHaveBeenCalledOnce();
    print.mockRestore();
  });
});

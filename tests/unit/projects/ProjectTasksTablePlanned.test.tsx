import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';

const status = (hours: number, futurePlannedHours: number) => ({
  hours,
  postedHours: 0,
  approvedHours: hours,
  submittedHours: 0,
  unsubmittedHours: 0,
  pendingHours: 0,
  futurePlannedHours,
});

// A Contoso demo project: 4h spent on task 100; 18h still planned, 10h of it on task 200
const analytics = vi.hoisted(() => ({}) as Record<string, unknown>);
Object.assign(analytics, {
  futurePlannedHours: 18,
  firstEntryDate: '2026-10-05',
  lastEntryDate: '2026-10-05',
  taskBreakdown: [
    {
      taskNo: '100',
      description: 'Design',
      ...status(4, 8),
      teamMembers: [{ resourceNo: 'R0010', name: 'Contoso Person A', ...status(4, 8) }],
    },
    {
      taskNo: '200',
      description: 'Build',
      ...status(0, 10),
      teamMembers: [
        { resourceNo: 'R0010', name: 'Contoso Person A', ...status(0, 7) },
        { resourceNo: 'R0020', name: 'Contoso Person B', ...status(0, 3) },
      ],
    },
  ],
  teamBreakdown: [
    { resourceNo: 'R0010', name: 'Contoso Person A', ...status(4, 15), tasks: [] },
    { resourceNo: 'R0020', name: 'Contoso Person B', ...status(0, 3), tasks: [] },
  ],
  monthBreakdown: [
    { month: '2026-10', ...status(4, 9), tasks: [] },
    { month: '2026-11', ...status(0, 9), tasks: [] },
  ],
});

vi.mock('@/hooks/useProjectDetailsStore', () => ({
  useProjectDetailsStore: (select?: (state: { analytics: typeof analytics }) => unknown) =>
    select
      ? select({ analytics })
      : {
          analytics,
          tasks: [
            { id: 't1', code: '100', name: 'Design' },
            { id: 't2', code: '200', name: 'Build' },
          ],
          project: { code: 'PR00010' },
          isLoadingAnalytics: false,
        },
}));
vi.mock('@/hooks/useCompanyPath', () => ({ useCompanyPath: () => (path: string) => path }));
vi.mock('@/hooks/useCompanyStore', () => {
  const state = { selectedCompany: { name: 'CRONUS UK Ltd.' } };
  // Other stores subscribe to company changes when they load
  const useCompanyStore = Object.assign(() => state, {
    getState: () => state,
    subscribe: () => () => {},
  });
  return { useCompanyStore };
});
vi.mock('@/services/auth', () => ({
  useAuth: () => ({ account: null }),
  resolveResourceIdentity: vi.fn(),
}));
vi.mock('@/services/bc', () => ({ bcClient: { getResources: vi.fn(async () => []) } }));

import { ProjectTasksTable } from '@/components/projects/ProjectTasksTable';

const footerCells = () =>
  within(document.querySelector('tfoot')!)
    .getAllByRole('cell')
    .map((c) => c.textContent);

describe('ProjectTasksTable Planned column', () => {
  it('shows Spent Days and Planned, with the planned hours totalled in every grouping', () => {
    render(<ProjectTasksTable />);

    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual([
      'Task',
      'Posted',
      'Approved',
      'Submitted',
      'Unsubmitted',
      'Spent Days',
      'Planned',
    ]);
    // Total, the five spent columns, then Planned: the Planned card's 18h
    expect(footerCells()).toEqual(['Total', '-', '0.5d', '-', '-', '0.5d', '2.3d']);

    // A task with planned work but no time yet shows its planned hours, with no spent time
    const build = screen.getByText('Build').closest('tr')!;
    const cells = within(build).getAllByRole('cell');
    expect(cells.at(-2)!.textContent).toBe('0.0d');
    expect(cells.at(-1)!.textContent).toBe('1.3d');
    // Planned work isn't entries, so planned hours don't link to Reports
    expect(within(cells.at(-1)!).queryByRole('link')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'By Person' }));
    expect(footerCells().at(-1)).toBe('2.3d');
    fireEvent.click(screen.getByRole('button', { name: 'By Month' }));
    expect(footerCells().at(-1)).toBe('2.3d');
    expect(screen.getByText('November 2026')).toBeInTheDocument();
  });

  it('sorts by planned hours', () => {
    render(<ProjectTasksTable />);
    fireEvent.click(screen.getByRole('button', { name: 'Planned' }));
    const firstRow = screen.getAllByRole('row')[1];
    expect(firstRow).toHaveTextContent('Build');
  });
});

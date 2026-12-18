import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TimeEntryModal } from '@/components/timesheet/TimeEntryModal';

const projects = [
  {
    id: 'p1',
    code: 'PR00010',
    name: 'Support',
    customerNo: 'C00010',
    customerName: 'Adatum Corporation',
    status: 'active',
    tasks: [{ id: 't1', code: '100', name: 'Support' }],
  },
  {
    id: 'p2',
    code: 'PR00020',
    name: 'Portal',
    customerNo: 'C00280',
    customerName: 'Contoso Ltd',
    status: 'active',
    tasks: [{ id: 't2', code: '200', name: 'Build' }],
  },
  {
    // Same customer number as p2 under a different name: one customer, not two
    id: 'p3',
    code: 'PR00030',
    name: 'Hosting',
    customerNo: 'C00280',
    customerName: 'Contoso Limited',
    status: 'active',
    tasks: [{ id: 't3', code: '300', name: 'Run' }],
  },
  {
    // Completed: not in the project dropdown
    id: 'p4',
    code: 'PR00040',
    name: 'Old support block',
    customerNo: 'C00280',
    customerName: 'Contoso Ltd',
    status: 'completed',
    tasks: [{ id: 't4', code: '400', name: 'Support block' }],
  },
];

const updateEntry = vi.fn();
const deleteEntry = vi.fn();
const addEntry = vi.fn();
const entries: { id: string; date: string; hours: number }[] = [];

vi.mock('@/hooks', () => ({
  useProjectsStore: () => ({
    projects,
    selectedProject: null,
    selectedTask: null,
    selectProject: vi.fn(),
    selectTask: vi.fn(),
  }),
  useTimeEntriesStore: () => ({
    addEntry,
    updateEntry,
    deleteEntry,
    entries,
  }),
  useSettingsStore: () => ({}),
}));
vi.mock('@/services/auth', () => ({ useAuth: () => ({ account: null }) }));
vi.mock('@/services/bc/bcClient', () => ({
  bcClient: { isExtensionInstalled: () => Promise.resolve(true) },
}));

const open = (prefill: {
  key: string;
  projectCode?: string;
  taskCode?: string;
  hours?: number;
  notes?: string;
}) =>
  render(
    <TimeEntryModal
      isOpen
      onClose={() => {}}
      date="2026-10-06"
      entry={null}
      weekStart={new Date('2026-10-05')}
      prefill={prefill}
    />
  );

const customerSelect = () => screen.getAllByRole('combobox')[1] as HTMLSelectElement;

describe('TimeEntryModal from a suggestion', () => {
  it('leaves the customer unselected when the suggestion has no project', () => {
    open({ key: 's1', hours: 0.75, notes: 'Meeting: Contoso intro' });
    // Adatum sorts first: the old code picked it
    expect([...customerSelect().options].map((o) => o.value)).toContain('no:C00010');
    expect(customerSelect().value).toBe('');
  });

  it("selects the project's customer when the suggestion has a project", () => {
    open({ key: 's2', projectCode: 'PR00020', taskCode: '200', hours: 1 });
    expect(customerSelect().value).toBe('no:C00280');
  });

  it('lists a customer number once even when its projects carry different names', () => {
    open({ key: 's3', projectCode: 'PR00030', taskCode: '300', hours: 1 });
    const options = [...customerSelect().options].filter((o) => o.value);
    expect(options.map((o) => o.value)).toEqual(['no:C00010', 'no:C00280']);
    expect(customerSelect().value).toBe('no:C00280');
  });

  it("doesn't pre-fill an inactive project the dropdown can't show", () => {
    // The dropdown would show another project while the form saved the hidden inactive one
    open({ key: 's4', projectCode: 'PR00040', taskCode: '400', hours: 0.25 });
    const [, customer, project, task] = screen.getAllByRole('combobox') as HTMLSelectElement[];
    expect(customer.value).toBe('no:C00280');
    expect(project.value).toBe('');
    expect([...task.options].map((o) => o.value)).not.toContain('t4');
  });
});

describe('TimeEntryModal for a new manual entry', () => {
  it('leaves the customer unselected instead of defaulting to the first customer', () => {
    render(
      <TimeEntryModal
        isOpen
        onClose={() => {}}
        date="2026-10-09"
        entry={null}
        weekStart={new Date('2026-10-05')}
      />
    );
    expect([...customerSelect().options].map((o) => o.value)).toContain('no:C00010');
    expect(customerSelect().value).toBe('');
  });
});

describe('Time entry duration', () => {
  it('blocks exactly 24 hours across tasks and clears the error at 23h 45m', () => {
    entries.push({ id: 'other', date: '2026-10-06', hours: 23 });
    try {
      open({ key: 'daily', projectCode: 'PR00020', taskCode: '200', hours: 1 });
      expect(screen.getByRole('alert')).toHaveTextContent('less than 24 hours');
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
      fireEvent.change(screen.getByLabelText('Hours'), { target: { value: '0' } });
      fireEvent.change(screen.getByLabelText('Minutes'), { target: { value: '45' } });
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    } finally {
      entries.length = 0;
    }
  });
  it('explains a zero update and keeps the entry until a valid edit is submitted', async () => {
    const onClose = vi.fn();
    render(
      <TimeEntryModal
        isOpen
        onClose={onClose}
        date="2026-10-06"
        weekStart={new Date('2026-10-05')}
        entry={{
          id: 'line_2026-10-06',
          date: '2026-10-06',
          userId: 'teammate',
          projectId: 'PR00020',
          taskId: '200',
          hours: 0.5,
          isBillable: true,
          isRunning: false,
          createdAt: '',
          updatedAt: '',
        }}
      />
    );
    const minutes = screen.getByLabelText('Minutes');
    fireEvent.change(minutes, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    expect(screen.getByRole('alert')).toHaveTextContent('trash icon');
    expect(minutes).toHaveAccessibleDescription(/Enter at least 15 minutes/);
    expect(onClose).not.toHaveBeenCalled();
    expect(updateEntry).not.toHaveBeenCalled();
    expect(deleteEntry).not.toHaveBeenCalled();
    fireEvent.change(minutes, { target: { value: '15' } });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Update' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(updateEntry).toHaveBeenCalledWith('line_2026-10-06', { hours: 0.25 });
  });

  it('explains a blank duration on save without suggesting deletion', () => {
    open({ key: 'blank', projectCode: 'PR00020', taskCode: '200' });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toBe('Enter at least 15 minutes.');
    expect(addEntry).not.toHaveBeenCalled();
  });
});

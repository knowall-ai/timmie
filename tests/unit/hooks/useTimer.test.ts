import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';

const addEntry = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());
const bc = vi.hoisted(() => ({ environment: 'Sandbox', companyId: 'company-1' }));

vi.mock('react-hot-toast', () => ({ default: { error: toastError } }));
vi.mock('@/services/bc/bcClient', () => ({ bcClient: bc }));
vi.mock('@/services/auth', () => ({
  useAuth: () => ({ account: { username: 'me@example.com' } }),
}));
vi.mock('@/hooks/useTimeEntriesStore', () => ({
  useTimeEntriesStore: (pick: (s: unknown) => unknown) => pick({ addEntry }),
}));
vi.mock('@/hooks/useProjectsStore', () => ({
  useProjectsStore: (pick: (s: unknown) => unknown) =>
    pick({
      projects: [{ id: 'PR1', name: 'Demo', tasks: [{ id: '100', isBillable: true }] }],
    }),
}));

import { useTimer } from '@/hooks/useTimer';
import { useTimerStore } from '@/hooks/useTimerStore';
import { UnconfirmedSaveError } from '@/utils/bcErrors';

const stop = async () => {
  const { result } = renderHook(() => useTimer('me'));
  await act(async () => {
    await result.current.stop();
  });
};

describe('useTimer when stopping', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    bc.companyId = 'company-1';
    useTimerStore.getState().resumeTimer({
      projectId: 'PR1',
      taskId: '100',
      notes: 'Design',
      elapsedSeconds: 5400,
    });
  });

  it('saves the time and clears the timer', async () => {
    addEntry.mockResolvedValue({ id: 'x' });
    await stop();
    expect(addEntry.mock.calls[0][0]).toMatchObject({ hours: 1.5, notes: 'Design' });
    expect(addEntry.mock.calls[0][1]).toEqual({ ownTimesheetEmail: 'me@example.com' });
    expect(useTimerStore.getState().isRunning).toBe(false);
    expect(toastError).not.toHaveBeenCalled();
  });

  it('keeps the timer and its time when the save fails', async () => {
    addEntry.mockRejectedValue(new Error('Sign in again to save timed time.'));
    await stop();
    const timer = useTimerStore.getState();
    expect(timer).toMatchObject({ isRunning: true, projectId: 'PR1', notes: 'Design' });
    expect(timer.elapsedSeconds).toBeGreaterThanOrEqual(5400);
    expect(toastError).toHaveBeenCalledWith(expect.stringContaining('Sign in again'));
  });

  it("doesn't resume a timer whose time may already be saved", async () => {
    addEntry.mockRejectedValue(new UnconfirmedSaveError());
    await stop();
    expect(useTimerStore.getState().isRunning).toBe(false);
    expect(toastError.mock.calls[0][0]).toContain('1.5 hours on Demo');
  });

  it("doesn't restart the timer when another was started and stopped meanwhile", async () => {
    addEntry.mockImplementation(async () => {
      useTimerStore.getState().startTimer('PR1', '100');
      useTimerStore.getState().stopTimer();
      throw new Error('refused');
    });
    await stop();
    expect(useTimerStore.getState().isRunning).toBe(false);
    expect(toastError.mock.calls[0][0]).toContain('1.5 hours on Demo');
  });

  it("doesn't carry the timer into another company, but says what wasn't saved", async () => {
    addEntry.mockImplementation(async () => {
      bc.companyId = 'company-2';
      throw new Error('The company was switched.');
    });
    await stop();
    expect(useTimerStore.getState().isRunning).toBe(false);
    expect(toastError.mock.calls[0][0]).toContain('1.5 hours on Demo');
  });
});

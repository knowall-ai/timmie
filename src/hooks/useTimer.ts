import { useEffect, useCallback } from 'react';
import toast from 'react-hot-toast';
import { useTimerStore } from './useTimerStore';
import { useTimeEntriesStore } from './useTimeEntriesStore';
import { useProjectsStore } from './useProjectsStore';
import { activeCompanyKey } from './companyScope';
import { formatDate, secondsToHours } from '@/utils';
import { useAuth } from '@/services/auth';
import { UnconfirmedSaveError } from '@/utils/bcErrors';
import { bcErrorText } from '@/utils/projectSourceLinks';

export function useTimer(userId: string) {
  const timer = useTimerStore();
  const addEntry = useTimeEntriesStore((state) => state.addEntry);
  const projects = useProjectsStore((state) => state.projects);
  // The timer's time always goes to the user's own timesheet, found by their email
  const { account } = useAuth();
  const userEmail = account?.username || '';

  // Tick interval for updating elapsed time
  useEffect(() => {
    let interval: NodeJS.Timeout | null = null;

    if (timer.isRunning) {
      interval = setInterval(() => {
        timer.tick();
      }, 1000);
    }

    return () => {
      if (interval) {
        clearInterval(interval);
      }
    };
  }, [timer.isRunning, timer.tick]);

  const start = useCallback(
    (projectId: string, taskId: string, notes?: string) => {
      if (timer.isRunning) {
        // Stop current timer first
        stop();
      }
      timer.startTimer(projectId, taskId, notes);
    },
    [timer]
  );

  const stop = useCallback(async () => {
    if (!timer.isRunning) return null;

    const company = activeCompanyKey();
    const stopped = timer.stopTimer();
    const { projectId, taskId, notes, elapsedSeconds } = stopped;

    if (!projectId || !taskId || elapsedSeconds < 60) {
      // Don't save entries less than 1 minute
      return null;
    }

    const project = projects.find((p) => p.id === projectId);
    const task = project?.tasks.find((t) => t.id === taskId);

    if (!project || !task) return null;

    // Create time entry from timer
    const hours = Number(secondsToHours(elapsedSeconds).toFixed(2));
    // Whether another timer is started while this saves, even one stopped again since
    let startedAnother = false;
    const unsubscribe = useTimerStore.subscribe((state) => {
      if (state.isRunning) startedAnother = true;
    });
    try {
      return await addEntry(
        {
          projectId,
          taskId,
          userId,
          date: formatDate(new Date()),
          hours,
          notes,
          isBillable: task.isBillable,
          isRunning: false,
        },
        { ownTimesheetEmail: userEmail }
      );
    } catch (error) {
      const reason = bcErrorText(error, "The timer's time couldn't be saved.");
      // It may be saved already, and stopping again would record it twice
      if (error instanceof UnconfirmedSaveError) {
        toast.error(`${reason} The timer had ${hours} hours on ${project.name}.`, {
          duration: Infinity,
        });
        return null;
      }
      // Keep the time, unless another timer has started or the company was switched (the
      // project belongs to the old one): then say how much there is to add by hand
      if (!startedAnother && activeCompanyKey() === company) {
        timer.resumeTimer(stopped);
        toast.error(`${reason} Your timer is still running, so no time is lost.`);
      } else {
        toast.error(`${reason} ${hours} hours on ${project.name} weren't saved.`, {
          duration: 15000,
        });
      }
      return null;
    } finally {
      unsubscribe();
    }
  }, [timer, addEntry, projects, userId, userEmail]);

  const updateNotes = useCallback(
    (notes: string) => {
      timer.updateNotes(notes);
    },
    [timer]
  );

  return {
    isRunning: timer.isRunning,
    projectId: timer.projectId,
    taskId: timer.taskId,
    notes: timer.notes,
    elapsedSeconds: timer.elapsedSeconds,
    start,
    stop,
    updateNotes,
  };
}

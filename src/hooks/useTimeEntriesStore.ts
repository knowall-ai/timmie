import { create } from 'zustand';
import type { TimeEntry, WeekData, Teammate, BCTimeSheet, TimesheetDisplayStatus } from '@/types';
import {
  timeEntryService,
  NoResourceError,
  NoTimesheetError,
  TimesheetNotEditableError,
  ExtensionNotInstalledError,
  bcClient,
} from '@/services/bc';
import { getWeekStart, getWeekEnd } from '@/utils';
import { format, parseISO } from 'date-fns';
import { activeCompanyKey, setIfSameCompany } from './companyScope';

interface TimeEntriesStore {
  entries: TimeEntry[];
  currentWeekStart: Date;
  isLoading: boolean;
  error: string | null;

  // Timesheet state
  currentTimesheet: BCTimeSheet | null;
  timesheetStatus: TimesheetDisplayStatus | null;
  noTimesheetExists: boolean;
  noResourceExists: boolean;
  extensionNotInstalled: boolean;
  userEmail: string | null;
  // Whose timesheet is loaded: a teammate's (edits by their approver go to it), or null for
  // the user's own. Set when a load starts, so it always names the week being shown.
  viewedTeammate: Teammate | null;
  // Resource the missing timesheet would belong to, so it can be created from the UI
  missingTimesheetResourceNo: string | null;
  // Week the missing timesheet is for, captured with the resource so Create can't drift
  missingTimesheetWeek: Date | null;
  // When the current timesheet last changed: BC's latest timestamp when loaded, moved to
  // "now" by edits made here (compared with the agent's review to tell it's out of date)
  timesheetVersionStamp: string | null;

  // Entry operations
  fetchWeekEntries: (userId: string, weekStart?: Date) => Promise<void>;
  fetchTeammateEntries: (teammate: Teammate, weekStart?: Date) => Promise<void>;
  addEntry: (
    entry: Omit<
      TimeEntry,
      'id' | 'createdAt' | 'updatedAt' | 'bcTimeSheetLineId' | 'bcTimeSheetNo' | 'lineStatus'
    >,
    // Always the signed-in user's own timesheet (the timer), even while a teammate's is shown
    options?: { ownTimesheetEmail?: string }
  ) => Promise<TimeEntry>;
  updateEntry: (entryId: string, updates: Partial<TimeEntry>) => Promise<void>;
  moveEntryDate: (entryId: string, newDate: string) => Promise<void>;
  deleteEntry: (entryId: string) => Promise<void>;
  clearEntries: () => void;
  copyPreviousWeek: (userId: string) => Promise<void>;

  // Week navigation
  navigateToWeek: (direction: 'prev' | 'next') => void;
  goToCurrentWeek: () => void;
  goToDate: (date: Date) => void;

  // Timesheet operations
  createTimesheet: () => Promise<void>;
  submitTimesheet: () => Promise<void>;
  reopenTimesheet: () => Promise<void>;
  isTimesheetEditable: () => boolean;

  // Computed values
  getWeekData: () => WeekData;
  getEntriesForDay: (date: string) => TimeEntry[];
  getTotalHours: () => number;
  getDailyTotals: () => { [date: string]: number };
}

// Latest week/person load, so a slower earlier one can't overwrite its result
let weekFetchSeq = 0;

/** Reload whichever week is on screen (yours or a teammate's); a failure here is non-fatal. */
async function reloadShownWeek(get: () => TimeEntriesStore): Promise<void> {
  const { viewedTeammate, userEmail, currentWeekStart } = get();
  try {
    if (viewedTeammate) await get().fetchTeammateEntries(viewedTeammate, currentWeekStart);
    else if (userEmail) await get().fetchWeekEntries(userEmail, currentWeekStart);
  } catch {
    // the status shown already came from the action itself
  }
}

/**
 * For a save that may finish after another week or person was opened. Call it before saving;
 * the result reloads the week if it's the same person's, in the same company, back on screen:
 * the load that brought it back may have read BC before the save landed.
 */
function reloaderForShownWeek(get: () => TimeEntriesStore): () => Promise<void> {
  const key = () => {
    const { viewedTeammate, currentWeekStart } = get();
    return [
      activeCompanyKey(),
      viewedTeammate?.resourceNo ?? '',
      currentWeekStart.getTime(),
    ].join();
  };
  const started = key();
  return async () => {
    if (key() === started) await reloadShownWeek(get);
  };
}

export const useTimeEntriesStore = create<TimeEntriesStore>((set, get) => ({
  entries: [],
  currentWeekStart: getWeekStart(new Date()),
  isLoading: false,
  error: null,

  // Timesheet state
  currentTimesheet: null,
  timesheetStatus: null,
  noTimesheetExists: false,
  noResourceExists: false,
  extensionNotInstalled: false,
  userEmail: null,
  viewedTeammate: null,
  missingTimesheetResourceNo: null,
  missingTimesheetWeek: null,
  timesheetVersionStamp: null,

  fetchWeekEntries: async (userId: string, weekStart?: Date) => {
    const week = weekStart || get().currentWeekStart;
    const seq = ++weekFetchSeq;
    set({
      isLoading: true,
      error: null,
      currentWeekStart: week,
      noTimesheetExists: false,
      noResourceExists: false,
      extensionNotInstalled: false,
      missingTimesheetResourceNo: null,
      missingTimesheetWeek: null,
      userEmail: userId,
      viewedTeammate: null,
      // Switching back from a teammate: none of theirs stays on screen, or editable, meanwhile
      ...(get().viewedTeammate
        ? { entries: [], currentTimesheet: null, timesheetStatus: null }
        : {}),
    });

    try {
      const entries = await timeEntryService.getWeekEntries(week, userId);
      // A newer week/person load has started: this result is stale
      if (seq !== weekFetchSeq) return;
      const timesheet = timeEntryService.getCurrentTimesheet();
      const status = timesheet ? bcClient.getTimesheetDisplayStatus(timesheet) : null;

      set({
        entries,
        currentTimesheet: timesheet,
        timesheetStatus: status,
        timesheetVersionStamp: timesheet ? timeEntryService.getCurrentVersionStamp() : null,
        isLoading: false,
        noTimesheetExists: false,
        noResourceExists: false,
        extensionNotInstalled: false,
      });
    } catch (error) {
      if (seq !== weekFetchSeq) return;
      if (error instanceof ExtensionNotInstalledError) {
        set({
          entries: [],
          currentTimesheet: null,
          timesheetStatus: null,
          noTimesheetExists: false,
          noResourceExists: false,
          extensionNotInstalled: true,
          isLoading: false,
          error: error.message,
        });
      } else if (error instanceof NoResourceError) {
        set({
          entries: [],
          currentTimesheet: null,
          timesheetStatus: null,
          noTimesheetExists: false,
          noResourceExists: true,
          extensionNotInstalled: false,
          isLoading: false,
          error: error.message,
        });
      } else if (error instanceof NoTimesheetError) {
        set({
          entries: [],
          currentTimesheet: null,
          timesheetStatus: null,
          noTimesheetExists: true,
          noResourceExists: false,
          extensionNotInstalled: false,
          missingTimesheetResourceNo: error.resourceNo,
          missingTimesheetWeek: week,
          isLoading: false,
          error: error.message,
        });
      } else {
        const message = error instanceof Error ? error.message : 'Failed to fetch entries';
        set({
          entries: [],
          error: message,
          isLoading: false,
          currentTimesheet: null,
          timesheetStatus: null,
        });
      }
    }
  },

  fetchTeammateEntries: async (teammate: Teammate, weekStart?: Date) => {
    const week = weekStart || get().currentWeekStart;
    const seq = ++weekFetchSeq;
    set({
      isLoading: true,
      error: null,
      currentWeekStart: week,
      noTimesheetExists: false,
      missingTimesheetResourceNo: null,
      missingTimesheetWeek: null,
      viewedTeammate: teammate,
      // Another person: nothing of the last one's stays on screen, or editable, meanwhile
      ...(get().viewedTeammate?.resourceNo !== teammate.resourceNo
        ? { entries: [], currentTimesheet: null, timesheetStatus: null }
        : {}),
    });

    try {
      const entries = await timeEntryService.getTeammateEntries(week, teammate);
      // A newer week/person load has started: this result is stale
      if (seq !== weekFetchSeq) return;
      // Their timesheet is current, so its status shows and its approver can correct it
      const timesheet = timeEntryService.getCurrentTimesheet();
      set({
        entries,
        currentTimesheet: timesheet,
        timesheetStatus: timesheet ? bcClient.getTimesheetDisplayStatus(timesheet) : null,
        timesheetVersionStamp: timesheet ? timeEntryService.getCurrentVersionStamp() : null,
        isLoading: false,
      });
    } catch (error) {
      if (seq !== weekFetchSeq) return;
      if (error instanceof NoTimesheetError) {
        set({
          entries: [],
          currentTimesheet: null,
          timesheetStatus: null,
          noTimesheetExists: true,
          missingTimesheetResourceNo: error.resourceNo,
          missingTimesheetWeek: week,
          isLoading: false,
          error: error.message,
        });
        return;
      }
      const message = error instanceof Error ? error.message : 'Failed to fetch teammate entries';
      set({
        entries: [],
        error: message,
        isLoading: false,
        currentTimesheet: null,
        timesheetStatus: null,
      });
    }
  },

  addEntry: async (entryData, options) => {
    const commit = setIfSameCompany(set);
    // The timer's time is the user's own. It goes through the timesheet on screen only when
    // that's the user's own for that day; otherwise straight to the user's timesheet for the
    // day, leaving the one shown alone (a teammate's, or another week).
    if (options && 'ownTimesheetEmail' in options) {
      const { viewedTeammate, currentTimesheet } = get();
      const shown = timeEntryService.getCurrentTimesheet();
      const ownOnScreen =
        !viewedTeammate &&
        !!currentTimesheet &&
        shown?.id === currentTimesheet.id &&
        entryData.date >= currentTimesheet.startingDate &&
        entryData.date <= currentTimesheet.endingDate;
      if (!ownOnScreen) {
        try {
          if (!options.ownTimesheetEmail) throw new Error('Sign in again to save timed time.');
          const company = activeCompanyKey();
          const entry = await timeEntryService.createEntryOnOwnTimesheet(
            entryData,
            options.ownTimesheetEmail
          );
          // The user's own week for that day was opened meanwhile: it may have been read
          // before this was saved
          const now = get();
          if (
            activeCompanyKey() === company &&
            !now.viewedTeammate &&
            now.userEmail === options.ownTimesheetEmail &&
            now.currentWeekStart.getTime() === getWeekStart(parseISO(entryData.date)).getTime()
          ) {
            await reloadShownWeek(get);
          }
          return entry;
        } catch (error) {
          commit({ error: error instanceof Error ? error.message : 'Failed to save timed time' });
          throw error;
        }
      }
    }
    // The week on screen when the entry was added: if another loads meanwhile, BC has the
    // entry but it doesn't belong in the list now shown (that load brings its own)
    const seq = weekFetchSeq;
    const reloadIfBack = reloaderForShownWeek(get);
    try {
      const entry = await timeEntryService.createEntry(entryData);
      if (seq !== weekFetchSeq) {
        await reloadIfBack();
        return entry;
      }
      // BC aggregates hours on the same line/date, so update existing entry if ID matches
      commit((state) => {
        const existingIndex = state.entries.findIndex((e) => e.id === entry.id);
        if (existingIndex >= 0) {
          // Update existing entry
          const newEntries = [...state.entries];
          newEntries[existingIndex] = entry;
          return { entries: newEntries, timesheetVersionStamp: new Date().toISOString() };
        }
        // Add new entry
        return {
          entries: [...state.entries, entry],
          timesheetVersionStamp: new Date().toISOString(),
        };
      });
      return entry;
    } catch (error) {
      if (error instanceof TimesheetNotEditableError) {
        commit({ error: error.message });
      } else {
        const message = error instanceof Error ? error.message : 'Failed to add entry';
        commit({ error: message });
      }
      throw error;
    }
  },

  updateEntry: async (entryId: string, updates: Partial<TimeEntry>) => {
    const commit = setIfSameCompany(set);
    const seq = weekFetchSeq;
    const reloadIfBack = reloaderForShownWeek(get);
    try {
      const updated = await timeEntryService.updateEntry(entryId, updates);
      if (seq !== weekFetchSeq) {
        await reloadIfBack();
        return;
      }
      if (updated) {
        commit((state) => ({
          entries: state.entries.map((e) => (e.id === entryId ? { ...e, ...updated } : e)),
          timesheetVersionStamp: new Date().toISOString(),
        }));
      }
    } catch (error) {
      if (error instanceof TimesheetNotEditableError) {
        commit({ error: error.message });
      } else {
        const message = error instanceof Error ? error.message : 'Failed to update entry';
        commit({ error: message });
      }
      throw error;
    }
  },

  moveEntryDate: async (entryId: string, newDate: string) => {
    const commit = setIfSameCompany(set);
    const { userEmail, entries } = get();
    // Whoever's timesheet is on screen (a teammate's, for their approver)
    const ownerId = entries.find((e) => e.id === entryId)?.userId ?? userEmail ?? '';
    const seq = weekFetchSeq;
    const reloadIfBack = reloaderForShownWeek(get);
    try {
      await timeEntryService.moveEntryDate(entryId, newDate);
      // The service's cache is now another week's or person's
      if (seq !== weekFetchSeq) {
        await reloadIfBack();
        return;
      }
      // Re-derive entries from the service's cache so merges/splits are reflected
      const refreshed = timeEntryService.getCachedEntries(ownerId);
      commit({ entries: refreshed, timesheetVersionStamp: new Date().toISOString() });
    } catch (error) {
      if (error instanceof TimesheetNotEditableError) {
        commit({ error: error.message });
      } else {
        const message = error instanceof Error ? error.message : 'Failed to move entry';
        commit({ error: message });
      }
      throw error;
    }
  },

  deleteEntry: async (entryId: string) => {
    const commit = setIfSameCompany(set);
    const seq = weekFetchSeq;
    const reloadIfBack = reloaderForShownWeek(get);
    try {
      const { reload } = await timeEntryService.deleteEntry(entryId);
      if (seq !== weekFetchSeq) {
        await reloadIfBack();
        return;
      }
      commit((state) => ({
        entries: state.entries.filter((e) => e.id !== entryId),
        timesheetVersionStamp: new Date().toISOString(),
      }));
      // Someone else has added time to the line: show it
      if (reload) await reloadIfBack();
    } catch (error) {
      if (error instanceof TimesheetNotEditableError) {
        commit({ error: error.message });
      } else {
        const message = error instanceof Error ? error.message : 'Failed to delete entry';
        commit({ error: message });
      }
      throw error;
    }
  },

  clearEntries: () => {
    // Supersede any week load still in flight (e.g. the previous company's), so it
    // can't repopulate the store after it's been cleared
    weekFetchSeq += 1;
    timeEntryService.clearCurrent();
    set({
      entries: [],
      isLoading: false,
      error: null,
      currentTimesheet: null,
      timesheetStatus: null,
      noTimesheetExists: false,
      noResourceExists: false,
      extensionNotInstalled: false,
      missingTimesheetResourceNo: null,
      missingTimesheetWeek: null,
      userEmail: null,
      viewedTeammate: null,
    });
  },

  copyPreviousWeek: async (userId: string) => {
    const commit = setIfSameCompany(set);
    const { currentWeekStart } = get();
    const previousWeekStart = new Date(currentWeekStart);
    previousWeekStart.setDate(previousWeekStart.getDate() - 7);
    // Another week or person opened while copying brings its own entries and loading state
    const seq = weekFetchSeq;
    const reloadIfBack = reloaderForShownWeek(get);

    try {
      commit({ isLoading: true });
      const newEntries = await timeEntryService.copyFromPreviousWeek(
        previousWeekStart,
        currentWeekStart,
        userId
      );
      if (seq !== weekFetchSeq) {
        if (newEntries.length > 0) await reloadIfBack();
        return;
      }
      commit((state) => ({
        entries: [...state.entries, ...newEntries],
        timesheetVersionStamp:
          newEntries.length > 0 ? new Date().toISOString() : state.timesheetVersionStamp,
        isLoading: false,
      }));
    } catch (error) {
      if (seq !== weekFetchSeq) {
        await reloadIfBack();
        throw error;
      }
      if (error instanceof TimesheetNotEditableError) {
        commit({ error: error.message, isLoading: false });
      } else {
        const message = error instanceof Error ? error.message : 'Failed to copy entries';
        commit({ error: message, isLoading: false });
      }
      throw error;
    }
  },

  navigateToWeek: (direction: 'prev' | 'next') => {
    set((state) => {
      const newWeekStart = new Date(state.currentWeekStart);
      newWeekStart.setDate(newWeekStart.getDate() + (direction === 'next' ? 7 : -7));
      return { currentWeekStart: newWeekStart };
    });
  },

  goToCurrentWeek: () => {
    set({ currentWeekStart: getWeekStart(new Date()) });
  },

  goToDate: (date: Date) => {
    set({ currentWeekStart: getWeekStart(date) });
  },

  // Creates the timesheet only. The caller re-reads the week afterwards, since whether
  // that means your own timesheet or a teammate's depends on what is being viewed.
  createTimesheet: async () => {
    const commit = setIfSameCompany(set);
    // Resource and week come from the same "no timesheet" result, so they always match
    // what's on screen even if the user has since switched person or week
    const resourceNo = get().missingTimesheetResourceNo;
    const week = get().missingTimesheetWeek;
    if (!resourceNo || !week) {
      throw new Error('No resource is available to create a timesheet for');
    }

    try {
      commit({ isLoading: true, error: null });
      await bcClient.createTimeSheet(resourceNo, format(week, 'yyyy-MM-dd'));
      commit({
        missingTimesheetResourceNo: null,
        missingTimesheetWeek: null,
        noTimesheetExists: false,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to create timesheet';
      commit({ error: message, isLoading: false });
      throw error;
    }
  },

  submitTimesheet: async () => {
    const commit = setIfSameCompany(set);
    try {
      commit({ isLoading: true, error: null });
      await timeEntryService.submitTimesheet();
      const timesheet = timeEntryService.getCurrentTimesheet();
      const status = timesheet ? bcClient.getTimesheetDisplayStatus(timesheet) : null;
      commit({
        currentTimesheet: timesheet,
        timesheetStatus: status,
        isLoading: false,
      });
      // Reload the week, so its lines' statuses (and the version stamp) follow the header's
      await reloadShownWeek(get);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to submit timesheet';
      commit({ error: message, isLoading: false });
      throw error;
    }
  },

  reopenTimesheet: async () => {
    const commit = setIfSameCompany(set);
    try {
      commit({ isLoading: true, error: null });
      await timeEntryService.reopenTimesheet();
      const timesheet = timeEntryService.getCurrentTimesheet();
      const status = timesheet ? bcClient.getTimesheetDisplayStatus(timesheet) : null;
      commit({
        currentTimesheet: timesheet,
        timesheetStatus: status,
        isLoading: false,
      });
      // Reload the week, so its lines' statuses (and the version stamp) follow the header's
      await reloadShownWeek(get);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to reopen timesheet';
      commit({ error: message, isLoading: false });
      throw error;
    }
  },

  isTimesheetEditable: () => {
    return timeEntryService.isTimesheetEditable();
  },

  getWeekData: () => {
    const { entries, currentWeekStart } = get();
    const weekEnd = getWeekEnd(currentWeekStart);
    const totalHours = timeEntryService.calculateTotalHours(entries);
    const dailyTotals = timeEntryService.getDailyTotals(entries);

    return {
      weekStart: currentWeekStart,
      weekEnd,
      entries,
      totalHours,
      dailyTotals,
    };
  },

  getEntriesForDay: (date: string) => {
    const { entries } = get();
    return entries.filter((e) => e.date === date);
  },

  getTotalHours: () => {
    const { entries } = get();
    return timeEntryService.calculateTotalHours(entries);
  },

  getDailyTotals: () => {
    const { entries } = get();
    return timeEntryService.getDailyTotals(entries);
  },
}));

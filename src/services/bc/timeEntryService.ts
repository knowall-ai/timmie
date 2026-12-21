import {
  checkDailyChange,
  dailyHours,
  dailyLimitMessage,
  reachesDailyLimit,
} from '@/utils/dailyTimeLimit';
import toast from 'react-hot-toast';
import { bcClient } from './bcClient';
import { projectService } from './projectService';
import type {
  TimeEntry,
  BCProject,
  BCTimeSheet,
  BCTimeSheetLine,
  BCTimeSheetDetail,
  Teammate,
} from '@/types';
import { format, parseISO, startOfWeek } from 'date-fns';
import { isBillableEntry } from '@/utils';
import { isBcRefusal, UnconfirmedSaveError } from '@/utils/bcErrors';
import { computeVersionStamp } from '@/utils/timesheetReview';
import { BC_EXTENSION_GITHUB_URL } from '@/utils/bcUrls';

// Error thrown when no resource record exists in BC for the user
export class NoResourceError extends Error {
  userEmail: string;

  constructor(userEmail: string) {
    super(
      `No Resource record found in Business Central for email "${userEmail}". A Resource record must be created before you can use Timmie.`
    );
    this.name = 'NoResourceError';
    this.userEmail = userEmail;
  }
}

// Error thrown when the BC extension is not installed or outdated
export class ExtensionNotInstalledError extends Error {
  constructor() {
    super(
      'The Timmie BC Extension is not installed or is outdated. ' +
        `Please install the latest version from ${BC_EXTENSION_GITHUB_URL}`
    );
    this.name = 'ExtensionNotInstalledError';
  }
}

// Error thrown when no timesheet exists for the user/week
export class NoTimesheetError extends Error {
  resourceNo: string;

  constructor(resourceNo: string, weekStart: Date) {
    super(
      `No timesheet exists for resource ${resourceNo} for week starting ${format(weekStart, 'yyyy-MM-dd')}. Please contact your manager to create one.`
    );
    this.name = 'NoTimesheetError';
    this.resourceNo = resourceNo;
  }
}

// Error thrown when timesheet is not editable (e.g., already submitted/approved)
export class TimesheetNotEditableError extends Error {
  constructor(status: string) {
    super(
      `Timesheet is ${status} and cannot be edited. Please reopen it first if you need to make changes.`
    );
    this.name = 'TimesheetNotEditableError';
  }
}

/**
 * Create a composite entry ID from line ID and date.
 * Format: {lineId}_{date}
 */
function createEntryId(lineId: string, date: string): string {
  return `${lineId}_${date}`;
}

/**
 * Parse a composite entry ID to get line ID and date.
 */
function parseEntryId(entryId: string): { lineId: string; date: string } | null {
  // Format: {lineId}_{date} where date is YYYY-MM-DD
  // lineId is a GUID, date is 10 chars
  const dateMatch = entryId.match(/_(\d{4}-\d{2}-\d{2})$/);
  if (!dateMatch) return null;

  const date = dateMatch[1];
  const lineId = entryId.substring(0, entryId.length - date.length - 1);

  return { lineId, date };
}

/**
 * Whether time can be added to a timesheet: Open or Rejected, or with open lines beside
 * approved ones and nothing awaiting approval (an owner reopened the rejected lines of a
 * partly approved timesheet). Its approved lines stay read-only line by line.
 */
export function isEditableTimesheet(timesheet: BCTimeSheet): boolean {
  const status = bcClient.getTimesheetDisplayStatus(timesheet);
  if (status === 'Open' || status === 'Rejected') return true;
  return status === 'Mixed' && timesheet.openExists && !timesheet.submittedExists;
}

/**
 * Projects keyed by number, for deciding which time is billable. A failed lookup
 * isn't fatal: entries still load, judged on their lines' chargeable flag alone.
 */
async function loadProjectsByNumber(): Promise<Map<string, BCProject>> {
  try {
    return await projectService.getProjectsByNumber();
  } catch (error) {
    console.warn('Could not load projects to work out billable time:', error);
    return new Map();
  }
}

/** Whether a line's time is billable, given the projects it might belong to */
function isLineBillable(line: BCTimeSheetLine, projectsByNumber: Map<string, BCProject>): boolean {
  return isBillableEntry(line, line.jobNo ? projectsByNumber.get(line.jobNo) : undefined);
}

/**
 * Convert BC Timesheet Lines and Details to TimeEntry objects.
 * Each detail record becomes one TimeEntry.
 */
function bcDataToTimeEntries(
  lines: BCTimeSheetLine[],
  details: BCTimeSheetDetail[],
  _timesheet: BCTimeSheet,
  userId: string,
  projectsByNumber: Map<string, BCProject>
): TimeEntry[] {
  const entries: TimeEntry[] = [];

  // Create a map of lineNo -> line for quick lookup
  const lineByNo = new Map<number, BCTimeSheetLine>();
  const lineById = new Map<string, BCTimeSheetLine>();
  for (const line of lines) {
    lineByNo.set(line.lineNo, line);
    lineById.set(line.id, line);
  }

  for (const detail of details) {
    const line = lineByNo.get(detail.timeSheetLineNo);
    if (!line || line.type !== 'Job' || !line.jobNo || !line.jobTaskNo) {
      continue; // Skip non-job lines or orphan details
    }

    if (detail.quantity > 0) {
      entries.push({
        id: createEntryId(line.id, detail.date), // Composite ID: lineId_date
        projectId: line.jobNo,
        taskId: line.jobTaskNo,
        userId,
        date: detail.date,
        hours: detail.quantity,
        notes: line.description || undefined,
        isBillable: isLineBillable(line, projectsByNumber),
        isRunning: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        bcTimeSheetLineId: line.id,
        bcTimeSheetNo: line.timeSheetNo,
        bcTimeSheetLineNo: line.lineNo,
        lineStatus: line.status,
      });
    }
  }

  return entries;
}

/**
 * Remove matching items from the array itself. A save still in flight holds on to the cache it
 * started with, so swapping in a new array would lose what it adds.
 */
function removeInPlace<T>(items: T[], matches: (item: T) => boolean): void {
  for (let i = items.length - 1; i >= 0; i--) {
    if (matches(items[i])) items.splice(i, 1);
  }
}

export const timeEntryService = {
  /**
   * Current timesheet for the active week (cached per fetch).
   */
  _currentTimesheet: null as BCTimeSheet | null,
  _currentTimesheetLines: [] as BCTimeSheetLine[],
  _currentTimesheetDetails: [] as BCTimeSheetDetail[],
  _currentProjectsByNumber: new Map<string, BCProject>(),
  // Bumped by each week load: a load only sets the current timesheet if no newer one started,
  // so a slow load of one person's week can't take over from the week now on screen
  _loadSeq: 0,

  /**
   * Forget the current timesheet, so nothing is written to it until the next load lands
   * (a week or person switch, or a company switch).
   */
  clearCurrent(): void {
    this._loadSeq += 1;
    this._currentTimesheet = null;
    this._currentTimesheetLines = [];
    this._currentTimesheetDetails = [];
  },

  /** Make a loaded timesheet current, unless a newer load has started since `seq`. */
  _setCurrent(
    seq: number,
    timesheet: BCTimeSheet,
    lines: BCTimeSheetLine[],
    details: BCTimeSheetDetail[],
    projectsByNumber: Map<string, BCProject>
  ): void {
    if (seq !== this._loadSeq) return;
    this._currentTimesheet = timesheet;
    this._currentTimesheetLines = lines;
    this._currentTimesheetDetails = details;
    this._currentProjectsByNumber = projectsByNumber;
  },

  /**
   * Get the timesheet for a user and week.
   * Throws NoTimesheetError if no timesheet exists.
   */
  async getTimesheet(resourceNo: string, weekStart: Date): Promise<BCTimeSheet> {
    const weekStartStr = format(weekStart, 'yyyy-MM-dd');
    const timesheets = await bcClient.getTimeSheets(resourceNo, weekStartStr);

    if (timesheets.length === 0) {
      throw new NoTimesheetError(resourceNo, weekStart);
    }

    return timesheets[0];
  },

  /**
   * Get entries for a date range.
   * Fetches from BC Timesheet API.
   */
  async getEntries(startDate: Date, endDate: Date, userId: string): Promise<TimeEntry[]> {
    // Nothing is current until this week loads
    this.clearCurrent();
    const seq = this._loadSeq;

    // Get the user's resource number
    const resource = await bcClient.getResourceByEmail(userId);
    if (!resource) {
      throw new NoResourceError(userId);
    }

    // Get the week start (BC timesheets are weekly)
    const weekStart = startOfWeek(startDate, { weekStartsOn: 1 }); // Monday

    try {
      const timesheet = await this.getTimesheet(resource.number, weekStart);
      const [lines, details, projectsByNumber] = await Promise.all([
        bcClient.getTimeSheetLines(timesheet.number),
        bcClient.getAllTimeSheetDetails(timesheet.number),
        loadProjectsByNumber(),
      ]);

      // Cache for later operations
      this._setCurrent(seq, timesheet, lines, details, projectsByNumber);

      return bcDataToTimeEntries(lines, details, timesheet, userId, projectsByNumber);
    } catch (error) {
      // Nothing was made current (cleared at the start), so a failed load leaves nothing to write to
      throw error;
    }
  },

  /**
   * Get entries for a specific week.
   */
  async getWeekEntries(weekStart: Date, userId: string): Promise<TimeEntry[]> {
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 6);
    return this.getEntries(weekStart, weekEnd, userId);
  },

  /**
   * Get the current timesheet (must call getEntries first).
   */
  getCurrentTimesheet(): BCTimeSheet | null {
    return this._currentTimesheet;
  },

  /**
   * Get the BC line number of a loaded timesheet line, by its SystemId.
   */
  getTimeSheetLineNo(lineId: string): number | null {
    return this._currentTimesheetLines.find((l) => l.id === lineId)?.lineNo ?? null;
  },

  /**
   * Version stamp of the current timesheet as loaded: the latest lastModifiedDateTime
   * across its lines and details (compared with the agent's review to spot changes).
   */
  getCurrentVersionStamp(): string | null {
    return computeVersionStamp(this._currentTimesheetLines, this._currentTimesheetDetails);
  },

  /**
   * Check if current timesheet is editable.
   */
  isTimesheetEditable(): boolean {
    if (!this._currentTimesheet) return false;
    return isEditableTimesheet(this._currentTimesheet);
  },

  /** A line's own time can be changed only while it's Open or Rejected (not once submitted or approved). */
  _checkLineEditable(line: BCTimeSheetLine): void {
    if (line.status !== 'Open' && line.status !== 'Rejected') {
      throw new TimesheetNotEditableError(line.status);
    }
  },

  /** Put a new entry's hours on its line, telling "not saved" from "may have been saved" */
  async _setNewEntryHours(lineId: string, date: string, hours: number): Promise<void> {
    try {
      await bcClient.setHoursForDate(lineId, date, hours);
    } catch (error) {
      throw isBcRefusal(error) ? error : new UnconfirmedSaveError();
    }
  },

  /**
   * Adds an entry to the signed-in user's own timesheet for the entry's week, whatever
   * timesheet is on screen (the timer, while a teammate's timesheet is shown). Leaves the
   * current timesheet and its cache alone.
   */
  async createEntryOnOwnTimesheet(
    entry: Omit<
      TimeEntry,
      'id' | 'createdAt' | 'updatedAt' | 'bcTimeSheetLineId' | 'bcTimeSheetNo' | 'lineStatus'
    >,
    userEmail: string
  ): Promise<TimeEntry> {
    const { environment, companyId } = bcClient;
    // The timesheet found belongs to the company it was looked up in: after a switch its number
    // could be someone else's timesheet in the new company
    const requireSameCompany = () => {
      if (bcClient.environment !== environment || bcClient.companyId !== companyId) {
        throw new Error(
          "The company was switched, so this time wasn't saved. Switch back and add it by hand."
        );
      }
    };
    const resource = await bcClient.getResourceByEmail(userEmail);
    requireSameCompany();
    if (!resource) throw new NoResourceError(userEmail);
    const timesheet = await this.getTimesheet(
      resource.number,
      startOfWeek(parseISO(entry.date), { weekStartsOn: 1 })
    );
    if (!isEditableTimesheet(timesheet)) {
      throw new TimesheetNotEditableError(bcClient.getTimesheetDisplayStatus(timesheet));
    }
    requireSameCompany();
    const details = await bcClient.getAllTimeSheetDetails(timesheet.number);
    requireSameCompany();
    checkDailyChange(details, entry.date, entry.hours);
    const line = await bcClient.createTimeSheetLine({
      timeSheetNo: timesheet.number,
      type: 'Job',
      jobNo: entry.projectId,
      jobTaskNo: entry.taskId,
      description: entry.notes || undefined,
    });
    requireSameCompany();
    await this._setNewEntryHours(line.id, entry.date, entry.hours);
    const now = new Date().toISOString();
    return {
      ...entry,
      id: createEntryId(line.id, entry.date),
      bcTimeSheetLineId: line.id,
      bcTimeSheetNo: timesheet.number,
      lineStatus: 'Open',
      createdAt: now,
      updatedAt: now,
    };
  },

  /**
   * Create a new time entry.
   * Always creates a new timesheet line - users edit existing entries to add hours to the same line.
   */
  async createEntry(
    entry: Omit<
      TimeEntry,
      'id' | 'createdAt' | 'updatedAt' | 'bcTimeSheetLineId' | 'bcTimeSheetNo' | 'lineStatus'
    >
  ): Promise<TimeEntry> {
    if (!this._currentTimesheet) {
      throw new Error('No timesheet loaded. Please refresh the page.');
    }

    // Check if timesheet is editable
    if (!this.isTimesheetEditable()) {
      const status = bcClient.getTimesheetDisplayStatus(this._currentTimesheet);
      throw new TimesheetNotEditableError(status);
    }

    // The timesheet this started on, and its caches: a week or person loaded meanwhile
    // replaces the current ones, so updates here then land in caches nobody reads
    const sheet = this._currentTimesheet;
    const lines = this._currentTimesheetLines;
    const details = this._currentTimesheetDetails;

    checkDailyChange(details, entry.date, entry.hours);
    // Always create a new line - BC allows multiple lines for the same project/task
    // Each line can have its own description (notes)
    const line = await bcClient.createTimeSheetLine({
      timeSheetNo: sheet.number,
      type: 'Job',
      jobNo: entry.projectId,
      jobTaskNo: entry.taskId,
      description: entry.notes || undefined,
    });

    // Update cache
    lines.push(line);

    // Set hours for the date
    await this._setNewEntryHours(line.id, entry.date, entry.hours);

    // Add detail to cache
    details.push({
      id: `temp_${line.id}_${entry.date}`,
      timeSheetNo: sheet.number,
      timeSheetLineNo: line.lineNo,
      date: entry.date,
      quantity: entry.hours,
    });

    return {
      id: createEntryId(line.id, entry.date),
      projectId: entry.projectId,
      taskId: entry.taskId,
      userId: entry.userId,
      date: entry.date,
      hours: entry.hours,
      notes: entry.notes,
      // The task's flag (from the projects store) and the new line must both allow it
      isBillable: entry.isBillable && isLineBillable(line, this._currentProjectsByNumber),
      isRunning: entry.isRunning,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      bcTimeSheetLineId: line.id,
      bcTimeSheetNo: line.timeSheetNo,
      bcTimeSheetLineNo: line.lineNo,
      lineStatus: line.status,
    };
  },

  /**
   * Update an existing entry.
   */
  async updateEntry(entryId: string, updates: Partial<TimeEntry>): Promise<TimeEntry | null> {
    if (!this._currentTimesheet) {
      throw new Error('No timesheet loaded. Please refresh the page.');
    }

    if (!this.isTimesheetEditable()) {
      const status = bcClient.getTimesheetDisplayStatus(this._currentTimesheet);
      throw new TimesheetNotEditableError(status);
    }

    const parsed = parseEntryId(entryId);
    if (!parsed) {
      throw new Error('Invalid entry ID format.');
    }

    const { lineId, date } = parsed;

    // Find the line
    const lines = this._currentTimesheetLines;
    const details = this._currentTimesheetDetails;
    const line = lines.find((l) => l.id === lineId);
    if (!line) {
      throw new Error('Timesheet line not found.');
    }
    this._checkLineEditable(line);

    const existingHours =
      details.find((d) => d.timeSheetLineNo === line.lineNo && d.date === date)?.quantity ?? 0;
    // Update hours if provided
    if (updates.hours !== undefined) {
      checkDailyChange(details, date, updates.hours, existingHours);
      await bcClient.setHoursForDate(lineId, date, updates.hours);

      // Update cache
      const detail = details.find((d) => d.timeSheetLineNo === line.lineNo && d.date === date);
      if (detail) {
        detail.quantity = updates.hours;
      }
    }

    // Update line description if notes changed
    // Use '*' to force update since setHoursForDate() above may have changed the ETag
    if (updates.notes !== undefined && updates.notes !== line.description) {
      const updatedLine = await bcClient.updateTimeSheetLine(
        line.id,
        { description: updates.notes },
        '*'
      );
      const lineIndex = lines.findIndex((l) => l.id === line.id);
      if (lineIndex >= 0) {
        lines[lineIndex] = updatedLine;
      }
    }

    // Return only updated fields - userId is preserved from original entry by store
    return {
      id: entryId,
      projectId: line.jobNo || '',
      taskId: line.jobTaskNo || '',
      date: date,
      hours: updates.hours ?? existingHours,
      notes: updates.notes ?? line.description,
      isBillable: isLineBillable(line, this._currentProjectsByNumber),
      isRunning: false,
      updatedAt: new Date().toISOString(),
      bcTimeSheetLineId: line.id,
      bcTimeSheetNo: line.timeSheetNo,
      bcTimeSheetLineNo: line.lineNo,
      lineStatus: line.status,
    } as TimeEntry;
  },

  /**
   * Move an entry to a different date on the same timesheet line.
   *
   * BC stores time entries as line+date detail records, so a "date change" is
   * implemented by writing the hours to the new date and zeroing the old date.
   * If the same line already has hours on the target date, the hours are summed
   * (since the line is the same project/task/notes, this is the only sensible merge).
   */
  async moveEntryDate(entryId: string, newDate: string): Promise<void> {
    if (!this._currentTimesheet) {
      throw new Error('No timesheet loaded. Please refresh the page.');
    }

    if (!this.isTimesheetEditable()) {
      const status = bcClient.getTimesheetDisplayStatus(this._currentTimesheet);
      throw new TimesheetNotEditableError(status);
    }

    const parsed = parseEntryId(entryId);
    if (!parsed) {
      throw new Error('Invalid entry ID format.');
    }

    const { lineId, date: oldDate } = parsed;

    if (oldDate === newDate) return;

    const sheet = this._currentTimesheet;
    const seq = this._loadSeq;
    const line = this._currentTimesheetLines.find((l) => l.id === lineId);
    if (!line) {
      throw new Error('Timesheet line not found.');
    }
    this._checkLineEditable(line);

    const oldDetail = this._currentTimesheetDetails.find(
      (d) => d.timeSheetLineNo === line.lineNo && d.date === oldDate
    );
    if (!oldDetail || oldDetail.quantity <= 0) {
      throw new Error('Entry has no hours to move.');
    }

    const movingHours = oldDetail.quantity;
    checkDailyChange(this._currentTimesheetDetails, newDate, movingHours);
    const existingNewDateDetail = this._currentTimesheetDetails.find(
      (d) => d.timeSheetLineNo === line.lineNo && d.date === newDate
    );
    const newTotalHours = movingHours + (existingNewDateDetail?.quantity || 0);

    // Write new date first so the line keeps at least one detail when the old
    // date is zeroed out — otherwise BC may auto-remove the line.
    await bcClient.setHoursForDate(lineId, newDate, newTotalHours);
    await bcClient.setHoursForDate(lineId, oldDate, 0);

    // Another week or person loaded meanwhile: BC has the move; there's no cache of it to update
    if (seq !== this._loadSeq) return;

    removeInPlace(
      this._currentTimesheetDetails,
      (d) => d.timeSheetLineNo === line.lineNo && d.date === oldDate
    );
    if (existingNewDateDetail) {
      existingNewDateDetail.quantity = newTotalHours;
    } else {
      this._currentTimesheetDetails.push({
        id: `temp_${lineId}_${newDate}`,
        timeSheetNo: sheet.number,
        timeSheetLineNo: line.lineNo,
        date: newDate,
        quantity: newTotalHours,
      });
    }
  },

  /**
   * Re-derive TimeEntry objects from the cached BC timesheet state without
   * a network round-trip. Used after mutations that may merge/split entries
   * (e.g. moveEntryDate) to refresh the store consistently.
   */
  getCachedEntries(userId: string): TimeEntry[] {
    if (!this._currentTimesheet) return [];
    return bcDataToTimeEntries(
      this._currentTimesheetLines,
      this._currentTimesheetDetails,
      this._currentTimesheet,
      userId,
      this._currentProjectsByNumber
    );
  },

  /**
   * Delete an entry.
   * Sets hours to 0 for the date. If no other hours exist on the line, deletes the line too.
   * `reload`: the line was kept as it has changed in BC, so the week should be read again.
   */
  async deleteEntry(entryId: string): Promise<{ reload: boolean }> {
    if (!this._currentTimesheet) {
      throw new Error('No timesheet loaded. Please refresh the page.');
    }

    if (!this.isTimesheetEditable()) {
      const status = bcClient.getTimesheetDisplayStatus(this._currentTimesheet);
      throw new TimesheetNotEditableError(status);
    }

    const parsed = parseEntryId(entryId);
    if (!parsed) {
      throw new Error('Invalid entry ID format.');
    }

    const { lineId, date } = parsed;

    // Find the line
    const seq = this._loadSeq;
    const line = this._currentTimesheetLines.find((l) => l.id === lineId);
    if (!line) {
      throw new Error('Timesheet line not found.');
    }
    this._checkLineEditable(line);

    // Set hours to 0 for this date
    await bcClient.setHoursForDate(lineId, date, 0);

    // Another week or person loaded meanwhile: its caches can't say whether this line has
    // hours on other days, so leave the (now possibly empty) line rather than risk deleting them
    if (seq !== this._loadSeq) return { reload: false };

    // Update cache - remove the detail
    removeInPlace(
      this._currentTimesheetDetails,
      (d) => d.timeSheetLineNo === line.lineNo && d.date === date
    );

    // Check if any other hours exist for this line
    const otherDetails = this._currentTimesheetDetails.filter(
      (d) => d.timeSheetLineNo === line.lineNo && d.quantity > 0
    );

    if (otherDetails.length === 0) {
      const lines = this._currentTimesheetLines;
      if (!(await this._deleteLineIfEmpty(line))) return { reload: true };
      removeInPlace(lines, (l) => l.id === line.id);
    }

    return { reload: false };
  },

  /**
   * Delete a line whose last hours were just removed here, if BC agrees it's empty: its owner
   * and approver can both edit it, so the other may have added time since it was loaded.
   * Returns whether it was deleted. An empty line left behind is harmless; lost hours aren't.
   */
  async _deleteLineIfEmpty(line: BCTimeSheetLine): Promise<boolean> {
    const { environment, companyId } = bcClient;
    let etag: string | undefined;
    try {
      // The line first, then its hours: a change after this read makes its ETag out of date
      const freshLines = await bcClient.getTimeSheetLines(line.timeSheetNo);
      etag = freshLines.find((l) => l.id === line.id)?.['@odata.etag'];
      const freshDetails = await bcClient.getAllTimeSheetDetails(line.timeSheetNo);
      if (freshDetails.some((d) => d.timeSheetLineNo === line.lineNo && d.quantity > 0)) {
        return false;
      }
    } catch {
      return false; // can't tell, so leave it
    }
    if (!etag || bcClient.environment !== environment || bcClient.companyId !== companyId) {
      return false;
    }
    try {
      await bcClient.deleteTimeSheetLine(line.id, etag);
      return true;
    } catch {
      // Changed by someone else since that read, or BC couldn't: the hours asked for are
      // removed either way, so it isn't a failed delete
      return false;
    }
  },

  /**
   * Submit timesheet for approval.
   */
  async submitTimesheet(): Promise<void> {
    if (!this._currentTimesheet) {
      throw new Error('No timesheet loaded. Please refresh the page.');
    }

    // Re-read all lines, including non-job and approved time, before submitting.
    const { id: timesheetId, number } = this._currentTimesheet;
    const seq = this._loadSeq;
    const details = await bcClient.getAllTimeSheetDetails(number);
    if (seq !== this._loadSeq || this._currentTimesheet?.id !== timesheetId) {
      throw new Error('The timesheet changed. Check the week and submit again.');
    }
    for (const [date, total] of dailyHours(details)) {
      if (reachesDailyLimit(total)) throw new Error(dailyLimitMessage(date));
    }
    await bcClient.submitTimeSheet(timesheetId);
    toast.success('Timesheet submitted for approval.');

    // Refresh its status, unless another week or person was opened meanwhile. A failed
    // refresh isn't a failed submit: the caller reloads the week anyway.
    try {
      const refreshed = await bcClient.getTimeSheet(timesheetId);
      if (this._currentTimesheet?.id === timesheetId) this._currentTimesheet = refreshed;
    } catch {
      // keep the old header; the reload brings the new status
    }
  },

  /**
   * Reopen timesheet for editing.
   */
  async reopenTimesheet(): Promise<void> {
    if (!this._currentTimesheet) {
      throw new Error('No timesheet loaded. Please refresh the page.');
    }

    const timesheetId = this._currentTimesheet.id;
    await bcClient.reopenTimeSheet(timesheetId);
    toast.success('Timesheet reopened for editing.');

    // Refresh its status, unless another week or person was opened meanwhile. A failed
    // refresh isn't a failed reopen: the caller reloads the week anyway.
    try {
      const refreshed = await bcClient.getTimeSheet(timesheetId);
      if (this._currentTimesheet?.id === timesheetId) this._currentTimesheet = refreshed;
    } catch {
      // keep the old header; the reload brings the new status
    }
  },

  /**
   * Copy entries from previous week.
   * Creates new lines and sets hours in the current timesheet based on previous week's entries.
   */
  async copyFromPreviousWeek(
    previousWeekStart: Date,
    currentWeekStart: Date,
    userId: string
  ): Promise<TimeEntry[]> {
    // The timesheet on screen when the copy was asked for is the one to fill: another week or
    // a teammate's may be opened while last week loads
    const sheet = this._currentTimesheet;
    if (!sheet) {
      throw new Error('No current timesheet loaded.');
    }
    if (!isEditableTimesheet(sheet)) {
      throw new TimesheetNotEditableError(bcClient.getTimesheetDisplayStatus(sheet));
    }
    const seq = this._loadSeq;
    const lines = this._currentTimesheetLines;
    const details = this._currentTimesheetDetails;
    const projectsByNumber = this._currentProjectsByNumber;
    const { environment, companyId } = bcClient;

    // Get the user's resource number
    const resource = await bcClient.getResourceByEmail(userId);
    if (!resource) {
      throw new Error('Could not find your resource record in Business Central.');
    }
    // It copies the user's own week, so only ever onto the user's own timesheet
    if (sheet.resourceNo !== resource.number) {
      throw new Error('You can only copy last week onto your own timesheet.');
    }

    // Get previous week's timesheet
    let previousTimesheet: BCTimeSheet;
    try {
      previousTimesheet = await this.getTimesheet(resource.number, previousWeekStart);
    } catch {
      toast.error('No timesheet found for previous week.');
      return [];
    }

    const [previousLines, previousDetails] = await Promise.all([
      bcClient.getTimeSheetLines(previousTimesheet.number),
      bcClient.getAllTimeSheetDetails(previousTimesheet.number),
    ]);

    if (seq !== this._loadSeq) {
      toast.error('Another timesheet was opened, so nothing was copied from previous week.');
      return [];
    }

    const newEntries: TimeEntry[] = [];

    // Calculate the day offset between weeks (in days)
    const dayOffset = Math.round(
      (currentWeekStart.getTime() - previousWeekStart.getTime()) / (1000 * 60 * 60 * 24)
    );

    // Days each project/task has time on before anything is copied. Fixed now, so that two of
    // last week's lines for the same project/task and day are both copied.
    const jobKey = (l: BCTimeSheetLine) => JSON.stringify([l.jobNo, l.jobTaskNo]);
    const keyByLineNo = new Map(lines.map((l) => [l.lineNo, jobKey(l)]));
    const occupied = new Set(
      details
        .filter((d) => d.quantity > 0)
        .map((d) => `${keyByLineNo.get(d.timeSheetLineNo)}|${d.date}`)
    );
    // Lines already copied onto: each of last week's lines gets its own, so neither its hours
    // nor its notes overwrite another's
    const usedLineIds = new Set<string>();

    // Check the complete copy before creating any lines, including multiple tasks on one day.
    const projected = dailyHours(details);
    const copies = [];
    for (const prevLine of previousLines) {
      if (prevLine.type !== 'Job' || !prevLine.jobNo || !prevLine.jobTaskNo) {
        continue;
      }

      // Hours for each day of the previous week, on the same day of this one, leaving out days
      // this project/task already has time on: on any of its lines, approved ones included, or
      // that time would be recorded twice
      const hoursToCopy = previousDetails
        .filter((d) => d.timeSheetLineNo === prevLine.lineNo && d.quantity > 0)
        .map((d) => ({
          date: format(
            new Date(new Date(d.date).getTime() + dayOffset * 24 * 60 * 60 * 1000),
            'yyyy-MM-dd'
          ),
          quantity: d.quantity,
        }))
        .filter(({ date }) => !occupied.has(`${jobKey(prevLine)}|${date}`));

      for (const { date, quantity } of hoursToCopy) {
        const total = (projected.get(date) ?? 0) + quantity;
        if (reachesDailyLimit(total)) throw new Error(dailyLimitMessage(date));
        projected.set(date, total);
      }
      copies.push({ prevLine, hoursToCopy });
    }
    for (const { prevLine, hoursToCopy } of copies) {
      const matchingLines = lines.filter(
        (l) => l.jobNo === prevLine.jobNo && l.jobTaskNo === prevLine.jobTaskNo
      );
      // Copy onto a line still open for changes, with the same notes: never add to approved or
      // submitted time, or put the hours under different notes
      let currentLine = matchingLines.find(
        (l) =>
          (l.status === 'Open' || l.status === 'Rejected') &&
          (l.description || '') === (prevLine.description || '') &&
          !usedLineIds.has(l.id)
      );

      // Its time is all there already: no new line needed
      if (matchingLines.length > 0 && hoursToCopy.length === 0) continue;

      // The company was switched: what's copied so far stays, and nothing goes to the new one
      if (bcClient.environment !== environment || bcClient.companyId !== companyId) break;

      if (!currentLine) {
        // Create new line
        currentLine = await bcClient.createTimeSheetLine({
          timeSheetNo: sheet.number,
          type: 'Job',
          jobNo: prevLine.jobNo,
          jobTaskNo: prevLine.jobTaskNo,
          description: prevLine.description,
        });
        lines.push(currentLine);
      }
      usedLineIds.add(currentLine.id);

      for (const { date: newDateStr, quantity } of hoursToCopy) {
        if (bcClient.environment !== environment || bcClient.companyId !== companyId) break;

        const existingDetail = details.find(
          (d) => d.timeSheetLineNo === currentLine!.lineNo && d.date === newDateStr
        );

        // Set hours for the date
        await bcClient.setHoursForDate(currentLine.id, newDateStr, quantity);

        // Update cache
        if (existingDetail) {
          existingDetail.quantity = quantity;
        } else {
          details.push({
            id: `temp_${currentLine.id}_${newDateStr}`,
            timeSheetNo: sheet.number,
            timeSheetLineNo: currentLine.lineNo,
            date: newDateStr,
            quantity,
          });
        }

        newEntries.push({
          id: createEntryId(currentLine.id, newDateStr),
          projectId: currentLine.jobNo || '',
          taskId: currentLine.jobTaskNo || '',
          userId,
          date: newDateStr,
          hours: quantity,
          notes: currentLine.description,
          isBillable: isLineBillable(currentLine, projectsByNumber),
          isRunning: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          bcTimeSheetLineId: currentLine.id,
          bcTimeSheetNo: currentLine.timeSheetNo,
          lineStatus: currentLine.status,
        });
      }
    }

    if (newEntries.length > 0) {
      toast.success(`Copied ${newEntries.length} entries from previous week.`);
    } else {
      toast.error('No entries to copy from previous week.');
    }

    return newEntries;
  },

  /**
   * Calculate total hours for a set of entries.
   */
  calculateTotalHours(entries: TimeEntry[]): number {
    return entries.reduce((sum, entry) => sum + entry.hours, 0);
  },

  /**
   * Get daily totals.
   */
  getDailyTotals(entries: TimeEntry[]): { [date: string]: number } {
    return entries.reduce(
      (totals, entry) => {
        totals[entry.date] = (totals[entry.date] || 0) + entry.hours;
        return totals;
      },
      {} as { [date: string]: number }
    );
  },

  /**
   * Get entries for a teammate from Business Central.
   */
  async getTeammateEntries(weekStart: Date, teammate: Teammate): Promise<TimeEntry[]> {
    // Nothing is current until their week loads
    this.clearCurrent();
    const seq = this._loadSeq;
    try {
      const timesheet = await this.getTimesheet(teammate.resourceNo, weekStart);
      const [lines, details, projectsByNumber] = await Promise.all([
        bcClient.getTimeSheetLines(timesheet.number),
        bcClient.getAllTimeSheetDetails(timesheet.number),
        loadProjectsByNumber(),
      ]);

      // The timesheet on screen is the current one: its approver can correct it, and its
      // status shows (edits are only offered when canApprove)
      this._setCurrent(seq, timesheet, lines, details, projectsByNumber);

      return bcDataToTimeEntries(lines, details, timesheet, teammate.id, projectsByNumber);
    } catch (error) {
      // Nothing of theirs was made current (cleared at the start). Every failure travels up: a
      // missing timesheet can be created, and any other mustn't look like an empty week
      if (!(error instanceof NoTimesheetError) && process.env.NODE_ENV === 'development') {
        console.error('Failed to get teammate entries:', {
          weekStart,
          teammateId: teammate.id,
          teammateResourceNo: teammate.resourceNo,
          error,
        });
      }
      throw error;
    }
  },
};

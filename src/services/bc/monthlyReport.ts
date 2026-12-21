import { eachDayOfInterval, endOfMonth, format, parseISO, startOfMonth, subDays } from 'date-fns';
import { activeCompanyKey } from '@/hooks/companyScope';
import { parseResourceParam } from '@/utils/teammateParam';
import { bcClient } from './bcClient';
import { projectService } from './projectService';
import { teamConfig } from '@/config';
import type { BCTimeSheetLine } from '@/types';
import {
  buildUOMConversionMap,
  getResourceHoursPerDay,
  getTimesheetDisplayStatus,
  isAbsenceTask,
  isBillableEntry,
  isInternalProject,
  isTeamMember,
  resolveWeeklyCapacity,
} from '@/utils';

function emptyHours() {
  return { worked: 0, billable: 0, sick: 0, holiday: 0, other: 0 };
}

export type Hours = ReturnType<typeof emptyHours>;

function sumHours(days: Hours[]) {
  const sum = emptyHours();
  for (const day of days) {
    sum.worked += day.worked;
    sum.billable += day.billable;
    sum.sick += day.sick;
    sum.holiday += day.holiday;
    sum.other += day.other;
  }
  return sum;
}

function leaveKind(line: BCTimeSheetLine, task?: string) {
  const description = task || line.description || '';
  if (line.type !== 'Absence' && !isAbsenceTask(description)) return null;
  if (/\b(sick(?:ness)?|ill(?:ness)?)\b/i.test(description)) return 'sick';
  if (/\b(holidays?|annual leave|vacation)\b/i.test(description)) return 'holiday';
  return 'other';
}

async function findTeamMember(client: typeof bcClient, value: string) {
  const number = parseResourceParam(value);
  if (!number) return null;
  // Match the same visible people as Team. Never use a URL value as a BC filter.
  const resources = await client.getResources();
  return resources.find(
    (person) => isTeamMember(person) && person.number?.toUpperCase() === number
  );
}

export async function loadMonthlyReport(username: string, month: Date, resourceNo?: string) {
  const key = activeCompanyKey();
  const client = bcClient.forCurrentCompany();
  function checkCompany() {
    if (activeCompanyKey() !== key)
      throw new Error('Company changed while loading the monthly report.');
  }
  const resource =
    resourceNo === undefined
      ? await client.getResourceForCurrentUser(username)
      : await findTeamMember(client, resourceNo);
  checkCompany();
  if (!resource?.number) return null;

  const first = startOfMonth(month);
  const from = format(first, 'yyyy-MM-dd');
  const to = format(endOfMonth(first), 'yyyy-MM-dd');
  const [sheets, projects, units] = await Promise.all([
    client.getTimeSheetsStartingBetween(
      format(subDays(first, 6), 'yyyy-MM-dd'),
      to,
      resource.number
    ),
    projectService.getProjectsByNumber(),
    client.getResourceUnitsOfMeasure({ strict: true }),
  ]);
  checkCompany();
  const conversions = buildUOMConversionMap(units);
  const capacity = resolveWeeklyCapacity(resource, conversions, teamConfig.defaultCapacity);
  const data = await Promise.all(
    sheets
      .filter(
        (sheet) =>
          sheet.resourceNo === resource.number &&
          sheet.endingDate >= from &&
          sheet.startingDate <= to
      )
      .sort((a, b) => a.startingDate.localeCompare(b.startingDate))
      .map(async (sheet) => {
        const [lines, details] = await Promise.all([
          client.getTimeSheetLines(sheet.number),
          client.getAllTimeSheetDetails(sheet.number),
        ]);
        return { sheet, lines, details };
      })
  );

  checkCompany();
  // The line description can be edited. Prefer the actual internal task name.
  const internalJobs = new Set<string>();
  for (const { lines } of data) {
    for (const line of lines) {
      const project = line.jobNo && projects.get(line.jobNo);
      if (
        line.type === 'Job' &&
        line.jobNo &&
        line.jobTaskNo &&
        project &&
        isInternalProject(project)
      ) {
        internalJobs.add(line.jobNo);
      }
    }
  }
  const tasks = new Map(
    await Promise.all(
      [...internalJobs].map(
        async (job) =>
          [
            job,
            new Map(
              (await client.getJobTasks(job)).map((task) => [task.jobTaskNo, task.description])
            ),
          ] as const
      )
    )
  );
  checkCompany();
  let incomplete = false;
  const weeks = data.map(({ sheet, lines, details }) => {
    const days = eachDayOfInterval({
      start: parseISO(sheet.startingDate),
      end: parseISO(sheet.endingDate),
    }).map((date) => {
      const key = format(date, 'yyyy-MM-dd');
      return { date, key, inMonth: key >= from && key <= to, ...emptyHours() };
    });
    const byNumber = new Map(lines.map((line) => [line.lineNo, line]));
    for (const detail of details) {
      const line = byNumber.get(detail.timeSheetLineNo);
      const day = days.find((d) => d.key === detail.date);
      if (
        !day ||
        !line ||
        !(detail.quantity > 0) ||
        (line.type !== 'Job' && line.type !== 'Absence')
      )
        continue;
      const project = line.jobNo ? projects.get(line.jobNo) : undefined;
      const jobTasks = line.jobNo ? tasks.get(line.jobNo) : undefined;
      const task = line.jobTaskNo ? jobTasks?.get(line.jobTaskNo) : undefined;
      if (line.type === 'Job' && (!project || (jobTasks && !task))) incomplete = true;
      const leave =
        line.type === 'Absence' || (project && isInternalProject(project))
          ? leaveKind(line, task)
          : null;
      if (leave) day[leave] += detail.quantity;
      else {
        day.worked += detail.quantity;
        if (isBillableEntry(line, project)) day.billable += detail.quantity;
      }
    }
    return {
      number: sheet.number,
      status: getTimesheetDisplayStatus(sheet),
      days,
      ...sumHours(days),
    };
  });
  return {
    resource,
    weeks,
    capacity,
    incomplete,
    defaultDay: getResourceHoursPerDay(resource.number, conversions) === undefined,
    ...sumHours(weeks.flatMap((week) => week.days.filter((day) => day.inMonth))),
  };
}

export type MonthlyReportData = NonNullable<Awaited<ReturnType<typeof loadMonthlyReport>>>;

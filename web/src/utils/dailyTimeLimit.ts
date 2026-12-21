import { bcErrorText } from './projectSourceLinks';
import type { BCTimeSheetDetail } from '@/types';
import { formatDateForDisplay } from './dateUtils';

type HoursByDate = Pick<BCTimeSheetDetail, 'date' | 'quantity'>;

// Allow for floating-point addition of decimal hours from Business Central.
export const reachesDailyLimit = (hours: number) => hours >= 24 - 1e-9;

export function dailyLimitMessage(date: string) {
  return `Time on ${formatDateForDisplay(date)} must total less than 24 hours across all entries.`;
}

export function dailyHours(details: HoursByDate[]) {
  const totals = new Map<string, number>();
  for (const { date, quantity } of details) {
    if (quantity > 0) totals.set(date, (totals.get(date) ?? 0) + quantity);
  }
  return totals;
}

/** Validate just the affected day. Allow reductions to fix an excessive day in stages. */
export function checkDailyChange(
  details: HoursByDate[],
  date: string,
  hours: number,
  previous = 0
) {
  if (hours <= previous) return;
  const total = (dailyHours(details).get(date) ?? 0) - previous + hours;
  if (reachesDailyLimit(total)) throw new Error(dailyLimitMessage(date));
}

/** Preserve the existing save failure text unless the client or BC rejected the day total. */
export function timeLimitError(error: unknown, fallback: string) {
  const message = bcErrorText(error, fallback);
  return message.includes('must total less than 24 hours') ? message : fallback;
}

import {
  AppDatabaseError,
  type IsoDateString,
  type MonthKey,
  type RecurrenceCustomUnit,
  type RecurrenceFrequency,
} from '@/types';

export interface CivilDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export interface RecurrenceStepRule {
  frequency: RecurrenceFrequency;
  intervalCount: number;
  customUnit: RecurrenceCustomUnit | null;
  anchorDay: number;
  anchorMonth?: number | null;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function pad4(n: number): string {
  return String(n).padStart(4, '0');
}

/**
 * Pure Gregorian leap year check: (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0).
 */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * Exact number of calendar days in a given (year, month [1..12]).
 */
export function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    return isLeapYear(year) ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) {
    return 30;
  }
  if (month >= 1 && month <= 12) {
    return 31;
  }
  throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid calendar month: ${month}.`);
}

/**
 * Parses a 'YYYY-MM-DD' civil calendar string into validated integer components.
 */
export function parseCivilDate(isoDate: IsoDateString): CivilDateParts {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `Invalid civil date format: "${isoDate}". Expected YYYY-MM-DD.`,
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid civil date: "${isoDate}".`);
  }
  return { year, month, day };
}

/**
 * Formats integer (year, month, day) into 'YYYY-MM-DD'.
 */
export function formatCivilDate(year: number, month: number, day: number): IsoDateString {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'Civil date parts must be integers.');
  }
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `Invalid civil date parts: ${year}-${month}-${day}.`,
    );
  }
  return `${pad4(year)}-${pad2(month)}-${pad2(day)}`;
}

/**
 * Parses a 'YYYY-MM' month key into validated integer { year, month }.
 */
export function parseMonthKey(monthKey: MonthKey): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `Invalid month key: "${monthKey}". Expected YYYY-MM.`,
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid month number in "${monthKey}".`);
  }
  return { year, month };
}

/**
 * Returns [firstDayIso, lastDayIso] for a given 'YYYY-MM' month key.
 */
export function getMonthBounds(monthKey: MonthKey): {
  fromDate: IsoDateString;
  toDate: IsoDateString;
} {
  const { year, month } = parseMonthKey(monthKey);
  return {
    fromDate: formatCivilDate(year, month, 1),
    toDate: formatCivilDate(year, month, daysInMonth(year, month)),
  };
}

/**
 * Howard Hinnant's civil-to-epoch-day bijection (days since 1970-01-01).
 * Pure integer arithmetic; completely immune to local timezone / DST transitions.
 */
export function daysFromCivil(year: number, month: number, day: number): number {
  const y = year - (month <= 2 ? 1 : 0);
  const era = Math.floor(y / 400);
  const yoe = y - era * 400; // [0, 399]
  const doy = Math.floor((153 * (month + (month > 2 ? -3 : 9)) + 2) / 5) + day - 1; // [0, 365]
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy; // [0, 146096]
  return era * 146097 + doe - 719468;
}

/**
 * Howard Hinnant's inverse epoch-day-to-civil bijection.
 */
export function civilFromDays(epochDay: number): CivilDateParts {
  const z = epochDay + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097; // [0, 146096]
  const yoe = Math.floor(
    (doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365,
  ); // [0, 399]
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)); // [0, 365]
  const mp = Math.floor((5 * doy + 2) / 153); // [0, 11]
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1; // [1, 31]
  const month = mp + (mp < 10 ? 3 : -9); // [1, 12]
  return {
    year: y + (month <= 2 ? 1 : 0),
    month,
    day,
  };
}

/**
 * Adds exact calendar days to an ISO date using integer epoch-day arithmetic.
 */
export function addDaysToIsoDate(isoDate: IsoDateString, deltaDays: number): IsoDateString {
  if (!Number.isInteger(deltaDays)) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'deltaDays must be an integer.');
  }
  const { year, month, day } = parseCivilDate(isoDate);
  const next = civilFromDays(daysFromCivil(year, month, day) + deltaDays);
  return formatCivilDate(next.year, next.month, next.day);
}

/**
 * Steps by deltaMonths while always clamping against the rule's original anchorDay (1..31),
 * never against a previously clamped month-end day (e.g. Jan 31 -> Feb 28/29 -> Mar 31).
 */
export function addMonthsClamped(
  year: number,
  month: number,
  anchorDay: number,
  deltaMonths: number,
): CivilDateParts {
  if (!Number.isInteger(anchorDay) || anchorDay < 1 || anchorDay > 31) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', `Invalid anchorDay: ${anchorDay}.`);
  }
  if (!Number.isInteger(deltaMonths)) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'deltaMonths must be an integer.');
  }
  const zeroMonth = year * 12 + (month - 1) + deltaMonths;
  const targetYear = Math.floor(zeroMonth / 12);
  const targetMonth = zeroMonth - targetYear * 12 + 1;
  const targetDay = Math.min(anchorDay, daysInMonth(targetYear, targetMonth));
  return {
    year: targetYear,
    month: targetMonth,
    day: targetDay,
  };
}

/**
 * Computes the next scheduled ISO date strictly after `fromDate` for any recurrence rule.
 */
export function computeNextScheduledDate(
  rule: RecurrenceStepRule,
  fromDate: IsoDateString,
): IsoDateString {
  if (!Number.isInteger(rule.intervalCount) || rule.intervalCount < 1) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'intervalCount must be an integer >= 1.');
  }
  const { year, month } = parseCivilDate(fromDate);

  switch (rule.frequency) {
    case 'daily':
      return addDaysToIsoDate(fromDate, rule.intervalCount);

    case 'weekly':
      return addDaysToIsoDate(fromDate, 7 * rule.intervalCount);

    case 'monthly': {
      const next = addMonthsClamped(year, month, rule.anchorDay, rule.intervalCount);
      return formatCivilDate(next.year, next.month, next.day);
    }

    case 'quarterly': {
      const next = addMonthsClamped(year, month, rule.anchorDay, 3 * rule.intervalCount);
      return formatCivilDate(next.year, next.month, next.day);
    }

    case 'semi_annual': {
      const next = addMonthsClamped(year, month, rule.anchorDay, 6 * rule.intervalCount);
      return formatCivilDate(next.year, next.month, next.day);
    }

    case 'yearly': {
      const baseMonth = rule.anchorMonth ?? month;
      const next = addMonthsClamped(year, baseMonth, rule.anchorDay, 12 * rule.intervalCount);
      return formatCivilDate(next.year, next.month, next.day);
    }

    case 'custom': {
      if (!rule.customUnit) {
        throw new AppDatabaseError(
          'DB_VALIDATION_ERROR',
          'customUnit is required when frequency is custom.',
        );
      }
      if (rule.customUnit === 'day') {
        return addDaysToIsoDate(fromDate, rule.intervalCount);
      }
      if (rule.customUnit === 'week') {
        return addDaysToIsoDate(fromDate, 7 * rule.intervalCount);
      }
      if (rule.customUnit === 'month') {
        const next = addMonthsClamped(year, month, rule.anchorDay, rule.intervalCount);
        return formatCivilDate(next.year, next.month, next.day);
      }
      const baseMonth = rule.anchorMonth ?? month;
      const next = addMonthsClamped(year, baseMonth, rule.anchorDay, 12 * rule.intervalCount);
      return formatCivilDate(next.year, next.month, next.day);
    }
  }
}

/**
 * Generates an inclusive ascending sequence of scheduled dates from `firstDate` up to `maxEndDate`.
 */
export function generateScheduledSequence(
  rule: RecurrenceStepRule,
  firstDate: IsoDateString,
  maxEndDate: IsoDateString,
  maxCount = 500,
): IsoDateString[] {
  parseCivilDate(firstDate);
  parseCivilDate(maxEndDate);
  const dates: IsoDateString[] = [];
  let cursor = firstDate;

  while (cursor <= maxEndDate && dates.length < maxCount) {
    dates.push(cursor);
    cursor = computeNextScheduledDate(rule, cursor);
  }
  return dates;
}
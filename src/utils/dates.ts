import type { IsoDateString, MonthKey } from '@/types';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toIsoDate(date: Date): IsoDateString {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function todayIsoDate(): IsoDateString {
  return toIsoDate(new Date());
}

export function yesterdayIsoDate(): IsoDateString {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return toIsoDate(d);
}

export function isValidCivilIsoDate(value: string): value is IsoDateString {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const maxDay =
    month === 2 ? (isLeap ? 29 : 28) : month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
  return day <= maxDay;
}

export function currentMonthKey(): MonthKey {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
}

export function getMonthDateRange(year: number, monthIndex1To12: number): {
  fromDate: IsoDateString;
  toDate: IsoDateString;
  monthKey: MonthKey;
} {
  const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const lastDay =
    monthIndex1To12 === 2
      ? isLeap
        ? 29
        : 28
      : monthIndex1To12 === 4 || monthIndex1To12 === 6 || monthIndex1To12 === 9 || monthIndex1To12 === 11
        ? 30
        : 31;
  const mm = pad2(monthIndex1To12);
  return {
    fromDate: `${year}-${mm}-01`,
    toDate: `${year}-${mm}-${pad2(lastDay)}`,
    monthKey: `${year}-${mm}`,
  };
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export function formatDisplayDate(isoDate: IsoDateString): string {
  if (isoDate === todayIsoDate()) return 'Today';
  if (isoDate === yesterdayIsoDate()) return 'Yesterday';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) return isoDate;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const mon = SHORT_MONTHS[monthIdx] ?? match[2];
  return `${day} ${mon} ${year}`;
}

export function formatMonthLabel(monthKey: MonthKey): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) return monthKey;
  const monthIdx = Number(match[2]) - 1;
  return `${SHORT_MONTHS[monthIdx] ?? match[2]} ${match[1]}`;
}
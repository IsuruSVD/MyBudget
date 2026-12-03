import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import type { Loan, LoanInstallment, RecurringOccurrence, RecurringRule } from '@/types';
import { addDaysToIsoDate, formatMinorAmount, parseCivilDate } from '@/utils';

export const BILL_REMINDERS_CHANNEL_ID = 'mybudget-bill-reminders';
export const LOAN_REMINDERS_CHANNEL_ID = 'mybudget-loan-reminders';

export type NotificationPermissionState = 'granted' | 'denied' | 'undetermined';

export interface RecurringNotificationPayload {
  occurrenceId: string;
  recurringRuleId: string;
  targetRoute: '/recurring';
}

export interface LoanNotificationPayload {
  kind: 'loan_installment';
  loanId: string;
  installmentId: string;
  targetRoute: '/loans/[id]';
}

let handlerConfigured = false;

export function configureNotificationHandler(): void {
  if (handlerConfigured) return;
  handlerConfigured = true;

  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

function mapPermissionStatus(status: Notifications.PermissionStatus): NotificationPermissionState {
  if (status === Notifications.PermissionStatus.GRANTED) return 'granted';
  if (status === Notifications.PermissionStatus.DENIED) return 'denied';
  return 'undetermined';
}

export async function ensureNotificationChannelsAsync(): Promise<void> {
  if (Platform.OS !== 'android') return;

  await Notifications.setNotificationChannelAsync(BILL_REMINDERS_CHANNEL_ID, {
    name: 'Bill & Recurring Reminders',
    importance: AndroidImportance.HIGH,
    vibrationPattern: [0, 200, 150, 200],
    lightColor: '#0F766E',
  });

  await Notifications.setNotificationChannelAsync(LOAN_REMINDERS_CHANNEL_ID, {
    name: 'Loan Repayment Reminders',
    importance: AndroidImportance.DEFAULT,
    lightColor: '#0F766E',
  });
}

export async function getNotificationPermissionStatusAsync(): Promise<NotificationPermissionState> {
  try {
    const current = await Notifications.getPermissionsAsync();
    return mapPermissionStatus(current.status);
  } catch {
    return 'undetermined';
  }
}

export async function initializeNotificationsHookAsync(options?: {
  promptIfUndetermined?: boolean;
}): Promise<NotificationPermissionState> {
  configureNotificationHandler();

  try {
    await ensureNotificationChannelsAsync();
    const existing = await Notifications.getPermissionsAsync();
    if (existing.status === Notifications.PermissionStatus.GRANTED) {
      return 'granted';
    }
    if (options?.promptIfUndetermined && existing.canAskAgain) {
      const requested = await Notifications.requestPermissionsAsync();
      return mapPermissionStatus(requested.status);
    }
    return mapPermissionStatus(existing.status);
  } catch {
    return 'undetermined';
  }
}

export async function cancelOccurrenceNotificationAsync(
  notificationId: string | null | undefined,
): Promise<void> {
  if (!notificationId || Platform.OS === 'web') return;
  try {
    await Notifications.cancelScheduledNotificationAsync(notificationId);
  } catch {
    // Safe no-op if already fired or removed.
  }
}

function buildTriggerDate(
  effectiveDueDate: string,
  reminderDaysBefore: number,
  reminderTimeLocal: string,
): Date | null {
  const triggerIso = addDaysToIsoDate(effectiveDueDate, -Math.max(0, reminderDaysBefore));
  const { year, month, day } = parseCivilDate(triggerIso);
  const timeMatch = /^(\d{2}):(\d{2})$/.exec(reminderTimeLocal);
  const hour = timeMatch ? Number(timeMatch[1]) : 9;
  const minute = timeMatch ? Number(timeMatch[2]) : 0;

  const triggerDate = new Date(year, month - 1, day, hour, minute, 0, 0);
  if (triggerDate.getTime() <= Date.now()) {
    return null;
  }
  return triggerDate;
}

export async function scheduleRecurringOccurrenceNotificationAsync(params: {
  rule: RecurringRule;
  occurrence: RecurringOccurrence;
  accountName: string;
  privacyMaskEnabled: boolean;
  notificationsEnabled: boolean;
}): Promise<string | null> {
  if (Platform.OS === 'web') return null;

  const { rule, occurrence, accountName, privacyMaskEnabled, notificationsEnabled } = params;
  if (!notificationsEnabled || !rule.isActive || !rule.reminderEnabled) {
    return null;
  }
  if (occurrence.status !== 'projected' && occurrence.status !== 'due' && occurrence.status !== 'snoozed') {
    return null;
  }

  const perm = await getNotificationPermissionStatusAsync();
  if (perm !== 'granted') return null;

  const triggerDate = buildTriggerDate(
    occurrence.effectiveDueDate,
    rule.reminderDaysBefore,
    rule.reminderTimeLocal,
  );
  if (!triggerDate) return null;

  await ensureNotificationChannelsAsync();

  const daysBefore = Math.max(0, rule.reminderDaysBefore);
  const whenText =
    daysBefore === 0 ? 'Today' : daysBefore === 1 ? 'Tomorrow' : `in ${daysBefore} days`;

  const formattedAmount = formatMinorAmount(occurrence.expectedAmountMinor, {
    currencyCode: occurrence.currencyCode,
    masked: privacyMaskEnabled,
  });

  const title =
    rule.type === 'expense'
      ? `Bill Due ${whenText}: ${rule.title}`
      : `Expected Income ${whenText}: ${rule.title}`;

  const body = privacyMaskEnabled
    ? rule.type === 'expense'
      ? 'Scheduled bill due • Tap to review in MyBudget'
      : 'Scheduled income expected • Tap to review in MyBudget'
    : rule.type === 'expense'
      ? `${formattedAmount} • Tap to Pay, Snooze, or Skip (not recorded yet)`
      : `${formattedAmount} scheduled for ${accountName}`;

  const payload: RecurringNotificationPayload = {
    occurrenceId: occurrence.id,
    recurringRuleId: rule.id,
    targetRoute: '/recurring',
  };

  try {
    const id = await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: payload as unknown as Record<string, unknown>,
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: triggerDate,
        channelId: Platform.OS === 'android' ? BILL_REMINDERS_CHANNEL_ID : undefined,
      },
    });
    return id;
  } catch {
    return null;
  }
}

export function extractRecurringDeepLinkFromResponse(
  response: Notifications.NotificationResponse | null | undefined,
): { occurrenceId: string; recurringRuleId?: string } | null {
  if (!response) return null;
  const rawData = response.notification.request.content.data as
    | Partial<RecurringNotificationPayload>
    | undefined;
  if (!rawData || typeof rawData.occurrenceId !== 'string') {
    return null;
  }
  return {
    occurrenceId: rawData.occurrenceId,
    recurringRuleId:
      typeof rawData.recurringRuleId === 'string' ? rawData.recurringRuleId : undefined,
  };
}

export async function cancelLoanNotificationsAsync(
  loanId: string,
  installmentId?: string,
): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    const scheduled = await Notifications.getAllScheduledNotificationsAsync();
    for (const item of scheduled) {
      const data = item.content?.data as Partial<LoanNotificationPayload> | undefined;
      if (!data || data.loanId !== loanId) continue;
      if (installmentId && data.installmentId !== installmentId) continue;
      await Notifications.cancelScheduledNotificationAsync(item.identifier);
    }
  } catch {
    // Safe no-op if platform notification inspection fails.
  }
}

export async function scheduleLoanInstallmentRemindersAsync(params: {
  loan: Loan;
  installments: readonly LoanInstallment[];
  privacyMaskEnabled: boolean;
  notificationsEnabled: boolean;
  reminderHour?: number;
  reminderMinute?: number;
}): Promise<string[]> {
  if (Platform.OS === 'web') return [];

  const {
    loan,
    installments,
    privacyMaskEnabled,
    notificationsEnabled,
    reminderHour = 9,
    reminderMinute = 0,
  } = params;

  await cancelLoanNotificationsAsync(loan.id);

  if (!notificationsEnabled || !loan.reminderEnabled || loan.status !== 'active') {
    return [];
  }

  const perm = await getNotificationPermissionStatusAsync();
  if (perm !== 'granted') return [];

  await ensureNotificationChannelsAsync();

  const timeLocal = `${String(Math.min(23, Math.max(0, reminderHour))).padStart(2, '0')}:${String(
    Math.min(59, Math.max(0, reminderMinute)),
  ).padStart(2, '0')}`;

  const unpaid = installments
    .filter((i) => i.status === 'pending' || i.status === 'partial' || i.status === 'overdue')
    .slice(0, 12);

  const scheduledIds: string[] = [];

  for (const inst of unpaid) {
    const remaining = Math.max(0, inst.scheduledTotalMinor - inst.paidAmountMinor);
    if (remaining <= 0) continue;

    const triggerDate = buildTriggerDate(inst.dueDate, 0, timeLocal);
    if (!triggerDate) continue;

    const formattedAmount = formatMinorAmount(remaining, {
      currencyCode: loan.currencyCode,
      masked: privacyMaskEnabled,
    });

    const title =
      loan.direction === 'borrowed'
        ? `Loan Repayment Due: ${loan.title}`
        : `Loan Collection Due: ${loan.title}`;

    const body = privacyMaskEnabled
      ? `Installment #${inst.installmentNumber} due • Tap to view schedule`
      : `${formattedAmount} • Installment #${inst.installmentNumber} (${loan.counterpartyName})`;

    const payload: LoanNotificationPayload = {
      kind: 'loan_installment',
      loanId: loan.id,
      installmentId: inst.id,
      targetRoute: '/loans/[id]',
    };

    try {
      const id = await Notifications.scheduleNotificationAsync({
        content: {
          title,
          body,
          data: payload as unknown as Record<string, unknown>,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: triggerDate,
          channelId: Platform.OS === 'android' ? LOAN_REMINDERS_CHANNEL_ID : undefined,
        },
      });
      scheduledIds.push(id);
    } catch {
      // Skip failing triggers cleanly without blocking loan workflows.
    }
  }

  return scheduledIds;
}

export function extractLoanDeepLinkFromResponse(
  response: Notifications.NotificationResponse | null | undefined,
): { loanId: string; installmentId?: string } | null {
  if (!response) return null;
  const rawData = response.notification.request.content.data as
    | Partial<LoanNotificationPayload>
    | undefined;
  if (!rawData || typeof rawData.loanId !== 'string') {
    return null;
  }
  return {
    loanId: rawData.loanId,
    installmentId: typeof rawData.installmentId === 'string' ? rawData.installmentId : undefined,
  };
}
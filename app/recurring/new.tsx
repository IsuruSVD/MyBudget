import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ACCOUNT_TYPE_META,
  AccountPickerSheet,
  BottomSheetModal,
  CategoryPickerSheet,
  DestructiveButton,
  PrimaryButton,
  QuickDatePicker,
  SecondaryButton,
  resolveCategoryIconName,
} from '@/components';
import { initializeNotificationsHookAsync } from '@/services';
import { useAppStore } from '@/store';
import { getCategoryDisplayColor, getSelectedChipTextColor, useTheme } from '@/theme';
import type {
  RecurrenceCustomUnit,
  RecurrenceFrequency,
  RecordingMode,
  UUID,
} from '@/types';
import {
  formatCivilDate,
  formatMinorAmount,
  isValidCivilIsoDate,
  minorToEditableString,
  parseCivilDate,
  parseDecimalInputToMinor,
  sanitizeDecimalInput,
  todayIsoDate,
} from '@/utils';

const FREQUENCIES: ReadonlyArray<{ value: RecurrenceFrequency; label: string }> = [
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'semi_annual', label: '6 Months' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'custom', label: 'Custom' },
];

const CUSTOM_UNITS: ReadonlyArray<{ value: RecurrenceCustomUnit; label: string }> = [
  { value: 'day', label: 'Days' },
  { value: 'week', label: 'Weeks' },
  { value: 'month', label: 'Months' },
  { value: 'year', label: 'Years' },
];

const LEAD_TIMES = [
  { days: 0, label: 'On due date' },
  { days: 1, label: '1 day before' },
  { days: 3, label: '3 days before' },
  { days: 7, label: '7 days before' },
] as const;

const REMINDER_TIMES = ['08:00', '09:00', '12:00', '18:00'] as const;

function ordinal(n: number): string {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

function firstOfNextMonthIso(): string {
  const d = new Date();
  const next = new Date(d.getFullYear(), d.getMonth() + 1, 1);
  return formatCivilDate(next.getFullYear(), next.getMonth() + 1, 1);
}

export default function NewOrEditRecurringScreen() {
  const { tokens } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const selectedTextColor = getSelectedChipTextColor(tokens);
  const params = useLocalSearchParams<{ id?: string; type?: string }>();

  const recurringRules = useAppStore((s) => s.recurringRules);
  const accounts = useAppStore((s) => s.accounts);
  const categories = useAppStore((s) => s.categories);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const notificationPermission = useAppStore((s) => s.notificationPermission);
  const setNotificationPermission = useAppStore((s) => s.setNotificationPermission);
  const createCategory = useAppStore((s) => s.createCategory);
  const createRecurringRule = useAppStore((s) => s.createRecurringRule);
  const updateRecurringRule = useAppStore((s) => s.updateRecurringRule);
  const deleteRecurringRule = useAppStore((s) => s.deleteRecurringRule);

  const existingRule = useMemo(
    () => (params.id ? recurringRules.find((r) => r.id === params.id) ?? null : null),
    [params.id, recurringRules],
  );
  const isEdit = existingRule !== null;

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.deletedAt === null),
    [accounts],
  );

  const [ruleType, setRuleType] = useState<'expense' | 'income'>(
    existingRule?.type ?? (params.type === 'income' ? 'income' : 'expense'),
  );
  const [title, setTitle] = useState(existingRule?.title ?? '');
  const [amountText, setAmountText] = useState(
    existingRule
      ? minorToEditableString(existingRule.amountMinor, existingRule.currencyCode)
      : '',
  );
  const [accountId, setAccountId] = useState<UUID | null>(existingRule?.accountId ?? null);
  const [categoryId, setCategoryId] = useState<UUID | null>(existingRule?.categoryId ?? null);
  const [frequency, setFrequency] = useState<RecurrenceFrequency>(
    existingRule?.frequency ?? 'monthly',
  );
  const [intervalCount, setIntervalCount] = useState<number>(existingRule?.intervalCount ?? 2);
  const [customUnit, setCustomUnit] = useState<RecurrenceCustomUnit>(
    existingRule?.customUnit ?? 'month',
  );
  const [startDate, setStartDate] = useState(existingRule?.startDate ?? todayIsoDate());
  const [hasEndDate, setHasEndDate] = useState(
    existingRule?.endDate !== null && existingRule?.endDate !== undefined,
  );
  const [endDate, setEndDate] = useState(existingRule?.endDate ?? firstOfNextMonthIso());
  const [recordingMode, setRecordingMode] = useState<RecordingMode>(
    existingRule?.recordingMode ?? 'manual_confirm',
  );
  const [reminderEnabled, setReminderEnabled] = useState(existingRule?.reminderEnabled ?? false);
  const [reminderDaysBefore, setReminderDaysBefore] = useState(
    existingRule?.reminderDaysBefore ?? 1,
  );
  const [reminderTimeLocal, setReminderTimeLocal] = useState(
    existingRule?.reminderTimeLocal ?? '09:00',
  );
  const [isActive, setIsActive] = useState(existingRule?.isActive ?? true);
  const [notes, setNotes] = useState(existingRule?.notes ?? '');

  const [accountSheetOpen, setAccountSheetOpen] = useState(false);
  const [categorySheetOpen, setCategorySheetOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (accountId && activeAccounts.some((a) => a.id === accountId)) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setAccountId(activeAccounts[0]?.id ?? null);
    });
    return () => {
      active = false;
    };
  }, [activeAccounts, accountId]);

  useEffect(() => {
    const valid = categories.filter(
      (c) => c.kind === ruleType && !c.isArchived && c.deletedAt === null,
    );
    if (categoryId && valid.some((c) => c.id === categoryId)) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setCategoryId(valid[0]?.id ?? null);
    });
    return () => {
      active = false;
    };
  }, [categories, ruleType, categoryId]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) ?? null,
    [accounts, accountId],
  );
  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === categoryId) ?? null,
    [categories, categoryId],
  );

  const currency = selectedAccount?.currencyCode ?? primaryCurrency;

  const anchorDay = useMemo(() => {
    if (!isValidCivilIsoDate(startDate)) return 1;
    return parseCivilDate(startDate).day;
  }, [startDate]);

  const isMonthlyAligned =
    frequency === 'monthly' ||
    frequency === 'quarterly' ||
    frequency === 'semi_annual' ||
    frequency === 'yearly' ||
    (frequency === 'custom' && (customUnit === 'month' || customUnit === 'year'));

  const showAnchorClampingBanner = isMonthlyAligned && anchorDay >= 29;

  const handleToggleReminder = async (nextVal: boolean) => {
    setReminderEnabled(nextVal);
    if (nextVal) {
      const status = await initializeNotificationsHookAsync({ promptIfUndetermined: true });
      setNotificationPermission(status);
    }
  };

  const handleSave = async () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('Title is required.');
      return;
    }

    let validMinor = 0;
    try {
      validMinor = parseDecimalInputToMinor(amountText, currency);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : `Enter a valid ${currency} amount.`);
      return;
    }
    if (validMinor <= 0) {
      setFormError(`Expected amount must be greater than ${currency} 0.00.`);
      return;
    }
    if (!selectedAccount) {
      setFormError('Select an account.');
      return;
    }
    if (!selectedCategory) {
      setFormError('Select a category.');
      return;
    }
    if (!isValidCivilIsoDate(startDate)) {
      setFormError('Start date must be a valid YYYY-MM-DD date.');
      return;
    }
    if (hasEndDate) {
      if (!isValidCivilIsoDate(endDate)) {
        setFormError('End date must be a valid YYYY-MM-DD date.');
        return;
      }
      if (endDate < startDate) {
        setFormError('End date must be on or after start date.');
        return;
      }
    }

    setIsSubmitting(true);
    setFormError(null);
    try {
      if (isEdit && existingRule) {
        await updateRecurringRule(existingRule.id, {
          title: trimmedTitle,
          type: ruleType,
          accountId: selectedAccount.id,
          categoryId: selectedCategory.id,
          amountMinor: validMinor,
          frequency,
          intervalCount: frequency === 'custom' ? intervalCount : 1,
          customUnit: frequency === 'custom' ? customUnit : null,
          startDate,
          endDate: hasEndDate ? endDate : null,
          recordingMode,
          reminderEnabled,
          reminderDaysBefore,
          reminderTimeLocal,
          isActive,
          notes: notes.trim() || null,
        });
      } else {
        await createRecurringRule({
          title: trimmedTitle,
          type: ruleType,
          accountId: selectedAccount.id,
          categoryId: selectedCategory.id,
          amountMinor: validMinor,
          frequency,
          intervalCount: frequency === 'custom' ? intervalCount : 1,
          customUnit: frequency === 'custom' ? customUnit : null,
          startDate,
          endDate: hasEndDate ? endDate : null,
          recordingMode,
          reminderEnabled,
          reminderDaysBefore,
          reminderTimeLocal,
          notes: notes.trim() || null,
        });
      }
      router.back();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save recurring rule.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!existingRule) return;
    setIsSubmitting(true);
    try {
      await deleteRecurringRule(existingRule.id);
      setConfirmDeleteOpen(false);
      router.replace('/recurring?tab=rules');
    } catch (err) {
      setConfirmDeleteOpen(false);
      setFormError(err instanceof Error ? err.message : 'Failed to delete recurring rule.');
    } finally {
      setIsSubmitting(false);
    }
  };
  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={[styles.flex, { backgroundColor: tokens.colors.bgCanvas }]}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: tokens.spacing.lg,
          gap: tokens.spacing.md,
          paddingBottom: tokens.spacing.xxxl,
        }}
      >
        <View
          style={[
            styles.segmentedTrack,
            {
              backgroundColor: tokens.colors.bgSurfaceMuted,
              borderRadius: tokens.radius.md,
              borderColor: tokens.colors.borderSubtle,
            },
          ]}
        >
          {(
            [
              { key: 'expense', label: 'Expense (Bill / Sub)', color: tokens.colors.expense },
              { key: 'income', label: 'Income (Salary)', color: tokens.colors.income },
            ] as const
          ).map((opt) => {
            const active = ruleType === opt.key;
            return (
              <Pressable
                key={opt.key}
                onPress={() => setRuleType(opt.key)}
                style={[
                  styles.segmentedTab,
                  active ? tokens.elevation.sm : undefined,
                  {
                    backgroundColor: active ? tokens.colors.bgSurface : 'transparent',
                    borderRadius: tokens.radius.sm,
                  },
                ]}
              >
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.78}
                  maxFontSizeMultiplier={1.35}
                  style={[
                    tokens.typography.buttonLabel,
                    {
                      color: active ? opt.color : tokens.colors.textSecondary,
                      fontSize: 13,
                      flexShrink: 1,
                      textAlign: 'center',
                    },
                  ]}
                >
                  {opt.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            TITLE *
          </Text>
          <TextInput
            value={title}
            onChangeText={(t) => {
              setTitle(t);
              if (formError) setFormError(null);
            }}
            placeholder={ruleType === 'income' ? 'e.g. Monthly Salary' : 'e.g. Fiber Internet, Rent'}
            placeholderTextColor={tokens.colors.textMuted}
            style={[
              styles.input,
              tokens.typography.body,
              {
                color: tokens.colors.textPrimary,
                backgroundColor: tokens.colors.bgSurface,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.sm,
              },
            ]}
          />
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            EXPECTED AMOUNT ({currency}) *
          </Text>
          <View
            style={[
              styles.amountBox,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <Text style={[tokens.typography.heading3, { color: tokens.colors.textSecondary }]}>
              {currency}
            </Text>
            <TextInput
              value={amountText}
              onChangeText={(text) => {
                setAmountText(sanitizeDecimalInput(text, currency));
                if (formError) setFormError(null);
              }}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={tokens.colors.textMuted}
              style={[styles.amountInput, tokens.typography.displayHero, { color: tokens.colors.textPrimary }]}
            />
          </View>
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            CATEGORY *
          </Text>
          <Pressable
            onPress={() => setCategorySheetOpen(true)}
            style={[
              styles.pickerField,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            {selectedCategory ? (
              <Ionicons
                name={resolveCategoryIconName(selectedCategory.iconName)}
                size={18}
                color={getCategoryDisplayColor(selectedCategory.colorToken, tokens.mode)}
              />
            ) : null}
            <Text style={[tokens.typography.bodyMedium, { flex: 1, color: tokens.colors.textPrimary }]}>
              {selectedCategory?.name ?? 'Select category'}
            </Text>
            <Ionicons name="chevron-down" size={18} color={tokens.colors.textMuted} />
          </Pressable>
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            ACCOUNT *
          </Text>
          <Pressable
            onPress={() => setAccountSheetOpen(true)}
            style={[
              styles.pickerField,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.md,
              },
            ]}
          >
            <Ionicons
              name={selectedAccount ? ACCOUNT_TYPE_META[selectedAccount.accountType].icon : 'wallet-outline'}
              size={18}
              color={selectedTextColor}
            />
            <View style={{ flex: 1 }}>
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                {selectedAccount?.name ?? 'Select account'}
              </Text>
              {selectedAccount ? (
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Balance:{' '}
                  {formatMinorAmount(selectedAccount.currentBalanceMinor, {
                    currencyCode: selectedAccount.currencyCode,
                  })}
                </Text>
              ) : null}
            </View>
            <Ionicons name="chevron-down" size={18} color={tokens.colors.textMuted} />
          </Pressable>
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            FREQUENCY
          </Text>
          <View style={styles.wrapRow}>
            {FREQUENCIES.map((freq) => {
              const active = frequency === freq.value;
              return (
                <Pressable
                  key={freq.value}
                  onPress={() => setFrequency(freq.value)}
                  style={[
                    styles.pill,
                    {
                      backgroundColor: active
                        ? tokens.colors.brandPrimarySoft
                        : tokens.colors.bgSurface,
                      borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                      borderRadius: tokens.radius.full,
                    },
                  ]}
                >
                  <Text
                    style={[
                      tokens.typography.caption,
                      { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' },
                    ]}
                  >
                    {freq.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {frequency === 'custom' ? (
            <View
              style={[
                styles.customDrawer,
                {
                  backgroundColor: tokens.colors.bgSurface,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.md,
                },
              ]}
            >
              <View style={styles.stepperRow}>
                <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  Every
                </Text>
                <Pressable
                  onPress={() => setIntervalCount((n) => Math.max(1, n - 1))}
                  style={[
                    styles.stepBtn,
                    { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.sm },
                  ]}
                >
                  <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
                    −
                  </Text>
                </Pressable>
                <Text style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary, minWidth: 28, textAlign: 'center' }]}>
                  {intervalCount}
                </Text>
                <Pressable
                  onPress={() => setIntervalCount((n) => Math.min(365, n + 1))}
                  style={[
                    styles.stepBtn,
                    { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.sm },
                  ]}
                >
                  <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
                    +
                  </Text>
                </Pressable>
              </View>

              <View style={styles.wrapRow}>
                {CUSTOM_UNITS.map((u) => {
                  const active = customUnit === u.value;
                  return (
                    <Pressable
                      key={u.value}
                      onPress={() => setCustomUnit(u.value)}
                      style={[
                        styles.pill,
                        {
                          backgroundColor: active
                            ? tokens.colors.brandPrimarySoft
                            : tokens.colors.bgSurfaceMuted,
                          borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          tokens.typography.caption,
                          { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' },
                        ]}
                      >
                        {u.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <QuickDatePicker value={startDate} onChange={setStartDate} label="START DATE" />
          <Pressable
            onPress={() => setStartDate(firstOfNextMonthIso())}
            style={[
              styles.pill,
              {
                alignSelf: 'flex-start',
                backgroundColor:
                  startDate === firstOfNextMonthIso()
                    ? tokens.colors.brandPrimarySoft
                    : tokens.colors.bgSurface,
                borderColor:
                  startDate === firstOfNextMonthIso()
                    ? tokens.colors.brandPrimary
                    : tokens.colors.borderSubtle,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text
              style={[
                tokens.typography.caption,
                {
                  color:
                    startDate === firstOfNextMonthIso()
                      ? selectedTextColor
                      : tokens.colors.textSecondary,
                  fontWeight: '600',
                },
              ]}
            >
              1st of Next Month ({firstOfNextMonthIso()})
            </Text>
          </Pressable>
        </View>

        {showAnchorClampingBanner ? (
          <View
            style={[
              styles.banner,
              {
                backgroundColor: tokens.colors.infoBg,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.md,
              },
            ]}
          >
            <Ionicons name="information-circle" size={18} color={tokens.colors.info} />
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
              Day {anchorDay} Anchor Rule: In shorter months (e.g., Feb 28/29 or 30-day months), the due date adjusts to the last day of the month and automatically restores to the {ordinal(anchorDay)} on longer months.
            </Text>
          </View>
        ) : null}

        <View
          style={[
            styles.switchCard,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
              padding: tokens.spacing.md,
              gap: tokens.spacing.sm,
            },
          ]}
        >
          <View style={styles.switchRow}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              Set End Date (Optional)
            </Text>
            <Switch
              value={hasEndDate}
              onValueChange={setHasEndDate}
              trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimary }}
            />
          </View>
          {hasEndDate ? (
            <QuickDatePicker value={endDate} onChange={setEndDate} label="END DATE" />
          ) : null}
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            PROCESSING MODE
          </Text>
          {(
            [
              {
                mode: 'manual_confirm',
                title: 'Manual Confirmation (Recommended)',
                desc: 'Sends a reminder when due. Nothing posts to your accounts until you tap Mark Paid.',
              },
              {
                mode: 'auto_record',
                title: 'Automatic Recording',
                desc: 'Automatically posts the transaction on the due date when you open MyBudget.',
              },
            ] as const
          ).map((card) => {
            const active = recordingMode === card.mode;
            return (
              <Pressable
                key={card.mode}
                onPress={() => setRecordingMode(card.mode)}
                style={[
                  styles.radioCard,
                  {
                    backgroundColor: active
                      ? tokens.colors.brandPrimarySoft
                      : tokens.colors.bgSurface,
                    borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                    borderWidth: active ? 2 : 1,
                    borderRadius: tokens.radius.md,
                    padding: tokens.spacing.md,
                  },
                ]}
              >
                <Ionicons
                  name={active ? 'radio-button-on' : 'radio-button-off'}
                  size={20}
                  color={active ? selectedTextColor : tokens.colors.textMuted}
                />
                <View style={{ flex: 1, gap: 2 }}>
                  <Text
                    style={[
                      tokens.typography.bodyMedium,
                      { color: active ? selectedTextColor : tokens.colors.textPrimary },
                    ]}
                  >
                    {card.title}
                  </Text>
                  <Text
                    style={[
                      tokens.typography.caption,
                      { color: active ? selectedTextColor : tokens.colors.textSecondary },
                    ]}
                  >
                    {card.desc}
                  </Text>
                </View>
              </Pressable>
            );
          })}

          {recordingMode === 'auto_record' ? (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: tokens.colors.warningBg,
                  borderColor: tokens.colors.warning,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.md,
                },
              ]}
            >
              <Ionicons name="warning" size={18} color={tokens.colors.warning} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                Auto-recorded items write immediately on their due date using the expected amount. You can still edit or delete posted transactions in Payment History.
              </Text>
            </View>
          ) : null}
        </View>

        <View
          style={[
            styles.switchCard,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
              padding: tokens.spacing.md,
              gap: tokens.spacing.sm,
            },
          ]}
        >
          <View style={styles.switchRow}>
            <View style={{ flex: 1, paddingRight: 10 }}>
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                Remind me before due date
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Local device notification (no silent auto-posting)
              </Text>
            </View>
            <Switch
              value={reminderEnabled}
              onValueChange={handleToggleReminder}
              trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimary }}
            />
          </View>

          {reminderEnabled ? (
            <View style={{ gap: tokens.spacing.sm }}>
              <View style={styles.wrapRow}>
                {LEAD_TIMES.map((lt) => {
                  const active = reminderDaysBefore === lt.days;
                  return (
                    <Pressable
                      key={lt.days}
                      onPress={() => setReminderDaysBefore(lt.days)}
                      style={[
                        styles.pill,
                        {
                          backgroundColor: active
                            ? tokens.colors.brandPrimarySoft
                            : tokens.colors.bgSurfaceMuted,
                          borderColor: active
                            ? tokens.colors.brandPrimary
                            : tokens.colors.borderSubtle,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          tokens.typography.caption,
                          { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' },
                        ]}
                      >
                        {lt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ gap: 6 }}>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Reminder Time
                </Text>
                <View style={styles.wrapRow}>
                  {REMINDER_TIMES.map((t) => {
                    const active = reminderTimeLocal === t;
                    return (
                      <Pressable
                        key={t}
                        onPress={() => setReminderTimeLocal(t)}
                        style={[
                          styles.pill,
                          {
                            backgroundColor: active
                              ? tokens.colors.brandPrimarySoft
                              : tokens.colors.bgSurfaceMuted,
                            borderColor: active
                              ? tokens.colors.brandPrimary
                              : tokens.colors.borderSubtle,
                            borderRadius: tokens.radius.full,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            tokens.typography.monoAmountSm,
                            { color: active ? selectedTextColor : tokens.colors.textSecondary },
                          ]}
                        >
                          {t}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>

              {notificationPermission === 'denied' ? (
                <View
                  style={[
                    styles.banner,
                    {
                      backgroundColor: tokens.colors.warningBg,
                      borderColor: tokens.colors.warning,
                      borderRadius: tokens.radius.md,
                      padding: tokens.spacing.md,
                    },
                  ]}
                >
                  <Ionicons name="notifications-off-outline" size={18} color={tokens.colors.warning} />
                  <View style={{ flex: 1, gap: 6 }}>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary }]}>
                      System notifications are off. Enable permissions in device settings to receive bill alerts.
                    </Text>
                    <SecondaryButton
                      label="Open Settings"
                      onPress={() => Linking.openSettings().catch(() => {})}
                    />
                  </View>
                </View>
              ) : null}
            </View>
          ) : null}
        </View>

        {isEdit ? (
          <View
            style={[
              styles.switchCard,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.md,
              },
            ]}
          >
            <View style={styles.switchRow}>
              <View style={{ flex: 1, paddingRight: 10 }}>
                <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  Rule Active
                </Text>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Pausing stops future occurrence generation without deleting past history.
                </Text>
              </View>
              <Switch
                value={isActive}
                onValueChange={setIsActive}
                trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimary }}
              />
            </View>
          </View>
        ) : null}

        <TextInput
          value={notes}
          onChangeText={setNotes}
          placeholder="Optional notes..."
          placeholderTextColor={tokens.colors.textMuted}
          style={[
            styles.input,
            tokens.typography.body,
            {
              color: tokens.colors.textPrimary,
              backgroundColor: tokens.colors.bgSurface,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.sm,
            },
          ]}
        />

        {isEdit ? (
          <DestructiveButton
            label="Delete Rule"
            disabled={isSubmitting}
            onPress={() => setConfirmDeleteOpen(true)}
          />
        ) : null}

        {formError ? (
          <View
            style={[
              styles.banner,
              {
                backgroundColor: tokens.colors.expenseBg,
                borderColor: tokens.colors.expense,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.md,
              },
            ]}
          >
            <Ionicons name="alert-circle" size={18} color={tokens.colors.expense} />
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
              {formError}
            </Text>
          </View>
        ) : null}
      </ScrollView>

      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderTopColor: tokens.colors.borderSubtle,
            paddingBottom: Math.max(insets.bottom, tokens.spacing.lg),
          },
        ]}
      >
        <PrimaryButton
          label="Save Recurring Rule"
          loading={isSubmitting}
          onPress={handleSave}
        />
      </View>

      <AccountPickerSheet
        visible={accountSheetOpen}
        title="Select Account"
        accounts={activeAccounts}
        selectedAccountId={accountId}
        onSelect={(acc) => setAccountId(acc.id)}
        onAddAccountPress={() => router.push('/accounts/new')}
        onClose={() => setAccountSheetOpen(false)}
      />

      <CategoryPickerSheet
        visible={categorySheetOpen}
        kind={ruleType}
        categories={categories}
        selectedCategoryId={categoryId}
        onSelect={(cat) => setCategoryId(cat.id)}
        onCreateCategory={createCategory}
        onClose={() => setCategorySheetOpen(false)}
      />

      <BottomSheetModal
        visible={confirmDeleteOpen}
        title="Delete Recurring Rule?"
        onClose={() => setConfirmDeleteOpen(false)}
        isSubmitting={isSubmitting}
        maxHeight="52%"
        scrollable={false}
        footer={
          <View style={styles.footerRow}>
            <SecondaryButton
              label="Cancel"
              disabled={isSubmitting}
              onPress={() => setConfirmDeleteOpen(false)}
              style={{ flex: 1 }}
            />
            <DestructiveButton
              label="Delete Rule"
              loading={isSubmitting}
              onPress={handleDelete}
              style={{ flex: 1 }}
            />
          </View>
        }
      >
        <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
          Deletes this recurring schedule and cancels future unpaid occurrences. Already-paid transactions remain in your ledger.
        </Text>
      </BottomSheetModal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  segmentedTrack: { minHeight: 48, flexDirection: 'row', padding: 4, borderWidth: 1, gap: 4 },
  segmentedTab: { flex: 1, minHeight: 40, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 48, paddingHorizontal: 14, borderWidth: 1 },
  amountBox: { minHeight: 60, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, borderWidth: 1, gap: 10 },
  amountInput: { flex: 1, paddingVertical: 10 },
  pickerField: { minHeight: 54, paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrapRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { minHeight: 44, paddingHorizontal: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  customDrawer: { borderWidth: 1, gap: 10, marginTop: 4 },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderWidth: 1 },
  switchCard: { borderWidth: 1 },
  switchRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  radioCard: { minHeight: 68, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  stickyFooter: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
  footerRow: { flexDirection: 'row', gap: 12 },
});
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  computeLoanSchedulePreview,
  type ForecastHorizonMonths,
  type ScenarioAdjustment,
} from '@/services';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type {
  Bps,
  Category,
  CurrencyCode,
  MinorAmount,
  MonthKey,
  RecurrenceFrequency,
  SavingsGoal,
  UUID,
} from '@/types';
import { addMonthsClamped, parseCivilDate } from '@/utils/calendarMath';
import {
  formatMinorAmount,
  formatMonthLabel,
  isValidCivilIsoDate,
  minorToEditableString,
  parseDecimalInputToMinor,
  todayIsoDate,
} from '@/utils';
import { BottomSheetModal } from './BottomSheetModal';
import { PrimaryButton, SecondaryButton } from './Buttons';
import { CategoryPickerSheet } from './CategoryPickerSheet';

export interface AddAdjustmentSheetProps {
  visible: boolean;
  currencyCode: CurrencyCode;
  horizonMonths: ForecastHorizonMonths;
  baseMonth: MonthKey;
  categories: readonly Category[];
  savingsGoals: readonly SavingsGoal[];
  editingAdjustment: ScenarioAdjustment | null;
  onSave: (adjustment: ScenarioAdjustment) => void;
  onClose: () => void;
}

type AdjustmentKind = ScenarioAdjustment['kind'];

const SCENARIO_KINDS: ReadonlyArray<{
  kind: AdjustmentKind;
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { kind: 'salary_change', title: 'Salary / Income', icon: 'trending-up-outline' },
  { kind: 'expense_delta', title: 'Expense Change', icon: 'trending-down-outline' },
  { kind: 'savings_contribution', title: 'Monthly Savings', icon: 'flag-outline' },
  { kind: 'new_loan', title: 'New Loan (EMI)', icon: 'card-outline' },
  { kind: 'recurring_addition', title: 'New Recurring', icon: 'repeat-outline' },
  { kind: 'large_planned_purchase', title: 'Big Purchase', icon: 'bag-handle-outline' },
];

function parsePercentStringToBps(raw: string): Bps {
  const cleaned = raw.trim().replace(/,/g, '');
  if (!cleaned) throw new Error('Enter a percentage value.');
  const m = /^(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned);
  if (!m) throw new Error('Enter a valid percentage (up to 2 decimals, e.g., 12.5).');
  const whole = Number(m[1] ?? '0');
  const frac = (m[2] ?? '').padEnd(2, '0');
  const bps = whole * 100 + Number(frac);
  if (!Number.isSafeInteger(bps) || bps < 0) {
    throw new Error('Percentage is out of valid range.');
  }
  return bps;
}

function formatBpsToEditable(bps: Bps): string {
  const abs = Math.abs(bps);
  const whole = Math.floor(abs / 100);
  const rem = abs % 100;
  return rem === 0 ? String(whole) : `${whole}.${String(rem).padStart(2, '0')}`;
}

function generateLocalId(): string {
  return `sim-${Date.now()}-${Math.floor(Math.random() * 1_000_000)}`;
}

export function AddAdjustmentSheet({
  visible,
  currencyCode,
  horizonMonths,
  baseMonth,
  categories,
  savingsGoals,
  editingAdjustment,
  onSave,
  onClose,
}: AddAdjustmentSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [kind, setKind] = useState<AdjustmentKind>('salary_change');
  const [labelText, setLabelText] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);

  // Shared timing
  const [startMonthNum, setStartMonthNum] = useState(1);
  const [hasEndMonth, setHasEndMonth] = useState(false);
  const [endMonthNum, setEndMonthNum] = useState<number>(horizonMonths);

  // salary_change / expense_delta
  const [salaryTarget, setSalaryTarget] = useState<'recurring_income' | 'total_income'>('recurring_income');
  const [deltaMode, setDeltaMode] = useState<'fixed_minor' | 'percent_bps'>('percent_bps');
  const [deltaDirection, setDeltaDirection] = useState<'increase' | 'reduce'>('increase');
  const [amountOrPercentText, setAmountOrPercentText] = useState('');
  const [expenseCategoryId, setExpenseCategoryId] = useState<UUID | null>(null);
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);

  // savings_contribution
  const [targetGoalId, setTargetGoalId] = useState<UUID | null>(null);

  // new_loan
  const [loanDirection, setLoanDirection] = useState<'borrowed' | 'lent'>('borrowed');
  const [loanPrincipalText, setLoanPrincipalText] = useState('');
  const [loanRateText, setLoanRateText] = useState('12');
  const [loanTermText, setLoanTermText] = useState('24');
  const [loanMethod, setLoanMethod] = useState<'amortized_emi' | 'flat_interest' | 'zero_interest'>('amortized_emi');
  const [includeDisbursement, setIncludeDisbursement] = useState(false);

  // recurring_addition
  const [recType, setRecType] = useState<'income' | 'expense'>('expense');
  const [recFrequency, setRecFrequency] = useState<RecurrenceFrequency>('monthly');
  const [recStartDate, setRecStartDate] = useState(todayIsoDate());
  const [recEndDate, setRecEndDate] = useState('');

  // large_planned_purchase
  const [fundingSource, setFundingSource] = useState<'available_cash' | 'savings_drawdown'>('available_cash');

  const activeGoals = useMemo(
    () =>
      savingsGoals.filter(
        (g) => g.deletedAt === null && g.status === 'active' && g.currencyCode === currencyCode,
      ),
    [savingsGoals, currencyCode],
  );

  const selectedExpenseCat = useMemo(
    () => categories.find((c) => c.id === expenseCategoryId) ?? null,
    [categories, expenseCategoryId],
  );

  const horizonMonthLabels = useMemo(() => {
    const parsedBase = parseCivilDate(`${baseMonth}-01`);
    return Array.from({ length: horizonMonths }, (_, idx) => {
      const mDate = addMonthsClamped(parsedBase.year, parsedBase.month, idx + 1, 1);
      const key = `${mDate.year}-${String(mDate.month).padStart(2, '0')}`;
      return { monthNum: idx + 1, label: `M${idx + 1} (${formatMonthLabel(key)})` };
    });
  }, [baseMonth, horizonMonths]);

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setErrorText(null);
      if (!editingAdjustment) {
        setKind('salary_change');
        setLabelText('');
        setStartMonthNum(1);
        setHasEndMonth(false);
        setEndMonthNum(horizonMonths);
        setSalaryTarget('recurring_income');
        setDeltaMode('percent_bps');
        setDeltaDirection('increase');
        setAmountOrPercentText('15');
        setExpenseCategoryId(null);
        setTargetGoalId(activeGoals[0]?.id ?? null);
        setLoanDirection('borrowed');
        setLoanPrincipalText('500000');
        setLoanRateText('12');
        setLoanTermText('24');
        setLoanMethod('amortized_emi');
        setIncludeDisbursement(false);
        setRecType('expense');
        setRecFrequency('monthly');
        setRecStartDate(todayIsoDate());
        setRecEndDate('');
        setFundingSource('available_cash');
        return;
      }

      setKind(editingAdjustment.kind);
      setLabelText(editingAdjustment.label);
      if (editingAdjustment.kind === 'salary_change') {
        setSalaryTarget(editingAdjustment.target);
        setDeltaMode(editingAdjustment.mode);
        const rawVal =
          editingAdjustment.mode === 'fixed_minor'
            ? editingAdjustment.deltaMinor ?? 0
            : editingAdjustment.deltaBps ?? 0;
        setDeltaDirection(rawVal >= 0 ? 'increase' : 'reduce');
        setAmountOrPercentText(
          editingAdjustment.mode === 'fixed_minor'
            ? minorToEditableString(Math.abs(rawVal), currencyCode)
            : formatBpsToEditable(rawVal),
        );
        setStartMonthNum(Math.min(horizonMonths, editingAdjustment.startMonthIndex + 1));
        setHasEndMonth(editingAdjustment.endMonthIndex !== undefined);
        setEndMonthNum(
          editingAdjustment.endMonthIndex !== undefined
            ? Math.min(horizonMonths, editingAdjustment.endMonthIndex + 1)
            : horizonMonths,
        );
      } else if (editingAdjustment.kind === 'expense_delta') {
        setExpenseCategoryId(editingAdjustment.categoryId);
        setDeltaMode(editingAdjustment.mode);
        const rawVal =
          editingAdjustment.mode === 'fixed_minor'
            ? editingAdjustment.deltaMinor ?? 0
            : editingAdjustment.deltaBps ?? 0;
        setDeltaDirection(rawVal <= 0 ? 'reduce' : 'increase');
        setAmountOrPercentText(
          editingAdjustment.mode === 'fixed_minor'
            ? minorToEditableString(Math.abs(rawVal), currencyCode)
            : formatBpsToEditable(rawVal),
        );
        setStartMonthNum(Math.min(horizonMonths, editingAdjustment.startMonthIndex + 1));
        setHasEndMonth(editingAdjustment.endMonthIndex !== undefined);
        setEndMonthNum(
          editingAdjustment.endMonthIndex !== undefined
            ? Math.min(horizonMonths, editingAdjustment.endMonthIndex + 1)
            : horizonMonths,
        );
      } else if (editingAdjustment.kind === 'savings_contribution') {
        setAmountOrPercentText(
          minorToEditableString(editingAdjustment.monthlyAmountMinor, currencyCode),
        );
        setTargetGoalId(editingAdjustment.targetGoalId);
        setStartMonthNum(Math.min(horizonMonths, editingAdjustment.startMonthIndex + 1));
        setHasEndMonth(editingAdjustment.endMonthIndex !== undefined);
        setEndMonthNum(
          editingAdjustment.endMonthIndex !== undefined
            ? Math.min(horizonMonths, editingAdjustment.endMonthIndex + 1)
            : horizonMonths,
        );
      } else if (editingAdjustment.kind === 'new_loan') {
        setLoanDirection(editingAdjustment.direction);
        setLoanPrincipalText(
          minorToEditableString(editingAdjustment.principalMinor, currencyCode),
        );
        setLoanRateText(formatBpsToEditable(editingAdjustment.annualInterestRateBps));
        setLoanTermText(String(editingAdjustment.termMonths));
        setLoanMethod(editingAdjustment.repaymentMethod);
        setIncludeDisbursement(editingAdjustment.includeDisbursementInStartingMonth);
        setStartMonthNum(Math.min(horizonMonths, editingAdjustment.startMonthIndex + 1));
      } else if (editingAdjustment.kind === 'recurring_addition') {
        setRecType(editingAdjustment.type);
        setAmountOrPercentText(minorToEditableString(editingAdjustment.amountMinor, currencyCode));
        setRecFrequency(editingAdjustment.frequency);
        setRecStartDate(editingAdjustment.startDate);
        setRecEndDate(editingAdjustment.endDate ?? '');
        setExpenseCategoryId(editingAdjustment.categoryId);
      } else if (editingAdjustment.kind === 'large_planned_purchase') {
        setAmountOrPercentText(minorToEditableString(editingAdjustment.amountMinor, currencyCode));
        setStartMonthNum(Math.min(horizonMonths, editingAdjustment.targetMonthIndex + 1));
        setFundingSource(editingAdjustment.fundingSource);
        setExpenseCategoryId(editingAdjustment.categoryId);
      }
    });
    return () => {
      active = false;
    };
  }, [visible, editingAdjustment, horizonMonths, activeGoals, currencyCode]);

  const liveLoanPreview = useMemo(() => {
    if (kind !== 'new_loan') return null;
    try {
      const principalMinor = parseDecimalInputToMinor(loanPrincipalText, currencyCode);
      const rateBps =
        loanMethod === 'zero_interest' ? 0 : parsePercentStringToBps(loanRateText || '0');
      const termMonths = Number.parseInt(loanTermText.trim(), 10);
      if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 600 || principalMinor <= 0) {
        return null;
      }
      return computeLoanSchedulePreview({
        principalMinor,
        annualInterestRateBps: rateBps,
        termMonths,
        repaymentMethod: loanMethod,
      });
    } catch {
      return null;
    }
  }, [kind, loanPrincipalText, loanRateText, loanTermText, loanMethod, currencyCode]);

  const handleSave = () => {
    setErrorText(null);
    const id = editingAdjustment?.id ?? generateLocalId();
    const startMonthIndex = Math.max(0, startMonthNum - 1);
    const endMonthIndex =
      hasEndMonth && endMonthNum >= startMonthNum ? endMonthNum - 1 : undefined;

    try {
      if (kind === 'salary_change') {
        const sign = deltaDirection === 'reduce' ? -1 : 1;
        if (deltaMode === 'fixed_minor') {
          const minor = parseDecimalInputToMinor(amountOrPercentText, currencyCode);
          if (minor <= 0) throw new Error('Amount must be greater than zero.');
          const signedMinor = minor * sign;
          onSave({
            id,
            kind,
            label:
              labelText.trim() ||
              `${sign > 0 ? '+' : '−'}${formatMinorAmount(minor, { currencyCode, showDecimals: false })} Income`,
            mode: 'fixed_minor',
            target: salaryTarget,
            deltaMinor: signedMinor,
            startMonthIndex,
            endMonthIndex,
          });
        } else {
          const bps = parsePercentStringToBps(amountOrPercentText);
          if (bps <= 0) throw new Error('Percentage must be greater than zero.');
          const signedBps = bps * sign;
          onSave({
            id,
            kind,
            label: labelText.trim() || `${sign > 0 ? '+' : '−'}${bps / 100}% Income`,
            mode: 'percent_bps',
            target: salaryTarget,
            deltaBps: signedBps,
            startMonthIndex,
            endMonthIndex,
          });
        }
      } else if (kind === 'expense_delta') {
        const sign = deltaDirection === 'reduce' ? -1 : 1;
        const catSuffix = selectedExpenseCat ? ` (${selectedExpenseCat.name})` : '';
        if (deltaMode === 'fixed_minor') {
          const minor = parseDecimalInputToMinor(amountOrPercentText, currencyCode);
          if (minor <= 0) throw new Error('Amount must be greater than zero.');
          onSave({
            id,
            kind,
            label:
              labelText.trim() ||
              `${sign < 0 ? 'Cut' : 'Add'} ${formatMinorAmount(minor, { currencyCode, showDecimals: false })}${catSuffix}`,
            mode: 'fixed_minor',
            categoryId: expenseCategoryId,
            deltaMinor: minor * sign,
            startMonthIndex,
            endMonthIndex,
          });
        } else {
          const bps = parsePercentStringToBps(amountOrPercentText);
          if (bps <= 0) throw new Error('Percentage must be greater than zero.');
          onSave({
            id,
            kind,
            label: labelText.trim() || `${sign < 0 ? 'Cut' : 'Increase'} ${bps / 100}%${catSuffix}`,
            mode: 'percent_bps',
            categoryId: expenseCategoryId,
            deltaBps: bps * sign,
            startMonthIndex,
            endMonthIndex,
          });
        }
      } else if (kind === 'savings_contribution') {
        const monthlyAmountMinor = parseDecimalInputToMinor(amountOrPercentText, currencyCode);
        if (monthlyAmountMinor <= 0) throw new Error('Monthly savings must be greater than zero.');
        const matchedGoal = activeGoals.find((g) => g.id === targetGoalId) ?? null;
        onSave({
          id,
          kind,
          label:
            labelText.trim() ||
            `Save ${formatMinorAmount(monthlyAmountMinor, { currencyCode, showDecimals: false })}/mo${matchedGoal ? ` -> ${matchedGoal.name}` : ''}`,
          monthlyAmountMinor,
          targetGoalId,
          startMonthIndex,
          endMonthIndex,
        });
      } else if (kind === 'new_loan') {
        const principalMinor = parseDecimalInputToMinor(loanPrincipalText, currencyCode);
        if (principalMinor <= 0) throw new Error('Principal must be greater than zero.');
        const annualInterestRateBps =
          loanMethod === 'zero_interest' ? 0 : parsePercentStringToBps(loanRateText || '0');
        const termMonths = Number.parseInt(loanTermText.trim(), 10);
        if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 600) {
          throw new Error('Loan term must be between 1 and 600 months.');
        }
        onSave({
          id,
          kind,
          label:
            labelText.trim() ||
            `New ${loanDirection === 'borrowed' ? 'Loan' : 'Lent Loan'}: ${formatMinorAmount(principalMinor, { currencyCode, showDecimals: false })} @ ${annualInterestRateBps / 100}% (${termMonths}m)`,
          direction: loanDirection,
          principalMinor,
          annualInterestRateBps,
          termMonths,
          startMonthIndex,
          repaymentMethod: loanMethod,
          includeDisbursementInStartingMonth: includeDisbursement,
        });
      } else if (kind === 'recurring_addition') {
        const amountMinor = parseDecimalInputToMinor(amountOrPercentText, currencyCode);
        if (amountMinor <= 0) throw new Error('Recurring amount must be greater than zero.');
        const sDate = recStartDate.trim();
        if (!isValidCivilIsoDate(sDate)) {
          throw new Error('Start date must be a valid calendar date (YYYY-MM-DD).');
        }
        const eDate = recEndDate.trim() || null;
        if (eDate && (!isValidCivilIsoDate(eDate) || eDate < sDate)) {
          throw new Error('End date must be valid and on or after the start date.');
        }
        onSave({
          id,
          kind,
          label:
            labelText.trim() ||
            `What-If ${recType === 'income' ? 'Income' : 'Bill'} (${recFrequency}): ${formatMinorAmount(amountMinor, { currencyCode, showDecimals: false })}`,
          type: recType,
          amountMinor,
          frequency: recFrequency,
          intervalCount: 1,
          customUnit: null,
          startDate: sDate,
          endDate: eDate,
          categoryId: expenseCategoryId,
        });
      } else {
        const amountMinor = parseDecimalInputToMinor(amountOrPercentText, currencyCode);
        if (amountMinor <= 0) throw new Error('Purchase amount must be greater than zero.');
        onSave({
          id,
          kind: 'large_planned_purchase',
          label:
            labelText.trim() ||
            `Planned Purchase: ${formatMinorAmount(amountMinor, { currencyCode, showDecimals: false })}`,
          amountMinor,
          targetMonthIndex: startMonthIndex,
          fundingSource,
          categoryId: expenseCategoryId,
        });
      }
      onClose();
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : 'Check scenario fields and try again.');
    }
  };

  return (
    <>
      <BottomSheetModal
        visible={visible}
        title={editingAdjustment ? 'Edit What-If Scenario' : 'Add What-If Scenario'}
        onClose={onClose}
        maxHeight="92%"
        footer={
          <View style={styles.footerRow}>
            <SecondaryButton label="Cancel" onPress={onClose} style={{ flex: 1 }} />
            <PrimaryButton
              label={editingAdjustment ? 'Update Scenario' : 'Apply to Simulator'}
              onPress={handleSave}
              style={{ flex: 1.5 }}
            />
          </View>
        }
      >
        <View style={{ gap: tokens.spacing.md }}>
          {!editingAdjustment ? (
            <View style={{ gap: tokens.spacing.xs }}>
              <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                SCENARIO TYPE
              </Text>
              <View style={styles.kindGrid}>
                {SCENARIO_KINDS.map((item) => {
                  const active = kind === item.kind;
                  return (
                    <Pressable
                      key={item.kind}
                      onPress={() => {
                        setKind(item.kind);
                        setErrorText(null);
                      }}
                      style={[
                        styles.kindTile,
                        {
                          backgroundColor: active
                            ? tokens.colors.brandPrimarySoft
                            : tokens.colors.bgSurfaceMuted,
                          borderColor: active
                            ? tokens.colors.brandPrimary
                            : tokens.colors.borderSubtle,
                          borderRadius: tokens.radius.md,
                        },
                      ]}
                    >
                      <Ionicons
                        name={item.icon}
                        size={18}
                        color={active ? selectedTextColor : tokens.colors.textSecondary}
                      />
                      <Text
                        numberOfLines={1}
                        adjustsFontSizeToFit
                        minimumFontScale={0.78}
                        maxFontSizeMultiplier={1.35}
                        style={[
                          tokens.typography.caption,
                          {
                            color: active ? selectedTextColor : tokens.colors.textPrimary,
                            fontWeight: active ? '700' : '600',
                            flexShrink: 1,
                          },
                        ]}
                      >
                        {item.title}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {errorText ? (
            <View
              style={[
                styles.banner,
                {
                  backgroundColor: tokens.colors.expenseBg,
                  borderColor: tokens.colors.expense,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.sm,
                },
              ]}
            >
              <Ionicons name="alert-circle" size={18} color={tokens.colors.expense} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                {errorText}
              </Text>
            </View>
          ) : null}

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              SCENARIO LABEL (OPTIONAL)
            </Text>
            <TextInput
              value={labelText}
              onChangeText={setLabelText}
              placeholder="Auto-generated if left blank"
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
                tokens.typography.body,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.md,
                  color: tokens.colors.textPrimary,
                },
              ]}
            />
          </View>

          {(kind === 'salary_change' || kind === 'expense_delta') ? (
            <>
              {kind === 'salary_change' ? (
                <View style={styles.chipRow}>
                  {(
                    [
                      { key: 'recurring_income', label: 'Recurring Income' },
                      { key: 'total_income', label: 'Total Income' },
                    ] as const
                  ).map((opt) => {
                    const active = salaryTarget === opt.key;
                    return (
                      <Pressable
                        key={opt.key}
                        onPress={() => setSalaryTarget(opt.key)}
                        style={[
                          styles.pillBtn,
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
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <View style={{ gap: tokens.spacing.xs }}>
                  <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                    CATEGORY SCOPE
                  </Text>
                  <View style={styles.chipRow}>
                    <Pressable
                      onPress={() => setExpenseCategoryId(null)}
                      style={[
                        styles.pillBtn,
                        {
                          backgroundColor:
                            expenseCategoryId === null
                              ? tokens.colors.brandPrimarySoft
                              : tokens.colors.bgSurfaceMuted,
                          borderColor:
                            expenseCategoryId === null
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
                            color: expenseCategoryId === null ? selectedTextColor : tokens.colors.textSecondary,
                            fontWeight: '600',
                          },
                        ]}
                      >
                        All Variable Expenses
                      </Text>
                    </Pressable>

                    <Pressable
                      onPress={() => setCategoryPickerOpen(true)}
                      style={[
                        styles.pillBtn,
                        {
                          backgroundColor:
                            expenseCategoryId !== null
                              ? tokens.colors.brandPrimarySoft
                              : tokens.colors.bgSurfaceMuted,
                          borderColor:
                            expenseCategoryId !== null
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
                            color: expenseCategoryId !== null ? selectedTextColor : tokens.colors.textSecondary,
                            fontWeight: '600',
                          },
                        ]}
                      >
                        {selectedExpenseCat ? selectedExpenseCat.name : 'Pick Specific Category'}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              )}

              <View style={styles.chipRow}>
                {(
                  [
                    { key: 'increase', label: 'Increase (+)' },
                    { key: 'reduce', label: 'Reduce (−)' },
                  ] as const
                ).map((dir) => {
                  const active = deltaDirection === dir.key;
                  return (
                    <Pressable
                      key={dir.key}
                      onPress={() => setDeltaDirection(dir.key)}
                      style={[
                        styles.pillBtn,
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
                        {dir.label}
                      </Text>
                    </Pressable>
                  );
                })}

                {(
                  [
                    { key: 'percent_bps', label: '% Change' },
                    { key: 'fixed_minor', label: `Fixed ${currencyCode}` },
                  ] as const
                ).map((modeOpt) => {
                  const active = deltaMode === modeOpt.key;
                  return (
                    <Pressable
                      key={modeOpt.key}
                      onPress={() => setDeltaMode(modeOpt.key)}
                      style={[
                        styles.pillBtn,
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
                        {modeOpt.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ gap: tokens.spacing.xs }}>
                <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                  {deltaMode === 'percent_bps' ? 'PERCENTAGE (%)' : `MONTHLY DELTA (${currencyCode})`}
                </Text>
                <TextInput
                  value={amountOrPercentText}
                  onChangeText={setAmountOrPercentText}
                  keyboardType="decimal-pad"
                  placeholder={deltaMode === 'percent_bps' ? 'e.g. 15' : '0.00'}
                  placeholderTextColor={tokens.colors.textMuted}
                  style={[
                    styles.input,
                    tokens.typography.monoAmountLg,
                    {
                      backgroundColor: tokens.colors.bgSurfaceMuted,
                      borderColor: tokens.colors.borderSubtle,
                      borderRadius: tokens.radius.md,
                      color: tokens.colors.textPrimary,
                    },
                  ]}
                />
              </View>
            </>
          ) : null}

          {kind === 'savings_contribution' ? (
            <>
              <View style={{ gap: tokens.spacing.xs }}>
                <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                  EXTRA MONTHLY SAVINGS ({currencyCode})
                </Text>
                <TextInput
                  value={amountOrPercentText}
                  onChangeText={setAmountOrPercentText}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={tokens.colors.textMuted}
                  style={[
                    styles.input,
                    tokens.typography.monoAmountLg,
                    {
                      backgroundColor: tokens.colors.bgSurfaceMuted,
                      borderColor: tokens.colors.borderSubtle,
                      borderRadius: tokens.radius.md,
                      color: tokens.colors.textPrimary,
                    },
                  ]}
                />
              </View>

              {activeGoals.length > 0 ? (
                <View style={{ gap: tokens.spacing.xs }}>
                  <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                    TARGET GOAL (OPTIONAL)
                  </Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                    <Pressable
                      onPress={() => setTargetGoalId(null)}
                      style={[
                        styles.pillBtn,
                        {
                          backgroundColor:
                            targetGoalId === null
                              ? tokens.colors.brandPrimarySoft
                              : tokens.colors.bgSurfaceMuted,
                          borderColor:
                            targetGoalId === null
                              ? tokens.colors.brandPrimary
                              : tokens.colors.borderSubtle,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Text style={[tokens.typography.caption, { color: targetGoalId === null ? selectedTextColor : tokens.colors.textSecondary }]}>
                        General Savings
                      </Text>
                    </Pressable>
                    {activeGoals.map((g) => {
                      const active = targetGoalId === g.id;
                      return (
                        <Pressable
                          key={g.id}
                          onPress={() => setTargetGoalId(g.id)}
                          style={[
                            styles.pillBtn,
                            {
                              backgroundColor: active
                                ? tokens.colors.brandPrimarySoft
                                : tokens.colors.bgSurfaceMuted,
                              borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                              borderRadius: tokens.radius.full,
                            },
                          ]}
                        >
                          <Text style={[tokens.typography.caption, { color: active ? selectedTextColor : tokens.colors.textSecondary }]}>
                            {g.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              ) : null}
            </>
          ) : null}

          {kind === 'new_loan' ? (
            <>
              <View style={styles.chipRow}>
                {(
                  [
                    { key: 'borrowed', label: 'Borrowed (You Pay)' },
                    { key: 'lent', label: 'Lent (You Receive)' },
                  ] as const
                ).map((d) => {
                  const active = loanDirection === d.key;
                  return (
                    <Pressable
                      key={d.key}
                      onPress={() => setLoanDirection(d.key)}
                      style={[
                        styles.pillBtn,
                        {
                          backgroundColor: active
                            ? tokens.colors.brandPrimarySoft
                            : tokens.colors.bgSurfaceMuted,
                          borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Text style={[tokens.typography.caption, { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' }]}>
                        {d.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ gap: tokens.spacing.xs }}>
                <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                  PRINCIPAL AMOUNT ({currencyCode})
                </Text>
                <TextInput
                  value={loanPrincipalText}
                  onChangeText={setLoanPrincipalText}
                  keyboardType="decimal-pad"
                  placeholder="500000"
                  placeholderTextColor={tokens.colors.textMuted}
                  style={[
                    styles.input,
                    tokens.typography.monoAmountMd,
                    {
                      backgroundColor: tokens.colors.bgSurfaceMuted,
                      borderColor: tokens.colors.borderSubtle,
                      borderRadius: tokens.radius.md,
                      color: tokens.colors.textPrimary,
                    },
                  ]}
                />
              </View>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1, gap: tokens.spacing.xs }}>
                  <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                    TERM (MONTHS)
                  </Text>
                  <TextInput
                    value={loanTermText}
                    onChangeText={setLoanTermText}
                    keyboardType="number-pad"
                    placeholder="24"
                    placeholderTextColor={tokens.colors.textMuted}
                    style={[
                      styles.input,
                      tokens.typography.monoAmountMd,
                      {
                        backgroundColor: tokens.colors.bgSurfaceMuted,
                        borderColor: tokens.colors.borderSubtle,
                        borderRadius: tokens.radius.md,
                        color: tokens.colors.textPrimary,
                      },
                    ]}
                  />
                </View>

                <View style={{ flex: 1, gap: tokens.spacing.xs }}>
                  <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                    ANNUAL RATE (%)
                  </Text>
                  <TextInput
                    value={loanMethod === 'zero_interest' ? '0' : loanRateText}
                    editable={loanMethod !== 'zero_interest'}
                    onChangeText={setLoanRateText}
                    keyboardType="decimal-pad"
                    placeholder="12"
                    placeholderTextColor={tokens.colors.textMuted}
                    style={[
                      styles.input,
                      tokens.typography.monoAmountMd,
                      {
                        backgroundColor: tokens.colors.bgSurfaceMuted,
                        borderColor: tokens.colors.borderSubtle,
                        borderRadius: tokens.radius.md,
                        color: tokens.colors.textPrimary,
                      },
                    ]}
                  />
                </View>
              </View>

              <View style={styles.chipRow}>
                {(
                  [
                    { key: 'amortized_emi', label: 'Amortized EMI' },
                    { key: 'flat_interest', label: 'Flat Interest' },
                    { key: 'zero_interest', label: '0% Interest' },
                  ] as const
                ).map((m) => {
                  const active = loanMethod === m.key;
                  return (
                    <Pressable
                      key={m.key}
                      onPress={() => setLoanMethod(m.key)}
                      style={[
                        styles.pillBtn,
                        {
                          backgroundColor: active
                            ? tokens.colors.brandPrimarySoft
                            : tokens.colors.bgSurfaceMuted,
                          borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Text style={[tokens.typography.caption, { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' }]}>
                        {m.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.switchRow}>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                  Include loan disbursement cashflow in start month
                </Text>
                <Switch
                  value={includeDisbursement}
                  onValueChange={setIncludeDisbursement}
                  trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimarySoft }}
                  thumbColor={includeDisbursement ? tokens.colors.brandPrimary : tokens.colors.bgSurface}
                />
              </View>

              {liveLoanPreview ? (
                <View
                  style={[
                    styles.emiPreviewCard,
                    {
                      backgroundColor: tokens.colors.forecastBg,
                      borderColor: tokens.colors.forecast,
                      borderRadius: tokens.radius.md,
                      padding: tokens.spacing.md,
                    },
                  ]}
                >
                  <Text style={[tokens.typography.overline, { color: tokens.colors.forecast }]}>
                    ESTIMATED MONTHLY INSTALLMENT
                  </Text>
                  <Text style={[tokens.typography.monoAmountLg, { color: tokens.colors.forecast }]}>
                    {formatMinorAmount(liveLoanPreview.monthlyEmiMinor, { currencyCode })}/mo
                  </Text>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Total Interest:{' '}
                    {formatMinorAmount(liveLoanPreview.totalInterestMinor, { currencyCode })} • Total:{' '}
                    {formatMinorAmount(liveLoanPreview.totalRepaymentMinor, { currencyCode })}
                  </Text>
                </View>
              ) : null}
            </>
          ) : null}

          {kind === 'recurring_addition' ? (
            <>
              <View style={styles.chipRow}>
                {(['expense', 'income'] as const).map((t) => {
                  const active = recType === t;
                  return (
                    <Pressable
                      key={t}
                      onPress={() => setRecType(t)}
                      style={[
                        styles.pillBtn,
                        {
                          backgroundColor: active
                            ? tokens.colors.brandPrimarySoft
                            : tokens.colors.bgSurfaceMuted,
                          borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Text style={[tokens.typography.caption, { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' }]}>
                        {t === 'expense' ? 'Expense Bill' : 'Income'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={{ gap: tokens.spacing.xs }}>
                <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                  AMOUNT ({currencyCode})
                </Text>
                <TextInput
                  value={amountOrPercentText}
                  onChangeText={setAmountOrPercentText}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={tokens.colors.textMuted}
                  style={[
                    styles.input,
                    tokens.typography.monoAmountLg,
                    {
                      backgroundColor: tokens.colors.bgSurfaceMuted,
                      borderColor: tokens.colors.borderSubtle,
                      borderRadius: tokens.radius.md,
                      color: tokens.colors.textPrimary,
                    },
                  ]}
                />
              </View>

              <View style={styles.chipRow}>
                {(['monthly', 'weekly', 'quarterly', 'yearly', 'daily'] as const).map((freq) => {
                  const active = recFrequency === freq;
                  return (
                    <Pressable
                      key={freq}
                      onPress={() => setRecFrequency(freq)}
                      style={[
                        styles.pillBtn,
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
                          {
                            color: active ? selectedTextColor : tokens.colors.textSecondary,
                            fontWeight: '600',
                            textTransform: 'capitalize',
                          },
                        ]}
                      >
                        {freq}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.twoColRow}>
                <View style={{ flex: 1, gap: tokens.spacing.xs }}>
                  <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                    START (YYYY-MM-DD)
                  </Text>
                  <TextInput
                    value={recStartDate}
                    onChangeText={setRecStartDate}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={tokens.colors.textMuted}
                    style={[
                      styles.input,
                      tokens.typography.monoAmountSm,
                      {
                        backgroundColor: tokens.colors.bgSurfaceMuted,
                        borderColor: tokens.colors.borderSubtle,
                        borderRadius: tokens.radius.md,
                        color: tokens.colors.textPrimary,
                      },
                    ]}
                  />
                </View>

                <View style={{ flex: 1, gap: tokens.spacing.xs }}>
                  <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                    END (OPTIONAL)
                  </Text>
                  <TextInput
                    value={recEndDate}
                    onChangeText={setRecEndDate}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={tokens.colors.textMuted}
                    style={[
                      styles.input,
                      tokens.typography.monoAmountSm,
                      {
                        backgroundColor: tokens.colors.bgSurfaceMuted,
                        borderColor: tokens.colors.borderSubtle,
                        borderRadius: tokens.radius.md,
                        color: tokens.colors.textPrimary,
                      },
                    ]}
                  />
                </View>
              </View>
            </>
          ) : null}

          {kind === 'large_planned_purchase' ? (
            <>
              <View style={{ gap: tokens.spacing.xs }}>
                <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                  PURCHASE AMOUNT ({currencyCode})
                </Text>
                <TextInput
                  value={amountOrPercentText}
                  onChangeText={setAmountOrPercentText}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                  placeholderTextColor={tokens.colors.textMuted}
                  style={[
                    styles.input,
                    tokens.typography.monoAmountLg,
                    {
                      backgroundColor: tokens.colors.bgSurfaceMuted,
                      borderColor: tokens.colors.borderSubtle,
                      borderRadius: tokens.radius.md,
                      color: tokens.colors.textPrimary,
                    },
                  ]}
                />
              </View>

              <View style={styles.chipRow}>
                {(
                  [
                    { key: 'available_cash', label: 'Use Available Cash' },
                    { key: 'savings_drawdown', label: 'Savings Drawdown' },
                  ] as const
                ).map((src) => {
                  const active = fundingSource === src.key;
                  return (
                    <Pressable
                      key={src.key}
                      onPress={() => setFundingSource(src.key)}
                      style={[
                        styles.pillBtn,
                        {
                          backgroundColor: active
                            ? tokens.colors.brandPrimarySoft
                            : tokens.colors.bgSurfaceMuted,
                          borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Text style={[tokens.typography.caption, { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' }]}>
                        {src.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          {kind !== 'recurring_addition' ? (
            <View style={{ gap: tokens.spacing.xs }}>
              <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                {kind === 'large_planned_purchase' ? 'TARGET MONTH' : 'STARTS IN MONTH'}
              </Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {horizonMonthLabels.map((m) => {
                  const active = startMonthNum === m.monthNum;
                  return (
                    <Pressable
                      key={m.monthNum}
                      onPress={() => setStartMonthNum(m.monthNum)}
                      style={[
                        styles.pillBtn,
                        {
                          backgroundColor: active
                            ? tokens.colors.brandPrimarySoft
                            : tokens.colors.bgSurfaceMuted,
                          borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Text style={[tokens.typography.caption, { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' }]}>
                        {m.label}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {(kind === 'salary_change' ||
                kind === 'expense_delta' ||
                kind === 'savings_contribution') &&
              horizonMonths > 1 ? (
                <View style={{ gap: tokens.spacing.xs, marginTop: 4 }}>
                  <View style={styles.switchRow}>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                      Limit end month within horizon
                    </Text>
                    <Switch
                      value={hasEndMonth}
                      onValueChange={setHasEndMonth}
                      trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimarySoft }}
                      thumbColor={hasEndMonth ? tokens.colors.brandPrimary : tokens.colors.bgSurface}
                    />
                  </View>

                  {hasEndMonth ? (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                      {horizonMonthLabels
                        .filter((m) => m.monthNum >= startMonthNum)
                        .map((m) => {
                          const active = endMonthNum === m.monthNum;
                          return (
                            <Pressable
                              key={m.monthNum}
                              onPress={() => setEndMonthNum(m.monthNum)}
                              style={[
                                styles.pillBtn,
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
                              <Text style={[tokens.typography.caption, { color: active ? selectedTextColor : tokens.colors.textSecondary, fontWeight: '600' }]}>
                                Until {m.label}
                              </Text>
                            </Pressable>
                          );
                        })}
                    </ScrollView>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}
        </View>
      </BottomSheetModal>

      <CategoryPickerSheet
        visible={categoryPickerOpen}
        title="Select Expense Category"
        categories={categories}
        kind="expense"
        selectedCategoryId={expenseCategoryId}
        onSelect={(cat) => {
          setExpenseCategoryId(cat.id);
          setCategoryPickerOpen(false);
        }}
        onClose={() => setCategoryPickerOpen(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({
  footerRow: { flexDirection: 'row', gap: 10 },
  kindGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kindTile: {
    width: '48%',
    flexGrow: 1,
    minHeight: 48,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  input: { minHeight: 48, paddingHorizontal: 14, borderWidth: 1 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pillBtn: { minHeight: 44, paddingHorizontal: 14, borderWidth: 1, justifyContent: 'center' },
  twoColRow: { flexDirection: 'row', gap: 10 },
  switchRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  emiPreviewCard: { borderWidth: 1.5, borderStyle: 'dashed', gap: 4 },
});

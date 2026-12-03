import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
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
  PrimaryButton,
  QuickDatePicker,
} from '@/components';
import { useAppStore } from '@/store';
import { useTheme } from '@/theme';
import { AppDatabaseError, type UUID } from '@/types';
import {
  formatMinorAmount,
  parseDecimalInputToMinor,
  sanitizeDecimalInput,
  todayIsoDate,
} from '@/utils';

export default function InternalTransferScreen() {
  const { tokens } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ fromAccountId?: string }>();

  const accounts = useAppStore((s) => s.accounts);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const createInternalTransfer = useAppStore((s) => s.createInternalTransfer);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.deletedAt === null),
    [accounts],
  );

  const [fromId, setFromId] = useState<UUID | null>(null);
  const [toId, setToId] = useState<UUID | null>(null);
  const [amountText, setAmountText] = useState('');
  const [date, setDate] = useState(todayIsoDate());
  const [note, setNote] = useState('');

  const [pickerTarget, setPickerTarget] = useState<'from' | 'to' | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (activeAccounts.length === 0) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setFromId((prev) => {
        if (prev && activeAccounts.some((a) => a.id === prev)) return prev;
        if (params.fromAccountId && activeAccounts.some((a) => a.id === params.fromAccountId)) {
          return params.fromAccountId;
        }
        return activeAccounts[0]?.id ?? null;
      });
    });
    return () => {
      active = false;
    };
  }, [activeAccounts, params.fromAccountId]);

  useEffect(() => {
    if (activeAccounts.length < 2) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setToId((prev) => {
        if (prev && activeAccounts.some((a) => a.id === prev)) return prev;
        const fallback = activeAccounts.find((a) => a.id !== (params.fromAccountId ?? activeAccounts[0]?.id));
        return fallback?.id ?? null;
      });
    });
    return () => {
      active = false;
    };
  }, [activeAccounts, params.fromAccountId]);

  const fromAccount = useMemo(
    () => activeAccounts.find((a) => a.id === fromId) ?? null,
    [activeAccounts, fromId],
  );
  const toAccount = useMemo(
    () => activeAccounts.find((a) => a.id === toId) ?? null,
    [activeAccounts, toId],
  );

  const isSameAccount = fromId !== null && toId !== null && fromId === toId;
  const isCurrencyMismatch =
    fromAccount !== null &&
    toAccount !== null &&
    fromAccount.currencyCode !== toAccount.currencyCode;

  const parsedAmountMinor = useMemo(() => {
    const trimmed = amountText.trim();
    if (!trimmed) return 0;
    try {
      return parseDecimalInputToMinor(trimmed, fromAccount?.currencyCode ?? primaryCurrency);
    } catch {
      return 0;
    }
  }, [amountText, fromAccount, primaryCurrency]);

  const isOverdraft =
    fromAccount !== null &&
    parsedAmountMinor > 0 &&
    parsedAmountMinor > fromAccount.currentBalanceMinor;

  const handleSwap = () => {
    if (activeAccounts.length < 2) return;
    const prevFrom = fromId;
    const prevTo = toId;
    setFromId(prevTo);
    setToId(prevFrom);
    setSubmitError(null);
  };

  const canSubmit =
    !isSubmitting &&
    fromAccount !== null &&
    toAccount !== null &&
    !isSameAccount &&
    !isCurrencyMismatch &&
    parsedAmountMinor > 0;

  const handleConfirm = async () => {
    if (parsedAmountMinor <= 0) {
      setAmountError(`Enter a valid ${primaryCurrency} amount greater than 0.`);
      return;
    }
    if (!fromAccount || !toAccount || isSameAccount || isCurrencyMismatch) {
      return;
    }

    setIsSubmitting(true);
    setAmountError(null);
    setSubmitError(null);
    try {
      await createInternalTransfer({
        fromAccountId: fromAccount.id,
        toAccountId: toAccount.id,
        amountMinor: parsedAmountMinor,
        transactionDate: date,
        title: note.trim() || `Transfer: ${fromAccount.name} → ${toAccount.name}`,
        notes: note.trim() || null,
      });
      router.back();
    } catch (err) {
      if (err instanceof AppDatabaseError && err.code === 'DB_TRANSFER_SAME_ACCOUNT') {
        setSubmitError('Source and destination accounts must be different.');
      } else {
        setSubmitError(err instanceof Error ? err.message : 'Failed to record internal transfer.');
      }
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
            styles.infoBanner,
            {
              backgroundColor: tokens.colors.infoBg,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
              padding: tokens.spacing.md,
            },
          ]}
        >
          <Ionicons name="information-circle" size={20} color={tokens.colors.info} />
          <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
            Internal transfers move money between your accounts and are excluded from income & expense totals.
          </Text>
        </View>

        <View style={{ gap: 12, position: 'relative' }}>
          <Pressable
            onPress={() => setPickerTarget('from')}
            style={({ pressed }) => [
              styles.accountCard,
              tokens.elevation.sm,
              {
                backgroundColor: pressed ? tokens.colors.bgSurfaceMuted : tokens.colors.bgSurface,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
              },
            ]}
          >
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              FROM ACCOUNT
            </Text>
            <View style={styles.accountCardBody}>
              <View
                style={[
                  styles.typeIconBox,
                  { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.sm },
                ]}
              >
                <Ionicons
                  name={fromAccount ? ACCOUNT_TYPE_META[fromAccount.accountType].icon : 'wallet-outline'}
                  size={20}
                  color={tokens.colors.brandPrimary}
                />
              </View>
              <View style={{ flex: 1, flexShrink: 1 }}>
                <Text numberOfLines={1} style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  {fromAccount ? fromAccount.name : 'Select source account'}
                </Text>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  {fromAccount ? ACCOUNT_TYPE_META[fromAccount.accountType].shortLabel : 'Tap to choose'}
                </Text>
              </View>
              {fromAccount ? (
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary, maxWidth: 140 }]}
                >
                  {formatMinorAmount(fromAccount.currentBalanceMinor, {
                    currencyCode: fromAccount.currencyCode,
                  })}
                </Text>
              ) : null}
              <Ionicons name="chevron-down" size={18} color={tokens.colors.textMuted} />
            </View>
          </Pressable>

          <View style={styles.swapWrapper} pointerEvents="box-none">
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Swap source and destination accounts"
              disabled={activeAccounts.length < 2}
              onPress={handleSwap}
              style={({ pressed }) => [
                styles.swapBtn,
                tokens.elevation.sm,
                {
                  backgroundColor: pressed
                    ? tokens.colors.bgSurfaceMuted
                    : tokens.colors.bgSurfaceElevated,
                  borderColor: tokens.colors.borderStrong,
                  borderRadius: tokens.radius.full,
                  opacity: activeAccounts.length < 2 ? 0.45 : 1,
                  transform: [{ scale: pressed ? 0.95 : 1 }],
                },
              ]}
            >
              <Ionicons name="swap-vertical" size={22} color={tokens.colors.brandPrimary} />
            </Pressable>
          </View>

          <Pressable
            onPress={() => setPickerTarget('to')}
            style={({ pressed }) => [
              styles.accountCard,
              tokens.elevation.sm,
              {
                backgroundColor: pressed ? tokens.colors.bgSurfaceMuted : tokens.colors.bgSurface,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
                borderColor: isSameAccount ? tokens.colors.expense : tokens.colors.borderSubtle,
                borderWidth: isSameAccount ? 2 : 1,
              },
            ]}
          >
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              TO ACCOUNT
            </Text>
            <View style={styles.accountCardBody}>
              <View
                style={[
                  styles.typeIconBox,
                  { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.sm },
                ]}
              >
                <Ionicons
                  name={toAccount ? ACCOUNT_TYPE_META[toAccount.accountType].icon : 'wallet-outline'}
                  size={20}
                  color={tokens.colors.brandPrimary}
                />
              </View>
              <View style={{ flex: 1, flexShrink: 1 }}>
                <Text numberOfLines={1} style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  {toAccount ? toAccount.name : 'Select destination account'}
                </Text>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  {toAccount ? ACCOUNT_TYPE_META[toAccount.accountType].shortLabel : 'Tap to choose'}
                </Text>
              </View>
              {toAccount ? (
                <Text
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  minimumFontScale={0.8}
                  style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary, maxWidth: 140 }]}
                >
                  {formatMinorAmount(toAccount.currentBalanceMinor, {
                    currencyCode: toAccount.currencyCode,
                  })}
                </Text>
              ) : null}
              <Ionicons name="chevron-down" size={18} color={tokens.colors.textMuted} />
            </View>
          </Pressable>
        </View>

        {isSameAccount ? (
          <View style={styles.inlineErrorRow}>
            <Ionicons name="alert-circle" size={16} color={tokens.colors.expense} />
            <Text style={[tokens.typography.caption, { color: tokens.colors.expense, flex: 1 }]}>
              Source and destination accounts must be different.
            </Text>
          </View>
        ) : null}

        {isCurrencyMismatch ? (
          <View style={styles.inlineErrorRow}>
            <Ionicons name="alert-circle" size={16} color={tokens.colors.expense} />
            <Text style={[tokens.typography.caption, { color: tokens.colors.expense, flex: 1 }]}>
              Cross-currency transfers are not supported yet. Select two {primaryCurrency} accounts.
            </Text>
          </View>
        ) : null}

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            TRANSFER AMOUNT ({fromAccount?.currencyCode ?? primaryCurrency})
          </Text>
          <View
            style={[
              styles.amountBox,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.md,
                borderColor: amountError ? tokens.colors.expense : tokens.colors.borderSubtle,
                borderWidth: amountError ? 2 : 1,
              },
            ]}
          >
            <Text style={[tokens.typography.heading2, { color: tokens.colors.transfer }]}>
              ⇄ {fromAccount?.currencyCode ?? primaryCurrency}
            </Text>
            <TextInput
              value={amountText}
              onChangeText={(text) => {
                setAmountText(sanitizeDecimalInput(text, fromAccount?.currencyCode ?? primaryCurrency));
                if (amountError) setAmountError(null);
              }}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={tokens.colors.textMuted}
              style={[styles.amountInput, tokens.typography.displayHero, { color: tokens.colors.textPrimary }]}
            />
          </View>
          {amountError ? (
            <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
              {amountError}
            </Text>
          ) : null}
        </View>

        {isOverdraft && fromAccount ? (
          <View
            style={[
              styles.infoBanner,
              {
                backgroundColor: tokens.colors.warningBg,
                borderColor: tokens.colors.warning,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.md,
              },
            ]}
          >
            <Ionicons name="warning" size={20} color={tokens.colors.warning} />
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
              Transfer exceeds available balance (
              {formatMinorAmount(fromAccount.currentBalanceMinor, {
                currencyCode: fromAccount.currencyCode,
              })}
              ). {fromAccount.name} will go negative.
            </Text>
          </View>
        ) : null}

        <QuickDatePicker value={date} onChange={setDate} />

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            Note (Optional)
          </Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="e.g. ATM withdrawal, Monthly savings transfer"
            placeholderTextColor={tokens.colors.textMuted}
            style={[
              styles.noteInput,
              tokens.typography.body,
              {
                color: tokens.colors.textPrimary,
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.sm,
                borderColor: tokens.colors.borderSubtle,
              },
            ]}
          />
        </View>

        {submitError ? (
          <View
            style={[
              styles.infoBanner,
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
              {submitError}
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
          label="Confirm Transfer"
          disabled={!canSubmit}
          loading={isSubmitting}
          onPress={handleConfirm}
        />
      </View>

      <AccountPickerSheet
        visible={pickerTarget === 'from'}
        title="Select Source Account"
        accounts={activeAccounts}
        selectedAccountId={fromId}
        disabledAccountId={toId}
        disabledHint="Selected as To"
        emptyMode="need_second"
        onSelect={(acc) => setFromId(acc.id)}
        onAddAccountPress={() => router.push('/accounts/new')}
        onClose={() => setPickerTarget(null)}
      />

      <AccountPickerSheet
        visible={pickerTarget === 'to'}
        title="Select Destination Account"
        accounts={activeAccounts}
        selectedAccountId={toId}
        disabledAccountId={fromId}
        disabledHint="Selected as From"
        emptyMode="need_second"
        onSelect={(acc) => setToId(acc.id)}
        onAddAccountPress={() => router.push('/accounts/new')}
        onClose={() => setPickerTarget(null)}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderWidth: 1,
  },
  accountCard: {
    minHeight: 72,
    gap: 8,
  },
  accountCardBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  typeIconBox: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  swapWrapper: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: '50%',
    marginTop: -24,
    zIndex: 10,
    alignItems: 'center',
  },
  swapBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  inlineErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  amountBox: {
    minHeight: 62,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10,
  },
  amountInput: {
    flex: 1,
    paddingVertical: 10,
  },
  noteInput: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderWidth: 1,
  },
  stickyFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
});
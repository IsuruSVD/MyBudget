import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ACCOUNT_TYPE_META, ACCOUNT_TYPE_ORDER, PrimaryButton } from '@/components';
import { useAppStore } from '@/store';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { AccountType } from '@/types';
import { parseDecimalInputToMinor, sanitizeDecimalInput } from '@/utils';

export default function NewAccountScreen() {
  const { tokens } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const createAccount = useAppStore((s) => s.createAccount);

  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<AccountType>('bank');
  const [institutionName, setInstitutionName] = useState('');
  const [last4, setLast4] = useState('');
  const [openingBalanceText, setOpeningBalanceText] = useState('0.00');
  const [includeInTotal, setIncludeInTotal] = useState(true);
  const [includeInAvailable, setIncludeInAvailable] = useState(true);

  const [nameError, setNameError] = useState<string | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleTypeSelect = (nextType: AccountType) => {
    setAccountType(nextType);
    if (nextType === 'savings') {
      setIncludeInAvailable(false);
    } else {
      setIncludeInAvailable(true);
    }
  };

  const handleSave = async () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setNameError('Account name is required.');
      return;
    }

    const cleanedLast4 = last4.trim();
    if (cleanedLast4.length > 0 && !/^\d{4}$/.test(cleanedLast4)) {
      setSubmitError('Last 4 digits must be exactly 4 numbers if provided.');
      return;
    }

    let openingMinor = 0;
    try {
      const rawBal = openingBalanceText.trim();
      openingMinor = rawBal.length > 0 ? parseDecimalInputToMinor(rawBal, primaryCurrency) : 0;
    } catch (err) {
      setBalanceError(err instanceof Error ? err.message : 'Invalid opening balance.');
      return;
    }

    setIsSubmitting(true);
    setNameError(null);
    setBalanceError(null);
    setSubmitError(null);

    try {
      await createAccount({
        name: trimmedName,
        accountType,
        institutionName: institutionName.trim() || null,
        accountNumberLast4: cleanedLast4 || null,
        currencyCode: primaryCurrency,
        openingBalanceMinor: openingMinor,
        includeInTotalBalance: includeInTotal,
        includeInAvailableBalance: includeInAvailable,
      });
      router.back();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to create account.');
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
          gap: tokens.spacing.lg,
          paddingBottom: tokens.spacing.xxxl,
        }}
      >
        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            Account Name *
          </Text>
          <TextInput
            value={name}
            onChangeText={(text) => {
              setName(text);
              if (nameError) setNameError(null);
            }}
            placeholder="e.g. Sampath Savings, Cash Wallet"
            placeholderTextColor={tokens.colors.textMuted}
            maxLength={40}
            style={[
              styles.input,
              tokens.typography.body,
              {
                color: tokens.colors.textPrimary,
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.sm,
                borderColor: nameError ? tokens.colors.expense : tokens.colors.borderSubtle,
                borderWidth: nameError ? 2 : 1,
              },
            ]}
          />
          {nameError ? (
            <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
              {nameError}
            </Text>
          ) : null}
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            Account Type
          </Text>
          <View style={styles.typeGrid}>
            {ACCOUNT_TYPE_ORDER.map((typeKey) => {
              const meta = ACCOUNT_TYPE_META[typeKey];
              const active = accountType === typeKey;
              return (
                <Pressable
                  key={typeKey}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => handleTypeSelect(typeKey)}
                  style={[
                    styles.typePill,
                    {
                      backgroundColor: active
                        ? tokens.colors.brandPrimarySoft
                        : tokens.colors.bgSurface,
                      borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                      borderWidth: active ? 2 : 1,
                      borderRadius: tokens.radius.md,
                    },
                  ]}
                >
                  <Ionicons
                    name={meta.icon}
                    size={18}
                    color={active ? selectedTextColor : tokens.colors.textSecondary}
                  />
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.78}
                    maxFontSizeMultiplier={1.35}
                    style={[
                      tokens.typography.buttonLabel,
                      {
                        fontSize: 13,
                        color: active ? selectedTextColor : tokens.colors.textPrimary,
                        flexShrink: 1,
                        textAlign: 'center',
                      },
                    ]}
                  >
                    {meta.shortLabel}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            Opening Balance ({primaryCurrency})
          </Text>
          <View
            style={[
              styles.amountBox,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.md,
                borderColor: balanceError ? tokens.colors.expense : tokens.colors.borderSubtle,
                borderWidth: balanceError ? 2 : 1,
              },
            ]}
          >
            <Text style={[tokens.typography.heading3, { color: tokens.colors.textSecondary }]}>
              {primaryCurrency}
            </Text>
            <TextInput
              value={openingBalanceText}
              onChangeText={(text) => {
                setOpeningBalanceText(sanitizeDecimalInput(text, primaryCurrency));
                if (balanceError) setBalanceError(null);
              }}
              keyboardType="decimal-pad"
              placeholder="0.00"
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.amountInput,
                tokens.typography.monoAmountLg,
                { color: tokens.colors.textPrimary },
              ]}
            />
          </View>
          {balanceError ? (
            <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
              {balanceError}
            </Text>
          ) : null}
        </View>

        <View style={styles.splitRow}>
          <View style={{ flex: 2, gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Institution (Optional)
            </Text>
            <TextInput
              value={institutionName}
              onChangeText={setInstitutionName}
              placeholder="e.g. Commercial Bank"
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
                tokens.typography.body,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgSurface,
                  borderRadius: tokens.radius.sm,
                  borderColor: tokens.colors.borderSubtle,
                  borderWidth: 1,
                },
              ]}
            />
          </View>

          <View style={{ flex: 1, gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Last 4 Digits
            </Text>
            <TextInput
              value={last4}
              onChangeText={(t) => setLast4(t.replace(/\D/g, '').slice(0, 4))}
              placeholder="1234"
              placeholderTextColor={tokens.colors.textMuted}
              keyboardType="number-pad"
              maxLength={4}
              style={[
                styles.input,
                tokens.typography.monoAmountMd,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgSurface,
                  borderRadius: tokens.radius.sm,
                  borderColor: tokens.colors.borderSubtle,
                  borderWidth: 1,
                },
              ]}
            />
          </View>
        </View>

        <View
          style={[
            tokens.elevation.sm,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderRadius: tokens.radius.lg,
              overflow: 'hidden',
            },
          ]}
        >
          <View
            style={[
              styles.switchRow,
              {
                borderBottomWidth: 1,
                borderBottomColor: tokens.colors.borderSubtle,
                paddingHorizontal: tokens.spacing.lg,
              },
            ]}
          >
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                Include in Total Balance
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Counts toward your overall net balance
              </Text>
            </View>
            <Switch
              value={includeInTotal}
              onValueChange={setIncludeInTotal}
              trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimary }}
            />
          </View>

          <View style={[styles.switchRow, { paddingHorizontal: tokens.spacing.lg }]}>
            <View style={{ flex: 1, paddingRight: 12 }}>
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                Include in Available Balance
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Turn off for dedicated savings reserves
              </Text>
            </View>
            <Switch
              value={includeInAvailable}
              onValueChange={setIncludeInAvailable}
              trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimary }}
            />
          </View>
        </View>

        {submitError ? (
          <View
            style={[
              styles.errorBanner,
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
        <PrimaryButton label="Create Account" loading={isSubmitting} onPress={handleSave} />
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
  },
  typeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  typePill: {
    width: '48.5%',
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  amountBox: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    gap: 10,
  },
  amountInput: {
    flex: 1,
    paddingVertical: 10,
  },
  splitRow: {
    flexDirection: 'row',
    gap: 12,
  },
  switchRow: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
  },
  stickyFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
  },
});
import React, { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { Account, UUID } from '@/types';
import { formatMinorAmount } from '@/utils';
import { ACCOUNT_TYPE_META } from './accountMeta';
import { BottomSheetModal } from './BottomSheetModal';
import { PrimaryButton } from './Buttons';

export interface AccountPickerSheetProps {
  visible: boolean;
  title: string;
  accounts: readonly Account[];
  selectedAccountId: UUID | null;
  disabledAccountId?: UUID | null;
  disabledHint?: string;
  emptyMode?: 'none' | 'need_second';
  onSelect: (account: Account) => void;
  onAddAccountPress?: () => void;
  onClose: () => void;
}

export function AccountPickerSheet({
  visible,
  title,
  accounts,
  selectedAccountId,
  disabledAccountId = null,
  disabledHint = 'Already selected',
  emptyMode = 'none',
  onSelect,
  onAddAccountPress,
  onClose,
}: AccountPickerSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const activeAccounts = useMemo(
    () => accounts.filter((acc) => !acc.isArchived && acc.deletedAt === null),
    [accounts],
  );

  const showNeedSecondNotice = emptyMode === 'need_second' && activeAccounts.length < 2;

  return (
    <BottomSheetModal visible={visible} title={title} onClose={onClose} maxHeight="78%">
      {activeAccounts.length === 0 ? (
        <View
          style={[
            styles.emptyCard,
            {
              backgroundColor: tokens.colors.infoBg,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.lg,
            },
          ]}
        >
          <Ionicons name="wallet-outline" size={28} color={tokens.colors.info} />
          <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
            No accounts yet
          </Text>
          <Text
            style={[
              tokens.typography.caption,
              { color: tokens.colors.textSecondary, textAlign: 'center' },
            ]}
          >
            Add your first bank account, cash wallet, or savings account to continue.
          </Text>
          {onAddAccountPress ? (
            <PrimaryButton
              label="+ Add Account"
              onPress={() => {
                onClose();
                onAddAccountPress();
              }}
              style={{ width: '100%', marginTop: tokens.spacing.xs }}
            />
          ) : null}
        </View>
      ) : (
        <>
          {showNeedSecondNotice ? (
            <View
              style={[
                styles.infoBanner,
                {
                  backgroundColor: tokens.colors.infoBg,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.md,
                  borderColor: tokens.colors.borderSubtle,
                },
              ]}
            >
              <Ionicons name="information-circle" size={20} color={tokens.colors.info} />
              <View style={{ flex: 1, gap: tokens.spacing.sm }}>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary }]}>
                  Add a second account or wallet to record internal transfers.
                </Text>
                {onAddAccountPress ? (
                  <PrimaryButton
                    label="+ Add Account"
                    onPress={() => {
                      onClose();
                      onAddAccountPress();
                    }}
                  />
                ) : null}
              </View>
            </View>
          ) : null}

          <View style={{ gap: tokens.spacing.sm }}>
            {activeAccounts.map((acc) => {
              const isSelected = acc.id === selectedAccountId;
              const isDisabled = disabledAccountId !== null && acc.id === disabledAccountId;
              const meta = ACCOUNT_TYPE_META[acc.accountType];

              return (
                <Pressable
                  key={acc.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected, disabled: isDisabled }}
                  disabled={isDisabled}
                  onPress={() => {
                    onSelect(acc);
                    onClose();
                  }}
                  style={({ pressed }) => [
                    styles.row,
                    {
                      backgroundColor: isSelected
                        ? tokens.colors.brandPrimarySoft
                        : pressed
                          ? tokens.colors.bgSurfaceMuted
                          : tokens.colors.bgSurfaceMuted,
                      borderColor: isSelected ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                      borderRadius: tokens.radius.md,
                      paddingHorizontal: tokens.spacing.md,
                      paddingVertical: tokens.spacing.md,
                      opacity: isDisabled ? 0.45 : 1,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.iconWrap,
                      {
                        backgroundColor: tokens.colors.bgSurface,
                        borderRadius: tokens.radius.sm,
                        borderColor: tokens.colors.borderSubtle,
                      },
                    ]}
                  >
                    <Ionicons
                      name={meta.icon}
                      size={20}
                      color={isSelected ? selectedTextColor : tokens.colors.brandPrimary}
                    />
                  </View>

                  <View style={styles.nameCol}>
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={[
                        tokens.typography.bodyMedium,
                        { color: isSelected ? selectedTextColor : tokens.colors.textPrimary },
                      ]}
                    >
                      {acc.name}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[
                        tokens.typography.caption,
                        { color: isSelected ? selectedTextColor : tokens.colors.textSecondary },
                      ]}
                    >
                      {meta.shortLabel}
                      {isDisabled ? ` • ${disabledHint}` : ''}
                    </Text>
                  </View>

                  <View style={styles.amountCol}>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.8}
                      style={[
                        tokens.typography.monoAmountSm,
                        {
                          color: isSelected
                            ? selectedTextColor
                            : acc.currentBalanceMinor < 0
                              ? tokens.colors.expense
                              : tokens.colors.textPrimary,
                        },
                      ]}
                    >
                      {formatMinorAmount(acc.currentBalanceMinor, {
                        currencyCode: acc.currencyCode,
                      })}
                    </Text>
                    {isSelected ? (
                      <Ionicons name="checkmark-circle" size={18} color={selectedTextColor} />
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  emptyCard: {
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    borderWidth: 1,
  },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    gap: 12,
  },
  iconWrap: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  nameCol: {
    flex: 1,
    flexShrink: 1,
  },
  amountCol: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: 145,
  },
});
import React, { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import {
  ACCOUNT_TYPE_META,
  ACCOUNT_TYPE_ORDER,
  PrimaryButton,
  ScreenShell,
  SecondaryButton,
} from '@/components';
import { useAppStore } from '@/store';
import { useTheme } from '@/theme';
import type { Account } from '@/types';
import { formatMinorAmount } from '@/utils';

export default function AccountsScreen() {
  const { tokens } = useTheme();
  const router = useRouter();

  const accounts = useAppStore((s) => s.accounts);
  const balanceTotals = useAppStore((s) => s.balanceTotals);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const toggleBalancesMasked = useAppStore((s) => s.toggleBalancesMasked);
  const archiveAccount = useAppStore((s) => s.archiveAccount);

  const [showArchived, setShowArchived] = useState(false);

  const activeAccounts = useMemo(
    () => accounts.filter((a) => !a.isArchived && a.deletedAt === null),
    [accounts],
  );
  const archivedAccounts = useMemo(
    () => accounts.filter((a) => a.isArchived && a.deletedAt === null),
    [accounts],
  );

  const groupedSections = useMemo(() => {
    return ACCOUNT_TYPE_ORDER.map((type) => ({
      type,
      meta: ACCOUNT_TYPE_META[type],
      items: activeAccounts.filter((a) => a.accountType === type),
    })).filter((group) => group.items.length > 0);
  }, [activeAccounts]);

  const totalMinor = balanceTotals?.totalBalanceMinor ?? 0;
  const availableMinor = balanceTotals?.availableBalanceMinor ?? 0;
  const savingsMinor = balanceTotals?.savingsBalanceMinor ?? 0;

  const handleRestore = async (acc: Account) => {
    try {
      await archiveAccount(acc.id, false);
    } catch {
      // Handled gracefully if store reports failure.
    }
  };

  return (
    <ScreenShell
      title="Accounts"
      subtitle="Bank, Cash, Savings & Wallets"
      rightSlot={
        <Pressable
          accessibilityLabel="Toggle balance privacy mask"
          onPress={toggleBalancesMasked}
          style={styles.iconBtn}
        >
          <Ionicons
            name={balancesMasked ? 'eye-off-outline' : 'eye-outline'}
            size={22}
            color={tokens.colors.textPrimary}
          />
        </Pressable>
      }
    >
      <View
        style={[
          tokens.elevation.md,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.xl,
            padding: tokens.spacing.xl,
            gap: tokens.spacing.sm,
          },
        ]}
      >
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          Total Net Balance
        </Text>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={[tokens.typography.displayHero, { color: tokens.colors.textPrimary }]}
        >
          {formatMinorAmount(totalMinor, {
            currencyCode: primaryCurrency,
            showDecimals,
            masked: balancesMasked,
          })}
        </Text>

        <View style={styles.pillRow}>
          <View
            style={[
              styles.subPill,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Available:{' '}
            </Text>
            <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
              {formatMinorAmount(availableMinor, {
                currencyCode: primaryCurrency,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>

          <View
            style={[
              styles.subPill,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Savings:{' '}
            </Text>
            <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.brandPrimary }]}>
              {formatMinorAmount(savingsMinor, {
                currencyCode: primaryCurrency,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.actionRow}>
        <PrimaryButton
          label="+ Add Account"
          onPress={() => router.push('/accounts/new')}
          style={{ flex: 1 }}
        />
        <SecondaryButton
          label="⇄ Transfer"
          disabled={activeAccounts.length < 2}
          onPress={() => router.push('/accounts/transfer')}
          style={{ flex: 1 }}
        />
      </View>

      {activeAccounts.length === 0 ? (
        <View
          style={[
            tokens.elevation.sm,
            styles.emptyCard,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.xxl,
            },
          ]}
        >
          <View
            style={[
              styles.emptyIcon,
              {
                backgroundColor: tokens.colors.brandPrimarySoft,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Ionicons name="wallet-outline" size={28} color={tokens.mode === 'dark' ? tokens.colors.textPrimary : tokens.colors.brandPrimary} />
          </View>
          <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
            No accounts or wallets
          </Text>
          <Text
            style={[
              tokens.typography.caption,
              { color: tokens.colors.textSecondary, textAlign: 'center' },
            ]}
          >
            Create a bank account, cash wallet, or savings account to get started.
          </Text>
          <PrimaryButton
            label="+ Create Account"
            onPress={() => router.push('/accounts/new')}
            style={{ width: '100%', marginTop: tokens.spacing.xs }}
          />
        </View>
      ) : (
        groupedSections.map((group) => (
          <View key={group.type} style={{ gap: tokens.spacing.sm }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              {group.meta.sectionTitle} ({group.items.length})
            </Text>

            {group.items.map((acc) => (
              <Pressable
                key={acc.id}
                onPress={() => router.push({ pathname: '/accounts/[id]', params: { id: acc.id } })}
                style={({ pressed }) => [
                  tokens.elevation.sm,
                  {
                    backgroundColor: pressed ? tokens.colors.bgSurfaceMuted : tokens.colors.bgSurface,
                    borderRadius: tokens.radius.lg,
                    padding: tokens.spacing.lg,
                    gap: tokens.spacing.md,
                  },
                ]}
              >
                <View style={styles.cardTopRow}>
                  <View
                    style={[
                      styles.accIconBox,
                      {
                        backgroundColor: tokens.colors.brandPrimarySoft,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <Ionicons
                      name={group.meta.icon}
                      size={20}
                      color={tokens.mode === 'dark' ? tokens.colors.textPrimary : tokens.colors.brandPrimary}
                    />
                  </View>

                  <View style={{ flex: 1, flexShrink: 1, gap: 2 }}>
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}
                    >
                      {acc.name}
                    </Text>
                    <View style={styles.badgeRow}>
                      <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                        {acc.currencyCode}
                        {acc.institutionName ? ` • ${acc.institutionName}` : ''}
                        {acc.accountNumberLast4 ? ` ••••${acc.accountNumberLast4}` : ''}
                      </Text>
                      {!acc.includeInAvailableBalance ? (
                        <View
                          style={[
                            styles.miniBadge,
                            {
                              backgroundColor: tokens.colors.bgSurfaceMuted,
                              borderRadius: tokens.radius.xs,
                            },
                          ]}
                        >
                          <Text style={[tokens.typography.caption, { fontSize: 11, color: tokens.colors.textSecondary }]}>
                            Excluded from Available
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>

                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={[
                      tokens.typography.monoAmountLg,
                      {
                        color:
                          acc.currentBalanceMinor < 0
                            ? tokens.colors.expense
                            : tokens.colors.textPrimary,
                        maxWidth: 155,
                      },
                    ]}
                  >
                    {formatMinorAmount(acc.currentBalanceMinor, {
                      currencyCode: acc.currencyCode,
                      showDecimals,
                      masked: balancesMasked,
                    })}
                  </Text>
                </View>

                <View
                  style={[
                    styles.microActionRow,
                    { borderTopColor: tokens.colors.borderSubtle },
                  ]}
                >
                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/transaction/new',
                        params: { type: 'income', accountId: acc.id },
                      })
                    }
                    style={({ pressed }) => [
                      styles.microBtn,
                      {
                        backgroundColor: pressed ? tokens.colors.incomeBg : tokens.colors.bgSurfaceMuted,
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
                        tokens.typography.caption,
                        {
                          color: tokens.colors.income,
                          fontWeight: '600',
                          flexShrink: 1,
                          textAlign: 'center',
                        },
                      ]}
                    >
                      + Income
                    </Text>
                  </Pressable>

                  <Pressable
                    onPress={() =>
                      router.push({
                        pathname: '/transaction/new',
                        params: { type: 'expense', accountId: acc.id },
                      })
                    }
                    style={({ pressed }) => [
                      styles.microBtn,
                      {
                        backgroundColor: pressed ? tokens.colors.expenseBg : tokens.colors.bgSurfaceMuted,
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
                        tokens.typography.caption,
                        {
                          color: tokens.colors.expense,
                          fontWeight: '600',
                          flexShrink: 1,
                          textAlign: 'center',
                        },
                      ]}
                    >
                      − Expense
                    </Text>
                  </Pressable>

                  <Pressable
                    disabled={activeAccounts.length < 2}
                    onPress={() =>
                      router.push({
                        pathname: '/accounts/transfer',
                        params: { fromAccountId: acc.id },
                      })
                    }
                    style={({ pressed }) => [
                      styles.microBtn,
                      {
                        backgroundColor: pressed ? tokens.colors.transferBg : tokens.colors.bgSurfaceMuted,
                        borderRadius: tokens.radius.sm,
                        opacity: activeAccounts.length < 2 ? 0.45 : 1,
                      },
                    ]}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.78}
                      maxFontSizeMultiplier={1.35}
                      style={[
                        tokens.typography.caption,
                        {
                          color: tokens.colors.transfer,
                          fontWeight: '600',
                          flexShrink: 1,
                          textAlign: 'center',
                        },
                      ]}
                    >
                      ⇄ Transfer
                    </Text>
                  </Pressable>
                </View>
              </Pressable>
            ))}
          </View>
        ))
      )}

      {archivedAccounts.length > 0 ? (
        <View style={{ gap: tokens.spacing.sm, marginTop: tokens.spacing.xs }}>
          <Pressable
            onPress={() => setShowArchived((prev) => !prev)}
            style={[
              styles.archiveToggle,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.md,
                paddingHorizontal: tokens.spacing.md,
              },
            ]}
          >
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textSecondary }]}>
              Archived Accounts ({archivedAccounts.length})
            </Text>
            <Ionicons
              name={showArchived ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={tokens.colors.textSecondary}
            />
          </Pressable>

          {showArchived
            ? archivedAccounts.map((acc) => (
                <View
                  key={acc.id}
                  style={[
                    tokens.elevation.none,
                    styles.archivedRow,
                    {
                      backgroundColor: tokens.colors.bgSurface,
                      borderRadius: tokens.radius.md,
                      padding: tokens.spacing.md,
                    },
                  ]}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                      {acc.name}
                    </Text>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                      {formatMinorAmount(acc.currentBalanceMinor, {
                        currencyCode: acc.currencyCode,
                        masked: balancesMasked,
                      })}
                    </Text>
                  </View>
                  <SecondaryButton
                    label="Restore"
                    onPress={() => handleRestore(acc)}
                    style={{ minHeight: 44, paddingHorizontal: 14 }}
                  />
                </View>
              ))
            : null}
        </View>
      ) : null}
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  iconBtn: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  subPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 12,
  },
  emptyCard: {
    alignItems: 'center',
    gap: 10,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  accIconBox: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  miniBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  microActionRow: {
    flexDirection: 'row',
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
  },
  microBtn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  archiveToggle: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  archivedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
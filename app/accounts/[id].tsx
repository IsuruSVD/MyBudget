import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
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
import {
  ACCOUNT_TYPE_META,
  ACCOUNT_TYPE_ORDER,
  BottomSheetModal,
  DestructiveButton,
  PrimaryButton,
  SecondaryButton,
} from '@/components';
import { accountRepository, transactionRepository } from '@/db';
import { useAppStore } from '@/store';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import { AppDatabaseError, type AccountType, type Transaction } from '@/types';
import { formatDisplayDate, formatMinorAmount } from '@/utils';

export default function AccountDetailScreen() {
  const { tokens } = useTheme();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const accounts = useAppStore((s) => s.accounts);
  const categories = useAppStore((s) => s.categories);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const updateAccount = useAppStore((s) => s.updateAccount);
  const archiveAccount = useAppStore((s) => s.archiveAccount);
  const deleteAccount = useAppStore((s) => s.deleteAccount);

  const account = useMemo(() => accounts.find((a) => a.id === id) ?? null, [accounts, id]);
  const categoryMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const [ledger, setLedger] = useState<Transaction[]>([]);
  const [isBalanced, setIsBalanced] = useState<boolean | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const [draftName, setDraftName] = useState('');
  const [draftType, setDraftType] = useState<AccountType>('bank');
  const [draftInstitution, setDraftInstitution] = useState('');
  const [draftLast4, setDraftLast4] = useState('');
  const [draftIncludeTotal, setDraftIncludeTotal] = useState(true);
  const [draftIncludeAvailable, setDraftIncludeAvailable] = useState(true);
  const [actionError, setActionError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const loadAccountLedger = useCallback(async () => {
    if (!id) return;
    try {
      const [rows, recon] = await Promise.all([
        transactionRepository.list({ accountId: id, limit: 100 }),
        accountRepository.reconcileAccountBalance(id),
      ]);
      setLedger(rows);
      setIsBalanced(recon.isBalanced);
    } catch {
      // Non-fatal read error handled gracefully.
    }
  }, [id]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAccountLedger();
    });
    return () => {
      active = false;
    };
  }, [loadAccountLedger, account?.currentBalanceMinor]);

  const openEditSheet = () => {
    if (!account) return;
    setDraftName(account.name);
    setDraftType(account.accountType);
    setDraftInstitution(account.institutionName ?? '');
    setDraftLast4(account.accountNumberLast4 ?? '');
    setDraftIncludeTotal(account.includeInTotalBalance);
    setDraftIncludeAvailable(account.includeInAvailableBalance);
    setActionError(null);
    setEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!account) return;
    const trimmedName = draftName.trim();
    if (!trimmedName) {
      setActionError('Account name cannot be empty.');
      return;
    }
    const cleanedLast4 = draftLast4.trim();
    if (cleanedLast4.length > 0 && !/^\d{4}$/.test(cleanedLast4)) {
      setActionError('Last 4 digits must be exactly 4 numbers.');
      return;
    }

    setIsBusy(true);
    setActionError(null);
    try {
      await updateAccount(account.id, {
        name: trimmedName,
        accountType: draftType,
        institutionName: draftInstitution.trim() || null,
        accountNumberLast4: cleanedLast4 || null,
        includeInTotalBalance: draftIncludeTotal,
        includeInAvailableBalance: draftIncludeAvailable,
      });
      setEditOpen(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update account.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleArchive = async () => {
    if (!account) return;
    setIsBusy(true);
    setActionError(null);
    try {
      await archiveAccount(account.id, !account.isArchived);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not update archive status.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!account) return;
    setIsBusy(true);
    setActionError(null);
    try {
      await deleteAccount(account.id);
      setConfirmDeleteOpen(false);
      router.back();
    } catch (err) {
      if (err instanceof AppDatabaseError && err.code === 'DB_CONSTRAINT_VIOLATION') {
        setActionError(
          'This account has linked transactions or schedules. Archive it instead to preserve history.',
        );
      } else {
        setActionError(err instanceof Error ? err.message : 'Failed to delete account.');
      }
      setConfirmDeleteOpen(false);
    } finally {
      setIsBusy(false);
    }
  };

  if (!account) {
    return (
      <View style={[styles.centerWrap, { backgroundColor: tokens.colors.bgCanvas }]}>
        <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
          Account not found.
        </Text>
      </View>
    );
  }

  const meta = ACCOUNT_TYPE_META[account.accountType];
  const activeAccountsCount = accounts.filter((a) => !a.isArchived && a.deletedAt === null).length;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: tokens.colors.bgCanvas }}
      contentContainerStyle={{
        padding: tokens.spacing.lg,
        gap: tokens.spacing.md,
        paddingBottom: tokens.spacing.xxxl,
      }}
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
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <View
              style={[
                styles.iconBox,
                { backgroundColor: tokens.colors.brandPrimarySoft, borderRadius: tokens.radius.md },
              ]}
            >
              <Ionicons name={meta.icon} size={22} color={selectedTextColor} />
            </View>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={[tokens.typography.heading2, { color: tokens.colors.textPrimary }]}>
                {account.name}
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                {meta.label}
                {account.institutionName ? ` • ${account.institutionName}` : ''}
                {account.accountNumberLast4 ? ` ••••${account.accountNumberLast4}` : ''}
              </Text>
            </View>
          </View>

          <Pressable
            accessibilityLabel="Edit account"
            onPress={openEditSheet}
            style={[
              styles.editBtn,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            <Ionicons name="create-outline" size={20} color={tokens.colors.textPrimary} />
          </Pressable>
        </View>

        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          style={[
            tokens.typography.displayHero,
            {
              color: account.currentBalanceMinor < 0 ? tokens.colors.expense : tokens.colors.textPrimary,
              marginTop: 4,
            },
          ]}
        >
          {formatMinorAmount(account.currentBalanceMinor, {
            currencyCode: account.currencyCode,
            showDecimals,
            masked: balancesMasked,
          })}
        </Text>

        <View style={styles.metaPills}>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            Opening:{' '}
            {formatMinorAmount(account.openingBalanceMinor, {
              currencyCode: account.currencyCode,
              masked: balancesMasked,
            })}
          </Text>
          {isBalanced !== null ? (
            <Text
              style={[
                tokens.typography.caption,
                { color: isBalanced ? tokens.colors.income : tokens.colors.warning, fontWeight: '600' },
              ]}
            >
              {isBalanced ? '● Ledger Reconciled' : '● Reconciliation Check Needed'}
            </Text>
          ) : null}
        </View>

        <View style={styles.actionRow}>
          <PrimaryButton
            label="+ Income"
            onPress={() =>
              router.push({ pathname: '/transaction/new', params: { type: 'income', accountId: account.id } })
            }
            style={{ flex: 1 }}
          />
          <SecondaryButton
            label="⇄ Transfer"
            disabled={activeAccountsCount < 2 || account.isArchived}
            onPress={() =>
              router.push({ pathname: '/accounts/transfer', params: { fromAccountId: account.id } })
            }
            style={{ flex: 1 }}
          />
        </View>
      </View>

      {actionError ? (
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
            {actionError}
          </Text>
        </View>
      ) : null}

      <View style={styles.manageRow}>
        <SecondaryButton
          label={account.isArchived ? 'Restore Account' : 'Archive Account'}
          loading={isBusy}
          onPress={handleToggleArchive}
          style={{ flex: 1 }}
        />
        <DestructiveButton
          label="Delete"
          disabled={isBusy}
          onPress={() => setConfirmDeleteOpen(true)}
          style={{ flex: 1 }}
        />
      </View>

      <View style={{ gap: tokens.spacing.sm, marginTop: tokens.spacing.xs }}>
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          Account Ledger ({ledger.length})
        </Text>

        {ledger.length === 0 ? (
          <View
            style={[
              tokens.elevation.sm,
              {
                backgroundColor: tokens.colors.bgSurface,
                borderRadius: tokens.radius.lg,
                padding: tokens.spacing.lg,
              },
            ]}
          >
            <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
              No transactions recorded for this account yet.
            </Text>
          </View>
        ) : (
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
            {ledger.map((tx, idx) => {
              const isTransfer = tx.type === 'internal_transfer';
              const isCredit = tx.type === 'income' || (isTransfer && tx.transferLeg === 'credit');
              const cat = tx.categoryId ? categoryMap.get(tx.categoryId) : null;
              const counterparty = tx.counterpartyAccountId
                ? accountMap.get(tx.counterpartyAccountId)
                : null;

              const amountColor = isTransfer
                ? tokens.colors.transfer
                : isCredit
                  ? tokens.colors.income
                  : tokens.colors.expense;

              const formattedAmt = isTransfer
                ? formatMinorAmount(tx.amountMinor, {
                    currencyCode: tx.currencyCode,
                    signMode: 'transfer',
                    masked: balancesMasked,
                  })
                : formatMinorAmount(isCredit ? tx.amountMinor : -tx.amountMinor, {
                    currencyCode: tx.currencyCode,
                    signMode: 'arithmetic',
                    masked: balancesMasked,
                  });

              return (
                <Pressable
                  key={tx.id}
                  onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: tx.id } })}
                  style={({ pressed }) => [
                    styles.txRow,
                    {
                      backgroundColor: pressed ? tokens.colors.bgSurfaceMuted : tokens.colors.bgSurface,
                      borderBottomWidth: idx < ledger.length - 1 ? 1 : 0,
                      borderBottomColor: tokens.colors.borderSubtle,
                      paddingHorizontal: tokens.spacing.lg,
                    },
                  ]}
                >
                  <View style={{ flex: 1, flexShrink: 1 }}>
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}
                    >
                      {tx.title}
                    </Text>
                    <Text
                      numberOfLines={1}
                      style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}
                    >
                      {isTransfer
                        ? `Transfer • Excluded${counterparty ? ` • ${tx.transferLeg === 'debit' ? 'To' : 'From'} ${counterparty.name}` : ''}`
                        : `${cat?.name ?? 'Uncategorized'}`}
                      {` • ${formatDisplayDate(tx.transactionDate)}`}
                    </Text>
                  </View>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    minimumFontScale={0.8}
                    style={[tokens.typography.monoAmountMd, { color: amountColor, maxWidth: 150 }]}
                  >
                    {formattedAmt}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>

      <BottomSheetModal
        visible={editOpen}
        title="Edit Account"
        onClose={() => setEditOpen(false)}
        isSubmitting={isBusy}
        footer={<PrimaryButton label="Save Changes" loading={isBusy} onPress={handleSaveEdit} />}
      >
        <View style={{ gap: tokens.spacing.md }}>
          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Account Name *
            </Text>
            <TextInput
              value={draftName}
              onChangeText={setDraftName}
              maxLength={40}
              style={[
                styles.input,
                tokens.typography.body,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.sm,
                  borderColor: tokens.colors.borderSubtle,
                },
              ]}
            />
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Type
            </Text>
            <View style={styles.typeGrid}>
              {ACCOUNT_TYPE_ORDER.map((t) => {
                const active = draftType === t;
                return (
                  <Pressable
                    key={t}
                    onPress={() => setDraftType(t)}
                    style={[
                      styles.typePill,
                      {
                        backgroundColor: active
                          ? tokens.colors.brandPrimarySoft
                          : tokens.colors.bgSurfaceMuted,
                        borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                        borderRadius: tokens.radius.sm,
                      },
                    ]}
                  >
                    <Text
                      style={[
                        tokens.typography.caption,
                        { color: active ? selectedTextColor : tokens.colors.textPrimary, fontWeight: '600' },
                      ]}
                    >
                      {ACCOUNT_TYPE_META[t].shortLabel}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={styles.splitRow}>
            <TextInput
              value={draftInstitution}
              onChangeText={setDraftInstitution}
              placeholder="Institution"
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
                tokens.typography.body,
                {
                  flex: 2,
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.sm,
                  borderColor: tokens.colors.borderSubtle,
                },
              ]}
            />
            <TextInput
              value={draftLast4}
              onChangeText={(t) => setDraftLast4(t.replace(/\D/g, '').slice(0, 4))}
              placeholder="Last 4"
              placeholderTextColor={tokens.colors.textMuted}
              keyboardType="number-pad"
              maxLength={4}
              style={[
                styles.input,
                tokens.typography.monoAmountMd,
                {
                  flex: 1,
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.sm,
                  borderColor: tokens.colors.borderSubtle,
                },
              ]}
            />
          </View>

          <View style={styles.switchLine}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              Include in Total Balance
            </Text>
            <Switch value={draftIncludeTotal} onValueChange={setDraftIncludeTotal} />
          </View>

          <View style={styles.switchLine}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              Include in Available Balance
            </Text>
            <Switch value={draftIncludeAvailable} onValueChange={setDraftIncludeAvailable} />
          </View>
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={confirmDeleteOpen}
        title="Delete Account?"
        onClose={() => setConfirmDeleteOpen(false)}
        isSubmitting={isBusy}
        maxHeight="55%"
        scrollable={false}
        footer={
          <View style={styles.manageRow}>
            <SecondaryButton
              label="Cancel"
              disabled={isBusy}
              onPress={() => setConfirmDeleteOpen(false)}
              style={{ flex: 1 }}
            />
            <DestructiveButton
              label="Delete"
              loading={isBusy}
              onPress={handleDelete}
              style={{ flex: 1 }}
            />
          </View>
        }
      >
        <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
          Accounts with existing transactions cannot be deleted and should be archived instead so ledger balances remain intact.
        </Text>
      </BottomSheetModal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  titleRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  editBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  metaPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, alignItems: 'center' },
  actionRow: { flexDirection: 'row', gap: 12, marginTop: 6 },
  manageRow: { flexDirection: 'row', gap: 12 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1 },
  txRow: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  input: { minHeight: 48, paddingHorizontal: 12, borderWidth: 1 },
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  typePill: { width: '48%', minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  splitRow: { flexDirection: 'row', gap: 10 },
  switchLine: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});
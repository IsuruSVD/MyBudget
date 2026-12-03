import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { BottomSheetModal, ScreenShell, SecondaryButton, ThemeModeSelector } from '@/components';
import { runIntegrityAudit, type IntegrityAuditReport } from '@/db';
import {
  initializeNotificationsHookAsync,
  resolveIntelligenceMode,
  syncReadinessService,
  type SyncReadinessStatus,
} from '@/services';
import { useAppStore } from '@/store';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { CurrencyCode } from '@/types';
import {
  CURRENCY_CONFIGS,
  formatMinorAmount,
  getSupportedCurrencies,
  partitionAmountsByCurrency,
} from '@/utils';

function formatSyncTimestamp(iso: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)} UTC`;
}

export default function SettingsScreen() {
  const { tokens, resolvedTheme, themePreference } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const accounts = useAppStore((s) => s.accounts);
  const primaryCurrency = useAppStore((s) => s.primaryCurrency);
  const showDecimals = useAppStore((s) => s.showDecimals);
  const setShowDecimals = useAppStore((s) => s.setShowDecimals);
  const balancesMasked = useAppStore((s) => s.balancesMasked);
  const isDbReady = useAppStore((s) => s.isDbReady);
  const appliedMigrationVersion = useAppStore((s) => s.appliedMigrationVersion);
  const settings = useAppStore((s) => s.settings);
  const updateAppSettings = useAppStore((s) => s.updateAppSettings);
  const notificationPermission = useAppStore((s) => s.notificationPermission);
  const setNotificationPermission = useAppStore((s) => s.setNotificationPermission);

  const [currencySheetOpen, setCurrencySheetOpen] = useState(false);
  const [auditReport, setAuditReport] = useState<IntegrityAuditReport | null>(null);
  const [isAuditing, setIsAuditing] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncReadinessStatus | null>(null);
  const [currencyBusy, setCurrencyBusy] = useState(false);
  const [aiToggleBusy, setAiToggleBusy] = useState(false);

  const currencyInfo = CURRENCY_CONFIGS[primaryCurrency];

  const orderedCurrencies = useMemo(() => {
    const primaryBatch = getSupportedCurrencies({ includeFuture: false });
    const primaryCodes = new Set(primaryBatch.map((c) => c.code));
    const remainingBatch = getSupportedCurrencies({ includeFuture: true }).filter(
      (c) => !primaryCodes.has(c.code),
    );
    return [...primaryBatch, ...remainingBatch];
  }, []);

  const perCurrencyAccountTotals = useMemo(() => {
    const active = accounts
      .filter((a) => !a.isArchived && a.deletedAt === null)
      .map((a) => ({ currencyCode: a.currencyCode, amountMinor: a.currentBalanceMinor }));
    return partitionAmountsByCurrency(active);
  }, [accounts]);

  const currencyKeys = useMemo(
    () => Object.keys(perCurrencyAccountTotals) as CurrencyCode[],
    [perCurrencyAccountTotals],
  );

  const refreshSyncStatus = useCallback(async () => {
    if (!isDbReady) return;
    try {
      const status = await syncReadinessService.getSyncReadinessStatus();
      setSyncStatus(status);
    } catch {
      // Offline readiness query error should not interrupt Settings usage.
    }
  }, [isDbReady]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void refreshSyncStatus();
    });
    return () => {
      active = false;
    };
  }, [refreshSyncStatus, primaryCurrency, accounts.length]);

  const handleToggleBillReminders = async (enabled: boolean) => {
    if (enabled) {
      const perm = await initializeNotificationsHookAsync({ promptIfUndetermined: true });
      setNotificationPermission(perm);
    }
    await updateAppSettings({ notificationsEnabled: enabled });
  };

  const handleSelectCurrency = async (nextCode: CurrencyCode) => {
    if (currencyBusy) return;
    if (nextCode === primaryCurrency) {
      setCurrencySheetOpen(false);
      return;
    }
    setCurrencyBusy(true);
    try {
      await updateAppSettings({ primaryCurrency: nextCode });
      setCurrencySheetOpen(false);
    } finally {
      setCurrencyBusy(false);
    }
  };

  const handleToggleAiOptIn = async (enabled: boolean) => {
    if (aiToggleBusy) return;
    setAiToggleBusy(true);
    try {
      await updateAppSettings({ aiInsightsOptIn: enabled });
      await refreshSyncStatus();
    } finally {
      setAiToggleBusy(false);
    }
  };

  const handleRunAudit = async () => {
    setIsAuditing(true);
    try {
      const report = await runIntegrityAudit();
      setAuditReport(report);
      await refreshSyncStatus();
    } catch {
      setAuditReport(null);
    } finally {
      setIsAuditing(false);
    }
  };

  const aiOptIn = settings?.aiInsightsOptIn ?? false;
  const intelligenceStatus = resolveIntelligenceMode({ aiInsightsOptIn: aiOptIn }, false);
  const lastPrepTimestamp = auditReport?.checkedAt ?? syncStatus?.lastSnapshotAt ?? null;

  return (
    <ScreenShell title="Settings" subtitle="Appearance, Currency, Sync Readiness & AI">
      {/* Appearance Card */}
      <View
        style={[
          tokens.elevation.sm,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: tokens.spacing.sm,
          },
        ]}
      >
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          Appearance
        </Text>
        <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
          Mode: {themePreference} (active: {resolvedTheme}) • Persisted in SQLite
        </Text>
        <ThemeModeSelector />

        <View
          style={[
            styles.swatchPreview,
            {
              backgroundColor: tokens.colors.bgCanvas,
              borderColor: tokens.colors.borderSubtle,
              borderRadius: tokens.radius.md,
              padding: tokens.spacing.sm,
            },
          ]}
        >
          <View style={[styles.dot, { backgroundColor: tokens.colors.brandPrimary }]} />
          <View style={[styles.dot, { backgroundColor: tokens.colors.income }]} />
          <View style={[styles.dot, { backgroundColor: tokens.colors.expense }]} />
          <View style={[styles.dot, { backgroundColor: tokens.colors.forecast }]} />
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, marginLeft: 4 }]}>
            WCAG AA palette preview
          </Text>
        </View>
      </View>

      {/* Currency, Decimals & Notifications Card */}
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
        <Pressable
          onPress={() => setCurrencySheetOpen(true)}
          style={({ pressed }) => [
            styles.row,
            {
              backgroundColor: pressed ? tokens.colors.bgSurfaceMuted : tokens.colors.bgSurface,
              borderBottomWidth: 1,
              borderBottomColor: tokens.colors.borderSubtle,
              paddingHorizontal: tokens.spacing.lg,
            },
          ]}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              Primary Currency ({currencyInfo.code})
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              {currencyInfo.code} — {currencyInfo.name} ({currencyInfo.symbol}) •{' '}
              {formatMinorAmount(125050, { currencyCode: primaryCurrency, showDecimals, masked: balancesMasked })}
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
              LKR primary • AUD/USD multi-currency ready (no auto-FX)
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={tokens.colors.textMuted} />
        </Pressable>

        {currencyKeys.length > 1 ? (
          <View
            style={[
              styles.currencyPartitionBox,
              {
                backgroundColor: tokens.colors.infoBg,
                borderBottomWidth: 1,
                borderBottomColor: tokens.colors.borderSubtle,
                paddingHorizontal: tokens.spacing.lg,
                paddingVertical: tokens.spacing.sm,
              },
            ]}
          >
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, fontWeight: '600' }]}>
              Account Balances by Currency (never auto-converted):
            </Text>
            <View style={styles.partitionPillRow}>
              {currencyKeys.map((code) => {
                const minor = perCurrencyAccountTotals[code] ?? 0;
                return (
                  <View
                    key={code}
                    style={[
                      styles.partitionPill,
                      { backgroundColor: tokens.colors.bgSurface, borderRadius: tokens.radius.full },
                    ]}
                  >
                    <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textPrimary }]}>
                      {formatMinorAmount(minor, { currencyCode: code, showDecimals, masked: balancesMasked })}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>
        ) : null}

        <View style={[styles.row, { paddingHorizontal: tokens.spacing.lg }]}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              Show Decimals (.00)
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Sample:{' '}
              {formatMinorAmount(125050, {
                currencyCode: primaryCurrency,
                showDecimals,
                masked: balancesMasked,
              })}
            </Text>
          </View>
          <Switch
            value={showDecimals}
            onValueChange={setShowDecimals}
            trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimary }}
          />
        </View>

        <View
          style={[
            styles.row,
            {
              borderTopWidth: 1,
              borderTopColor: tokens.colors.borderSubtle,
              paddingHorizontal: tokens.spacing.lg,
            },
          ]}
        >
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              Bill & Loan Reminders
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Local alerts ({notificationPermission})
            </Text>
          </View>
          <Switch
            value={settings?.notificationsEnabled ?? true}
            onValueChange={handleToggleBillReminders}
            trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimary }}
          />
        </View>
      </View>

      {/* AI & Forecasting Settings Card */}
      <View
        style={[
          tokens.elevation.sm,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: tokens.spacing.md,
          },
        ]}
      >
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          AI & Forecasting Engine
        </Text>

        <View style={styles.engineHeaderRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              Financial Forecasting Engine
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              {intelligenceStatus.label}
            </Text>
          </View>
          <View
            style={[
              styles.statusPill,
              { backgroundColor: tokens.colors.incomeBg, borderRadius: tokens.radius.full },
            ]}
          >
            <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.colors.income }}>
              Active • 100% On-Device
            </Text>
          </View>
        </View>

        <View
          style={[
            styles.divider,
            { backgroundColor: tokens.colors.borderSubtle },
          ]}
        />

        <View style={{ gap: tokens.spacing.xs }}>
          <View style={styles.switchRow}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary, flex: 1 }]}>
              AI Commentary Adapter (Opt-In)
            </Text>
            <Switch
              disabled={aiToggleBusy}
              value={aiOptIn}
              onValueChange={handleToggleAiOptIn}
              trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimary }}
            />
          </View>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            When enabled and a cloud provider is configured, only anonymized category summaries are
            shared—never raw merchant names or account IDs. All financial math stays 100%
            deterministic offline.
          </Text>

          {aiOptIn ? (
            <View
              style={[
                styles.subStatusBadge,
                {
                  backgroundColor: tokens.colors.infoBg,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.sm,
                },
              ]}
            >
              <Ionicons name="sparkles-outline" size={16} color={tokens.colors.info} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.info, fontWeight: '600', flex: 1 }]}>
                Local Insight Provider Active (No External Key Configured)
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Data & Sync Readiness Card */}
      <View
        style={[
          tokens.elevation.sm,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: tokens.spacing.sm,
          },
        ]}
      >
        <View style={styles.engineHeaderRow}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Data & Sync Readiness
            </Text>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              Storage: Offline-First Active (SQLite v{appliedMigrationVersion})
            </Text>
          </View>
          <View
            style={[
              styles.statusPill,
              { backgroundColor: tokens.colors.incomeBg, borderRadius: tokens.radius.full },
            ]}
          >
            <Text style={{ fontSize: 11, fontWeight: '700', color: tokens.colors.income }}>
              {isDbReady ? 'On Device' : 'Initializing'}
            </Text>
          </View>
        </View>

        {/* Sync Prep Telemetry Grid */}
        <View
          style={[
            styles.telemetryGrid,
            {
              backgroundColor: tokens.colors.bgSurfaceMuted,
              borderRadius: tokens.radius.md,
              padding: tokens.spacing.md,
            },
          ]}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Pending Dirty Records
            </Text>
            <Text style={[tokens.typography.monoAmountMd, { color: tokens.colors.textPrimary }]}>
              {syncStatus ? syncStatus.totalPendingMutations : 0}
            </Text>
            {syncStatus && syncStatus.totalTombstones > 0 ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
                Includes {syncStatus.totalTombstones} tombstone(s)
              </Text>
            ) : null}
          </View>

          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Last Prep Snapshot
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, fontWeight: '600' }]}>
              {formatSyncTimestamp(lastPrepTimestamp)}
            </Text>
          </View>
        </View>

        <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
          Conflict Rule: Last-Write-Wins (UTC updated_at) + Soft-Delete Tombstones (deleted_at) •
          UUID v4 keys active.
        </Text>

        {/* Cloud Sync Switch (Prep Mode — Disabled) */}
        <View style={[styles.cloudSyncRow, { opacity: 0.55 }]}>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              Cloud Sync (Firebase)
            </Text>
            <View
              style={[
                styles.statusPill,
                { backgroundColor: tokens.colors.bgSurfaceMuted, borderRadius: tokens.radius.full },
              ]}
            >
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, fontWeight: '600' }]}>
                Prep Mode
              </Text>
            </View>
          </View>
          <Switch
            disabled={true}
            value={false}
            trackColor={{ false: tokens.colors.borderStrong, true: tokens.colors.brandPrimary }}
          />
        </View>

        <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
          Local sync metadata is active and ready. Live Firebase upload unlocks once cloud credentials
          are configured in Phase 06+.
        </Text>

        <SecondaryButton
          label={isAuditing ? 'Checking Ledger...' : 'Run Ledger Integrity Audit'}
          loading={isAuditing}
          onPress={handleRunAudit}
        />

        {auditReport ? (
          <View
            style={[
              styles.auditBox,
              {
                backgroundColor: auditReport.passed ? tokens.colors.incomeBg : tokens.colors.expenseBg,
                borderColor: auditReport.passed ? tokens.colors.income : tokens.colors.expense,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.md,
              },
            ]}
          >
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
              {auditReport.passed ? 'Integrity Audit Passed' : 'Integrity Issues Found'}
            </Text>
            <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
              Foreign keys: {auditReport.checks.foreignKeyViolations} • Balance mismatches:{' '}
              {auditReport.checks.unbalancedAccounts.length} • Transfer issues:{' '}
              {auditReport.checks.brokenTransferGroups.length} • Loan checks:{' '}
              {auditReport.checks.inconsistentLoans.length}
            </Text>
          </View>
        ) : null}
      </View>

      {/* About Card */}
      <View
        style={[
          tokens.elevation.sm,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: 4,
          },
        ]}
      >
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          About MyBudget
        </Text>
        <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
          MyBudget v1.0.0 — TechknowLK
        </Text>
        <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
          All financial data stays on your device.
        </Text>
      </View>

      {/* Currency & Multi-Currency Modal */}
      <BottomSheetModal
        visible={currencySheetOpen}
        title="Currency & Multi-Currency"
        onClose={() => setCurrencySheetOpen(false)}
        isSubmitting={currencyBusy}
        maxHeight="85%"
      >
        <View style={{ gap: tokens.spacing.sm }}>
          <View
            style={[
              styles.fxNoticeBanner,
              {
                backgroundColor: tokens.colors.infoBg,
                borderColor: tokens.colors.info,
                borderRadius: tokens.radius.md,
                padding: tokens.spacing.md,
              },
            ]}
          >
            <Ionicons name="information-circle" size={18} color={tokens.colors.info} />
            <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
              Offline FX Notice: MyBudget does not fetch live exchange rates. Switching display
              currency formats numbers in the selected currency, and accounts in different
              currencies are NEVER silently summed without explicit conversion.
            </Text>
          </View>

          {orderedCurrencies.map((cfg) => {
            const active = cfg.code === primaryCurrency;
            const precisionLabel =
              cfg.minorUnitDigits === 0 ? '0 decimals (whole units)' : `${cfg.minorUnitDigits} decimals`;
            const previewAmt = formatMinorAmount(125050, {
              currencyCode: cfg.code,
              showDecimals,
            });
            return (
              <Pressable
                key={cfg.code}
                disabled={currencyBusy}
                onPress={() => void handleSelectCurrency(cfg.code)}
                style={[
                  styles.currencyRow,
                  {
                    backgroundColor: active
                      ? tokens.colors.brandPrimarySoft
                      : tokens.colors.bgSurfaceMuted,
                    borderColor: active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                    borderRadius: tokens.radius.md,
                    padding: tokens.spacing.md,
                  },
                ]}
              >
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={styles.currencyTitleRow}>
                    <Text
                      style={[
                        tokens.typography.bodyMedium,
                        { color: active ? selectedTextColor : tokens.colors.textPrimary },
                      ]}
                    >
                      {cfg.code} — {cfg.name} ({cfg.symbol})
                    </Text>
                    <View
                      style={[
                        styles.statusPill,
                        {
                          backgroundColor: active
                            ? tokens.colors.bgSurface
                            : tokens.colors.bgSurfaceElevated,
                          borderRadius: tokens.radius.full,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          fontSize: 10,
                          fontWeight: '700',
                          color: active ? tokens.colors.brandPrimary : tokens.colors.textSecondary,
                        }}
                      >
                        {active ? 'Active' : 'Supported Display'}
                      </Text>
                    </View>
                  </View>
                  <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                    Precision: {precisionLabel} • Preview: {previewAmt}
                  </Text>
                </View>
                {active ? (
                  <Ionicons name="checkmark-circle" size={20} color={selectedTextColor} />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      </BottomSheetModal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  swatchPreview: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
  },
  dot: { width: 14, height: 14, borderRadius: 9999 },
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  currencyPartitionBox: { gap: 6 },
  partitionPillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  partitionPill: { paddingHorizontal: 10, paddingVertical: 4 },
  engineHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  statusPill: { paddingHorizontal: 10, paddingVertical: 4 },
  divider: { height: 1, width: '100%' },
  switchRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 },
  subStatusBadge: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  telemetryGrid: { flexDirection: 'row', gap: 12 },
  cloudSyncRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  auditBox: { borderWidth: 1, gap: 4 },
  fxNoticeBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderWidth: 1 },
  currencyRow: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    gap: 10,
  },
  currencyTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
});

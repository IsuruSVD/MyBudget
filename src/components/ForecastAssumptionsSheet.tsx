import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ConfidenceLabel, ForecastResult } from '@/services';
import { useTheme } from '@/theme';
import { formatMinorAmount } from '@/utils';
import { BottomSheetModal } from './BottomSheetModal';
import { PrimaryButton } from './Buttons';

export interface ForecastAssumptionsSheetProps {
  visible: boolean;
  forecast: ForecastResult | null;
  masked?: boolean;
  onOpenSimulator?: () => void;
  onClose: () => void;
}

export function getConfidenceBadgeStyle(
  label: ConfidenceLabel,
  colors: ReturnType<typeof useTheme>['tokens']['colors'],
) {
  if (label === 'High') {
    return { bg: colors.incomeBg, color: colors.income };
  }
  if (label === 'Medium') {
    return { bg: colors.warningBg, color: colors.warning };
  }
  return { bg: colors.expenseBg, color: colors.expense };
}

export function ForecastAssumptionsSheet({
  visible,
  forecast,
  masked = false,
  onOpenSimulator,
  onClose,
}: ForecastAssumptionsSheetProps) {
  const { tokens } = useTheme();
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});

  if (!forecast) return null;

  const badge = getConfidenceBadgeStyle(forecast.confidence.label, tokens.colors);
  const overallPct = Math.min(100, Math.max(0, Math.round(forecast.confidence.totalScoreBps / 100)));

  const confidenceRows = [
    { key: 'history', label: 'History Depth', bps: forecast.confidence.historyDepthBps },
    { key: 'stability', label: 'Spending Stability', bps: forecast.confidence.stabilityBps },
    { key: 'recurring', label: 'Recurring Coverage', bps: forecast.confidence.recurringCoverageBps },
    { key: 'horizon', label: 'Horizon Modifier', bps: forecast.confidence.horizonModifierBps },
  ] as const;

  const toggleStep = (stepId: string) => {
    setExpandedSteps((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  return (
    <BottomSheetModal
      visible={visible}
      title="Forecast Methodology & Assumptions"
      onClose={onClose}
      maxHeight="92%"
      footer={
        onOpenSimulator ? (
          <PrimaryButton
            label="Open Future Simulator →"
            onPress={() => {
              onClose();
              onOpenSimulator();
            }}
            style={{ width: '100%' }}
          />
        ) : undefined
      }
    >
      <View style={{ gap: tokens.spacing.md }}>
        {/* Confidence Factors Section */}
        <View
          style={[
            styles.sectionBox,
            {
              backgroundColor: tokens.colors.bgSurfaceMuted,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.md,
              gap: tokens.spacing.sm,
            },
          ]}
        >
          <View style={styles.confidenceHeader}>
            <View style={{ flex: 1 }}>
              <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                CONFIDENCE SCORE
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                Full completed months analyzed: {forecast.confidence.fullHistoryMonthsUsed}
              </Text>
            </View>
            <View
              style={[
                styles.badgePill,
                { backgroundColor: badge.bg, borderRadius: tokens.radius.full },
              ]}
            >
              <Text style={[tokens.typography.caption, { color: badge.color, fontWeight: '700' }]}>
                {forecast.confidence.label} • {overallPct}%
              </Text>
            </View>
          </View>

          {forecast.confidence.guardApplied ? (
            <Text style={[tokens.typography.caption, { color: tokens.colors.warning }]}>
              Guard applied: {forecast.confidence.guardApplied}
            </Text>
          ) : null}

          <View style={{ gap: tokens.spacing.sm, marginTop: 2 }}>
            {confidenceRows.map((row) => {
              const pct = Math.min(100, Math.max(0, Math.round(row.bps / 100)));
              return (
                <View key={row.key} style={{ gap: 4 }}>
                  <View style={styles.factorLabelRow}>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary }]}>
                      {row.label}
                    </Text>
                    <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.textSecondary }]}>
                      {pct}%
                    </Text>
                  </View>
                  <View style={[styles.factorTrack, { backgroundColor: tokens.colors.borderSubtle }]}>
                    <View
                      style={[
                        styles.factorFill,
                        {
                          width: `${pct}%`,
                          backgroundColor: tokens.colors.forecast,
                        },
                      ]}
                    />
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {/* Plain-Word Assumptions */}
        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            KEY ASSUMPTIONS ({forecast.assumptions.length})
          </Text>
          <View style={{ gap: tokens.spacing.sm }}>
            {forecast.assumptions.map((item, idx) => {
              const isWarn = item.severity === 'warning';
              const bg = isWarn ? tokens.colors.warningBg : tokens.colors.infoBg;
              const border = isWarn ? tokens.colors.warning : tokens.colors.info;
              return (
                <View
                  key={`${item.code}-${idx}`}
                  style={[
                    styles.assumptionCard,
                    {
                      backgroundColor: bg,
                      borderColor: border,
                      borderRadius: tokens.radius.md,
                      padding: tokens.spacing.sm,
                    },
                  ]}
                >
                  <Ionicons
                    name={isWarn ? 'warning' : 'information-circle'}
                    size={18}
                    color={border}
                    style={{ marginTop: 1 }}
                  />
                  <View style={{ flex: 1, gap: 4 }}>
                    <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary }]}>
                      {item.message}
                    </Text>
                    {item.impactMinor !== undefined ? (
                      <View
                        style={[
                          styles.impactChip,
                          {
                            backgroundColor: tokens.colors.bgSurface,
                            borderRadius: tokens.radius.sm,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            tokens.typography.monoAmountSm,
                            { fontSize: 11, color: tokens.colors.textPrimary },
                          ]}
                        >
                          Impact:{' '}
                          {formatMinorAmount(item.impactMinor, {
                            currencyCode: forecast.currencyCode,
                            signMode: 'arithmetic',
                            showDecimals: false,
                            masked,
                          })}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>
              );
            })}
          </View>
        </View>

        {/* Step-by-Step Calculation Log */}
        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
            STEP-BY-STEP CALCULATION LOG ({forecast.methodologySteps.length})
          </Text>
          <View
            style={[
              styles.logBox,
              {
                borderColor: tokens.colors.borderSubtle,
                borderRadius: tokens.radius.md,
                overflow: 'hidden',
              },
            ]}
          >
            {forecast.methodologySteps.map((step, idx) => {
              const isOpen = Boolean(expandedSteps[step.stepId]);
              return (
                <Pressable
                  key={step.stepId}
                  onPress={() => toggleStep(step.stepId)}
                  style={[
                    styles.stepRow,
                    {
                      backgroundColor: tokens.colors.bgSurface,
                      borderBottomWidth: idx < forecast.methodologySteps.length - 1 ? 1 : 0,
                      borderBottomColor: tokens.colors.borderSubtle,
                      padding: tokens.spacing.md,
                    },
                  ]}
                >
                  <View style={styles.stepHeader}>
                    <View
                      style={[
                        styles.stepNumCircle,
                        { backgroundColor: tokens.colors.forecastBg },
                      ]}
                    >
                      <Text style={[tokens.typography.caption, { color: tokens.colors.forecast, fontWeight: '700' }]}>
                        {idx + 1}
                      </Text>
                    </View>
                    <Text
                      style={[
                        tokens.typography.bodyMedium,
                        { color: tokens.colors.textPrimary, flex: 1 },
                      ]}
                    >
                      {step.title}
                    </Text>
                    <Ionicons
                      name={isOpen ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={tokens.colors.textMuted}
                    />
                  </View>

                  {isOpen ? (
                    <View style={{ gap: 6, marginTop: 6, paddingLeft: 34 }}>
                      <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                        {step.formulaSummary}
                      </Text>
                      {step.outputMinor !== undefined ? (
                        <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.forecast }]}>
                          Output:{' '}
                          {formatMinorAmount(step.outputMinor, {
                            currencyCode: forecast.currencyCode,
                            signMode: 'arithmetic',
                            showDecimals: false,
                            masked,
                          })}
                        </Text>
                      ) : step.outputBps !== undefined ? (
                        <Text style={[tokens.typography.monoAmountSm, { color: tokens.colors.forecast }]}>
                          Factor / Score: {Math.round(step.outputBps / 100)}%
                        </Text>
                      ) : null}
                    </View>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  sectionBox: {},
  confidenceHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  badgePill: { paddingHorizontal: 10, paddingVertical: 4 },
  factorLabelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  factorTrack: { height: 8, borderRadius: 9999, overflow: 'hidden' },
  factorFill: { height: 8, borderRadius: 9999 },
  assumptionCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderWidth: 1 },
  impactChip: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 2 },
  logBox: { borderWidth: 1 },
  stepRow: { minHeight: 48 },
  stepHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepNumCircle: {
    width: 24,
    height: 24,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

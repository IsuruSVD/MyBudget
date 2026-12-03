import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import { BottomSheetModal } from './BottomSheetModal';

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

export interface MonthJumpSheetProps {
  visible: boolean;
  year: number;
  month: number; // 1..12
  maxYear?: number;
  maxMonth?: number; // 1..12
  onSelectMonth: (year: number, month: number) => void;
  onClose: () => void;
}

export function MonthJumpSheet({
  visible,
  year,
  month,
  maxYear: maxYearProp,
  maxMonth: maxMonthProp,
  onSelectMonth,
  onClose,
}: MonthJumpSheetProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const now = new Date();
  const rawMaxYear = maxYearProp ?? now.getFullYear();
  const rawMaxMonth = maxMonthProp ?? now.getMonth() + 1;
  // Normalize overflowed months (e.g. currentMonth + 1 in Dec) into valid year/month bounds.
  const monthOffset = Math.floor((rawMaxMonth - 1) / 12);
  const maxYear = rawMaxYear + monthOffset;
  const maxMonth = (((rawMaxMonth - 1) % 12) + 12) % 12 + 1;

  const [draftYear, setDraftYear] = useState(Math.min(year, maxYear));

  useEffect(() => {
    if (!visible) return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) setDraftYear(Math.min(year, maxYear));
    });
    return () => {
      active = false;
    };
  }, [visible, year, maxYear]);

  return (
    <BottomSheetModal
      visible={visible}
      title="Select Month"
      onClose={onClose}
      maxHeight="62%"
      scrollable={false}
    >
      <View style={{ gap: tokens.spacing.md }}>
        <View
          style={[
            styles.yearStepper,
            {
              backgroundColor: tokens.colors.bgSurfaceMuted,
              borderRadius: tokens.radius.full,
              borderColor: tokens.colors.borderSubtle,
            },
          ]}
        >
          <Pressable
            accessibilityLabel="Previous year"
            onPress={() => setDraftYear((y) => y - 1)}
            style={styles.stepBtn}
          >
            <Ionicons name="chevron-back" size={20} color={tokens.colors.textPrimary} />
          </Pressable>
          <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
            {draftYear}
          </Text>
          <Pressable
            accessibilityLabel="Next year"
            disabled={draftYear >= maxYear}
            onPress={() => setDraftYear((y) => y + 1)}
            style={[styles.stepBtn, { opacity: draftYear >= maxYear ? 0.35 : 1 }]}
          >
            <Ionicons name="chevron-forward" size={20} color={tokens.colors.textPrimary} />
          </Pressable>
        </View>

        <View style={styles.monthGrid}>
          {MONTH_NAMES.map((label, idx) => {
            const monthNum = idx + 1;
            const isFuture =
              draftYear > maxYear || (draftYear === maxYear && monthNum > maxMonth);
            const isSelected = draftYear === year && monthNum === month;

            return (
              <Pressable
                key={label}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected, disabled: isFuture }}
                disabled={isFuture}
                onPress={() => {
                  onSelectMonth(draftYear, monthNum);
                  onClose();
                }}
                style={[
                  styles.monthBtn,
                  {
                    backgroundColor: isSelected
                      ? tokens.colors.brandPrimarySoft
                      : tokens.colors.bgSurfaceMuted,
                    borderColor: isSelected
                      ? tokens.colors.brandPrimary
                      : tokens.colors.borderSubtle,
                    borderWidth: isSelected ? 2 : 1,
                    borderRadius: tokens.radius.md,
                    opacity: isFuture ? 0.35 : 1,
                  },
                ]}
              >
                <Text
                  style={[
                    tokens.typography.buttonLabel,
                    {
                      color: isSelected ? selectedTextColor : tokens.colors.textPrimary,
                      fontSize: 14,
                    },
                  ]}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  yearStepper: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    paddingHorizontal: 6,
  },
  stepBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
  },
  monthBtn: {
    width: '23%',
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
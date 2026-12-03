import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getSelectedChipTextColor, useTheme } from '@/theme';
import type { IsoDateString } from '@/types';
import {
  formatDisplayDate,
  isValidCivilIsoDate,
  todayIsoDate,
  yesterdayIsoDate,
} from '@/utils';
import { BottomSheetModal } from './BottomSheetModal';
import { PrimaryButton, SecondaryButton } from './Buttons';

export interface QuickDatePickerProps {
  value: IsoDateString;
  onChange: (date: IsoDateString) => void;
  label?: string;
}

export function QuickDatePicker({ value, onChange, label = 'DATE' }: QuickDatePickerProps) {
  const { tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(value);
  const [dateError, setDateError] = useState<string | null>(null);

  const today = todayIsoDate();
  const yesterday = yesterdayIsoDate();
  const isToday = value === today;
  const isYesterday = value === yesterday;
  const isCustom = !isToday && !isYesterday;

  const openCustomSheet = () => {
    setDraftDate(value);
    setDateError(null);
    setSheetOpen(true);
  };

  const applyCustomDate = () => {
    const trimmed = draftDate.trim();
    if (!isValidCivilIsoDate(trimmed)) {
      setDateError('Enter a valid calendar date formatted as YYYY-MM-DD.');
      return;
    }
    onChange(trimmed);
    setSheetOpen(false);
  };

  return (
    <View style={{ gap: tokens.spacing.xs }}>
      <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
        {label}
      </Text>

      <View style={styles.chipRow}>
        {[
          { key: 'today', text: 'Today', active: isToday, onPress: () => onChange(today) },
          { key: 'yesterday', text: 'Yesterday', active: isYesterday, onPress: () => onChange(yesterday) },
          {
            key: 'custom',
            text: isCustom ? formatDisplayDate(value) : 'Pick Date',
            active: isCustom,
            onPress: openCustomSheet,
          },
        ].map((chip) => (
          <Pressable
            key={chip.key}
            accessibilityRole="button"
            accessibilityState={{ selected: chip.active }}
            onPress={chip.onPress}
            hitSlop={4}
            style={[
              styles.chip,
              {
                backgroundColor: chip.active
                  ? tokens.colors.brandPrimarySoft
                  : tokens.colors.bgSurfaceMuted,
                borderColor: chip.active ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                borderRadius: tokens.radius.full,
              },
            ]}
          >
            {chip.key === 'custom' ? (
              <Ionicons
                name="calendar-outline"
                size={15}
                color={chip.active ? selectedTextColor : tokens.colors.textSecondary}
              />
            ) : null}
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.8}
              maxFontSizeMultiplier={1.35}
              style={[
                tokens.typography.caption,
                {
                  color: chip.active ? selectedTextColor : tokens.colors.textSecondary,
                  fontWeight: '600',
                  flexShrink: 1,
                  textAlign: 'center',
                },
              ]}
            >
              {chip.text}
            </Text>
          </Pressable>
        ))}
      </View>

      <BottomSheetModal
        visible={sheetOpen}
        title="Select Date"
        onClose={() => setSheetOpen(false)}
        maxHeight="55%"
        scrollable={false}
        footer={
          <View style={styles.footerRow}>
            <SecondaryButton label="Cancel" onPress={() => setSheetOpen(false)} style={{ flex: 1 }} />
            <PrimaryButton label="Apply Date" onPress={applyCustomDate} style={{ flex: 1 }} />
          </View>
        }
      >
        <View style={{ gap: tokens.spacing.xs }}>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
            Enter civil date (YYYY-MM-DD)
          </Text>
          <TextInput
            value={draftDate}
            onChangeText={(text) => {
              setDraftDate(text);
              if (dateError) setDateError(null);
            }}
            placeholder="2026-12-01"
            placeholderTextColor={tokens.colors.textMuted}
            keyboardType="numbers-and-punctuation"
            maxLength={10}
            style={[
              styles.input,
              tokens.typography.monoAmountMd,
              {
                color: tokens.colors.textPrimary,
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.sm,
                borderColor: dateError ? tokens.colors.expense : tokens.colors.borderSubtle,
                borderWidth: dateError ? 2 : 1,
              },
            ]}
          />
          {dateError ? (
            <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
              {dateError}
            </Text>
          ) : null}
        </View>
      </BottomSheetModal>
    </View>
  );
}

const styles = StyleSheet.create({
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
  },
  footerRow: {
    flexDirection: 'row',
    gap: 12,
  },
});
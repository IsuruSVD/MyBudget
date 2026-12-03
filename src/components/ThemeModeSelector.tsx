import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getSelectedChipTextColor, useTheme, type ThemePreference } from '@/theme';

const OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { value: 'system', label: 'System', icon: 'phone-portrait-outline' },
  { value: 'light', label: 'Light', icon: 'sunny-outline' },
  { value: 'dark', label: 'Dark', icon: 'moon-outline' },
];

export function ThemeModeSelector() {
  const { themePreference, setThemePreference, tokens } = useTheme();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  return (
    <View
      accessibilityRole="radiogroup"
      style={[
        styles.container,
        {
          backgroundColor: tokens.colors.bgSurfaceMuted,
          borderRadius: tokens.radius.md,
          padding: tokens.spacing.xs,
          borderColor: tokens.colors.borderSubtle,
        },
      ]}
    >
      {OPTIONS.map((opt) => {
        const isSelected = themePreference === opt.value;
        return (
          <Pressable
            key={opt.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: isSelected }}
            onPress={() => setThemePreference(opt.value)}
            style={({ pressed }) => [
              styles.option,
              {
                borderRadius: tokens.radius.sm,
                backgroundColor: isSelected
                  ? tokens.colors.brandPrimarySoft
                  : pressed
                    ? tokens.colors.bgSurface
                    : 'transparent',
                borderColor: isSelected ? tokens.colors.brandPrimary : 'transparent',
              },
            ]}
          >
            <Ionicons
              name={opt.icon}
              size={16}
              color={isSelected ? selectedTextColor : tokens.colors.textSecondary}
            />
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.78}
              maxFontSizeMultiplier={1.35}
              style={[
                tokens.typography.buttonLabel,
                {
                  color: isSelected ? selectedTextColor : tokens.colors.textSecondary,
                  fontSize: 13,
                  flexShrink: 1,
                  textAlign: 'center',
                },
              ]}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderWidth: 1,
    gap: 4,
  },
  option: {
    flex: 1,
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    paddingHorizontal: 8,
  },
});
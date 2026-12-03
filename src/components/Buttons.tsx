import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '@/theme';

export interface AppButtonProps {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}

interface AppButtonBaseProps extends AppButtonProps {
  backgroundColor: string;
  pressedBackgroundColor?: string;
  pressedOpacity?: number;
  borderColor?: string;
  borderWidth?: number;
  labelColor: string;
}

function AppButtonBase({
  label,
  onPress,
  disabled = false,
  loading = false,
  style,
  accessibilityLabel,
  backgroundColor,
  pressedBackgroundColor,
  pressedOpacity,
  borderColor,
  borderWidth = 0,
  labelColor,
}: AppButtonBaseProps) {
  const { tokens } = useTheme();
  const isBlocked = disabled || loading;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: isBlocked, busy: loading }}
      disabled={isBlocked}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        {
          backgroundColor:
            pressed && !isBlocked && pressedBackgroundColor
              ? pressedBackgroundColor
              : backgroundColor,
          borderWidth,
          borderColor,
          borderRadius: tokens.radius.md,
          opacity: isBlocked ? 0.45 : pressed && pressedOpacity !== undefined ? pressedOpacity : 1,
          transform: [{ scale: pressed && !isBlocked ? 0.98 : 1 }],
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={labelColor} />
      ) : (
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
          maxFontSizeMultiplier={1.35}
          style={[tokens.typography.buttonLabel, styles.label, { color: labelColor }]}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

export function PrimaryButton(props: AppButtonProps) {
  const { tokens } = useTheme();

  return (
    <AppButtonBase
      {...props}
      backgroundColor={tokens.colors.brandPrimary}
      pressedBackgroundColor={tokens.colors.brandPrimaryPressed}
      labelColor={tokens.colors.textOnBrand}
    />
  );
}

export function SecondaryButton(props: AppButtonProps) {
  const { tokens } = useTheme();

  return (
    <AppButtonBase
      {...props}
      backgroundColor="transparent"
      pressedBackgroundColor={tokens.colors.bgSurfaceMuted}
      borderWidth={1}
      borderColor={tokens.colors.borderStrong}
      labelColor={tokens.colors.textPrimary}
    />
  );
}

export function DestructiveButton(props: AppButtonProps) {
  const { tokens } = useTheme();

  return (
    <AppButtonBase
      {...props}
      backgroundColor={tokens.colors.expenseBg}
      pressedOpacity={0.85}
      borderWidth={1}
      borderColor={tokens.colors.expense}
      labelColor={tokens.colors.expense}
    />
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    flexShrink: 1,
    textAlign: 'center',
  },
});
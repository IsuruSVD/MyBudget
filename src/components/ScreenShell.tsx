import React from 'react';
import { ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';

export interface ScreenShellProps {
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

export function ScreenShell({ title, subtitle, rightSlot, children }: ScreenShellProps) {
  const { tokens } = useTheme();
  const { width } = useWindowDimensions();
  const horizontalGutter = width >= 391 ? tokens.spacing.xl : tokens.spacing.lg;

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.safeArea, { backgroundColor: tokens.colors.bgCanvas }]}
    >
      <View
        style={[
          styles.header,
          {
            paddingHorizontal: horizontalGutter,
            borderBottomColor: tokens.colors.borderSubtle,
          },
        ]}
      >
        <View style={styles.headerTextWrap}>
          <Text
            numberOfLines={1}
            style={[tokens.typography.heading1, { color: tokens.colors.textPrimary }]}
          >
            {title}
          </Text>
          {subtitle ? (
            <Text
              numberOfLines={1}
              style={[
                tokens.typography.caption,
                { color: tokens.colors.textSecondary, marginTop: tokens.spacing.xxs },
              ]}
            >
              {subtitle}
            </Text>
          ) : null}
        </View>
        {rightSlot ? <View style={styles.rightSlot}>{rightSlot}</View> : null}
      </View>

      <ScrollView
        contentContainerStyle={{
          paddingHorizontal: horizontalGutter,
          paddingTop: tokens.spacing.lg,
          paddingBottom: tokens.spacing.xxxl,
          gap: tokens.spacing.md,
        }}
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  header: {
    minHeight: 56,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    gap: 12,
  },
  headerTextWrap: {
    flex: 1,
    flexShrink: 1,
  },
  rightSlot: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { ScreenShell } from '@/components';
import { useTheme } from '@/theme';

export default function MoreScreen() {
  const { tokens } = useTheme();
  const router = useRouter();

  const items: ReadonlyArray<{
    title: string;
    subtitle: string;
    icon: keyof typeof Ionicons.glyphMap;
    route:
      | '/forecast'
      | '/simulator'
      | '/goals'
      | '/reports'
      | '/budgets'
      | '/recurring'
      | '/loans'
      | '/categories'
      | '/income/summary'
      | '/accounts/transfer'
      | '/settings';
  }> = [
    {
      title: 'Financial Forecast',
      subtitle: '1M–12M cashflow projections, confidence score & assumptions',
      icon: 'sparkles-outline',
      route: '/forecast',
    },
    {
      title: 'Future Simulator',
      subtitle: 'What-if salary, expense, loan & large purchase scenarios',
      icon: 'analytics-outline',
      route: '/simulator',
    },
    {
      title: 'Savings Goals',
      subtitle: 'Targets, deposits & withdrawals, linked accounts & completion ETAs',
      icon: 'flag-outline',
      route: '/goals',
    },
    {
      title: 'Reports & Analytics',
      subtitle: 'Cashflow trends, category split, savings growth & account balances',
      icon: 'bar-chart-outline',
      route: '/reports',
    },
    {
      title: 'Monthly Budgets',
      subtitle: 'Overall & category spending caps, alerts & 4-month trends',
      icon: 'pie-chart-outline',
      route: '/budgets',
    },
    {
      title: 'Recurring Bills & Income',
      subtitle: 'Schedules, upcoming due queue, Pay / Snooze / Skip',
      icon: 'repeat-outline',
      route: '/recurring',
    },
    {
      title: 'Loans & Debts',
      subtitle: 'Borrowed & lent balances, installment schedules & reminders',
      icon: 'card-outline',
      route: '/loans',
    },
    {
      title: 'Categories',
      subtitle: 'Manage income & expense categories, icons, and colors',
      icon: 'pricetags-outline',
      route: '/categories',
    },
    {
      title: 'Income Summary',
      subtitle: 'Monthly & yearly income totals (transfers excluded)',
      icon: 'trending-up-outline',
      route: '/income/summary',
    },
    {
      title: 'Internal Transfer',
      subtitle: 'Move money between bank, cash & savings accounts',
      icon: 'swap-horizontal-outline',
      route: '/accounts/transfer',
    },
    {
      title: 'Settings',
      subtitle: 'Multi-currency, sync readiness, AI insights, theme & audit',
      icon: 'settings-outline',
      route: '/settings',
    },
  ];

  const statusNotes = [
    'Offline-first SQLite ledger, local forecasting & reminders active.',
  ] as const;

  return (
    <ScreenShell title="More" subtitle="Forecast, Goals, Loans, Budgets, Recurring & Settings">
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
        {items.map((item, idx) => (
          <Pressable
            key={item.route}
            onPress={() => router.push(item.route)}
            style={({ pressed }) => [
              styles.row,
              {
                backgroundColor: pressed ? tokens.colors.bgSurfaceMuted : tokens.colors.bgSurface,
                borderBottomWidth: idx < items.length - 1 ? 1 : 0,
                borderBottomColor: tokens.colors.borderSubtle,
                paddingHorizontal: tokens.spacing.lg,
              },
            ]}
          >
            <Ionicons name={item.icon} size={22} color={tokens.colors.brandPrimary} />
            <View style={{ flex: 1 }}>
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                {item.title}
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                {item.subtitle}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={tokens.colors.textMuted} />
          </Pressable>
        ))}
      </View>

      <View
        style={[
          tokens.elevation.sm,
          {
            backgroundColor: tokens.colors.bgSurface,
            borderRadius: tokens.radius.lg,
            padding: tokens.spacing.lg,
            gap: tokens.spacing.xs,
          },
        ]}
      >
        <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
          All Core & Intelligence Modules Active
        </Text>
        {statusNotes.map((label) => (
          <Text
            key={label}
            style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}
          >
            • {label}
          </Text>
        ))}
      </View>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 64,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
  },
});
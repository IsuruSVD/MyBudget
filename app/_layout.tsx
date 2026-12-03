import React, { useCallback, useEffect, useRef } from 'react';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { bootstrapDatabase } from '@/db';
import {
  configureNotificationHandler,
  extractLoanDeepLinkFromResponse,
  extractRecurringDeepLinkFromResponse,
  initializeNotificationsHookAsync,
} from '@/services';
import { useAppStore } from '@/store';
import { ThemeProvider, useTheme, type ThemePreference } from '@/theme';

function RootNavigator() {
  const { resolvedTheme, tokens } = useTheme();
  const router = useRouter();
  const setDbStatus = useAppStore((state) => state.setDbStatus);
  const hydrateAppData = useAppStore((state) => state.hydrateAppData);
  const runStartupRecurringSweep = useAppStore((state) => state.runStartupRecurringSweep);
  const setNotificationPermission = useAppStore((state) => state.setNotificationPermission);

  useEffect(() => {
    let active = true;
    configureNotificationHandler();

    bootstrapDatabase()
      .then(async (status) => {
        if (!active) return;
        setDbStatus({
          isDbReady: true,
          appliedMigrationVersion: status.currentVersion,
          dbError: null,
        });
        await hydrateAppData();
        if (active) {
          await runStartupRecurringSweep();
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setDbStatus({
          isDbReady: false,
          appliedMigrationVersion: 0,
          dbError: err instanceof Error ? err.message : 'Database initialization failed.',
        });
      });

    initializeNotificationsHookAsync({ promptIfUndetermined: false })
      .then((permission) => {
        if (active) {
          setNotificationPermission(permission);
        }
      })
      .catch(() => {
        // Notification setup errors must never block offline financial workflows.
      });

    return () => {
      active = false;
    };
  }, [setDbStatus, hydrateAppData, runStartupRecurringSweep, setNotificationPermission]);

  const handledNotificationIdsRef = useRef<Set<string>>(new Set());

  const handleNotificationResponse = useCallback(
    (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const requestId = response.notification?.request?.identifier;
      if (requestId && handledNotificationIdsRef.current.has(requestId)) {
        return;
      }
      const target = extractRecurringDeepLinkFromResponse(response);
      if (target) {
        if (requestId) {
          handledNotificationIdsRef.current.add(requestId);
        }
        router.push({
          pathname: '/recurring',
          params: { occurrenceId: target.occurrenceId, action: 'review' },
        });
        return;
      }

      const loanTarget = extractLoanDeepLinkFromResponse(response);
      if (loanTarget) {
        if (requestId) {
          handledNotificationIdsRef.current.add(requestId);
        }
        router.push({
          pathname: '/loans/[id]',
          params: { id: loanTarget.loanId },
        });
      }
    },
    [router],
  );

  useEffect(() => {
    let active = true;

    Notifications.getLastNotificationResponseAsync()
      .then((lastResponse) => {
        if (active && lastResponse) {
          handleNotificationResponse(lastResponse);
        }
      })
      .catch(() => {
        // Ignore platform errors when reading cold-start notification response.
      });

    const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
      handleNotificationResponse(response);
    });

    return () => {
      active = false;
      subscription.remove();
    };
  }, [handleNotificationResponse]);

  return (
    <>
      <StatusBar style={resolvedTheme === 'dark' ? 'light' : 'dark'} />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: tokens.colors.bgSurface },
          headerTintColor: tokens.colors.textPrimary,
          headerShadowVisible: false,
          contentStyle: { backgroundColor: tokens.colors.bgCanvas },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen
          name="transaction/new"
          options={{ presentation: 'modal', title: 'New Transaction' }}
        />
        <Stack.Screen name="transaction/[id]" options={{ title: 'Transaction Details' }} />
        <Stack.Screen name="accounts/new" options={{ presentation: 'modal', title: 'New Account' }} />
        <Stack.Screen name="accounts/[id]" options={{ title: 'Account Details' }} />
        <Stack.Screen
          name="accounts/transfer"
          options={{ presentation: 'modal', title: 'Internal Transfer' }}
        />
        <Stack.Screen name="categories/index" options={{ title: 'Categories' }} />
        <Stack.Screen name="income/summary" options={{ title: 'Income Summary' }} />
        <Stack.Screen name="budgets/index" options={{ title: 'Monthly Budgets' }} />
        <Stack.Screen name="recurring/index" options={{ title: 'Recurring Bills & Income' }} />
        <Stack.Screen
          name="recurring/new"
          options={{ presentation: 'modal', title: 'Recurring Rule' }}
        />
        <Stack.Screen name="recurring/[id]" options={{ title: 'Recurring Details' }} />
        <Stack.Screen name="goals/index" options={{ title: 'Savings Goals' }} />
        <Stack.Screen name="goals/[id]" options={{ title: 'Goal Details' }} />
        <Stack.Screen name="reports/index" options={{ title: 'Reports & Analytics' }} />
        <Stack.Screen name="forecast/index" options={{ title: 'Financial Forecast' }} />
        <Stack.Screen name="simulator/index" options={{ title: 'Future Simulator' }} />
        <Stack.Screen name="loans/index" options={{ title: 'Loans & Debts' }} />
        <Stack.Screen name="loans/[id]" options={{ title: 'Loan Details' }} />
        <Stack.Screen name="settings/index" options={{ title: 'Settings' }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  const handlePersistThemePreference = useCallback(async (preference: ThemePreference) => {
    const state = useAppStore.getState();
    if (!state.isDbReady) return;
    await state.updateAppSettings({ themePreference: preference });
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider onPersistThemePreference={handlePersistThemePreference}>
          <RootNavigator />
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
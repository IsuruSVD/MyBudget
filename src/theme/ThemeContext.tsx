import React, { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { useColorScheme } from 'react-native';
import * as SystemUI from 'expo-system-ui';
import { useAppStore } from '@/store/useAppStore';
import {
  resolveThemeTokens,
  type ResolvedTheme,
  type ThemePreference,
  type ThemeTokens,
} from './tokens';

export interface ThemeContextValue {
  themePreference: ThemePreference;
  resolvedTheme: ResolvedTheme;
  isDark: boolean;
  tokens: ThemeTokens;
  setThemePreference: (preference: ThemePreference) => void;
  cycleThemePreference: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  children: React.ReactNode;
  /** Optional persistence hook wired once SQLite app_settings repository is ready. */
  onPersistThemePreference?: (preference: ThemePreference) => Promise<void> | void;
}

const THEME_CYCLE_ORDER: readonly ThemePreference[] = ['system', 'light', 'dark'];

export function ThemeProvider({ children, onPersistThemePreference }: ThemeProviderProps) {
  const systemColorScheme = useColorScheme();
  const themePreference = useAppStore((state) => state.themePreference);
  const storeSetThemePreference = useAppStore((state) => state.setThemePreference);

  const tokens = useMemo(
    () => resolveThemeTokens(themePreference, systemColorScheme),
    [themePreference, systemColorScheme],
  );

  useEffect(() => {
    SystemUI.setBackgroundColorAsync(tokens.colors.bgCanvas).catch(() => {
      // Safe no-op on platforms where system background tinting is unsupported.
    });
  }, [tokens.colors.bgCanvas]);

  const setThemePreference = useCallback(
    (preference: ThemePreference) => {
      storeSetThemePreference(preference);
      if (onPersistThemePreference) {
        Promise.resolve(onPersistThemePreference(preference)).catch(() => {
          // Persistence errors should not block responsive in-memory theme switching.
        });
      }
    },
    [storeSetThemePreference, onPersistThemePreference],
  );

  const cycleThemePreference = useCallback(() => {
    const idx = THEME_CYCLE_ORDER.indexOf(themePreference);
    const next = THEME_CYCLE_ORDER[(idx + 1) % THEME_CYCLE_ORDER.length] ?? 'system';
    setThemePreference(next);
  }, [themePreference, setThemePreference]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      themePreference,
      resolvedTheme: tokens.mode,
      isDark: tokens.mode === 'dark',
      tokens,
      setThemePreference,
      cycleThemePreference,
    }),
    [themePreference, tokens, setThemePreference, cycleThemePreference],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider.');
  }
  return ctx;
}
import type { TextStyle, ViewStyle } from 'react-native';
import type { ResolvedTheme, ThemePreference } from '@/types';

export type { ResolvedTheme, ThemePreference };

export interface ThemeColors {
  bgCanvas: string;
  bgSurface: string;
  bgSurfaceElevated: string;
  bgSurfaceMuted: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textOnBrand: string;
  brandPrimary: string;
  brandPrimaryPressed: string;
  brandPrimarySoft: string;
  income: string;
  incomeBg: string;
  expense: string;
  expenseBg: string;
  warning: string;
  warningBg: string;
  info: string;
  infoBg: string;
  transfer: string;
  transferBg: string;
  forecast: string;
  forecastBg: string;
  borderSubtle: string;
  borderStrong: string;
  overlayScrim: string;
}

export interface ThemeSpacing {
  xxs: number;
  xs: number;
  sm: number;
  md: number;
  lg: number;
  xl: number;
  xxl: number;
  xxxl: number;
}

export interface ThemeRadius {
  xs: number;
  sm: number;
  md: number;
  lg: number;
  xl: number;
  full: number;
}

export interface ThemeTypography {
  displayHero: TextStyle;
  heading1: TextStyle;
  heading2: TextStyle;
  heading3: TextStyle;
  body: TextStyle;
  bodyMedium: TextStyle;
  caption: TextStyle;
  overline: TextStyle;
  monoAmountLg: TextStyle;
  monoAmountMd: TextStyle;
  monoAmountSm: TextStyle;
  buttonLabel: TextStyle;
}

export interface ThemeElevation {
  none: ViewStyle;
  sm: ViewStyle;
  md: ViewStyle;
  floating: ViewStyle;
}

export interface ThemeTokens {
  mode: ResolvedTheme;
  colors: ThemeColors;
  spacing: ThemeSpacing;
  radius: ThemeRadius;
  typography: ThemeTypography;
  elevation: ThemeElevation;
  categoryPalette: readonly string[];
}

export const LIGHT_COLORS: ThemeColors = {
  bgCanvas: '#F6F8FA',
  bgSurface: '#FFFFFF',
  bgSurfaceElevated: '#FFFFFF',
  bgSurfaceMuted: '#EEF2F6',
  textPrimary: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#556377',
  textOnBrand: '#FFFFFF',
  brandPrimary: '#0F766E',
  brandPrimaryPressed: '#115E59',
  brandPrimarySoft: '#CCFBF1',
  income: '#146C43',
  incomeBg: '#DCFCE7',
  expense: '#B91C1C',
  expenseBg: '#FEE2E2',
  warning: '#B45309',
  warningBg: '#FEF3C7',
  info: '#0369A1',
  infoBg: '#E0F2FE',
  transfer: '#475569',
  transferBg: '#E2E8F0',
  forecast: '#6D28D9',
  forecastBg: '#EDE9FE',
  borderSubtle: '#E2E8F0',
  borderStrong: '#CBD5E1',
  overlayScrim: 'rgba(15, 23, 42, 0.45)',
};

export const DARK_COLORS: ThemeColors = {
  bgCanvas: '#0B1120',
  bgSurface: '#111827',
  bgSurfaceElevated: '#1A2332',
  bgSurfaceMuted: '#1E293B',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  textOnBrand: '#042F2E',
  brandPrimary: '#14B8A6',
  brandPrimaryPressed: '#2DD4BF',
  brandPrimarySoft: '#134E4A',
  income: '#4ADE80',
  incomeBg: '#052E16',
  expense: '#F87171',
  expenseBg: '#450A0A',
  warning: '#FBBF24',
  warningBg: '#451A03',
  info: '#38BDF8',
  infoBg: '#082F49',
  transfer: '#94A3B8',
  transferBg: '#1E293B',
  forecast: '#A78BFA',
  forecastBg: '#2E1065',
  borderSubtle: '#1E293B',
  borderStrong: '#334155',
  overlayScrim: 'rgba(2, 6, 23, 0.70)',
};

export const SPACING: ThemeSpacing = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
};

export const RADIUS: ThemeRadius = {
  xs: 6,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  full: 9999,
};

export const TYPOGRAPHY: ThemeTypography = {
  displayHero: {
    fontSize: 32,
    lineHeight: 38,
    fontWeight: '700',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  heading1: {
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -0.3,
  },
  heading2: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '600',
    letterSpacing: -0.2,
  },
  heading3: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: 0,
  },
  body: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '400',
    letterSpacing: 0,
  },
  bodyMedium: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
    letterSpacing: 0,
  },
  caption: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '400',
    letterSpacing: 0.1,
  },
  overline: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  monoAmountLg: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '700',
    letterSpacing: -0.3,
    fontVariant: ['tabular-nums'],
  },
  monoAmountMd: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '600',
    letterSpacing: -0.1,
    fontVariant: ['tabular-nums'],
  },
  monoAmountSm: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    letterSpacing: 0,
    fontVariant: ['tabular-nums'],
  },
  buttonLabel: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '600',
    letterSpacing: 0.1,
  },
};

export const CATEGORY_PALETTE: readonly string[] = [
  '#0F766E',
  '#2563EB',
  '#D97706',
  '#DC2626',
  '#7C3AED',
  '#059669',
  '#DB2777',
  '#0891B2',
  '#EA580C',
  '#4F46E5',
  '#65A30D',
  '#64748B',
] as const;

function createElevation(mode: ResolvedTheme, colors: ThemeColors): ThemeElevation {
  if (mode === 'dark') {
    return {
      none: {
        elevation: 0,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
      },
      sm: {
        elevation: 0,
        borderWidth: 1,
        borderColor: colors.borderSubtle,
      },
      md: {
        elevation: 0,
        borderWidth: 1,
        borderColor: colors.borderStrong,
      },
      floating: {
        elevation: 4,
        borderWidth: 1,
        borderColor: colors.borderStrong,
      },
    };
  }

  return {
    none: {
      elevation: 0,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    sm: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 6,
      elevation: 2,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    md: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 12,
      elevation: 4,
      borderWidth: 1,
      borderColor: colors.borderSubtle,
    },
    floating: {
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.14,
      shadowRadius: 16,
      elevation: 8,
    },
  };
}

export const LIGHT_THEME: ThemeTokens = {
  mode: 'light',
  colors: LIGHT_COLORS,
  spacing: SPACING,
  radius: RADIUS,
  typography: TYPOGRAPHY,
  elevation: createElevation('light', LIGHT_COLORS),
  categoryPalette: CATEGORY_PALETTE,
};

export const DARK_THEME: ThemeTokens = {
  mode: 'dark',
  colors: DARK_COLORS,
  spacing: SPACING,
  radius: RADIUS,
  typography: TYPOGRAPHY,
  elevation: createElevation('dark', DARK_COLORS),
  categoryPalette: CATEGORY_PALETTE,
};

export function resolveThemeTokens(
  preference: ThemePreference,
  systemScheme: 'light' | 'dark' | null | undefined,
): ThemeTokens {
  const resolvedMode: ResolvedTheme =
    preference === 'system' ? (systemScheme === 'dark' ? 'dark' : 'light') : preference;
  return resolvedMode === 'dark' ? DARK_THEME : LIGHT_THEME;
}

const BRIGHT_SWATCH_HEXES = new Set<string>([
  '#D97706',
  '#65A30D',
  '#059669',
  '#0891B2',
  '#EA580C',
]);

/**
 * Maps stored category hexes for WCAG 2.1 AA graphical contrast (>= 3.0:1) in Dark Mode
 * without mutating stored database color tokens (Section 9.6 / 9.7).
 */
export function getCategoryDisplayColor(hex: string, mode: ResolvedTheme): string {
  const normalized = hex.trim().toUpperCase();
  if (mode === 'dark' && normalized === '#4F46E5') {
    return '#6366F1';
  }
  return hex;
}

/**
 * Returns a high-contrast checkmark color (>= 4.7:1) over a category palette swatch.
 */
export function getSwatchCheckColor(hex: string): string {
  return BRIGHT_SWATCH_HEXES.has(hex.trim().toUpperCase()) ? '#0F172A' : '#FFFFFF';
}

/**
 * Returns accessible text/icon color inside a selected brandPrimarySoft chip/pill.
 */
export function getSelectedChipTextColor(tokens: ThemeTokens): string {
  return tokens.mode === 'dark' ? tokens.colors.textPrimary : tokens.colors.brandPrimary;
}
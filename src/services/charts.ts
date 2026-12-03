/**
 * Charting adapter verifying Victory Native (Skia-backed) compatibility with Expo SDK 58.
 * Used by Dashboard Cashflow (MB-014) and Phase 4 Analytics/Forecasting.
 */
export { CartesianChart, Bar, BarGroup, Line, Area, useChartPressState } from 'victory-native';

export interface ChartSeriesDatum extends Record<string, unknown> {
  index: number;
  label: string;
  monthKey: string;
  incomeMinor: number;
  expenseMinor: number;
}

export const CHART_LIBRARY_INFO = {
  library: 'victory-native',
  renderer: '@shopify/react-native-skia',
  verifiedForSdk: 58,
} as const;
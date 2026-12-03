import type { AppSettings } from '@/types';
import { createLocalInsightProvider } from './localInsightProvider';
import { createCloudLlmInsightProvider } from './cloudLlmAdapter';
import type { CloudInsightTransport, IFinancialIntelligenceProvider } from './types';

export * from './types';
export * from './localInsightProvider';
export * from './cloudLlmAdapter';

export interface IntelligenceModeStatus {
  activeMode: 'offline_deterministic' | 'cloud_opt_in_ready';
  aiInsightsOptIn: boolean;
  hasCloudTransport: boolean;
  label: string;
}

/**
 * Resolves the effective AI mode from persisted AppSettings without requiring cloud network access.
 */
export function resolveIntelligenceMode(
  settings: Pick<AppSettings, 'aiInsightsOptIn'>,
  hasCloudTransport = false,
): IntelligenceModeStatus {
  if (settings.aiInsightsOptIn && hasCloudTransport) {
    return {
      activeMode: 'cloud_opt_in_ready',
      aiInsightsOptIn: true,
      hasCloudTransport: true,
      label: 'Opt-In Cloud Commentary (Offline Fallback Active)',
    };
  }
  return {
    activeMode: 'offline_deterministic',
    aiInsightsOptIn: settings.aiInsightsOptIn,
    hasCloudTransport,
    label: 'Deterministic Rule-Based Engine (Active Offline)',
  };
}

/**
 * Factory returning the active intelligence provider gated by persisted aiInsightsOptIn.
 */
export function createConfiguredInsightProvider(options: {
  settings: Pick<AppSettings, 'aiInsightsOptIn'>;
  transport?: CloudInsightTransport;
  timeoutMs?: number;
}): IFinancialIntelligenceProvider {
  if (!options.settings.aiInsightsOptIn || !options.transport) {
    return createLocalInsightProvider();
  }
  return createCloudLlmInsightProvider({
    transport: options.transport,
    timeoutMs: options.timeoutMs,
  });
}
import { AppDatabaseError, type Bps, type CurrencyCode, type CurrencyConfig, type MinorAmount } from '@/types';

/**
 * Supported currency definitions. LKR is primary in Phase 1-4;
 * additional currencies are schema- and formatter-ready for Phase 5.
 */
export const CURRENCY_CONFIGS: Record<CurrencyCode, CurrencyConfig> = {
  LKR: {
    code: 'LKR',
    name: 'Sri Lankan Rupee',
    symbol: 'Rs',
    minorUnitDigits: 2,
    locale: 'en-LK',
    isPrimarySupported: true,
  },
  AUD: {
    code: 'AUD',
    name: 'Australian Dollar',
    symbol: 'A$',
    minorUnitDigits: 2,
    locale: 'en-AU',
    isPrimarySupported: false,
  },
  USD: {
    code: 'USD',
    name: 'US Dollar',
    symbol: '$',
    minorUnitDigits: 2,
    locale: 'en-US',
    isPrimarySupported: false,
  },
  EUR: {
    code: 'EUR',
    name: 'Euro',
    symbol: '€',
    minorUnitDigits: 2,
    locale: 'en-IE',
    isPrimarySupported: false,
  },
  GBP: {
    code: 'GBP',
    name: 'British Pound',
    symbol: '£',
    minorUnitDigits: 2,
    locale: 'en-GB',
    isPrimarySupported: false,
  },
  JPY: {
    code: 'JPY',
    name: 'Japanese Yen',
    symbol: '¥',
    minorUnitDigits: 0,
    locale: 'ja-JP',
    isPrimarySupported: false,
  },
};

export interface FormatMinorAmountOptions {
  currencyCode?: CurrencyCode;
  /** Prefix style: 'none' | 'arithmetic' (+/-) | 'transfer' (⇄) */
  signMode?: 'none' | 'arithmetic' | 'transfer';
  /** Display 'LKR 1,250.00' vs 'Rs 1,250.00' */
  labelStyle?: 'code' | 'symbol' | 'none';
  /** When false, hides fractional digits on summary tiles (display only). */
  showDecimals?: boolean;
  /** Compact formatting for chart axis ticks (e.g. 50k, 1.2M). */
  compact?: boolean;
  /** Masks digits for privacy toggle on Dashboard. */
  masked?: boolean;
}

const TEN = 10n;

function pow10BigInt(digits: number): bigint {
  let result = 1n;
  for (let i = 0; i < digits; i += 1) {
    result *= TEN;
  }
  return result;
}

function groupThousands(intDigits: string): string {
  return intDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Validates that a numeric value is a safe integer minor unit (never a float).
 */
export function assertSafeMinorInteger(value: number, label = 'amountMinor'): MinorAmount {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new RangeError(`${label} must be a safe integer in minor currency units; received ${String(value)}.`);
  }
  return value;
}

export function getCurrencyConfig(currencyCode: CurrencyCode = 'LKR'): CurrencyConfig {
  return CURRENCY_CONFIGS[currencyCode];
}

/**
 * Parses a decimal string (e.g. "4,350.50") into integer minor units using pure string/integer math.
 * Rejects invalid formats or excess decimal precision without floating-point arithmetic.
 */
export function parseDecimalInputToMinor(
  rawInput: string,
  currencyCode: CurrencyCode = 'LKR',
): MinorAmount {
  const trimmed = rawInput.trim().replace(/,/g, '');
  if (!trimmed) {
    throw new Error('Amount cannot be empty.');
  }

  const config = getCurrencyConfig(currencyCode);
  const digits = config.minorUnitDigits;

  const match = /^([+-])?(\d+)(?:\.(\d*))?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid currency input: "${rawInput}".`);
  }

  const sign = match[1] === '-' ? -1 : 1;
  const majorStr = match[2] ?? '0';
  const fracRaw = match[3] ?? '';

  if (digits === 0 && fracRaw.length > 0) {
    throw new Error(`${currencyCode} does not support decimal places.`);
  }
  if (fracRaw.length > digits) {
    throw new Error(`${currencyCode} accepts at most ${digits} decimal places.`);
  }

  const fracPadded = fracRaw.padEnd(digits, '0');
  const scale = pow10BigInt(digits);
  const majorBig = BigInt(majorStr);
  const minorBig = fracPadded.length > 0 ? BigInt(fracPadded) : 0n;
  const combined = (majorBig * scale + minorBig) * BigInt(sign);

  if (
    combined > BigInt(Number.MAX_SAFE_INTEGER) ||
    combined < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new RangeError('Parsed minor amount exceeds safe integer bounds.');
  }

  return Number(combined);
}

/**
 * Formats integer minor units into a display string with zero floating-point math.
 */
export function formatMinorAmount(
  amountMinor: MinorAmount,
  options: FormatMinorAmountOptions = {},
): string {
  const safeMinor = assertSafeMinorInteger(amountMinor);
  const {
    currencyCode = 'LKR',
    signMode = 'none',
    labelStyle = 'code',
    showDecimals = true,
    compact = false,
    masked = false,
  } = options;

  const config = getCurrencyConfig(currencyCode);
  const prefixLabel =
    labelStyle === 'code' ? `${config.code} ` : labelStyle === 'symbol' ? `${config.symbol} ` : '';

  if (masked) {
    return `${prefixLabel}••••••`;
  }

  const scale = pow10BigInt(config.minorUnitDigits);
  const minorBig = BigInt(safeMinor);
  const isNegative = minorBig < 0n;
  const absBig = isNegative ? -minorBig : minorBig;

  let signPrefix = '';
  if (signMode === 'transfer') {
    signPrefix = '⇄ ';
  } else if (isNegative) {
    signPrefix = '-';
  } else if (signMode === 'arithmetic' && minorBig > 0n) {
    signPrefix = '+';
  }

  if (compact) {
    const majorWhole = absBig / scale;
    if (majorWhole >= 1_000_000n) {
      const tenths = (majorWhole * 10n + 500_000n) / 1_000_000n;
      const wholeM = tenths / 10n;
      const remM = tenths % 10n;
      const formatted = remM === 0n ? `${wholeM}M` : `${wholeM}.${remM}M`;
      return `${signPrefix}${prefixLabel}${formatted}`;
    }
    if (majorWhole >= 1_000n) {
      const tenths = (majorWhole * 10n + 50_000n) / 1_000n;
      const wholeK = tenths / 10n;
      const remK = tenths % 10n;
      const formatted = remK === 0n ? `${wholeK}k` : `${wholeK}.${remK}k`;
      return `${signPrefix}${prefixLabel}${formatted}`;
    }
    return `${signPrefix}${prefixLabel}${groupThousands(majorWhole.toString())}`;
  }

  let majorPart = absBig / scale;
  const minorRemainder = absBig % scale;

  if (!showDecimals && config.minorUnitDigits > 0) {
    const halfScale = scale / 2n;
    if (minorRemainder >= halfScale) {
      majorPart += 1n;
    }
    return `${signPrefix}${prefixLabel}${groupThousands(majorPart.toString())}`;
  }

  const majorFormatted = groupThousands(majorPart.toString());
  if (config.minorUnitDigits === 0) {
    return `${signPrefix}${prefixLabel}${majorFormatted}`;
  }

  const minorFormatted = minorRemainder.toString().padStart(config.minorUnitDigits, '0');
  return `${signPrefix}${prefixLabel}${majorFormatted}.${minorFormatted}`;
}

export function addMinor(a: MinorAmount, b: MinorAmount): MinorAmount {
  const safeA = assertSafeMinorInteger(a, 'a');
  const safeB = assertSafeMinorInteger(b, 'b');
  return assertSafeMinorInteger(safeA + safeB, 'sum');
}

export function subtractMinor(a: MinorAmount, b: MinorAmount): MinorAmount {
  const safeA = assertSafeMinorInteger(a, 'a');
  const safeB = assertSafeMinorInteger(b, 'b');
  return assertSafeMinorInteger(safeA - safeB, 'difference');
}

export function sumMinor(amounts: readonly MinorAmount[]): MinorAmount {
  let total = 0n;
  for (let i = 0; i < amounts.length; i += 1) {
    const item = amounts[i];
    if (item === undefined) continue;
    total += BigInt(assertSafeMinorInteger(item, `amounts[${i}]`));
  }
  if (total > BigInt(Number.MAX_SAFE_INTEGER) || total < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Total minor amount exceeds safe integer bounds.');
  }
  return Number(total);
}

export function negateMinor(amount: MinorAmount): MinorAmount {
  const safe = assertSafeMinorInteger(amount);
  return safe === 0 ? 0 : assertSafeMinorInteger(-safe);
}

/**
 * Integer basis-point multiplication (e.g. 8000 bps = 80.00%) using BigInt half-up rounding.
 */
export function applyBps(amountMinor: MinorAmount, bps: Bps): MinorAmount {
  const safeAmount = assertSafeMinorInteger(amountMinor, 'amountMinor');
  const safeBps = assertSafeMinorInteger(bps, 'bps');

  const numerator = BigInt(safeAmount) * BigInt(safeBps);
  const absNum = numerator < 0n ? -numerator : numerator;
  const roundedAbs = (absNum + 5000n) / 10000n;
  const signed = numerator < 0n ? -roundedAbs : roundedAbs;

  if (signed > BigInt(Number.MAX_SAFE_INTEGER) || signed < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Basis-point result exceeds safe integer bounds.');
  }
  return Number(signed);
}

/**
 * Allocates a total minor integer across integer weights without losing or creating minor units.
 */
export function allocateMinorByRatios(
  totalMinor: MinorAmount,
  weights: readonly number[],
): MinorAmount[] {
  const safeTotal = assertSafeMinorInteger(totalMinor, 'totalMinor');
  if (weights.length === 0) {
    throw new Error('At least one allocation weight is required.');
  }

  const safeWeights = weights.map((w, idx) => {
    const safeW = assertSafeMinorInteger(w, `weights[${idx}]`);
    if (safeW < 0) {
      throw new RangeError('Allocation weights must be non-negative integers.');
    }
    return BigInt(safeW);
  });

  const weightSum = safeWeights.reduce((acc, w) => acc + w, 0n);
  if (weightSum <= 0n) {
    throw new Error('Total allocation weight must be greater than zero.');
  }

  const isNegative = safeTotal < 0;
  const absTotal = BigInt(Math.abs(safeTotal));
  const shares: bigint[] = [];
  const remainders: Array<{ index: number; rem: bigint }> = [];
  let distributed = 0n;

  for (let i = 0; i < safeWeights.length; i += 1) {
    const w = safeWeights[i] ?? 0n;
    const product = absTotal * w;
    const floorShare = product / weightSum;
    const rem = product % weightSum;
    shares.push(floorShare);
    remainders.push({ index: i, rem });
    distributed += floorShare;
  }

  let leftover = absTotal - distributed;
  remainders.sort((a, b) => (a.rem > b.rem ? -1 : a.rem < b.rem ? 1 : a.index - b.index));

  for (let i = 0; i < remainders.length && leftover > 0n; i += 1) {
    const target = remainders[i];
    if (!target) continue;
    const current = shares[target.index] ?? 0n;
    shares[target.index] = current + 1n;
    leftover -= 1n;
  }

  return shares.map((s) => Number(isNegative ? -s : s));
}

/**
 * Sanitizes keypad text input for a currency (strips non-numeric chars, blocks extra dots, caps fractional length).
 */
export function sanitizeDecimalInput(
  rawText: string,
  currencyCode: CurrencyCode = 'LKR',
): string {
  const digits = getCurrencyConfig(currencyCode).minorUnitDigits;
  const cleaned = rawText.replace(/[^0-9.]/g, '');
  if (!cleaned) return '';

  const firstDot = cleaned.indexOf('.');
  if (firstDot === -1) {
    return cleaned.slice(0, 10);
  }
  if (digits === 0) {
    return cleaned.slice(0, firstDot).slice(0, 10);
  }

  const intPart = cleaned.slice(0, firstDot).slice(0, 10);
  const fracPart = cleaned
    .slice(firstDot + 1)
    .replace(/\./g, '')
    .slice(0, digits);
  return `${intPart.length > 0 ? intPart : '0'}.${fracPart}`;
}

/**
 * Converts integer minor units to an editable decimal string (no thousands commas) using pure integer math.
 */
export function minorToEditableString(
  amountMinor: MinorAmount,
  currencyCode: CurrencyCode = 'LKR',
): string {
  const safeMinor = assertSafeMinorInteger(amountMinor);
  const digits = getCurrencyConfig(currencyCode).minorUnitDigits;
  const scale = pow10BigInt(digits);
  const absBig = BigInt(safeMinor) < 0n ? -BigInt(safeMinor) : BigInt(safeMinor);
  const majorPart = absBig / scale;
  const minorRem = absBig % scale;
  const sign = safeMinor < 0 ? '-' : '';
  if (digits === 0) {
    return `${sign}${majorPart.toString()}`;
  }
  return `${sign}${majorPart.toString()}.${minorRem.toString().padStart(digits, '0')}`;
}

export const PHASE5_SELECTABLE_CURRENCIES: readonly CurrencyCode[] = ['LKR', 'AUD', 'USD'] as const;

export function getSupportedCurrencies(options?: { includeFuture?: boolean }): CurrencyConfig[] {
  const all = Object.values(CURRENCY_CONFIGS);
  if (options?.includeFuture) {
    return all;
  }
  return all.filter((c) => PHASE5_SELECTABLE_CURRENCIES.includes(c.code));
}

/**
 * Multi-currency safety guard: prevents silent arithmetic across mixed currencies (e.g. LKR + AUD)
 * without an explicit FX conversion step.
 */
export function assertSingleCurrencyGroup<T extends { currencyCode: CurrencyCode }>(
  items: readonly T[],
  expectedCurrency?: CurrencyCode,
  label = 'records',
): CurrencyCode | null {
  if (items.length === 0) {
    return expectedCurrency ?? null;
  }
  const baseCurrency = expectedCurrency ?? items[0]?.currencyCode ?? 'LKR';
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (item && item.currencyCode !== baseCurrency) {
      throw new AppDatabaseError(
        'DB_CURRENCY_MISMATCH',
        `Cannot aggregate mixed currencies in ${label}: expected ${baseCurrency}, found ${item.currencyCode}.`,
      );
    }
  }
  return baseCurrency;
}

/**
 * Partitions and sums minor-unit amounts per CurrencyCode using BigInt (zero cross-currency mixing).
 */
export function partitionAmountsByCurrency<
  T extends { currencyCode: CurrencyCode; amountMinor: MinorAmount },
>(items: readonly T[]): Partial<Record<CurrencyCode, MinorAmount>> {
  const buckets = new Map<CurrencyCode, bigint>();
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!item) continue;
    const safeAmt = BigInt(assertSafeMinorInteger(item.amountMinor, `items[${i}].amountMinor`));
    buckets.set(item.currencyCode, (buckets.get(item.currencyCode) ?? 0n) + safeAmt);
  }
  const result: Partial<Record<CurrencyCode, MinorAmount>> = {};
  for (const [code, sumBig] of buckets.entries()) {
    result[code] = assertSafeMinorInteger(Number(sumBig), `currencySum[${code}]`);
  }
  return result;
}
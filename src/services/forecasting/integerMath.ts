import { AppDatabaseError, type Bps, type MinorAmount } from '@/types';

const MAX_SAFE_BIG = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIG = BigInt(Number.MIN_SAFE_INTEGER);

/**
 * Ensures a monetary value is a JS safe integer (never float or NaN).
 */
export function assertSafeMinor(value: number, fieldName = 'amountMinor'): MinorAmount {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `${fieldName} must be a safe integer minor unit, received: ${String(value)}.`,
    );
  }
  return value;
}

/**
 * Ensures a monetary value is a non-negative safe integer.
 */
export function assertNonNegativeMinor(value: number, fieldName = 'amountMinor'): MinorAmount {
  const safe = assertSafeMinor(value, fieldName);
  if (safe < 0) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `${fieldName} must be >= 0, received: ${safe}.`,
    );
  }
  return safe;
}

/**
 * Ensures a basis-points value is an integer (10000 = 100.00%).
 */
export function assertBps(value: number, fieldName = 'bps'): Bps {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `${fieldName} must be a safe integer in basis points, received: ${String(value)}.`,
    );
  }
  return value;
}

/**
 * Clamps an integer within [min, max].
 */
export function clampInt(value: number, min: number, max: number): number {
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/**
 * Converts a bigint back into a safe JS integer, throwing if out of 53-bit range.
 */
export function bigIntToSafeMinor(value: bigint, fieldName = 'resultMinor'): MinorAmount {
  if (value > MAX_SAFE_BIG || value < MIN_SAFE_BIG) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `${fieldName} exceeded Number.MAX_SAFE_INTEGER bounds.`,
    );
  }
  return Number(value);
}

/**
 * Deterministic symmetric Half-Up integer division (rounds half away from zero).
 * Precondition: denominator > 0n.
 */
export function divRoundHalfUp(numerator: bigint, denominator: bigint): MinorAmount {
  if (denominator <= 0n) {
    throw new AppDatabaseError(
      'DB_VALIDATION_ERROR',
      `divRoundHalfUp requires denominator > 0, received: ${denominator.toString()}.`,
    );
  }
  if (numerator === 0n) return 0;
  const sign = numerator < 0n ? -1n : 1n;
  const abs = numerator < 0n ? -numerator : numerator;
  const rounded = sign * ((abs * 2n + denominator) / (2n * denominator));
  return bigIntToSafeMinor(rounded, 'divRoundHalfUp');
}

/**
 * Applies basis points (10000 = 100.00%) to a minor amount using Half-Up rounding.
 */
export function applyBps(amountMinor: MinorAmount, bps: Bps): MinorAmount {
  const safeAmt = assertSafeMinor(amountMinor, 'amountMinor');
  const safeBps = assertBps(bps, 'bps');
  if (safeAmt === 0 || safeBps === 0) return 0;
  return divRoundHalfUp(BigInt(safeAmt) * BigInt(safeBps), 10_000n);
}

/**
 * Pure integer square root floor(sqrt(n)) via Newton-Raphson on bigint.
 * Zero Math.sqrt floating-point variance across JS engines.
 */
export function isqrtBigInt(n: bigint): bigint {
  if (n < 0n) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'isqrtBigInt requires n >= 0.');
  }
  if (n < 2n) return n;
  let x0 = n;
  let x1 = (x0 + n / x0) >> 1n;
  while (x1 < x0) {
    x0 = x1;
    x1 = (x0 + n / x0) >> 1n;
  }
  return x0;
}

/**
 * Fixed-point bigint exponentiation (base / scale)^exponent scaled by `scale`
 * with Half-Up rounding at each step. Used for exact integer loan EMI schedules.
 */
export function powFixedBigInt(base: bigint, exponent: number, scale: bigint): bigint {
  if (!Number.isInteger(exponent) || exponent < 0) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'powFixedBigInt exponent must be >= 0.');
  }
  if (scale <= 0n) {
    throw new AppDatabaseError('DB_VALIDATION_ERROR', 'powFixedBigInt scale must be > 0.');
  }
  let res = scale;
  let b = base;
  let e = exponent;
  const halfScale = scale / 2n;
  while (e > 0) {
    if ((e & 1) === 1) {
      res = (res * b + halfScale) / scale;
    }
    b = (b * b + halfScale) / scale;
    e >>= 1;
  }
  return res;
}

/**
 * Largest Remainder Method (Hamilton apportionment) in pure bigint math.
 * Guarantees sum(outputs) === targetTotal to the exact single minor unit.
 */
export function apportionLargestRemainder(
  targetTotal: MinorAmount,
  weights: readonly bigint[],
): MinorAmount[] {
  const safeTotal = assertSafeMinor(targetTotal, 'targetTotal');
  if (weights.length === 0) return [];

  let sumW = 0n;
  for (const w of weights) {
    if (w < 0n) {
      throw new AppDatabaseError('DB_VALIDATION_ERROR', 'Apportionment weights must be >= 0.');
    }
    sumW += w;
  }
  if (safeTotal === 0 || sumW === 0n) {
    return weights.map(() => 0);
  }

  const sign = safeTotal < 0 ? -1 : 1;
  const absTotal = BigInt(Math.abs(safeTotal));

  const entries = weights.map((w, idx) => {
    const num = absTotal * w;
    return {
      idx,
      floor: bigIntToSafeMinor(num / sumW, 'apportionFloor'),
      rem: num % sumW,
    };
  });

  let allocated = 0;
  for (const e of entries) {
    allocated += e.floor;
  }
  const remainderCount = Math.abs(safeTotal) - allocated;

  const ranked = [...entries].sort((a, b) => {
    if (b.rem > a.rem) return 1;
    if (b.rem < a.rem) return -1;
    return a.idx - b.idx;
  });

  for (let i = 0; i < remainderCount; i++) {
    const target = ranked[i];
    if (target) {
      const entry = entries[target.idx];
      if (entry) entry.floor += 1;
    }
  }

  return entries.map((e) => (e.floor === 0 ? 0 : sign * e.floor));
}

function medianOfSorted(sorted: readonly MinorAmount[]): MinorAmount {
  const n = sorted.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  if (n % 2 === 1) {
    return sorted[mid] ?? 0;
  }
  const left = sorted[mid - 1] ?? 0;
  const right = sorted[mid] ?? 0;
  return divRoundHalfUp(BigInt(left) + BigInt(right), 2n);
}

/**
 * Computes exact integer Tukey quartiles (Q1, median, Q3, IQR) from an unsorted list.
 */
export function computeIntegerQuartiles(values: readonly MinorAmount[]): {
  q1: MinorAmount;
  median: MinorAmount;
  q3: MinorAmount;
  iqr: MinorAmount;
} {
  if (values.length === 0) {
    return { q1: 0, median: 0, q3: 0, iqr: 0 };
  }
  const sorted = [...values].map((v) => assertSafeMinor(v, 'quartileValue')).sort((a, b) => a - b);
  const n = sorted.length;
  const median = medianOfSorted(sorted);
  if (n === 1) {
    return { q1: median, median, q3: median, iqr: 0 };
  }
  const lower = sorted.slice(0, Math.floor(n / 2));
  const upper = sorted.slice(Math.ceil(n / 2));
  const q1 = medianOfSorted(lower);
  const q3 = medianOfSorted(upper);
  const iqr = q3 - q1;
  return { q1, median, q3, iqr };
}

/**
 * Computes integer population mean, integer standard deviation (via isqrtBigInt),
 * and integer Coefficient of Variation in basis points (CV_bps).
 */
export function computeMeanAndStdDev(values: readonly MinorAmount[]): {
  mean: MinorAmount;
  stdDev: MinorAmount;
  cvBps: Bps;
} {
  if (values.length === 0) {
    return { mean: 0, stdDev: 0, cvBps: 0 };
  }
  const n = BigInt(values.length);
  let sum = 0n;
  for (const v of values) {
    sum += BigInt(assertSafeMinor(v, 'statValue'));
  }
  const mean = divRoundHalfUp(sum, n);
  const meanBig = BigInt(mean);

  let sumSq = 0n;
  for (const v of values) {
    const diff = BigInt(v) - meanBig;
    sumSq += diff * diff;
  }
  const variance = sumSq / n;
  const stdDev = bigIntToSafeMinor(isqrtBigInt(variance), 'stdDev');
  const cvBps = mean > 0 ? divRoundHalfUp(BigInt(stdDev) * 10_000n, BigInt(mean)) : 0;
  return { mean, stdDev, cvBps };
}

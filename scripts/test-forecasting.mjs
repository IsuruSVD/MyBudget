import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const repoRoot = path.resolve(import.meta.dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mybudget-forecast-test-'));

function createNodeSqliteDriver(db) {
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA busy_timeout = 5000;');

  const executor = {
    async execAsync(sql) {
      db.exec(sql);
    },
    async runAsync(sql, params = []) {
      const stmt = db.prepare(sql);
      const res = stmt.run(...params);
      return {
        changes: Number(res.changes ?? 0),
        lastInsertRowId: Number(res.lastInsertRowid ?? 0),
      };
    },
    async getFirstAsync(sql, params = []) {
      const stmt = db.prepare(sql);
      const row = stmt.get(...params);
      return row ?? null;
    },
    async getAllAsync(sql, params = []) {
      const stmt = db.prepare(sql);
      return stmt.all(...params);
    },
  };

  let txQueue = Promise.resolve();

  return {
    ...executor,
    async withExclusiveTransactionAsync(task) {
      const run = txQueue.then(async () => {
        db.exec('BEGIN IMMEDIATE;');
        try {
          await task(executor);
          db.exec('COMMIT;');
        } catch (err) {
          try {
            db.exec('ROLLBACK;');
          } catch {
            // Ignore rollback error if already aborted
          }
          throw err;
        }
      });
      txQueue = run.catch(() => {});
      return run;
    },
  };
}

try {
  const tsconfigPath = path.join(outDir, 'tsconfig.forecast.json');
  fs.writeFileSync(
    tsconfigPath,
    JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2022',
          module: 'CommonJS',
          rootDir: path.join(repoRoot, 'src'),
          outDir: path.join(outDir, 'dist'),
          strict: true,
          noUncheckedIndexedAccess: true,
          noImplicitReturns: true,
          noFallthroughCasesInSwitch: true,
          esModuleInterop: true,
          skipLibCheck: true,
          paths: {
            '@/*': [path.join(repoRoot, 'src', '*').replace(/\\/g, '/')],
          },
        },
        include: [
          path.join(repoRoot, 'src/types/**/*.ts').replace(/\\/g, '/'),
          path.join(repoRoot, 'src/utils/**/*.ts').replace(/\\/g, '/'),
          path.join(repoRoot, 'src/db/**/*.ts').replace(/\\/g, '/'),
          path.join(repoRoot, 'src/services/forecasting/**/*.ts').replace(/\\/g, '/'),
          path.join(repoRoot, 'src/services/simulator/**/*.ts').replace(/\\/g, '/'),
          path.join(repoRoot, 'src/services/intelligence/**/*.ts').replace(/\\/g, '/'),
        ],
      },
      null,
      2,
    ),
  );

  const tscBin = path.join(repoRoot, 'node_modules', 'typescript', 'bin', 'tsc');
  execFileSync(process.execPath, [tscBin, '-p', tsconfigPath], {
    cwd: repoRoot,
    stdio: 'inherit',
  });

  const distRoot = path.join(outDir, 'dist');
  const origLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'expo-sqlite') {
      return {
        openDatabaseAsync: async () => {
          throw new Error('openDatabaseAsync should not be called in Node harness');
        },
      };
    }
    if (request.startsWith('@/')) {
      const resolved = path.join(distRoot, request.slice(2));
      return origLoad.call(this, resolved, parent, isMain);
    }
    return origLoad.call(this, request, parent, isMain);
  };

  const require = Module.createRequire(import.meta.url);
  const {
    divRoundHalfUp,
    applyBps,
    apportionLargestRemainder,
    computeMeanAndStdDev,
    generateForecast,
    toDashboardForecastCardDTO,
    createForecastService,
  } = require(path.join(distRoot, 'services', 'forecasting', 'index.js'));
  const {
    computeLoanSchedulePreview,
    runFutureSimulation,
  } = require(path.join(distRoot, 'services', 'simulator', 'index.js'));
  const {
    createLocalInsightProvider,
    buildSanitizedFinancialContext,
    createCloudLlmInsightProvider,
  } = require(path.join(distRoot, 'services', 'intelligence', 'index.js'));
  const {
    generateScheduledSequence,
  } = require(path.join(distRoot, 'utils', 'calendarMath.js'));
  const {
    createDbAdapter,
    runMigrations,
    createAccountRepository,
    createCategoryRepository,
    createTransactionRepository,
    createRecurringRepository,
    createAnalyticsRepository,
    createSavingsGoalRepository,
    createForecastSnapshotRepository,
    runIntegrityAudit,
  } = require(path.join(distRoot, 'db', 'index.js'));

  const makeAccountSnap = (total = 10_000_000, available = 7_000_000, savings = 3_000_000) => ({
    currencyCode: 'LKR',
    asOfDatetime: '2026-12-01T00:00:00.000Z',
    totalBalanceMinor: total,
    availableBalanceMinor: available,
    savingsBalanceMinor: savings,
    accounts: [],
  });

  const makeBucket = (
    month,
    {
      varExp = 0,
      recExp = 0,
      varInc = 0,
      recInc = 0,
      trf = 0,
      txCount = 1,
    } = {},
  ) => ({
    month,
    currencyCode: 'LKR',
    totalIncomeMinor: varInc + recInc,
    variableIncomeMinor: varInc,
    recurringIncomeMinor: recInc,
    loanReceiptIncomeMinor: 0,
    totalExpenseMinor: varExp + recExp,
    variableExpenseMinor: varExp,
    recurringExpenseMinor: recExp,
    loanRepaymentExpenseMinor: 0,
    netCashflowMinor: varInc + recInc - (varExp + recExp),
    internalTransferVolumeMinor: trf,
    completedTransactionCount: txCount,
  });

  // =========================================================================
  // TV-01: Integer Half-Up Division & Basis Points
  // =========================================================================
  assert.equal(divRoundHalfUp(5n, 2n), 3);
  assert.equal(divRoundHalfUp(-5n, 2n), -3);
  assert.equal(divRoundHalfUp(100n, 3n), 33);
  assert.equal(divRoundHalfUp(200n, 3n), 67);
  assert.equal(applyBps(123456, 1500), 18518);

  // =========================================================================
  // TV-02: Double-Counting Prevention + Internal Transfer & Unpaid Exclusion
  // =========================================================================
  const tv02 = generateForecast({
    asOfDate: '2026-12-01',
    generatedAt: '2026-12-01T09:00:00.000Z',
    currencyCode: 'LKR',
    horizonMonths: 1,
    accountSnapshot: makeAccountSnap(10_000_000, 10_000_000, 0),
    monthlyCashflows: [
      makeBucket('2026-09', { varExp: 4_000_000, recExp: 4_500_000, trf: 2_500_000 }),
      makeBucket('2026-10', { varExp: 4_500_000, recExp: 4_500_000, trf: 2_500_000 }),
      makeBucket('2026-11', { varExp: 5_000_000, recExp: 4_500_000, trf: 2_500_000 }),
    ],
    categoryHistory: [],
    scheduledRecurring: [
      {
        ruleId: 'r-rent',
        occurrenceId: 'occ-rent',
        title: 'Rent',
        type: 'expense',
        accountId: 'acc-1',
        categoryId: 'cat-rent',
        categoryName: 'Housing & Rent',
        scheduledDate: '2027-01-05',
        effectiveDueDate: '2027-01-05',
        expectedAmountMinor: 4_500_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'manual_confirm',
        status: 'projected',
      },
      {
        ruleId: 'r-gym',
        occurrenceId: 'occ-gym',
        title: 'Gym',
        type: 'expense',
        accountId: 'acc-1',
        categoryId: 'cat-health',
        categoryName: 'Healthcare',
        scheduledDate: '2027-01-10',
        effectiveDueDate: '2027-01-10',
        expectedAmountMinor: 600_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'manual_confirm',
        // Type assertion bypass to verify runtime defensive filter against cancelled items
        status: 'cancelled',
      },
      {
        ruleId: 'r-salary',
        occurrenceId: 'occ-sal',
        title: 'Salary',
        type: 'income',
        accountId: 'acc-1',
        categoryId: 'cat-sal',
        categoryName: 'Salary',
        scheduledDate: '2027-01-25',
        effectiveDueDate: '2027-01-25',
        expectedAmountMinor: 21_000_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'auto_record',
        status: 'projected',
      },
    ],
    loanCommitments: [],
    savingsGoals: [],
    sourceDataWatermark: 'wm-tv02',
  });
  assert.equal(tv02.monthlyForecasts[0].projectedVariableExpenseMinor, 4_666_667);
  assert.equal(tv02.monthlyForecasts[0].projectedRecurringExpenseMinor, 4_500_000);
  assert.equal(tv02.projectedExpenseMinor, 9_166_667);
  assert.equal(tv02.projectedIncomeMinor, 21_000_000);
  assert.equal(tv02.projectedNetMinor, 11_833_333);
  assert.equal(tv02.excludedInternalTransferVolumeMinor, 7_500_000);

  // =========================================================================
  // TV-03: Outlier Dampening (Winsorization)
  // =========================================================================
  const tv03 = generateForecast({
    asOfDate: '2026-12-01',
    generatedAt: '2026-12-01T09:00:00.000Z',
    currencyCode: 'LKR',
    horizonMonths: 1,
    accountSnapshot: makeAccountSnap(),
    monthlyCashflows: [
      makeBucket('2026-06', { varExp: 4_000_000 }),
      makeBucket('2026-07', { varExp: 4_100_000 }),
      makeBucket('2026-08', { varExp: 4_200_000 }),
      makeBucket('2026-09', { varExp: 4_300_000 }),
      makeBucket('2026-10', { varExp: 4_400_000 }),
      makeBucket('2026-11', { varExp: 15_000_000 }),
    ],
    categoryHistory: [],
    scheduledRecurring: [],
    loanCommitments: [],
    savingsGoals: [],
    sourceDataWatermark: 'wm-tv03',
  });
  // WMA of [4.0M, 4.1M, 4.2M, 4.3M, 4.4M, 6.375M] with weights [1..6] / 21
  const expectedTv03Wma = divRoundHalfUp(
    4_000_000n * 1n +
      4_100_000n * 2n +
      4_200_000n * 3n +
      4_300_000n * 4n +
      4_400_000n * 5n +
      6_375_000n * 6n,
    21n,
  );
  assert.equal(tv03.monthlyForecasts[0].projectedVariableExpenseMinor, expectedTv03Wma);
  assert.ok(tv03.assumptions.some((a) => a.code === 'OUTLIER_DAMPENED'));

  // =========================================================================
  // TV-04: Largest Remainder Category Apportionment
  // =========================================================================
  const apportioned = apportionLargestRemainder(4_666_667, [3n, 2n, 1n]);
  assert.deepEqual(apportioned, [2_333_333, 1_555_556, 777_778]);
  assert.equal(
    apportioned.reduce((a, b) => a + b, 0),
    4_666_667,
  );

  // =========================================================================
  // TV-05: Deterministic Confidence Scoring (CV_bps via isqrtBigInt) & Guards
  // =========================================================================
  const statsTv05 = computeMeanAndStdDev([
    4_000_000,
    4_100_000,
    4_200_000,
    4_300_000,
    4_400_000,
    4_200_000,
  ]);
  assert.equal(statsTv05.mean, 4_200_000);
  assert.equal(statsTv05.stdDev, 129_099);
  assert.equal(statsTv05.cvBps, 307);

  const tv05High = generateForecast({
    asOfDate: '2026-12-01',
    generatedAt: '2026-12-01T09:00:00.000Z',
    currencyCode: 'LKR',
    horizonMonths: 1,
    accountSnapshot: makeAccountSnap(),
    monthlyCashflows: [
      makeBucket('2026-06', { varExp: 4_000_000 }),
      makeBucket('2026-07', { varExp: 4_100_000 }),
      makeBucket('2026-08', { varExp: 4_200_000 }),
      makeBucket('2026-09', { varExp: 4_300_000 }),
      makeBucket('2026-10', { varExp: 4_400_000 }),
      makeBucket('2026-11', { varExp: 4_200_000 }),
    ],
    categoryHistory: [],
    scheduledRecurring: [
      {
        ruleId: 'r-sal',
        occurrenceId: 'o1',
        title: 'Salary',
        type: 'income',
        accountId: 'a1',
        categoryId: 'c1',
        categoryName: 'Salary',
        scheduledDate: '2027-01-25',
        effectiveDueDate: '2027-01-25',
        expectedAmountMinor: 21_000_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'auto_record',
        status: 'projected',
      },
      {
        ruleId: 'r-rent',
        occurrenceId: 'o2',
        title: 'Rent',
        type: 'expense',
        accountId: 'a1',
        categoryId: 'c2',
        categoryName: 'Rent',
        scheduledDate: '2027-01-05',
        effectiveDueDate: '2027-01-05',
        expectedAmountMinor: 4_500_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'manual_confirm',
        status: 'projected',
      },
    ],
    loanCommitments: [],
    savingsGoals: [],
    sourceDataWatermark: 'wm-tv05-high',
  });
  assert.equal(tv05High.confidence.historyDepthBps, 3500);
  assert.equal(tv05High.confidence.stabilityBps, 3000);
  assert.equal(tv05High.confidence.recurringCoverageBps, 2000);
  assert.equal(tv05High.confidence.horizonModifierBps, 1500);
  assert.equal(tv05High.confidence.totalScoreBps, 10_000);
  assert.equal(tv05High.confidence.level, 'high');
  assert.equal(tv05High.confidence.label, 'High');

  // Guard Check: K = 2 months caps score >= 7500 at 'medium'
  const tv05Guard = generateForecast({
    asOfDate: '2026-12-01',
    generatedAt: '2026-12-01T09:00:00.000Z',
    currencyCode: 'LKR',
    horizonMonths: 1,
    accountSnapshot: makeAccountSnap(),
    monthlyCashflows: [
      makeBucket('2026-10', { varExp: 4_200_000 }),
      makeBucket('2026-11', { varExp: 4_200_000 }),
    ],
    categoryHistory: [],
    scheduledRecurring: [
      {
        ruleId: 'r-sal',
        occurrenceId: 'o1',
        title: 'Salary',
        type: 'income',
        accountId: 'a1',
        categoryId: 'c1',
        categoryName: 'Salary',
        scheduledDate: '2027-01-25',
        effectiveDueDate: '2027-01-25',
        expectedAmountMinor: 21_000_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'auto_record',
        status: 'projected',
      },
      {
        ruleId: 'r-rent',
        occurrenceId: 'o2',
        title: 'Rent',
        type: 'expense',
        accountId: 'a1',
        categoryId: 'c2',
        categoryName: 'Rent',
        scheduledDate: '2027-01-05',
        effectiveDueDate: '2027-01-05',
        expectedAmountMinor: 4_500_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'manual_confirm',
        status: 'projected',
      },
    ],
    loanCommitments: [],
    savingsGoals: [],
    sourceDataWatermark: 'wm-tv05-guard',
  });
  assert.equal(tv05Guard.confidence.totalScoreBps, 8000);
  assert.equal(tv05Guard.confidence.level, 'medium');
  assert.equal(tv05Guard.confidence.label, 'Medium');
  assert.ok(tv05Guard.assumptions.some((a) => a.code === 'CONFIDENCE_GUARD_APPLIED'));

  // =========================================================================
  // TV-06: Month-End Clamping & Leap-Year Recurrence Extrapolation
  // =========================================================================
  assert.deepEqual(
    generateScheduledSequence(
      { frequency: 'monthly', intervalCount: 1, customUnit: null, anchorDay: 31 },
      '2025-01-31',
      '2025-05-31',
    ),
    ['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30', '2025-05-31'],
  );
  assert.deepEqual(
    generateScheduledSequence(
      { frequency: 'monthly', intervalCount: 1, customUnit: null, anchorDay: 31 },
      '2024-01-31',
      '2024-04-30',
    ),
    ['2024-01-31', '2024-02-29', '2024-03-31', '2024-04-30'],
  );
  assert.deepEqual(
    generateScheduledSequence(
      { frequency: 'yearly', intervalCount: 1, customUnit: null, anchorDay: 29, anchorMonth: 2 },
      '2024-02-29',
      '2028-02-29',
    ),
    ['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29'],
  );

  // =========================================================================
  // TV-07: Snoozed & Overdue Occurrence Routing
  // =========================================================================
  const tv07 = generateForecast({
    asOfDate: '2026-12-15',
    generatedAt: '2026-12-15T09:00:00.000Z',
    currencyCode: 'LKR',
    horizonMonths: 1,
    accountSnapshot: makeAccountSnap(10_000_000, 10_000_000, 0),
    monthlyCashflows: [makeBucket('2026-11', { varExp: 0, txCount: 1 })],
    categoryHistory: [],
    scheduledRecurring: [
      {
        ruleId: 'bill-a',
        occurrenceId: 'occ-a',
        title: 'Bill A',
        type: 'expense',
        accountId: 'a1',
        categoryId: 'c1',
        categoryName: 'Utilities',
        scheduledDate: '2026-12-10',
        effectiveDueDate: '2026-12-10',
        expectedAmountMinor: 500_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'manual_confirm',
        status: 'due',
      },
      {
        ruleId: 'bill-b',
        occurrenceId: 'occ-b',
        title: 'Bill B',
        type: 'expense',
        accountId: 'a1',
        categoryId: 'c1',
        categoryName: 'Utilities',
        scheduledDate: '2026-12-28',
        effectiveDueDate: '2027-01-03',
        expectedAmountMinor: 1_200_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'manual_confirm',
        status: 'snoozed',
      },
    ],
    loanCommitments: [],
    savingsGoals: [],
    sourceDataWatermark: 'wm-tv07',
  });
  assert.equal(tv07.currentMonthRemainder.recurringExpenseMinor, 500_000);
  assert.equal(tv07.currentMonthRemainder.overdueIncludedCount, 1);
  assert.equal(tv07.monthlyForecasts[0].projectedRecurringExpenseMinor, 1_200_000);

  // =========================================================================
  // TV-08: Current-Month Remainder Stub Pro-Rata Guard
  // =========================================================================
  const runTv08Case = (mtdVar) =>
    generateForecast({
      asOfDate: '2026-12-15',
      generatedAt: '2026-12-15T09:00:00.000Z',
      currencyCode: 'LKR',
      horizonMonths: 1,
      accountSnapshot: makeAccountSnap(10_000_000, 10_000_000, 0),
      monthlyCashflows: [
        makeBucket('2026-11', { varExp: 6_000_000 }),
        makeBucket('2026-12', { varExp: mtdVar }),
      ],
      categoryHistory: [],
      scheduledRecurring: [],
      loanCommitments: [],
      savingsGoals: [],
      sourceDataWatermark: `wm-tv08-${mtdVar}`,
    }).currentMonthRemainder.estimatedVariableExpenseMinor;

  assert.equal(runTv08Case(2_000_000), 3_096_600);
  assert.equal(runTv08Case(5_500_000), 500_000);
  assert.equal(runTv08Case(7_500_000), 0);

  // =========================================================================
  // TV-09: Simulator — New Loan Integer Amortization & Final Reconciliation
  // =========================================================================
  const loanSched = computeLoanSchedulePreview({
    principalMinor: 120_000_000,
    annualInterestRateBps: 1200,
    termMonths: 12,
    repaymentMethod: 'amortized_emi',
  });
  assert.equal(loanSched.monthlyEmiMinor, 10_661_855);
  assert.deepEqual(loanSched.installments[0], {
    installmentNumber: 1,
    principalMinor: 9_461_855,
    interestMinor: 1_200_000,
    totalMinor: 10_661_855,
    remainingPrincipalMinor: 110_538_145,
  });
  assert.deepEqual(loanSched.installments[11], {
    installmentNumber: 12,
    principalMinor: 10_556_288,
    interestMinor: 105_563,
    totalMinor: 10_661_851,
    remainingPrincipalMinor: 0,
  });
  assert.equal(loanSched.totalPrincipalMinor, 120_000_000);
  assert.equal(loanSched.totalInterestMinor, 7_942_256);

  // Also verify flat_interest & zero_interest principal conservation
  const flatSched = computeLoanSchedulePreview({
    principalMinor: 10_000_003,
    annualInterestRateBps: 1000,
    termMonths: 7,
    repaymentMethod: 'flat_interest',
  });
  assert.equal(
    flatSched.installments.reduce((s, x) => s + x.principalMinor, 0),
    10_000_003,
  );
  const zeroSched = computeLoanSchedulePreview({
    principalMinor: 10_000_003,
    annualInterestRateBps: 0,
    termMonths: 7,
    repaymentMethod: 'zero_interest',
  });
  assert.equal(
    zeroSched.installments.reduce((s, x) => s + x.principalMinor, 0),
    10_000_003,
  );
  assert.equal(zeroSched.totalInterestMinor, 0);

  // =========================================================================
  // TV-10: Simulator — Large Planned Purchase Deficit Risk Detection
  // =========================================================================
  const tv10Base = generateForecast({
    asOfDate: '2026-12-31',
    generatedAt: '2026-12-31T09:00:00.000Z',
    currencyCode: 'LKR',
    horizonMonths: 3,
    accountSnapshot: makeAccountSnap(5_000_000, 5_000_000, 0),
    monthlyCashflows: [makeBucket('2026-11', { varExp: 3_500_000 })],
    categoryHistory: [],
    scheduledRecurring: [
      {
        ruleId: 'sal-1',
        occurrenceId: null,
        title: 'Salary',
        type: 'income',
        accountId: 'a1',
        categoryId: 'c1',
        categoryName: 'Salary',
        scheduledDate: '2027-01-25',
        effectiveDueDate: '2027-01-25',
        expectedAmountMinor: 5_000_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'auto_record',
        status: 'projected',
      },
      {
        ruleId: 'sal-2',
        occurrenceId: null,
        title: 'Salary',
        type: 'income',
        accountId: 'a1',
        categoryId: 'c1',
        categoryName: 'Salary',
        scheduledDate: '2027-02-25',
        effectiveDueDate: '2027-02-25',
        expectedAmountMinor: 5_000_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'auto_record',
        status: 'projected',
      },
      {
        ruleId: 'sal-3',
        occurrenceId: null,
        title: 'Salary',
        type: 'income',
        accountId: 'a1',
        categoryId: 'c1',
        categoryName: 'Salary',
        scheduledDate: '2027-03-25',
        effectiveDueDate: '2027-03-25',
        expectedAmountMinor: 5_000_000,
        currencyCode: 'LKR',
        frequency: 'monthly',
        recordingMode: 'auto_record',
        status: 'projected',
      },
    ],
    loanCommitments: [],
    savingsGoals: [],
    sourceDataWatermark: 'wm-tv10',
  });
  assert.deepEqual(
    tv10Base.monthlyForecasts.map((m) => m.endingBalanceMinor),
    [6_500_000, 8_000_000, 9_500_000],
  );

  const tv10Sim = runFutureSimulation({
    baselineForecast: tv10Base,
    savingsGoals: [],
    adjustments: [
      {
        id: 'adj-purchase',
        kind: 'large_planned_purchase',
        label: 'Equipment Purchase',
        amountMinor: 9_000_000,
        targetMonthIndex: 1,
        fundingSource: 'available_cash',
        categoryId: null,
      },
    ],
  });
  assert.deepEqual(
    tv10Sim.monthlyComparisons.map((m) => m.simulatedEndingBalanceMinor),
    [6_500_000, -1_000_000, 500_000],
  );
  assert.equal(tv10Sim.lowestSimulatedBalanceMinor, -1_000_000);
  assert.equal(tv10Sim.lowestSimulatedBalanceMonth, '2027-02');
  assert.deepEqual(tv10Sim.deficitMonths, ['2027-02']);
  assert.equal(tv10Sim.endingBalanceDeltaMinor, -9_000_000);
  assert.ok(tv10Sim.riskFlags.some((f) => f.code === 'NEGATIVE_BALANCE_RISK'));

  // =========================================================================
  // END-TO-END SQLITE DAL + FORECAST SERVICE + CACHE + 1/3/6/12M INVARIANTS
  // =========================================================================
  const sqlite = new DatabaseSync(':memory:');
  const driver = createNodeSqliteDriver(sqlite);
  const adapter = createDbAdapter(driver);
  await runMigrations([], driver);

  const accountRepo = createAccountRepository(adapter);
  const categoryRepo = createCategoryRepository(adapter);
  const txRepo = createTransactionRepository(adapter);
  const recurringRepo = createRecurringRepository(adapter);
  const analyticsRepo = createAnalyticsRepository(adapter);
  const savingsRepo = createSavingsGoalRepository(adapter);
  const snapshotRepo = createForecastSnapshotRepository(adapter);

  const bank = await accountRepo.create({
    name: 'Commercial Bank',
    accountType: 'bank',
    currencyCode: 'LKR',
    openingBalanceMinor: 20_000_000,
  });
  const savingsAcc = await accountRepo.create({
    name: 'Emergency Vault',
    accountType: 'savings',
    currencyCode: 'LKR',
    openingBalanceMinor: 10_000_000,
    includeInAvailableBalance: false,
  });

  const incCats = await categoryRepo.list({ kind: 'income' });
  const expCats = await categoryRepo.list({ kind: 'expense' });
  const salaryCat = incCats.find((c) => c.name === 'Salary');
  const foodCat = expCats.find((c) => c.name === 'Food & Dining');
  const groceriesCat = expCats.find((c) => c.name === 'Groceries');
  const rentCat = expCats.find((c) => c.name === 'Housing & Rent');
  assert.ok(salaryCat && foodCat && groceriesCat && rentCat);

  const forecastService = createForecastService({
    analyticsRepo,
    snapshotRepo,
    nowIsoFn: () => '2026-12-01T10:00:00.000Z',
  });

  // Cold-start test before any transactions
  const coldStartRes = await forecastService.getDashboardForecastCard({
    asOfDate: '2026-12-01',
    currencyCode: 'LKR',
  });
  assert.equal(coldStartRes.card.isColdStart, true);
  assert.equal(coldStartRes.card.confidence_level, 'Low');

  // Seed 12 months of history (2025-12 .. 2026-11) for seasonality + category apportionment
  for (let i = 0; i < 12; i += 1) {
    const year = i === 0 ? 2025 : 2026;
    const month = i === 0 ? 12 : i;
    const mm = String(month).padStart(2, '0');
    await txRepo.createIncomeOrExpense({
      type: 'expense',
      accountId: bank.id,
      categoryId: foodCat.id,
      amountMinor: month === 1 ? 3_500_000 : 2_000_000,
      transactionDate: `${year}-${mm}-10`,
      title: `Dining ${year}-${mm}`,
    });
    await txRepo.createIncomeOrExpense({
      type: 'expense',
      accountId: bank.id,
      categoryId: groceriesCat.id,
      amountMinor: 1_500_000,
      transactionDate: `${year}-${mm}-18`,
      title: `Groceries ${year}-${mm}`,
    });
  }

  await recurringRepo.createRule({
    title: 'Salary',
    type: 'income',
    accountId: bank.id,
    categoryId: salaryCat.id,
    amountMinor: 21_000_000,
    frequency: 'monthly',
    startDate: '2026-12-25',
    recordingMode: 'auto_record',
  });
  await recurringRepo.createRule({
    title: 'Apartment Rent',
    type: 'expense',
    accountId: bank.id,
    categoryId: rentCat.id,
    amountMinor: 4_500_000,
    frequency: 'monthly',
    startDate: '2026-12-05',
    recordingMode: 'manual_confirm',
  });

  const goal = await savingsRepo.createGoal({
    name: 'Laptop Fund',
    linkedAccountId: savingsAcc.id,
    targetAmountMinor: 15_000_000,
    monthlyContributionTargetMinor: 2_000_000,
  });
  await savingsRepo.recordContribution({
    savingsGoalId: goal.id,
    contributionType: 'deposit',
    amountMinor: 3_000_000,
    contributionDate: '2026-11-28',
    transferFundsBetweenAccounts: false,
  });

  // Horizon prefix & snapshot cache tests
  const f1First = await forecastService.getOrGenerateForecast({
    asOfDate: '2026-12-01',
    currencyCode: 'LKR',
    horizonMonths: 1,
  });
  assert.equal(f1First.fromCache, false);
  assert.ok(f1First.snapshotId);
  assert.ok(f1First.forecast.assumptions.some((a) => a.code === 'SEASONALITY_APPLIED'));

  const f1Cached = await forecastService.getOrGenerateForecast({
    asOfDate: '2026-12-01',
    currencyCode: 'LKR',
    horizonMonths: 1,
  });
  assert.equal(f1Cached.fromCache, true);
  assert.equal(f1Cached.snapshotId, f1First.snapshotId);
  assert.deepEqual(f1Cached.forecast, f1First.forecast);

  const [f3, f6, f12] = await Promise.all([
    forecastService.getOrGenerateForecast({
      asOfDate: '2026-12-01',
      currencyCode: 'LKR',
      horizonMonths: 3,
    }),
    forecastService.getOrGenerateForecast({
      asOfDate: '2026-12-01',
      currencyCode: 'LKR',
      horizonMonths: 6,
    }),
    forecastService.getOrGenerateForecast({
      asOfDate: '2026-12-01',
      currencyCode: 'LKR',
      horizonMonths: 12,
    }),
  ]);

  assert.equal(f3.forecast.monthlyForecasts.length, 3);
  assert.equal(f6.forecast.monthlyForecasts.length, 6);
  assert.equal(f12.forecast.monthlyForecasts.length, 12);
  assert.equal(
    f1First.forecast.monthlyForecasts[0].endingBalanceMinor,
    f12.forecast.monthlyForecasts[0].endingBalanceMinor,
  );
  assert.deepEqual(
    f3.forecast.monthlyForecasts.map((m) => m.projectedNetMinor),
    f12.forecast.monthlyForecasts.slice(0, 3).map((m) => m.projectedNetMinor),
  );
  assert.deepEqual(
    f6.forecast.monthlyForecasts.map((m) => m.projectedNetMinor),
    f12.forecast.monthlyForecasts.slice(0, 6).map((m) => m.projectedNetMinor),
  );

  // Category variable sum === monthly projectedVariableExpenseMinor invariant across all 12 months
  for (const m of f12.forecast.monthlyForecasts) {
    const catVarSum = m.categoryBreakdown
      .filter((c) => c.kind === 'expense')
      .reduce((s, c) => s + c.projectedVariableMinor, 0);
    assert.equal(catVarSum, m.projectedVariableExpenseMinor);
  }

  // Dashboard card 1:1 mapping
  const dashCard = toDashboardForecastCardDTO(f1First.forecast);
  assert.equal(dashCard.targetMonth, '2027-01');
  assert.equal(dashCard.projected_remaining_minor, f1First.forecast.monthlyForecasts[0].projectedNetMinor);

  // Watermark invalidation check
  await txRepo.createIncomeOrExpense({
    type: 'expense',
    accountId: bank.id,
    categoryId: foodCat.id,
    amountMinor: 120_000,
    transactionDate: '2026-12-01',
    title: 'Lunch',
  });
  const f1AfterEdit = await forecastService.getOrGenerateForecast({
    asOfDate: '2026-12-01',
    currencyCode: 'LKR',
    horizonMonths: 1,
  });
  assert.equal(f1AfterEdit.fromCache, false);
  assert.notEqual(f1AfterEdit.snapshotId, f1First.snapshotId);

  // Simulator comprehensive scenario test (salary_change, expense_delta, savings_contribution, recurring_addition)
  const simMulti = runFutureSimulation({
    baselineForecast: f6.forecast,
    savingsGoals: await analyticsRepo.getActiveSavingsGoalTargets('LKR'),
    adjustments: [
      {
        id: 'sal-raise',
        kind: 'salary_change',
        label: '+10% Raise',
        mode: 'percent_bps',
        target: 'recurring_income',
        deltaBps: 1000,
        startMonthIndex: 0,
      },
      {
        id: 'cut-food',
        kind: 'expense_delta',
        label: 'Cut Dining 20%',
        mode: 'percent_bps',
        categoryId: foodCat.id,
        deltaBps: -2000,
        startMonthIndex: 0,
      },
      {
        id: 'boost-goal',
        kind: 'savings_contribution',
        label: 'Extra Goal Savings',
        monthlyAmountMinor: 1_000_000,
        targetGoalId: goal.id,
        startMonthIndex: 0,
      },
      {
        id: 'jan31-sub',
        kind: 'recurring_addition',
        label: 'Month-End Club',
        type: 'expense',
        amountMinor: 500_000,
        frequency: 'monthly',
        intervalCount: 1,
        customUnit: null,
        startDate: '2027-01-31',
        endDate: null,
        categoryId: null,
      },
    ],
  });
  assert.equal(simMulti.monthlyComparisons.length, 6);
  const goalImpact = simMulti.goalImpacts.find((g) => g.goalId === goal.id);
  assert.ok(goalImpact);
  // 12,000,000 remaining: 2M/mo = 6 mos; 3M/mo = 4 mos -> deltaMonths = -2
  assert.equal(goalImpact.baselineEstimatedMonthsToGoal, 6);
  assert.equal(goalImpact.simulatedEstimatedMonthsToGoal, 4);
  assert.equal(goalImpact.deltaMonths, -2);

  // =========================================================================
  // INTELLIGENCE PROVIDER (OFFLINE + SANITIZER + CLOUD OPT-IN FALLBACK)
  // =========================================================================
  const localProvider = createLocalInsightProvider();
  const offlineCards = await localProvider.generateInsights({
    forecast: f12.forecast,
    cloudOptInEnabled: false,
  });
  assert.ok(offlineCards.length >= 2);
  assert.ok(offlineCards.every((c) => c.source === 'offline_rule_engine'));

  const sanitized = buildSanitizedFinancialContext(f12.forecast);
  const serializedSanitized = JSON.stringify(sanitized);
  assert.equal(serializedSanitized.includes('Commercial Bank'), false);
  assert.equal(serializedSanitized.includes('Emergency Vault'), false);
  assert.equal(serializedSanitized.includes('Apartment Rent'), false);

  // Cloud opt-out falls back to offline
  const cloudProviderOptOut = createCloudLlmInsightProvider({
    transport: async () => [
      { title: 'Cloud Card', summary: 'From cloud', category: 'cashflow' },
    ],
  });
  const optOutCards = await cloudProviderOptOut.generateInsights({
    forecast: f12.forecast,
    cloudOptInEnabled: false,
  });
  assert.ok(optOutCards.every((c) => c.source === 'offline_rule_engine'));

  // Cloud invalid schema falls back to offline
  const cloudBadSchema = createCloudLlmInsightProvider({
    transport: async () => ({ invalid: true }),
  });
  const badSchemaCards = await cloudBadSchema.generateInsights({
    forecast: f12.forecast,
    cloudOptInEnabled: true,
  });
  assert.ok(badSchemaCards.every((c) => c.source === 'offline_rule_engine'));

  // Cloud timeout falls back to offline
  const cloudTimeout = createCloudLlmInsightProvider({
    timeoutMs: 20,
    transport: async (_ctx, signal) =>
      new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')));
        setTimeout(() => resolve([{ title: 'Late', summary: 'Too late', category: 'cashflow' }]), 200);
      }),
  });
  const timeoutCards = await cloudTimeout.generateInsights({
    forecast: f12.forecast,
    cloudOptInEnabled: true,
  });
  assert.ok(timeoutCards.every((c) => c.source === 'offline_rule_engine'));

  // Cloud valid + opted-in returns validated cloud cards
  const cloudSuccess = createCloudLlmInsightProvider({
    transport: async () => [
      {
        id: 'c1',
        title: 'Healthy Savings Rate',
        summary: 'Your projected surplus supports your Laptop Fund goal.',
        category: 'savings',
      },
    ],
  });
  const cloudCards = await cloudSuccess.generateInsights({
    forecast: f12.forecast,
    cloudOptInEnabled: true,
  });
  assert.equal(cloudCards.length, 1);
  assert.equal(cloudCards[0].source, 'cloud_llm_opt_in');

  // Verify ledger remained completely untouched by forecasting/simulation
  const audit = await runIntegrityAudit(adapter);
  assert.equal(audit.passed, true);

  console.log(
    JSON.stringify({
      status: 'PASS',
      testVectorsVerified: 'TV-01..TV-10',
      horizonsVerified: [1, 3, 6, 12],
      snapshotCacheVerified: true,
      simulatorVerified: true,
      intelligenceAdapterVerified: true,
      auditPassed: audit.passed,
    }),
  );
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const repoRoot = path.resolve(import.meta.dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mybudget-phase3-test-'));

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

  return {
    ...executor,
    async withExclusiveTransactionAsync(task) {
      db.exec('BEGIN IMMEDIATE;');
      try {
        await task(executor);
        db.exec('COMMIT;');
      } catch (err) {
        try {
          db.exec('ROLLBACK;');
        } catch {
          // Ignore rollback error if aborted.
        }
        throw err;
      }
    },
  };
}

try {
  const tsconfigPath = path.join(outDir, 'tsconfig.phase3.json');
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
          throw new Error('openDatabaseAsync should not be called directly in Node harness');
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
    isLeapYear,
    daysInMonth,
    daysFromCivil,
    civilFromDays,
    computeNextScheduledDate,
    generateScheduledSequence,
  } = require(path.join(distRoot, 'utils', 'calendarMath.js'));
  const {
    createDbAdapter,
    runMigrations,
    createAccountRepository,
    createCategoryRepository,
    createTransactionRepository,
    createBudgetRepository,
    createRecurringRepository,
    runIntegrityAudit,
  } = require(path.join(distRoot, 'db', 'index.js'));

  // =========================================================================
  // 1. PURE CIVIL CALENDAR MATRIX (REC-01 .. REC-15)
  // =========================================================================
  const stepN = (rule, start, count) => {
    const out = [];
    let cur = start;
    for (let i = 0; i < count; i += 1) {
      cur = computeNextScheduledDate(rule, cur);
      out.push(cur);
    }
    return out;
  };

  // REC-01: daily across leap day
  assert.deepEqual(
    stepN({ frequency: 'daily', intervalCount: 1, customUnit: null, anchorDay: 28 }, '2024-02-28', 4),
    ['2024-02-29', '2024-03-01', '2024-03-02', '2024-03-03'],
  );

  // REC-02: weekly across month boundary
  assert.deepEqual(
    stepN({ frequency: 'weekly', intervalCount: 1, customUnit: null, anchorDay: 28 }, '2026-10-28', 4),
    ['2026-11-04', '2026-11-11', '2026-11-18', '2026-11-25'],
  );

  // REC-03: monthly 31st non-leap Feb clamping then restoring 31
  assert.deepEqual(
    stepN({ frequency: 'monthly', intervalCount: 1, customUnit: null, anchorDay: 31 }, '2025-01-31', 4),
    ['2025-02-28', '2025-03-31', '2025-04-30', '2025-05-31'],
  );

  // REC-04: monthly 31st leap Feb clamping then restoring 31
  assert.deepEqual(
    stepN({ frequency: 'monthly', intervalCount: 1, customUnit: null, anchorDay: 31 }, '2024-01-31', 4),
    ['2024-02-29', '2024-03-31', '2024-04-30', '2024-05-31'],
  );

  // REC-05: monthly 30th recovery
  assert.deepEqual(
    stepN({ frequency: 'monthly', intervalCount: 1, customUnit: null, anchorDay: 30 }, '2025-01-30', 4),
    ['2025-02-28', '2025-03-30', '2025-04-30', '2025-05-30'],
  );

  // REC-06: monthly 29th leap vs non-leap
  assert.deepEqual(
    stepN({ frequency: 'monthly', intervalCount: 1, customUnit: null, anchorDay: 29 }, '2024-01-29', 2),
    ['2024-02-29', '2024-03-29'],
  );
  assert.deepEqual(
    stepN({ frequency: 'monthly', intervalCount: 1, customUnit: null, anchorDay: 29 }, '2025-01-29', 2),
    ['2025-02-28', '2025-03-29'],
  );

  // REC-07: quarterly from Nov 30
  assert.deepEqual(
    stepN({ frequency: 'quarterly', intervalCount: 1, customUnit: null, anchorDay: 30 }, '2024-11-30', 4),
    ['2025-02-28', '2025-05-30', '2025-08-30', '2025-11-30'],
  );

  // REC-08: semi_annual from Aug 31
  assert.deepEqual(
    stepN({ frequency: 'semi_annual', intervalCount: 1, customUnit: null, anchorDay: 31 }, '2024-08-31', 4),
    ['2025-02-28', '2025-08-31', '2026-02-28', '2026-08-31'],
  );

  // REC-09: yearly leap day 2024-02-29 -> 2028-02-29
  assert.deepEqual(
    stepN(
      { frequency: 'yearly', intervalCount: 1, customUnit: null, anchorDay: 29, anchorMonth: 2 },
      '2024-02-29',
      4,
    ),
    ['2025-02-28', '2026-02-28', '2027-02-28', '2028-02-29'],
  );

  // REC-10: century leap rule
  assert.equal(isLeapYear(2000), true);
  assert.equal(isLeapYear(2100), false);
  assert.equal(daysInMonth(2100, 2), 28);
  assert.equal(daysInMonth(2000, 2), 29);

  // REC-11: custom 10 days
  assert.deepEqual(
    stepN({ frequency: 'custom', intervalCount: 10, customUnit: 'day', anchorDay: 25 }, '2026-01-25', 4),
    ['2026-02-04', '2026-02-14', '2026-02-24', '2026-03-06'],
  );

  // REC-12: custom 2 weeks
  assert.deepEqual(
    stepN({ frequency: 'custom', intervalCount: 2, customUnit: 'week', anchorDay: 30 }, '2026-01-30', 4),
    ['2026-02-13', '2026-02-27', '2026-03-13', '2026-03-27'],
  );

  // REC-13: custom 4 months with anchor 31
  assert.deepEqual(
    stepN({ frequency: 'custom', intervalCount: 4, customUnit: 'month', anchorDay: 31 }, '2024-10-31', 4),
    ['2025-02-28', '2025-06-30', '2025-10-31', '2026-02-28'],
  );

  // REC-14: custom 2 years leap day
  assert.deepEqual(
    stepN(
      { frequency: 'custom', intervalCount: 2, customUnit: 'year', anchorDay: 29, anchorMonth: 2 },
      '2024-02-29',
      3,
    ),
    ['2026-02-28', '2028-02-29', '2030-02-28'],
  );

  // REC-15: Hinnant epoch-day bijection roundtrip & timezone invariance
  for (const [y, m, d] of [
    [1970, 1, 1],
    [2000, 2, 29],
    [2024, 2, 29],
    [2026, 12, 31],
    [2100, 3, 1],
  ]) {
    assert.deepEqual(civilFromDays(daysFromCivil(y, m, d)), { year: y, month: m, day: d });
  }
  const origTz = process.env.TZ;
  for (const tz of ['America/Los_Angeles', 'UTC', 'Asia/Colombo', 'Pacific/Kiritimati']) {
    process.env.TZ = tz;
    assert.deepEqual(
      generateScheduledSequence(
        { frequency: 'monthly', intervalCount: 1, customUnit: null, anchorDay: 31 },
        '2025-01-31',
        '2025-04-30',
      ),
      ['2025-01-31', '2025-02-28', '2025-03-31', '2025-04-30'],
    );
  }
  if (origTz === undefined) delete process.env.TZ;
  else process.env.TZ = origTz;

  // =========================================================================
  // 2. RECURRING LIFECYCLE, IDEMPOTENCY & BUDGETS IN SQLITE
  // =========================================================================
  const sqlite = new DatabaseSync(':memory:');
  const driver = createNodeSqliteDriver(sqlite);
  const adapter = createDbAdapter(driver);

  await runMigrations([], driver);
  const accountRepo = createAccountRepository(adapter);
  const categoryRepo = createCategoryRepository(adapter);
  const txRepo = createTransactionRepository(adapter);
  const budgetRepo = createBudgetRepository(adapter);
  const recurringRepo = createRecurringRepository(adapter);

  const bank = await accountRepo.create({
    name: 'Main Bank',
    accountType: 'bank',
    currencyCode: 'LKR',
    openingBalanceMinor: 50000000, // LKR 500,000.00
  });
  const savings = await accountRepo.create({
    name: 'Savings Vault',
    accountType: 'savings',
    currencyCode: 'LKR',
    openingBalanceMinor: 10000000, // LKR 100,000.00
    includeInAvailableBalance: false,
  });

  const expenseCats = await categoryRepo.list({ kind: 'expense' });
  const incomeCats = await categoryRepo.list({ kind: 'income' });
  const rentCat = expenseCats.find((c) => c.name === 'Housing & Rent');
  const utilCat = expenseCats.find((c) => c.name === 'Utilities & Bills');
  const foodCat = expenseCats.find((c) => c.name === 'Food & Dining');
  const salaryCat = incomeCats.find((c) => c.name === 'Salary');
  assert.ok(rentCat && utilCat && foodCat && salaryCat);

  // Budgets setup for 2026-12: Overall LKR 150k, Food LKR 30k (80% warn), Utilities LKR 10k
  await budgetRepo.createOrUpdateBudget({
    categoryId: null,
    budgetMonth: '2026-12',
    limitMinor: 15000000,
    currencyCode: 'LKR',
  });
  await budgetRepo.createOrUpdateBudget({
    categoryId: foodCat.id,
    budgetMonth: '2026-12',
    limitMinor: 3000000,
    currencyCode: 'LKR',
    warningThresholdBps: 8000,
  });
  const utilBudget = await budgetRepo.createOrUpdateBudget({
    categoryId: utilCat.id,
    budgetMonth: '2026-12',
    limitMinor: 1000000,
    currencyCode: 'LKR',
  });
  assert.equal(utilBudget.statusFlag, 'on_track');

  // RCL-01: manual_confirm bill due <= today stays unpaid, never posts to transactions or budgets
  const internetRule = await recurringRepo.createRule({
    title: 'Fiber Internet',
    type: 'expense',
    accountId: bank.id,
    categoryId: utilCat.id,
    amountMinor: 450000, // LKR 4,500.00
    frequency: 'monthly',
    startDate: '2026-12-01',
    recordingMode: 'manual_confirm',
  });

  await recurringRepo.ensureOccurrencesUpTo('2027-01-31');
  const sweep1 = await recurringRepo.processAutoRecordSweep('2026-12-05');
  assert.equal(sweep1.postedOccurrences.length, 0);

  const upcomingDec = await recurringRepo.getUpcomingCalendar({
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
  });
  assert.equal(upcomingDec.length, 1);
  assert.equal(upcomingDec[0].occurrence.status, 'due');
  assert.equal(upcomingDec[0].occurrence.linkedTransactionId, null);
  assert.equal((await txRepo.list()).length, 0);
  assert.equal((await accountRepo.getById(bank.id)).currentBalanceMinor, 50000000);
  assert.equal(
    (await budgetRepo.getBudgetUtilizationSummary('2026-12', 'LKR')).totalMonthlyExpenseMinor,
    0,
  );

  // RCL-02 + RCL-06: Mark Paid with edited amount (4,500 -> 4,750), then duplicate attempt fails
  const paidResult = await recurringRepo.markOccurrencePaid({
    occurrenceId: upcomingDec[0].occurrence.id,
    actualAmountMinor: 475000,
    paidDate: '2026-12-05',
  });
  assert.equal(paidResult.occurrence.status, 'paid');
  assert.equal(paidResult.occurrence.paidAmountMinor, 475000);
  assert.equal(paidResult.transaction.amountMinor, 475000);
  assert.equal(paidResult.transaction.isRecurringGenerated, true);
  assert.equal(paidResult.transaction.recurringOccurrenceId, paidResult.occurrence.id);
  assert.equal((await accountRepo.getById(bank.id)).currentBalanceMinor, 50000000 - 475000);

  await assert.rejects(
    () => recurringRepo.markOccurrencePaid({ occurrenceId: upcomingDec[0].occurrence.id }),
    (err) => err?.code === 'DB_DUPLICATE_OCCURRENCE',
  );

  // RCL-03 + RCL-06: auto_record rule with 1 past-due and 1 future occurrence + idempotent second sweep
  const rentRule = await recurringRepo.createRule({
    title: 'Apartment Rent',
    type: 'expense',
    accountId: bank.id,
    categoryId: rentCat.id,
    amountMinor: 4500000, // LKR 45,000.00
    frequency: 'monthly',
    startDate: '2026-12-01',
    recordingMode: 'auto_record',
  });
  await recurringRepo.ensureOccurrencesUpTo('2027-01-31');
  await recurringRepo.ensureOccurrencesUpTo('2027-01-31'); // idempotent call #2
  const sweep2 = await recurringRepo.processAutoRecordSweep('2026-12-05');
  assert.equal(sweep2.postedOccurrences.length, 1);
  assert.equal(sweep2.postedOccurrences[0].scheduledDate, '2026-12-01');
  assert.equal(sweep2.createdTransactions[0].isRecurringGenerated, true);

  const sweep3 = await recurringRepo.processAutoRecordSweep('2026-12-05'); // idempotent sweep #2
  assert.equal(sweep3.postedOccurrences.length, 0);

  const rentHistory = await recurringRepo.getPaymentHistory(rentRule.id);
  const janRent = rentHistory.find((o) => o.scheduledDate === '2027-01-01');
  assert.equal(janRent?.status, 'projected');
  assert.equal(janRent?.linkedTransactionId, null);

  // updateRule preserves paid history while updating future projected occurrences
  await recurringRepo.updateRule(rentRule.id, { amountMinor: 4800000 });
  const rentHistoryAfterEdit = await recurringRepo.getPaymentHistory(rentRule.id);
  assert.equal(
    rentHistoryAfterEdit.find((o) => o.scheduledDate === '2026-12-01')?.paidAmountMinor,
    4500000,
  );
  assert.equal(
    rentHistoryAfterEdit.find((o) => o.scheduledDate === '2027-01-01')?.expectedAmountMinor,
    4800000,
  );

  // RCL-04 & RCL-05: Skip & Snooze preserve scheduledDate and anchor_day
  const gymRule = await recurringRepo.createRule({
    title: 'Gym Membership',
    type: 'expense',
    accountId: bank.id,
    categoryId: utilCat.id,
    amountMinor: 600000, // LKR 6,000.00
    frequency: 'monthly',
    startDate: '2026-12-28',
    endDate: '2027-02-28', // RCL-07 endDate bound
    recordingMode: 'manual_confirm',
  });
  await recurringRepo.ensureOccurrencesUpTo('2027-05-31');
  const gymAll = await recurringRepo.getPaymentHistory(gymRule.id);
  // RCL-07: Only Dec 28, Jan 28, Feb 28 (<= 2027-02-28) materialized
  assert.deepEqual(
    gymAll.map((o) => o.scheduledDate).sort(),
    ['2026-12-28', '2027-01-28', '2027-02-28'],
  );

  const decGym = gymAll.find((o) => o.scheduledDate === '2026-12-28');
  const janGym = gymAll.find((o) => o.scheduledDate === '2027-01-28');
  assert.ok(decGym && janGym);

  const snoozedGym = await recurringRepo.snoozeOccurrence(decGym.id, '2027-01-03');
  assert.equal(snoozedGym.status, 'snoozed');
  assert.equal(snoozedGym.scheduledDate, '2026-12-28');
  assert.equal(snoozedGym.snoozedUntilDate, '2027-01-03');
  assert.equal(snoozedGym.effectiveDueDate, '2027-01-03');
  assert.equal(snoozedGym.linkedTransactionId, null);

  const skippedGym = await recurringRepo.skipOccurrence(janGym.id, 'Travelling');
  assert.equal(skippedGym.status, 'skipped');
  assert.equal(skippedGym.linkedTransactionId, null);
  assert.ok(skippedGym.skippedAt);

  // RCL-07: toggleRuleActive(false) stops auto-record rule from posting
  await recurringRepo.toggleRuleActive(rentRule.id, false);
  const sweepPaused = await recurringRepo.processAutoRecordSweep('2027-01-05');
  assert.equal(sweepPaused.postedOccurrences.length, 0);

  // RCL-08: SQLite CHECK constraint rejects unpaid occurrence with linked_transaction_id
  assert.throws(() => {
    sqlite
      .prepare(
        `INSERT INTO recurring_occurrences (
          id, recurring_rule_id, scheduled_date, effective_due_date, snoozed_until_date,
          expected_amount_minor, paid_amount_minor, currency_code, status, idempotency_key,
          linked_transaction_id, notification_id, confirmed_at, skipped_at, notes,
          created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
        ) VALUES ('bad-unpaid', ?, '2026-12-15', '2026-12-15', NULL, 10000, NULL, 'LKR', 'due', 'bad:2026-12-15', ?, NULL, NULL, NULL, NULL, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', NULL, 'dirty', 1, NULL, NULL);`,
      )
      .run(internetRule.id, paidResult.transaction.id);
  });

  // =========================================================================
  // 3. BUDGET UTILIZATION, WARNING/EXCEEDED & TRANSFER EXCLUSION
  // =========================================================================
  // Food expense = 25,000.00 out of 30,000.00 (83.33% = 8333 bps -> warning!)
  await txRepo.createIncomeOrExpense({
    type: 'expense',
    accountId: bank.id,
    categoryId: foodCat.id,
    amountMinor: 2500000,
    transactionDate: '2026-12-10',
    title: 'Family Dinner & Groceries',
  });
  // Utilities extra expense = 6,000.00 (+4,750.00 internet = 10,750.00 out of 10,000.00 -> exceeded!)
  await txRepo.createIncomeOrExpense({
    type: 'expense',
    accountId: bank.id,
    categoryId: utilCat.id,
    amountMinor: 600000,
    transactionDate: '2026-12-12',
    title: 'Electricity Bill',
  });
  // Internal transfer MUST NOT count toward budget spent
  await txRepo.createInternalTransfer({
    fromAccountId: bank.id,
    toAccountId: savings.id,
    amountMinor: 7500000,
    transactionDate: '2026-12-15',
  });

  const budgetSummary = await budgetRepo.getBudgetUtilizationSummary('2026-12', 'LKR');
  // Completed expenses in 2026-12: 475,000 (internet) + 4,500,000 (rent) + 2,500,000 (food) + 600,000 (electricity) = 8,075,000
  assert.equal(budgetSummary.totalMonthlyExpenseMinor, 8075000);
  assert.equal(budgetSummary.overallBudget?.spentMinor, 8075000);
  assert.equal(budgetSummary.overallBudget?.statusFlag, 'on_track');

  const foodBudget = budgetSummary.categoryBudgets.find((b) => b.categoryId === foodCat.id);
  assert.equal(foodBudget?.spentMinor, 2500000);
  assert.equal(foodBudget?.utilizationBps, 8333);
  assert.equal(foodBudget?.statusFlag, 'warning');

  const utilBudgetAfter = budgetSummary.categoryBudgets.find((b) => b.categoryId === utilCat.id);
  assert.equal(utilBudgetAfter?.spentMinor, 1075000);
  assert.equal(utilBudgetAfter?.remainingMinor, -75000);
  assert.equal(utilBudgetAfter?.utilizationBps, 10750);
  assert.equal(utilBudgetAfter?.statusFlag, 'exceeded');
  assert.equal(budgetSummary.warningCount, 1);
  assert.equal(budgetSummary.exceededCount, 1);

  const hist = await budgetRepo.getHistoricalComparison({
    categoryId: foodCat.id,
    months: ['2026-11', '2026-12'],
    currencyCode: 'LKR',
  });
  assert.deepEqual(hist, [
    { budgetMonth: '2026-11', limitMinor: null, spentMinor: 0 },
    { budgetMonth: '2026-12', limitMinor: 3000000, spentMinor: 2500000 },
  ]);

  await budgetRepo.softDeleteBudget(utilBudget.id);
  assert.equal((await budgetRepo.listBudgetsForMonth('2026-12', 'LKR')).length, 2);

  // Final integrity audit
  const audit = await runIntegrityAudit(adapter);
  assert.equal(audit.passed, true, `Integrity audit failed: ${audit.issues.join('; ')}`);

  console.log(
    JSON.stringify({
      status: 'PASS',
      calendarCasesVerified: 'REC-01..REC-15',
      lifecycleCasesVerified: 'RCL-01..RCL-08',
      budgetsVerified: true,
      auditPassed: audit.passed,
    }),
  );
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

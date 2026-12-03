import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const repoRoot = path.resolve(import.meta.dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mybudget-phase4-test-'));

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
  const tsconfigPath = path.join(outDir, 'tsconfig.phase4.json');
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

  // Setup accounts
  const bank = await accountRepo.create({
    name: 'HNB Checking',
    accountType: 'bank',
    currencyCode: 'LKR',
    openingBalanceMinor: 10000000, // LKR 100,000.00
  });
  const savings = await accountRepo.create({
    name: 'Emergency Vault',
    accountType: 'savings',
    currencyCode: 'LKR',
    openingBalanceMinor: 5000000, // LKR 50,000.00
    includeInAvailableBalance: false,
  });

  const incomeCats = await categoryRepo.list({ kind: 'income' });
  const expenseCats = await categoryRepo.list({ kind: 'expense' });
  const salaryCat = incomeCats.find((c) => c.name === 'Salary');
  const freelanceCat = incomeCats.find((c) => c.name === 'Freelance & Side Income');
  const foodCat = expenseCats.find((c) => c.name === 'Food & Dining');
  const rentCat = expenseCats.find((c) => c.name === 'Housing & Rent');
  const loanCat = expenseCats.find((c) => c.name === 'Loan Repayment');
  assert.ok(salaryCat && freelanceCat && foodCat && rentCat && loanCat);

  // =========================================================================
  // 1. VARIABLE vs RECURRING vs LOAN vs INTERNAL TRANSFER ISOLATION
  // =========================================================================
  // Month 2026-10: Variable food 40,000, Variable freelance 20,000, Transfer 25,000
  await txRepo.createIncomeOrExpense({
    type: 'income',
    accountId: bank.id,
    categoryId: freelanceCat.id,
    amountMinor: 2000000,
    transactionDate: '2026-10-10',
    title: 'Web Audit',
  });
  await txRepo.createIncomeOrExpense({
    type: 'expense',
    accountId: bank.id,
    categoryId: foodCat.id,
    amountMinor: 4000000,
    transactionDate: '2026-10-12',
    title: 'Groceries Oct',
  });
  await txRepo.createInternalTransfer({
    fromAccountId: bank.id,
    toAccountId: savings.id,
    amountMinor: 2500000,
    transactionDate: '2026-10-15',
  });

  // Month 2026-11: Recurring Salary 210,000 (auto_record), Recurring Rent 45,000 (auto_record), Variable food 50,000
  const salaryRule = await recurringRepo.createRule({
    title: 'Monthly Salary',
    type: 'income',
    accountId: bank.id,
    categoryId: salaryCat.id,
    amountMinor: 21000000,
    frequency: 'monthly',
    startDate: '2026-11-25',
    recordingMode: 'auto_record',
  });
  const rentRule = await recurringRepo.createRule({
    title: 'House Rent',
    type: 'expense',
    accountId: bank.id,
    categoryId: rentCat.id,
    amountMinor: 4500000,
    frequency: 'monthly',
    startDate: '2026-11-05',
    recordingMode: 'auto_record',
  });
  await recurringRepo.runAutoRecordSweep('2026-11-26');

  await txRepo.createIncomeOrExpense({
    type: 'expense',
    accountId: bank.id,
    categoryId: foodCat.id,
    amountMinor: 5000000,
    transactionDate: '2026-11-18',
    title: 'Dining Nov',
  });

  // Seed a tracked loan + loan-linked transaction in 2026-11 + unpaid future installments
  const nowIso = new Date().toISOString();
  sqlite
    .prepare(
      `INSERT INTO loans (
        id, direction, counterparty_name, title, linked_account_id,
        principal_minor, outstanding_principal_minor, interest_rate_bps, currency_code,
        start_date, end_date, repayment_frequency, total_installments, status, reminder_enabled,
        notes, created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
      ) VALUES ('loan-1', 'borrowed', 'Commercial Bank', 'Laptop Loan', ?, 12000000, 9000000, 1200, 'LKR', '2026-10-01', NULL, 'monthly', 4, 'active', 1, NULL, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
    )
    .run(bank.id, nowIso, nowIso);
  sqlite
    .prepare(
      `INSERT INTO loan_installments (
        id, loan_id, installment_number, due_date, scheduled_principal_minor, scheduled_interest_minor,
        scheduled_total_minor, paid_amount_minor, status, linked_transaction_id, paid_at, notification_id, notes,
        created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
      ) VALUES
        ('li-1', 'loan-1', 1, '2026-11-20', 2900000, 100000, 3000000, 3000000, 'paid', NULL, ?, NULL, NULL, ?, ?, NULL, 'dirty', 1, NULL, NULL),
        ('li-2', 'loan-1', 2, '2026-12-20', 2900000, 100000, 3000000, 1000000, 'partial', NULL, NULL, NULL, NULL, ?, ?, NULL, 'dirty', 1, NULL, NULL),
        ('li-3', 'loan-1', 3, '2027-01-20', 3000000, 100000, 3100000, 0, 'pending', NULL, NULL, NULL, NULL, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
    )
    .run(nowIso, nowIso, nowIso, nowIso, nowIso, nowIso, nowIso);

  // Insert completed transaction linked to loan-1 in 2026-11 (and debit bank balance to stay reconciled)
  sqlite
    .prepare(
      `INSERT INTO transactions (
        id, account_id, counterparty_account_id, category_id, type, transfer_group_id, transfer_leg,
        amount_minor, currency_code, fx_rate_micros, base_amount_minor, transaction_date, transaction_datetime,
        title, notes, source_name, status, recurring_rule_id, recurring_occurrence_id, savings_goal_id,
        loan_id, loan_installment_id, receipt_uri, receipt_mime_type, is_recurring_generated,
        created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
      ) VALUES ('tx-loan-1', ?, NULL, ?, 'expense', NULL, NULL, 3000000, 'LKR', NULL, NULL, '2026-11-20', ?, 'Laptop Loan #1', NULL, NULL, 'completed', NULL, NULL, NULL, 'loan-1', 'li-1', NULL, NULL, 0, ?, ?, NULL, 'dirty', 1, NULL, NULL);`,
    )
    .run(bank.id, loanCat.id, nowIso, nowIso, nowIso);
  sqlite
    .prepare('UPDATE accounts SET current_balance_minor = current_balance_minor - 3000000 WHERE id = ?;')
    .run(bank.id);

  // Check getMonthlyCashflowSeries
  const cashflow = await analyticsRepo.getMonthlyCashflowSeries({
    fromMonth: '2026-10',
    toMonth: '2026-12',
    currencyCode: 'LKR',
  });
  assert.equal(cashflow.length, 3);

  const oct = cashflow[0];
  assert.equal(oct.month, '2026-10');
  assert.equal(oct.variableIncomeMinor, 2000000);
  assert.equal(oct.variableExpenseMinor, 4000000);
  assert.equal(oct.internalTransferVolumeMinor, 2500000);
  assert.equal(oct.totalIncomeMinor, 2000000);
  assert.equal(oct.totalExpenseMinor, 4000000);

  const nov = cashflow[1];
  assert.equal(nov.month, '2026-11');
  assert.equal(nov.variableIncomeMinor, 0);
  assert.equal(nov.recurringIncomeMinor, 21000000);
  assert.equal(nov.variableExpenseMinor, 5000000); // Strictly excludes Rent (4.5M) AND Loan (3.0M)!
  assert.equal(nov.recurringExpenseMinor, 4500000);
  assert.equal(nov.loanRepaymentExpenseMinor, 3000000);
  assert.equal(nov.totalExpenseMinor, 12500000);

  // Check getCategorySpendHistory excludes loan_id IS NOT NULL & is_recurring_generated = 1 from variableAmountMinor
  const catHist = await analyticsRepo.getCategorySpendHistory({
    fromMonth: '2026-11',
    toMonth: '2026-11',
    currencyCode: 'LKR',
    kind: 'expense',
  });
  const novLoanCat = catHist.find((c) => c.categoryId === loanCat.id);
  const novRentCat = catHist.find((c) => c.categoryId === rentCat.id);
  const novFoodCat = catHist.find((c) => c.categoryId === foodCat.id);
  assert.equal(novLoanCat?.variableAmountMinor, 0);
  assert.equal(novLoanCat?.loanAmountMinor, 3000000);
  assert.equal(novRentCat?.variableAmountMinor, 0);
  assert.equal(novRentCat?.recurringAmountMinor, 4500000);
  assert.equal(novFoodCat?.variableAmountMinor, 5000000);

  // Check getScheduledRecurringCommitments (materialized snooze + extrapolated projected, zero paid/skipped)
  const gymRule = await recurringRepo.createRule({
    title: 'Gym Fee',
    type: 'expense',
    accountId: bank.id,
    categoryId: foodCat.id,
    amountMinor: 600000,
    frequency: 'monthly',
    startDate: '2026-12-28',
    recordingMode: 'manual_confirm',
  });
  await recurringRepo.ensureOccurrencesUpTo('2026-12-31');
  const decGym = (await recurringRepo.getPaymentHistory(gymRule.id))[0];
  assert.ok(decGym);
  await recurringRepo.snoozeOccurrence(decGym.id, '2027-01-03');

  const commitments = await analyticsRepo.getScheduledRecurringCommitments({
    fromDate: '2026-12-01',
    toDate: '2027-02-28',
    currencyCode: 'LKR',
  });
  const janGymSnoozed = commitments.find(
    (c) => c.ruleId === gymRule.id && c.scheduledDate === '2026-12-28',
  );
  assert.equal(janGymSnoozed?.status, 'snoozed');
  assert.equal(janGymSnoozed?.effectiveDueDate, '2027-01-03');
  assert.equal(janGymSnoozed?.occurrenceId, decGym.id);
  // Extrapolated 2027-01-28 & 2027-02-28 should exist with occurrenceId: null
  const janGymExtrap = commitments.find(
    (c) => c.ruleId === gymRule.id && c.scheduledDate === '2027-01-28',
  );
  assert.equal(janGymExtrap?.occurrenceId, null);
  assert.equal(janGymExtrap?.status, 'projected');
  // Paid Nov occurrences for salaryRule & rentRule must NOT appear
  assert.equal(
    commitments.some((c) => c.scheduledDate.startsWith('2026-11')),
    false,
  );

  // Check getActiveLoanCommitments
  const loanComms = await analyticsRepo.getActiveLoanCommitments({
    fromDate: '2026-12-01',
    toDate: '2027-02-28',
    currencyCode: 'LKR',
  });
  assert.equal(loanComms.length, 2);
  assert.equal(loanComms[0].remainingScheduledMinor, 2000000); // 3M - 1M paid
  assert.equal(loanComms[1].remainingScheduledMinor, 3100000);

  // =========================================================================
  // 2. REPORTS & ANALYTICS (DAILY / WEEKLY / MONTHLY / YEARLY + BREAKDOWN)
  // =========================================================================
  for (const granularity of ['daily', 'weekly', 'monthly', 'yearly']) {
    const report = await analyticsRepo.getCashflowReport({
      granularity,
      fromDate: '2026-10-01',
      toDate: '2026-11-30',
      currencyCode: 'LKR',
    });
    const sumIncome = report.reduce((acc, b) => acc + b.totalIncomeMinor, 0);
    const sumExpense = report.reduce((acc, b) => acc + b.totalExpenseMinor, 0);
    const sumTransfer = report.reduce((acc, b) => acc + b.internalTransferVolumeMinor, 0);
    assert.equal(sumIncome, 23000000, `Income mismatch for ${granularity}`);
    assert.equal(sumExpense, 16500000, `Expense mismatch for ${granularity}`);
    assert.equal(sumTransfer, 2500000, `Transfer volume mismatch for ${granularity}`);
  }

  const breakdown = await analyticsRepo.getCategoryBreakdownReport({
    fromDate: '2026-10-01',
    toDate: '2026-11-30',
    currencyCode: 'LKR',
    kind: 'expense',
  });
  assert.equal(
    breakdown.reduce((acc, item) => acc + item.totalMinor, 0),
    16500000,
  );

  // =========================================================================
  // 3. SAVINGS GOALS ATOMICITY, CONSTRAINTS, GROWTH SERIES & ETA
  // =========================================================================
  const goal = await savingsRepo.createGoal({
    name: 'Japan Trip',
    linkedAccountId: savings.id,
    targetAmountMinor: 10000000, // LKR 100,000.00
    monthlyContributionTargetMinor: 2500000, // LKR 25,000.00/mo
    currencyCode: 'LKR',
  });

  // Deposit LKR 25,000 via internal transfer Bank -> Savings (no income/expense inflation)
  const contrib1 = await savingsRepo.recordContribution({
    savingsGoalId: goal.id,
    contributionType: 'deposit',
    amountMinor: 2500000,
    contributionDate: '2026-11-28',
    sourceAccountId: bank.id,
    transferFundsBetweenAccounts: true,
    notes: 'Nov goal funding',
  });
  assert.equal(contrib1.goal.currentSavedMinor, 2500000);
  assert.ok(contrib1.contribution.linkedTransactionId);

  // Verify goal transfer did NOT inflate Nov expense/income
  const novCheck = (
    await analyticsRepo.getMonthlyCashflowSeries({
      fromMonth: '2026-11',
      toMonth: '2026-11',
      currencyCode: 'LKR',
    })
  )[0];
  assert.equal(novCheck.totalExpenseMinor, 12500000);
  assert.equal(novCheck.internalTransferVolumeMinor, 2500000);

  // Pure allocation deposit (no account transfer)
  const contrib2 = await savingsRepo.recordContribution({
    savingsGoalId: goal.id,
    contributionType: 'deposit',
    amountMinor: 2500000,
    contributionDate: '2026-12-01',
  });
  assert.equal(contrib2.goal.currentSavedMinor, 5000000);
  assert.equal(contrib2.contribution.linkedTransactionId, null);

  // Over-withdrawal blocked (current_saved_minor >= 0 guard)
  await assert.rejects(
    () =>
      savingsRepo.recordContribution({
        savingsGoalId: goal.id,
        contributionType: 'withdrawal',
        amountMinor: 6000000,
        contributionDate: '2026-12-02',
      }),
    (err) => err?.code === 'DB_VALIDATION_ERROR',
  );

  // ETA helper: remaining 50k / 25k/mo = 2 months from 2026-12-01 -> 2027-02
  const eta = savingsRepo.estimateGoalCompletion(contrib2.goal, '2026-12-01');
  assert.equal(eta.remainingMinor, 5000000);
  assert.equal(eta.progressBps, 5000);
  assert.equal(eta.monthsNeeded, 2);
  assert.equal(eta.estimatedCompletionMonth, '2027-02');

  const growth = await analyticsRepo.getSavingsGrowthSeries({
    fromMonth: '2026-11',
    toMonth: '2026-12',
    currencyCode: 'LKR',
  });
  assert.equal(growth[0].cumulativeSavedMinor, 2500000);
  assert.equal(growth[1].cumulativeSavedMinor, 5000000);

  const balHist = await analyticsRepo.getAccountBalanceHistory({
    fromDate: '2026-10-01',
    toDate: '2026-12-01',
    currencyCode: 'LKR',
  });
  const latestBal = balHist[balHist.length - 1];
  const liveSnapshot = await analyticsRepo.getAccountBalanceSnapshot('LKR');
  assert.equal(latestBal.totalBalanceMinor, liveSnapshot.totalBalanceMinor);
  assert.equal(latestBal.availableBalanceMinor, liveSnapshot.availableBalanceMinor);
  assert.equal(latestBal.savingsBalanceMinor, liveSnapshot.savingsBalanceMinor);

  // =========================================================================
  // 4. FORECAST SNAPSHOT CACHE & WATERMARK INVALIDATION
  // =========================================================================
  const wm1 = await analyticsRepo.getSourceDataWatermark();
  const savedSnap = await snapshotRepo.saveSnapshot({
    generatedAt: nowIso,
    horizonMonths: 1,
    baseMonth: '2026-12',
    currencyCode: 'LKR',
    startingBalanceMinor: liveSnapshot.totalBalanceMinor,
    projectedIncomeMinor: 21000000,
    projectedExpenseMinor: 11500000,
    projectedNetMinor: 9500000,
    projectedEndingBalanceMinor: liveSnapshot.totalBalanceMinor + 9500000,
    projectedSavingsMinor: 9500000,
    confidenceLevel: 'medium',
    confidenceScoreBps: 7200,
    assumptionsJson: JSON.stringify(['Excluded transfers']),
    breakdownJson: JSON.stringify([]),
    sourceDataWatermark: wm1,
  });
  const cachedHit = await snapshotRepo.getLatestValidSnapshot({
    horizonMonths: 1,
    baseMonth: '2026-12',
    currencyCode: 'LKR',
    sourceDataWatermark: wm1,
  });
  assert.equal(cachedHit?.id, savedSnap.id);

  // Mutate ledger -> watermark changes -> cache misses -> invalidateStaleSnapshots cleans up
  await txRepo.createIncomeOrExpense({
    type: 'expense',
    accountId: bank.id,
    categoryId: foodCat.id,
    amountMinor: 150000,
    transactionDate: '2026-12-01',
    title: 'Lunch',
  });
  const wm2 = await analyticsRepo.getSourceDataWatermark();
  assert.notEqual(wm2, wm1);
  assert.equal(
    await snapshotRepo.getLatestValidSnapshot({
      horizonMonths: 1,
      baseMonth: '2026-12',
      currencyCode: 'LKR',
      sourceDataWatermark: wm2,
    }),
    null,
  );
  const invalidated = await snapshotRepo.invalidateStaleSnapshots(wm2);
  assert.equal(invalidated, 1);

  // Soft-delete goal & verify integrity audit
  await savingsRepo.softDeleteGoal(goal.id);
  assert.equal((await savingsRepo.listGoals()).length, 0);

  const audit = await runIntegrityAudit(adapter);
  assert.equal(audit.passed, true, `Integrity audit failed: ${audit.issues.join('; ')}`);

  console.log(
    JSON.stringify({
      status: 'PASS',
      doubleCountIsolationVerified: true,
      reportsGranularitiesVerified: ['daily', 'weekly', 'monthly', 'yearly'],
      savingsGoalsVerified: true,
      forecastSnapshotsVerified: true,
      auditPassed: audit.passed,
    }),
  );
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

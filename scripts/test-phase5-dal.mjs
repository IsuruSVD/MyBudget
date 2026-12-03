import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const repoRoot = path.resolve(import.meta.dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mybudget-phase5-test-'));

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
  const tsconfigPath = path.join(outDir, 'tsconfig.phase5.json');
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
          path.join(repoRoot, 'src/services/forecasting/**/*.ts').replace(/\\/g, '/'),
          path.join(repoRoot, 'src/services/simulator/**/*.ts').replace(/\\/g, '/'),
          path.join(repoRoot, 'src/services/intelligence/**/*.ts').replace(/\\/g, '/'),
          path.join(repoRoot, 'src/services/sync/**/*.ts').replace(/\\/g, '/'),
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
    createAnalyticsRepository,
    createLoanRepository,
    createSettingsRepository,
    runIntegrityAudit,
  } = require(path.join(distRoot, 'db', 'index.js'));
  const {
    minorToEditableString,
    getSupportedCurrencies,
    assertSingleCurrencyGroup,
    partitionAmountsByCurrency,
  } = require(path.join(distRoot, 'utils', 'currency.js'));
  const { createSyncReadinessService } = require(path.join(
    distRoot,
    'services',
    'sync',
    'index.js',
  ));
  const {
    resolveIntelligenceMode,
    createConfiguredInsightProvider,
  } = require(path.join(distRoot, 'services', 'intelligence', 'index.js'));
  const { generateForecast } = require(path.join(
    distRoot,
    'services',
    'forecasting',
    'index.js',
  ));
  const { computeLoanSchedulePreview, getPeriodsPerYear } = require(path.join(
    distRoot,
    'services',
    'simulator',
    'index.js',
  ));

  const sqlite = new DatabaseSync(':memory:');
  const driver = createNodeSqliteDriver(sqlite);
  const adapter = createDbAdapter(driver);

  await runMigrations([], driver);
  const accountRepo = createAccountRepository(adapter);
  const analyticsRepo = createAnalyticsRepository(adapter);
  const loanRepo = createLoanRepository(adapter);
  const settingsRepo = createSettingsRepository(adapter);
  const syncService = createSyncReadinessService(adapter);

  const bank = await accountRepo.create({
    name: 'Sampath Checking',
    accountType: 'bank',
    currencyCode: 'LKR',
    openingBalanceMinor: 50000000, // LKR 500,000.00
  });

  // =========================================================================
  // 1. BORROWED LOAN (AMORTIZED EMI + DISBURSEMENT + OVERPAYMENT + OVERDUE)
  // =========================================================================
  const borrowedRes = await loanRepo.createLoan({
    direction: 'borrowed',
    counterpartyName: 'Commercial Bank',
    title: 'Solar Panel Loan',
    linkedAccountId: bank.id,
    principalMinor: 120000000, // LKR 1,200,000.00
    interestRateBps: 1200, // 12.00%
    currencyCode: 'LKR',
    startDate: '2026-10-31',
    firstDueDate: '2026-11-30',
    repaymentFrequency: 'monthly',
    totalInstallments: 12,
    scheduleMethod: 'amortized_emi',
    recordDisbursementTransaction: true,
  });
  assert.equal(borrowedRes.installments.length, 12);
  assert.equal(borrowedRes.installments[0].dueDate, '2026-11-30');
  assert.equal(borrowedRes.installments[3].dueDate, '2027-02-28'); // Clamped
  assert.equal(borrowedRes.installments[4].dueDate, '2027-03-30'); // Restored to anchor 30
  assert.equal(
    borrowedRes.installments.reduce((s, i) => s + i.scheduledPrincipalMinor, 0),
    120000000,
  );
  assert.equal(
    borrowedRes.installments.reduce((s, i) => s + i.scheduledInterestMinor, 0),
    7942256,
  );
  assert.ok(borrowedRes.disbursementTransaction);
  assert.equal(borrowedRes.disbursementTransaction.loanId, borrowedRes.loan.id);
  assert.equal((await accountRepo.getById(bank.id)).currentBalanceMinor, 50000000 + 120000000);

  // Overdue refresh on 2026-12-05 marks #1 (2026-11-30) overdue
  const overdueChanges = await loanRepo.refreshOverdueStatuses('2026-12-05');
  assert.equal(overdueChanges, 1);
  assert.equal((await loanRepo.listInstallments(borrowedRes.loan.id))[0].status, 'overdue');

  // Overpayment guard rejects > remaining installment total
  const inst1 = borrowedRes.installments[0];
  await assert.rejects(
    () =>
      loanRepo.recordInstallmentPayment({
        installmentId: inst1.id,
        accountId: bank.id,
        amountMinor: inst1.scheduledTotalMinor + 1,
        paymentDate: '2026-11-30',
      }),
    (err) => err?.code === 'DB_VALIDATION_ERROR',
  );

  // Pay installment #1 in full (10,661,855 -> principal 9,461,855)
  const payBorrowed1 = await loanRepo.recordInstallmentPayment({
    installmentId: inst1.id,
    accountId: bank.id,
    amountMinor: inst1.scheduledTotalMinor,
    paymentDate: '2026-11-30',
  });
  assert.equal(payBorrowed1.installment.status, 'paid');
  assert.equal(payBorrowed1.loan.outstandingPrincipalMinor, 120000000 - 9461855);
  assert.equal(payBorrowed1.transaction.loanId, borrowedRes.loan.id);

  // Duplicate pay on paid installment rejected
  await assert.rejects(
    () =>
      loanRepo.recordInstallmentPayment({
        installmentId: inst1.id,
        accountId: bank.id,
        amountMinor: 1000,
        paymentDate: '2026-12-01',
      }),
    (err) => err?.code === 'DB_DUPLICATE_OCCURRENCE',
  );

  // =========================================================================
  // 2. LENT LOAN (ZERO-INTEREST, 31st CLAMPING, PARTIAL -> SETTLED)
  // =========================================================================
  const lentRes = await loanRepo.createLoan({
    direction: 'lent',
    counterpartyName: 'Kasun Perera',
    title: 'Friend Bridge Loan',
    linkedAccountId: bank.id,
    principalMinor: 10000000, // LKR 100,000.00
    interestRateBps: 0,
    currencyCode: 'LKR',
    startDate: '2024-12-31',
    firstDueDate: '2025-01-31',
    repaymentFrequency: 'monthly',
    totalInstallments: 3,
    recordDisbursementTransaction: true,
  });
  assert.deepEqual(
    lentRes.installments.map((i) => i.dueDate),
    ['2025-01-31', '2025-02-28', '2025-03-31'],
  );
  assert.deepEqual(
    lentRes.installments.map((i) => i.scheduledPrincipalMinor),
    [3333334, 3333333, 3333333],
  );

  // Partial then completing payment on lent #1
  const lentInst1 = lentRes.installments[0];
  const partialLent1 = await loanRepo.recordInstallmentPayment({
    installmentId: lentInst1.id,
    accountId: bank.id,
    amountMinor: 1500000,
    paymentDate: '2025-01-31',
  });
  assert.equal(partialLent1.installment.status, 'partial');
  assert.equal(partialLent1.loan.outstandingPrincipalMinor, 8500000);

  const restLent1 = await loanRepo.recordInstallmentPayment({
    installmentId: lentInst1.id,
    accountId: bank.id,
    amountMinor: 1833334,
    paymentDate: '2025-02-01',
  });
  assert.equal(restLent1.installment.status, 'paid');
  assert.equal(restLent1.loan.outstandingPrincipalMinor, 6666666);

  // Pay #2 and #3 -> loan automatically transitions to 'settled'
  await loanRepo.recordInstallmentPayment({
    installmentId: lentRes.installments[1].id,
    accountId: bank.id,
    amountMinor: 3333333,
    paymentDate: '2025-02-28',
  });
  const finalLentPay = await loanRepo.recordInstallmentPayment({
    installmentId: lentRes.installments[2].id,
    accountId: bank.id,
    amountMinor: 3333333,
    paymentDate: '2025-03-31',
  });
  assert.equal(finalLentPay.loan.status, 'settled');
  assert.equal(finalLentPay.loan.outstandingPrincipalMinor, 0);

  // =========================================================================
  // 3. DOUBLE-COUNT ISOLATION AGAINST analyticsRepository & DEBT SUMMARY
  // =========================================================================
  const cashflow = await analyticsRepo.getMonthlyCashflowSeries({
    fromMonth: '2026-10',
    toMonth: '2026-12',
    currencyCode: 'LKR',
  });
  for (const bucket of cashflow) {
    assert.equal(bucket.variableIncomeMinor, 0);
    assert.equal(bucket.variableExpenseMinor, 0);
  }
  assert.equal(cashflow[0].loanReceiptIncomeMinor, 120000000); // Oct disbursement
  assert.equal(cashflow[1].loanRepaymentExpenseMinor, 10661855); // Nov #1 repayment

  const activeCommitments = await analyticsRepo.getActiveLoanCommitments({
    fromDate: '2026-12-01',
    toDate: '2027-12-31',
    currencyCode: 'LKR',
  });
  assert.equal(activeCommitments.length, 11);

  const debtSummary = await loanRepo.getDebtPositionSummary('LKR');
  assert.equal(debtSummary.activeBorrowedCount, 1);
  assert.equal(debtSummary.activeLentCount, 0); // Settled lent loan excluded from active summary
  assert.equal(debtSummary.totalBorrowedOutstandingMinor, 120000000 - 9461855);
  assert.equal(debtSummary.nextInstallmentDue?.installmentNumber, 2);

  // =========================================================================
  // 4. FIREBASE SYNC READINESS, TOMBSTONES & CONFLICT RESOLUTION
  // =========================================================================
  // Create & soft-delete a temp loan to produce real tombstones
  const tempLoan = await loanRepo.createLoan({
    direction: 'lent',
    counterpartyName: 'Temp Delete',
    title: 'Temp Loan',
    principalMinor: 500000,
    startDate: '2026-12-01',
    repaymentFrequency: 'lump_sum',
  });
  await loanRepo.softDeleteLoan(tempLoan.loan.id);

  const syncStatus = await syncService.getSyncReadinessStatus();
  assert.equal(syncStatus.isOfflineOnly, true);
  assert.equal(syncStatus.cloudConfigured, false);
  assert.ok(syncStatus.deviceId.length > 0);
  assert.ok(syncStatus.totalPendingMutations > 0);
  assert.ok(syncStatus.totalTombstones >= 2); // 1 loan + 1 installment tombstone

  const deltaBatch = await syncService.buildOutboundDeltaBatch({ userIdPlaceholder: 'uid-test' });
  assert.equal(deltaBatch.recordCount, syncStatus.totalPendingMutations);
  const deletedLoanDelta = deltaBatch.records.find(
    (r) => r.table === 'loans' && r.id === tempLoan.loan.id,
  );
  assert.equal(deletedLoanDelta?.operation, 'delete');
  assert.equal(deletedLoanDelta?.firestorePath, `users/uid-test/loans/${tempLoan.loan.id}`);

  // Conflict resolution policy checks
  const tombstoneWins = syncService.previewConflictResolution(
    {
      table: 'loans',
      id: 'x',
      updatedAt: '2026-12-01T10:00:00.000Z',
      deletedAt: null,
      syncVersion: 3,
      deviceId: 'dev-a',
    },
    {
      table: 'loans',
      id: 'x',
      updatedAt: '2026-12-01T10:05:00.000Z',
      deletedAt: '2026-12-01T10:05:00.000Z',
      syncVersion: 2,
      deviceId: 'dev-b',
    },
  );
  assert.equal(tombstoneWins.winner, 'remote');
  assert.equal(tombstoneWins.reason, 'tombstone_precedence');

  const lwwWins = syncService.previewConflictResolution(
    {
      table: 'accounts',
      id: 'a1',
      updatedAt: '2026-12-01T12:00:00.000Z',
      deletedAt: null,
      syncVersion: 1,
      deviceId: 'dev-a',
    },
    {
      table: 'accounts',
      id: 'a1',
      updatedAt: '2026-12-01T11:00:00.000Z',
      deletedAt: null,
      syncVersion: 4,
      deviceId: 'dev-b',
    },
  );
  assert.equal(lwwWins.winner, 'local');
  assert.equal(lwwWins.reason, 'newer_updated_at');

  // markRecordsSynced guards sync_version
  const marked = await syncService.markRecordsSynced([
    { table: 'loans', id: tempLoan.loan.id, syncVersion: 2 },
    { table: 'loans', id: borrowedRes.loan.id, syncVersion: 999 }, // mismatched version -> ignored
  ]);
  assert.equal(marked, 1);

  // =========================================================================
  // 5. MULTI-CURRENCY GUARDS & AI SETTINGS ADAPTER
  // =========================================================================
  assert.deepEqual(
    getSupportedCurrencies().map((c) => c.code),
    ['LKR', 'AUD', 'USD'],
  );
  assert.equal(minorToEditableString(125050, 'AUD'), '1250.50');
  assert.equal(minorToEditableString(1250, 'JPY'), '1250');

  assert.throws(
    () =>
      assertSingleCurrencyGroup([
        { currencyCode: 'LKR', amountMinor: 100 },
        { currencyCode: 'AUD', amountMinor: 200 },
      ]),
    (err) => err?.code === 'DB_CURRENCY_MISMATCH',
  );
  assert.deepEqual(
    partitionAmountsByCurrency([
      { currencyCode: 'LKR', amountMinor: 1000 },
      { currencyCode: 'AUD', amountMinor: 2500 },
      { currencyCode: 'LKR', amountMinor: 500 },
    ]),
    { LKR: 1500, AUD: 2500 },
  );

  const updatedSettings = await settingsRepo.updateSettings({
    primaryCurrency: 'AUD',
    aiInsightsOptIn: false,
  });
  assert.equal(updatedSettings.primaryCurrency, 'AUD');

  const offlineMode = resolveIntelligenceMode(updatedSettings, false);
  assert.equal(offlineMode.activeMode, 'offline_deterministic');

  const forecastSample = generateForecast({
    asOfDate: '2026-12-02',
    generatedAt: '2026-12-02T05:00:00.000Z',
    currencyCode: 'LKR',
    horizonMonths: 1,
    accountSnapshot: await analyticsRepo.getAccountBalanceSnapshot('LKR'),
    monthlyCashflows: cashflow,
    categoryHistory: [],
    scheduledRecurring: [],
    loanCommitments: activeCommitments,
    savingsGoals: [],
    sourceDataWatermark: await analyticsRepo.getSourceDataWatermark(),
  });
  const provider = createConfiguredInsightProvider({ settings: updatedSettings });
  const cards = await provider.generateInsights({
    forecast: forecastSample,
    cloudOptInEnabled: updatedSettings.aiInsightsOptIn,
  });
  assert.ok(cards.length > 0);
  assert.equal(cards.every((c) => c.source === 'offline_rule_engine'), true);

  // =========================================================================
  // 5B. GATE G5 REGRESSION FIXES (QA-G5-01 .. QA-G5-04)
  // =========================================================================
  // QA-G5-04: Non-monthly repayment frequency annual rate math
  assert.equal(getPeriodsPerYear('weekly'), 52);
  assert.equal(getPeriodsPerYear('monthly'), 12);
  assert.equal(getPeriodsPerYear('quarterly'), 4);
  assert.equal(getPeriodsPerYear('yearly'), 1);
  assert.equal(getPeriodsPerYear('lump_sum'), 1);

  const quarterlyFlatPreview = computeLoanSchedulePreview({
    principalMinor: 100000,
    annualInterestRateBps: 1200,
    termMonths: 4,
    repaymentMethod: 'flat_interest',
    periodsPerYear: getPeriodsPerYear('quarterly'),
  });
  assert.equal(quarterlyFlatPreview.totalInterestMinor, 12000);

  const quarterlyLoan = await loanRepo.createLoan({
    direction: 'borrowed',
    counterpartyName: 'Quarterly Lender',
    title: 'Quarterly Flat Loan',
    principalMinor: 100000,
    interestRateBps: 1200,
    currencyCode: 'LKR',
    startDate: '2026-01-15',
    repaymentFrequency: 'quarterly',
    totalInstallments: 4,
    scheduleMethod: 'flat_interest',
  });
  assert.equal(
    quarterlyLoan.installments.reduce((sum, i) => sum + i.scheduledInterestMinor, 0),
    12000,
  );

  // QA-G5-03: Start-date day anchor preserved when firstDueDate is omitted
  const anchoredLoan = await loanRepo.createLoan({
    direction: 'borrowed',
    counterpartyName: 'Anchor Bank',
    title: 'Jan 31 Anchor Loan',
    linkedAccountId: bank.id,
    principalMinor: 400000,
    interestRateBps: 0,
    currencyCode: 'LKR',
    startDate: '2026-01-31',
    repaymentFrequency: 'monthly',
    totalInstallments: 4,
    scheduleMethod: 'zero_interest',
  });
  assert.deepEqual(
    anchoredLoan.installments.map((i) => i.dueDate),
    ['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'],
  );

  // QA-G5-02: updateLoan rejects settled with outstanding > 0; settleLoanEarly waives unpaid installments
  await assert.rejects(
    () => loanRepo.updateLoan(anchoredLoan.loan.id, { status: 'settled' }),
    (err) => err?.code === 'DB_VALIDATION_ERROR',
  );
  await loanRepo.recordInstallmentPayment({
    installmentId: anchoredLoan.installments[0].id,
    accountId: bank.id,
    amountMinor: anchoredLoan.installments[0].scheduledTotalMinor,
    paymentDate: '2026-02-28',
  });
  const balanceBeforeEarlySettle = (await accountRepo.getById(bank.id)).currentBalanceMinor;
  const settledEarly = await loanRepo.settleLoanEarly(anchoredLoan.loan.id);
  assert.equal(settledEarly?.status, 'settled');
  assert.equal(settledEarly?.outstandingPrincipalMinor, 0);
  assert.equal((await accountRepo.getById(bank.id)).currentBalanceMinor, balanceBeforeEarlySettle);
  const settledInstallments = await loanRepo.listInstallments(anchoredLoan.loan.id);
  assert.equal(settledInstallments[0].status, 'paid');
  assert.deepEqual(
    settledInstallments.slice(1).map((i) => i.status),
    ['waived', 'waived', 'waived'],
  );
  assert.equal(await loanRepo.settleLoanEarly('00000000-0000-0000-0000-000000000000'), null);

  // QA-G5-01: softDeleteLoan preserves paid installments & keeps integrityAudit passing
  const partialPaidDeleteLoan = await loanRepo.createLoan({
    direction: 'borrowed',
    counterpartyName: 'Partial Paid Co',
    title: 'Delete With Paid History',
    linkedAccountId: bank.id,
    principalMinor: 200000,
    interestRateBps: 0,
    currencyCode: 'LKR',
    startDate: '2026-03-01',
    repaymentFrequency: 'monthly',
    totalInstallments: 2,
    scheduleMethod: 'zero_interest',
  });
  await loanRepo.recordInstallmentPayment({
    installmentId: partialPaidDeleteLoan.installments[0].id,
    accountId: bank.id,
    amountMinor: partialPaidDeleteLoan.installments[0].scheduledTotalMinor,
    paymentDate: '2026-04-01',
  });
  await loanRepo.softDeleteLoan(partialPaidDeleteLoan.loan.id);
  assert.equal(await loanRepo.getLoanById(partialPaidDeleteLoan.loan.id), null);
  assert.equal(
    (await loanRepo.listLoans()).some((l) => l.id === partialPaidDeleteLoan.loan.id),
    false,
  );
  const inst0Row = sqlite
    .prepare('SELECT status, paid_amount_minor, deleted_at FROM loan_installments WHERE id = ?;')
    .get(partialPaidDeleteLoan.installments[0].id);
  const inst1Row = sqlite
    .prepare('SELECT status, paid_amount_minor, deleted_at FROM loan_installments WHERE id = ?;')
    .get(partialPaidDeleteLoan.installments[1].id);
  assert.equal(inst0Row.status, 'paid');
  assert.equal(inst0Row.paid_amount_minor, partialPaidDeleteLoan.installments[0].scheduledTotalMinor);
  assert.equal(inst0Row.deleted_at, null);
  assert.notEqual(inst1Row.deleted_at, null);

  // =========================================================================
  // 6. EXTENDED INTEGRITY AUDIT (PASS + NEGATIVE DETECTION)
  // =========================================================================
  const audit = await runIntegrityAudit(adapter);
  assert.equal(audit.passed, true, `Integrity audit failed: ${audit.issues.join('; ')}`);
  assert.deepEqual(audit.checks.inconsistentLoans, []);

  // Negative audit test: corrupt loan status='settled' with non-zero outstanding
  sqlite
    .prepare("UPDATE loans SET status = 'settled' WHERE id = ?;")
    .run(borrowedRes.loan.id);
  const badAudit = await runIntegrityAudit(adapter);
  assert.equal(badAudit.passed, false);
  assert.ok(badAudit.checks.inconsistentLoans.includes(borrowedRes.loan.id));

  console.log(
    JSON.stringify({
      status: 'PASS',
      borrowedEmiVerified: true,
      lentPartialAndSettledVerified: true,
      overpaymentAndOverdueVerified: true,
      loanDoubleCountIsolationVerified: true,
      syncReadinessAndConflictVerified: true,
      multiCurrencyAndAiSettingsVerified: true,
      integrityAuditLoansVerified: true,
      gateG5FixesVerified: true,
    }),
  );
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}

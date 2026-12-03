import assert from 'node:assert/strict';
import fs from 'node:fs';
import Module from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const repoRoot = path.resolve(import.meta.dirname, '..');
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mybudget-db-test-'));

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
          // Ignore rollback error if transaction already aborted.
        }
        throw err;
      }
    },
  };
}

try {
  // Compile src/types, src/utils/currency.ts, src/db into temp CommonJS output using repo TypeScript
  const tsconfigPath = path.join(outDir, 'tsconfig.test.json');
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
          paths: { '@/*': [path.join(repoRoot, 'src', '*').replace(/\\/g, '/')] },
        },
        include: [
          path.join(repoRoot, 'src/types/**/*.ts').replace(/\\/g, '/'),
          path.join(repoRoot, 'src/utils/currency.ts').replace(/\\/g, '/'),
          path.join(repoRoot, 'src/utils/index.ts').replace(/\\/g, '/'),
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

  // Resolve @/* aliases and stub expo-sqlite for Node runtime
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
    createSettingsRepository,
    runIntegrityAudit,
    withWriteTransaction,
  } = require(path.join(distRoot, 'db', 'index.js'));

  const sqlite = new DatabaseSync(':memory:');
  const driver = createNodeSqliteDriver(sqlite);
  const adapter = createDbAdapter(driver);

  const accountRepo = createAccountRepository(adapter);
  const categoryRepo = createCategoryRepository(adapter);
  const txRepo = createTransactionRepository(adapter);
  const settingsRepo = createSettingsRepository(adapter);

  // 1. Migrations & idempotency
  const m1 = await runMigrations([], driver);
  assert.equal(m1.currentVersion, 3);
  assert.equal(m1.appliedCount, 4);
  const m2 = await runMigrations([], driver);
  assert.equal(m2.currentVersion, 3);
  assert.equal(m2.appliedCount, 4);

  const tables = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r) => r.name);
  assert.equal(tables.length, 14, `Expected 14 tables, got ${tables.length}: ${tables.join(', ')}`);

  const indexes = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((r) => r.name);
  assert.equal(indexes.length, 38, `Expected 38 indexes, got ${indexes.length}`);

  // Tampered checksum check
  await assert.rejects(
    () =>
      runMigrations(
        [
          {
            version: 1,
            name: 'v001_initial_schema',
            checksum: 'tampered',
            up: async () => {},
          },
        ],
        driver,
      ),
    (err) => err?.code === 'DB_INTEGRITY_MISMATCH',
  );

  // 2. Settings repository
  const initialSettings = await settingsRepo.getSettings();
  assert.equal(initialSettings.primaryCurrency, 'LKR');
  assert.equal(initialSettings.themePreference, 'system');
  const updatedSettings = await settingsRepo.updateSettings({
    themePreference: 'dark',
    monthStartDay: 5,
    notificationsEnabled: false,
  });
  assert.equal(updatedSettings.themePreference, 'dark');
  assert.equal(updatedSettings.monthStartDay, 5);
  assert.equal(updatedSettings.notificationsEnabled, false);
  assert.equal(updatedSettings.syncVersion, 2);
  await assert.rejects(
    () => settingsRepo.updateSettings({ monthStartDay: 31 }),
    (err) => err?.code === 'DB_VALIDATION_ERROR',
  );

  // 3. Accounts & balance snapshots
  const bank = await accountRepo.create({
    name: 'Commercial Bank',
    accountType: 'bank',
    institutionName: 'Commercial Bank PLC',
    accountNumberLast4: '4321',
    currencyCode: 'LKR',
    openingBalanceMinor: 10000000, // LKR 100,000.00
  });
  const cash = await accountRepo.create({
    name: 'Cash Wallet',
    accountType: 'cash',
    currencyCode: 'LKR',
    openingBalanceMinor: 1500000, // LKR 15,000.00
  });
  const savings = await accountRepo.create({
    name: 'Emergency Savings',
    accountType: 'savings',
    currencyCode: 'LKR',
    openingBalanceMinor: 5000000, // LKR 50,000.00
    includeInAvailableBalance: false,
  });

  await assert.rejects(
    () =>
      accountRepo.create({
        name: 'Bad Float Account',
        accountType: 'cash',
        openingBalanceMinor: 100.5,
      }),
    (err) => err?.code === 'DB_VALIDATION_ERROR',
  );

  const totalsBefore = await accountRepo.getBalanceTotals('LKR');
  assert.equal(totalsBefore.totalBalanceMinor, 16500000);
  assert.equal(totalsBefore.availableBalanceMinor, 11500000);
  assert.equal(totalsBefore.savingsBalanceMinor, 5000000);
  assert.equal(totalsBefore.accountCount, 3);

  // 4. Categories & archive/delete guards
  const incomeCats = await categoryRepo.list({ kind: 'income' });
  const expenseCats = await categoryRepo.list({ kind: 'expense' });
  assert.equal(incomeCats.length, 6);
  assert.equal(expenseCats.length, 12);

  const salaryCat = incomeCats.find((c) => c.name === 'Salary');
  const foodCat = expenseCats.find((c) => c.name === 'Food & Dining');
  assert.ok(salaryCat && foodCat);

  const customCat = await categoryRepo.create({
    name: 'Coffee & Tea',
    kind: 'expense',
    iconName: 'cafe-outline',
    colorToken: '#D97706',
  });
  await assert.rejects(
    () =>
      categoryRepo.create({
        name: '  coffee & tea ',
        kind: 'expense',
        iconName: 'cafe-outline',
        colorToken: '#D97706',
      }),
    (err) => err?.code === 'DB_CONSTRAINT_VIOLATION',
  );
  await assert.rejects(
    () => categoryRepo.softDelete(salaryCat.id),
    (err) => err?.code === 'DB_CONSTRAINT_VIOLATION',
  );

  // 5. Transactions: income, expense, internal transfer exclusion, edit & soft delete
  const salaryTx = await txRepo.createIncomeOrExpense({
    type: 'income',
    accountId: bank.id,
    categoryId: salaryCat.id,
    amountMinor: 25000000, // LKR 250,000.00
    transactionDate: '2026-12-01',
    title: 'December Salary',
    sourceName: 'TechknowLK',
  });
  const coffeeTx = await txRepo.createIncomeOrExpense({
    type: 'expense',
    accountId: cash.id,
    categoryId: customCat.id,
    amountMinor: 455075, // LKR 4,550.75
    transactionDate: '2026-12-01',
    title: 'Specialty Coffee',
  });

  // Kind mismatch rejection
  await assert.rejects(
    () =>
      txRepo.createIncomeOrExpense({
        type: 'expense',
        accountId: cash.id,
        categoryId: salaryCat.id,
        amountMinor: 10000,
        transactionDate: '2026-12-01',
        title: 'Invalid Kind',
      }),
    (err) => err?.code === 'DB_CATEGORY_KIND_MISMATCH',
  );

  // Internal transfer Bank -> Savings (LKR 50,000.00)
  const transfer = await txRepo.createInternalTransfer({
    fromAccountId: bank.id,
    toAccountId: savings.id,
    amountMinor: 5000000,
    transactionDate: '2026-12-02',
    notes: 'Monthly reserve',
  });
  assert.equal(transfer.debitLeg.type, 'internal_transfer');
  assert.equal(transfer.debitLeg.transferLeg, 'debit');
  assert.equal(transfer.creditLeg.transferLeg, 'credit');
  assert.equal(transfer.debitLeg.categoryId, null);

  // Same-account transfer rejected
  await assert.rejects(
    () =>
      txRepo.createInternalTransfer({
        fromAccountId: bank.id,
        toAccountId: bank.id,
        amountMinor: 10000,
        transactionDate: '2026-12-02',
      }),
    (err) => err?.code === 'DB_TRANSFER_SAME_ACCOUNT',
  );

  // Period totals strictly exclude internal transfer from income & expense
  const totalsPeriod = await txRepo.getPeriodTotals({
    fromDate: '2026-12-01',
    toDate: '2026-12-31',
    currencyCode: 'LKR',
  });
  assert.equal(totalsPeriod.totalIncomeMinor, 25000000);
  assert.equal(totalsPeriod.totalExpenseMinor, 455075);
  assert.equal(totalsPeriod.netCashflowMinor, 24544925);
  assert.equal(totalsPeriod.internalTransferVolumeMinor, 5000000);

  const monthlySummary = await txRepo.getMonthlySummary({ year: 2026, currencyCode: 'LKR' });
  assert.equal(monthlySummary.length, 1);
  assert.equal(monthlySummary[0].month, '2026-12');
  assert.equal(monthlySummary[0].totalIncomeMinor, 25000000);
  assert.equal(monthlySummary[0].totalExpenseMinor, 455075);

  const searchHits = await txRepo.list({ searchQuery: 'TechknowLK' });
  assert.equal(searchHits.length, 1);
  assert.equal(searchHits[0].id, salaryTx.id);

  // Update coffee expense: move from Cash to Bank and change amount to LKR 5,000.00
  await txRepo.updateIncomeOrExpense(coffeeTx.id, {
    accountId: bank.id,
    amountMinor: 500000,
  });
  const cashAfterMove = await accountRepo.getById(cash.id);
  const bankAfterMove = await accountRepo.getById(bank.id);
  assert.equal(cashAfterMove.currentBalanceMinor, 1500000); // Restored!
  assert.equal(bankAfterMove.currentBalanceMinor, 10000000 + 25000000 - 5000000 - 500000); // 29,500,000

  // Soft-delete internal transfer via credit leg -> reverts BOTH legs and balances
  await txRepo.softDelete(transfer.creditLeg.id);
  const bankAfterDelTransfer = await accountRepo.getById(bank.id);
  const savingsAfterDelTransfer = await accountRepo.getById(savings.id);
  assert.equal(bankAfterDelTransfer.currentBalanceMinor, 10000000 + 25000000 - 500000); // 34,500,000
  assert.equal(savingsAfterDelTransfer.currentBalanceMinor, 5000000);

  // Account with active transactions cannot be soft-deleted
  await assert.rejects(
    () => accountRepo.softDelete(bank.id),
    (err) => err?.code === 'DB_CONSTRAINT_VIOLATION',
  );

  // 6. Atomic rollback test
  const balanceBeforeRollback = (await accountRepo.getById(cash.id)).currentBalanceMinor;
  await assert.rejects(
    () =>
      withWriteTransaction(async (txn) => {
        await txn.runAsync(
          'UPDATE accounts SET current_balance_minor = current_balance_minor + 999999 WHERE id = ?;',
          [cash.id],
        );
        throw new Error('Simulated mid-transaction crash');
      }, driver),
  );
  const balanceAfterRollback = (await accountRepo.getById(cash.id)).currentBalanceMinor;
  assert.equal(balanceAfterRollback, balanceBeforeRollback);

  // 7. SQLite CHECK constraint: unpaid recurring occurrence cannot link a transaction
  assert.throws(() => {
    sqlite
      .prepare(
        `INSERT INTO recurring_rules (
          id, title, type, account_id, category_id, amount_minor, currency_code,
          frequency, interval_count, custom_unit, anchor_day, anchor_month,
          start_date, next_due_date, end_date, recording_mode,
          reminder_enabled, reminder_days_before, reminder_time_local, is_active,
          notes, created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
        ) VALUES ('r1', 'Rent', 'expense', ?, ?, 4500000, 'LKR', 'monthly', 1, NULL, 1, NULL, '2026-12-01', '2026-12-01', NULL, 'manual_confirm', 1, 1, '09:00', 1, NULL, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', NULL, 'dirty', 1, NULL, NULL);`,
      )
      .run(bank.id, foodCat.id);
    sqlite
      .prepare(
        `INSERT INTO recurring_occurrences (
          id, recurring_rule_id, scheduled_date, effective_due_date, snoozed_until_date,
          expected_amount_minor, paid_amount_minor, currency_code, status, idempotency_key,
          linked_transaction_id, notification_id, confirmed_at, skipped_at, notes,
          created_at, updated_at, deleted_at, sync_status, sync_version, last_synced_at, device_id
        ) VALUES ('o1', 'r1', '2026-12-01', '2026-12-01', NULL, 4500000, NULL, 'LKR', 'due', 'r1:2026-12-01', ?, NULL, NULL, NULL, NULL, '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', NULL, 'dirty', 1, NULL, NULL);`,
      )
      .run(salaryTx.id);
  });

  // 8. Integrity Audit
  const audit = await runIntegrityAudit(adapter);
  assert.equal(audit.passed, true, `Integrity audit failed: ${audit.issues.join('; ')}`);
  assert.equal(audit.checks.foreignKeyViolations, 0);
  assert.deepEqual(audit.checks.unbalancedAccounts, []);
  assert.deepEqual(audit.checks.brokenTransferGroups, []);
  assert.equal(audit.checks.unpaidOccurrencesWithTransactions, 0);
  assert.equal(audit.checks.duplicateRecurringPostings, 0);
  assert.deepEqual(audit.checks.floatMonetaryColumns, []);
  assert.equal(audit.checks.floatMonetaryValues, 0);

  const bankRecon = await accountRepo.reconcileAccountBalance(bank.id);
  assert.equal(bankRecon.isBalanced, true);

  console.log(
    JSON.stringify({
      status: 'PASS',
      tables: tables.length,
      indexes: indexes.length,
      seededIncomeCategories: incomeCats.length,
      seededExpenseCategories: expenseCats.length,
      auditPassed: audit.passed,
      bankReconciled: bankRecon.isBalanced,
    }),
  );
} finally {
  fs.rmSync(outDir, { recursive: true, force: true });
}
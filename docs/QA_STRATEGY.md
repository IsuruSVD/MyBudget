# MyBudget — Quality Assurance Strategy & Verification Matrix (MB-007)

**Project:** MyBudget – Personal Finance Management App  
**Organization:** TechknowLK  
**Author / Owner:** `Techknowlk_QA` (Senior Quality Assurance Engineer)  
**Reports To:** `Techknowlk_CEO` & `Techknowlk_PM` (Independent Quality Oversight)  
**Task ID:** `MB-007` (`Phase 01 – Project Foundation`, Priority: `P0`)  
**Canonical Shared Path:** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_QA_STRATEGY.md`  
**Repository Mirror Path:** `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\docs\QA_STRATEGY.md`  
**Version:** `1.0.0`  
**Date:** `2026-12-01`

---

## 1. Purpose, Scope & Independent QA Governance

### 1.1 Quality Objective
Ensure **MyBudget** achieves 100% deterministic financial accuracy, ACID offline SQLite data safety, calendar-safe recurring scheduling, double-count-free forecasting, and responsive one-handed mobile usability across Android (primary) and iOS (compatible) before any milestone gate (`G1`–`G6`) or release sign-off.

### 1.2 Baseline Specifications Under Verification
This strategy establishes traceable verification against all Phase 01 canonical specifications:
- **Project Brief:** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_PROJECT_BRIEF.md`
- **Master Roadmap & Board:** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_PROJECT_BOARD.md`
- **UI/UX Design Spec (`MB-003`):** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_UIUX_DESIGN_SPEC.md`
- **SQLite DB Architecture (`MB-004`):** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_DB_ARCHITECTURE.md`
- **Forecasting & Simulator Spec (`MB-006`):** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_FORECASTING_AI_SPEC.md`

### 1.3 Non-Negotiable QA Rules & Independence
1. **Independent Verification Authority:** `Techknowlk_MobileDev`, `Techknowlk_BackEnd`, and `TechknowLK_AI` cannot self-approve deliverables. Every task moves to `Completed` only after independent QA verification (and CEO sign-off at phase gates).
2. **Evidence Mandatory:** Every pass/fail claim requires reproducible command output, SQLite audit results, unit test vector logs, or viewport inspection evidence.
3. **Standard Bug Severity Classification & Release Gates:**
   - **`CRITICAL`:** Crash, data loss, SQLite corruption, floating-point monetary drift, internal transfer counted as income/expense, unpaid recurring item recorded as completed expense, duplicate recurring posting, or broken ACID rollback. **Blocks phase gate and release.**
   - **`HIGH`:** Major workflow impaired, calendar clamping failure, forecasting double-counting, confidence guard violation, `tsc --noEmit` or `expo export` failure, or WCAG AA contrast / touch-target blocker. **Must fix before phase gate sign-off.**
   - **`MEDIUM`:** Non-critical edge-case defect with an acceptable workaround.
   - **`LOW`:** Minor functional inconsistency or awkward non-blocking interaction.
   - **`COSMETIC`:** Minor alignment, copy typo, or visual polish item without layout clipping.
4. **Gate Standard:** `0` open `CRITICAL` or `HIGH` defects and `100%` passing automated precision/recurrence/forecasting tests at every milestone gate (`G1`–`G6`).

---

## 2. Financial Precision Test Suite Plan

### 2.1 Integer Minor-Currency Arithmetic & Boundary Matrix (`LKR` / `AUD` / `USD` / Multi-Currency)
All monetary values (`*_minor`) must be stored as signed 64-bit SQLite `INTEGER` values and processed in TypeScript as safe integers (`Number.isSafeInteger(v)` within `[-9_007_199_254_740_991, +9_007_199_254_740_991]`), with `bigint` intermediate promotion for multiplication/division.

| Test ID | Scenario / Currency | Input Values | Expected Behavior & Assertion | Severity if Failed |
| :--- | :--- | :--- | :--- | :--- |
| `FIN-01` | Exact decimal string parsing (`LKR`, `AUD`, `USD`) | `"0.01"`, `"19.99"`, `"1,250.50"`, `"1000"`, `"1000.5"` | Deterministic string split produces `1`, `1999`, `125050`, `100000`, `100050` minor units. Never uses `parseFloat(x) * 100` (e.g., `19.99 * 100 === 1998.9999999999998` trap). | `CRITICAL` |
| `FIN-02` | Invalid decimal input rejection | `""`, `"-50.00"`, `"0"`, `"0.00"`, `"12.345"`, `"abc"`, `"NaN"`, `"Infinity"` | Rejected at parser & repository validation with `AppDatabaseError('DB_VALIDATION_ERROR')` (for positive-only amounts); zero partial DB writes. | `HIGH` |
| `FIN-03` | Large ledger safe-integer boundary (`LKR`) | `99_999_999.99` (`9_999_999_999` minor), `1_000_000_000_00` (`1e11`), `Number.MAX_SAFE_INTEGER` overflow attempt | Values `<= Number.MAX_SAFE_INTEGER` preserve exact integer equality across SQLite insert, readback, and UI format (`LKR 99,999,999.99`). Values exceeding `Number.MAX_SAFE_INTEGER` throw `RangeError` / validation failure via `assertSafeMinor()`. | `CRITICAL` |
| `FIN-04` | Multi-currency scale readiness (`LKR`/`AUD`/`USD` scale `2`, future `JPY` scale `0`) | `LKR 125050`, `AUD 125050`, `USD 125050`, `JPY 1250` | Scale exponent `2` formats as `1,250.50`; scale `0` formats as `1,250` (no phantom `.00` or `/ 100`). Cross-currency operations without FX conversion throw `DB_CURRENCY_MISMATCH`. | `HIGH` |
| `FIN-05` | Zero SQLite `REAL` / float column affinity | Inspect `sqlite_master` & `PRAGMA table_info(*)` across all 14 tables | `0` columns of type `REAL` or `FLOAT` anywhere in schema. Every `*_minor`, `*_bps`, and `*_micros` column has `INTEGER` affinity and passes `Number.isSafeInteger()`. | `CRITICAL` |
| `FIN-06` | Negative account balance / overdraft allowance vs non-negative constraints | Expense exceeding `accounts.current_balance_minor` | Account balance goes accurately negative (with UI soft overdraft warning) while `transactions.amount_minor > 0` `CHECK` remains enforced. Savings goals `current_saved_minor >= 0` and loans `0 <= outstanding_principal_minor <= principal_minor` remain strictly bounded. | `HIGH` |

### 2.2 Deterministic Rounding, Basis Points & Apportionment Consistency
Aligned with `MYBUDGET_FORECASTING_AI_SPEC.md` Section 2.2 and Section 8 (`TV-01`, `TV-04`):

| Test ID | Primitive | Test Vectors & Invariants | Expected Result |
| :--- | :--- | :--- | :--- |
| `RND-01` | `divRoundHalfUp(n, d)` | `(5n, 2n)`, `(-5n, 2n)`, `(100n, 3n)`, `(200n, 3n)`, `(1n, 2n)`, `(-1n, 2n)`, `(0n, 7n)` | `3`, `-3`, `33`, `67`, `1`, `-1`, `0`. Throws if `d <= 0n`. Identical across Hermes/JSC/V8. |
| `RND-02` | `applyBps(amountMinor, bps)` | `applyBps(123456, 1500)` (`15.00%`), `applyBps(100000, 8000)` (`80.00%` budget warning), `applyBps(100000, 10000)` | `18518` (`18518.4` -> `18518`), `80000`, `100000`. Uses `BigInt` intermediate so `amountMinor * bps` never overflows IEEE-754 53-bit precision. |
| `RND-03` | `isqrtBigInt(n)` | `0n`, `1n`, `16_666_666_666n`, `10n ** 24n` | `0n`, `1n`, `129099n`, `10n ** 12n`. Must satisfy `r*r <= n < (r+1)*(r+1)` without `Math.sqrt`. |
| `RND-04` | `apportionLargestRemainder(total, weights)` | `total = 4_666_667`, `weights = [3n, 2n, 1n]`; plus equal-remainder tie case `total = 100`, `weights = [1n, 1n, 1n]` | `[2_333_333, 1_555_556, 777_778]` (sum `=== 4_666_667`); tie-break `[34, 33, 33]` (deterministic smallest-index priority, sum `=== 100`). Zero lost/gained minor units. |

### 2.3 Internal Transfer Exclusion & ACID Ledger Integrity
Aligned with `MYBUDGET_DB_ARCHITECTURE.md` Sections 1.1, 4, and 9 (`runIntegrityAudit()`):

| Test ID | Verification Target | Test Scenario | Pass Criteria |
| :--- | :--- | :--- | :--- |
| `TRF-01` | Income & expense exclusion | Seed `Income = 200,000.00`, `Expense = 50,000.00`, plus `Internal Transfer = 75,000.00` (Bank -> Savings). | Dashboard Income = `20,000,000`, Expense = `5,000,000`, Net = `+15,000,000`. Budget utilization = `5,000,000` (excludes transfer). Total Net Worth unchanged; Available vs Savings balances update by `-7,500,000` and `+7,500,000`. |
| `TRF-02` | Paired double-entry symmetry | Create, edit, and soft-delete an internal transfer (`transfer_group_id`). | Exactly `2` rows share `transfer_group_id`: `1` `transfer_leg = 'debit'` (`counterparty_account_id = dest`) and `1` `transfer_leg = 'credit'` (`counterparty_account_id = src`), both with `category_id IS NULL` and `is_recurring_generated = 0`. Soft-delete marks **both** legs `deleted_at` atomically and reverses both balances. |
| `TRF-03` | Same-account transfer guard | Attempt transfer where `sourceAccountId === destinationAccountId`. | Blocked at both SQLite `CHECK (counterparty_account_id != account_id)` and repository (`DB_TRANSFER_SAME_ACCOUNT`). |
| `TRF-04` | Category-kind & type integrity | Attempt `type = 'income'` with expense category, or `internal_transfer` with `category_id != NULL`. | Rejected with `DB_CATEGORY_KIND_MISMATCH` / `DB_CONSTRAINT_VIOLATION`. |
| `ACID-01` | Atomic rollback on mid-operation fault | Inject simulated SQLite error between debit leg insert and destination balance update inside `BEGIN IMMEDIATE`. | Full `ROLLBACK`: `0` partial rows in `transactions`, both `accounts.current_balance_minor` unchanged, `runIntegrityAudit()` returns `ok: true`. |
| `ACID-02` | `runIntegrityAudit()` suite | Run full audit after every Phase `G2`–`G6` integration test batch. | `PRAGMA foreign_key_check` = `0` rows; every account's `opening_balance_minor + SUM(completed ledger deltas) === current_balance_minor`; transfer pairs symmetric; `0` unpaid occurrences linked to transactions; `0` float columns. |

---

## 3. Recurring Payment & Calendar Edge-Case Matrix

### 3.1 Frequency Interval Verification Matrix
All date calculations must use pure civil `(year, month, day)` integer math (`YYYY-MM-DD`, Howard Hinnant epoch-day bijection for day/week stepping; `anchor_day` clamping for month/year stepping) with **zero** `Date` local-timezone/DST offset drift.

| Test ID | `frequency` | `interval_count` / `custom_unit` | Seed `start_date` (`anchor_day`) | Expected Sequence (Next 4–5 Dates) | Verification Focus |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `REC-01` | `daily` | `1` / `null` | `2024-02-28` | `2024-02-29`, `2024-03-01`, `2024-03-02`, `2024-03-03` | Leap day crossing via pure integer day increment |
| `REC-02` | `weekly` | `1` / `null` | `2026-10-28` | `2026-11-04`, `2026-11-11`, `2026-11-18`, `2026-11-25` | Exact `+7` civil days across month boundaries & DST transitions |
| `REC-03` | `monthly` | `1` / `null` | `2025-01-31` (`31`) | `2025-02-28`, `2025-03-31`, `2025-04-30`, `2025-05-31` | Non-leap Feb clamp (`28`) then **restores `31`** in Mar/May |
| `REC-04` | `monthly` | `1` / `null` | `2024-01-31` (`31`) | `2024-02-29`, `2024-03-31`, `2024-04-30`, `2024-05-31` | Leap Feb clamp (`29`) then **restores `31`** in Mar/May |
| `REC-05` | `monthly` | `1` / `null` | `2025-01-30` (`30`) | `2025-02-28`, `2025-03-30`, `2025-04-30`, `2025-05-30` | `30th` anchor recovery after Feb `28` |
| `REC-06` | `monthly` | `1` / `null` | `2024-01-29` (`29`) | `2024-02-29`, `2024-03-29` vs `2025-02-28`, `2025-03-29` | `29th` anchor in leap vs non-leap year |
| `REC-07` | `quarterly` | `1` / `null` (`+3m`) | `2024-11-30` (`30`) | `2025-02-28`, `2025-05-30`, `2025-08-30`, `2025-11-30` | Quarter jump from Nov 30 into non-leap Feb, then restores `30` |
| `REC-08` | `semi_annual` | `1` / `null` (`+6m`) | `2024-08-31` (`31`) | `2025-02-28`, `2025-08-31`, `2026-02-28`, `2026-08-31` | 6-month cycle hitting Feb `28` then restoring Aug `31` |
| `REC-09` | `yearly` | `1` / `null` (`+12m`) | `2024-02-29` (`29`, month `2`) | `2025-02-28`, `2026-02-28`, `2027-02-28`, `2028-02-29` | Leap-day birthday/annual rule restores `Feb 29` in `2028` |
| `REC-10` | `yearly` (century rule) | `1` / `null` | `2099-02-28` vs `2100-02` / `2000-02` | `daysInMonth(2100, 2) === 28`; `daysInMonth(2000, 2) === 29` | Validates Gregorian `(y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0)` |
| `REC-11` | `custom` (`day`) | `10` / `'day'` | `2026-01-25` | `2026-02-04`, `2026-02-14`, `2026-02-24`, `2026-03-06` | Arbitrary `N`-day interval |
| `REC-12` | `custom` (`week`) | `2` / `'week'` | `2026-01-30` | `2026-02-13`, `2026-02-27`, `2026-03-13`, `2026-03-27` | Bi-weekly (`14`-day) interval |
| `REC-13` | `custom` (`month`) | `4` / `'month'` | `2024-10-31` (`31`) | `2025-02-28`, `2025-06-30`, `2025-10-31`, `2026-02-28` | Custom multi-month with `anchor_day = 31` preservation |
| `REC-14` | `custom` (`year`) | `2` / `'year'` | `2024-02-29` (`29`) | `2026-02-28`, `2028-02-29`, `2030-02-28` | Custom multi-year leap-day preservation |
| `REC-15` | Timezone invariance | Device TZ set to `UTC-08:00`, `UTC+00:00`, `UTC+05:30`, `UTC+14:00` | `2025-01-31` | Identical `YYYY-MM-DD` strings in all timezones | Zero off-by-one shift from UTC conversion |

### 3.2 Recording Modes, Lifecycle Actions, Duplicate Prevention & Unpaid Exclusion

| Test ID | Workflow / Guard | Action & Conditions | Expected Result & Invariants |
| :--- | :--- | :--- | :--- |
| `RCL-01` | `manual_confirm` due bill | Occurrence reaches `effective_due_date <= today`. User does **not** confirm. | Occurrence transitions `projected -> due`. `linked_transaction_id` remains `NULL`; `transactions` count = `0`; account balance unchanged; Dashboard completed expense total = `0`; item appears **only** in Upcoming/Due Bills. |
| `RCL-02` | `manual_confirm` -> **Mark Paid** (with edited amount) | User taps `Mark Paid` on `expected_amount_minor = 4_500_000`, overrides `paid_amount_minor = 4_750_000`. | Inside one `BEGIN IMMEDIATE` tx: creates `1` row in `transactions` (`is_recurring_generated = 1`, `recurring_occurrence_id = occ.id`, `amount_minor = 4_750_000`), updates `occ.status = 'paid'`, `confirmed_at`, `linked_transaction_id`, deducts `4_750_000` from account, cancels pending reminder notification, advances rule `next_due_date`. |
| `RCL-03` | `auto_record` sweep on foreground/boot | Rule has `recording_mode = 'auto_record'` with `1` past-due occurrence (`2026-12-01`) and `1` future occurrence (`2027-01-01`) on `today = 2026-12-05`. | Past-due occurrence auto-posts exactly `1` completed transaction (`is_recurring_generated = 1`); future occurrence stays `projected` with `linked_transaction_id = NULL`. |
| `RCL-04` | **Skip** occurrence | User taps `Skip` on a `due` or `projected` bill. | `status = 'skipped'`, `skipped_at` populated, `linked_transaction_id = NULL`, `0` rows added to `transactions`, rule advances to next scheduled date, notification cancelled. |
| `RCL-05` | **Snooze** occurrence | Occurrence `scheduled_date = 2026-12-28` snoozed to `2027-01-03`. | `status = 'snoozed'`, `snoozed_until_date = '2027-01-03'`, `effective_due_date = '2027-01-03'`, `scheduled_date` stays `'2026-12-28'` (so next month's recurrence still anchors to `28`), `linked_transaction_id = NULL`, reminder rescheduled. |
| `RCL-06` | **Duplicate Prevention** (idempotency) | Trigger `materializeOccurrences()` twice; run concurrent `auto_record` sweeps; double-tap `Mark Paid`; relaunch app on same day. | `UNIQUE(recurring_rule_id, scheduled_date)`, `UNIQUE(idempotency_key)` (`<rule_id>:<scheduled_date>`), and `UNIQUE(recurring_occurrence_id)` guarantee at most **1** occurrence per date and **1** posted transaction per occurrence. Second confirm returns graceful no-op or `DB_DUPLICATE_OCCURRENCE` without double-debiting. |
| `RCL-07` | End date & Inactive rule pause | Rule has `end_date = '2026-12-31'` OR `is_active = 0`. | Zero occurrences materialized past `end_date`; paused (`is_active = 0`) rules do not auto-post or generate new due items while historical `paid` transactions remain intact. |
| `RCL-08` | SQLite unpaid-exclusion constraint check | Attempt direct SQLite `INSERT`/`UPDATE` setting `status = 'due'` with non-null `linked_transaction_id` or `status = 'paid'` with `linked_transaction_id IS NULL`. | Rejected at DB layer by SQLite `CHECK` constraint on `recurring_occurrences`. |

---

## 4. Forecasting & Simulator Verification Plan

### 4.1 Double-Counting Prevention Verification
Aligned with `MYBUDGET_FORECASTING_AI_SPEC.md` Sections 3.2, 4.3, and 8 (`TV-02`, `TV-07`, `TV-08`):

| Test ID | Guard Layer | Test Scenario | Pass Criteria |
| :--- | :--- | :--- | :--- |
| `FCT-DC-01` | Layer 1 (`is_recurring_generated` + transfer exclusion) | Seed 3 months (`TV-02`): variable expenses `[40k, 45k, 50k]` (`is_recurring_generated = 0`), paid recurring Rent `[45k, 45k, 45k]` (`is_recurring_generated = 1`), and internal transfers `[25k, 25k, 25k]`. Active Rent rule `45k` + cancelled Gym `6k` + Salary `210k` for `M_1`. | `projectedVariableExpenseMinor === 4_666_667`; `projectedRecurringExpenseMinor === 4_500_000`; `projectedExpenseMinor === 9_166_667` (Rent counted **once**, Gym **0**, Transfers **0**); `excludedInternalTransferVolumeMinor === 7_500_000`. |
| `FCT-DC-02` | Layer 2 (Occurrence status & `effectiveDueDate` routing) | Seed `paid`, `skipped`, `cancelled`, `due` (overdue), and `snoozed` (pushed to `M_1`) occurrences (`TV-07`). | Only `projected`, `due`, and `snoozed` project forward. Overdue `due` lands in `currentMonthRemainder` (`overdueIncludedCount = 1`); `snoozed` lands in `effectiveDueDate` month (`M_1`), never counted in both months. |
| `FCT-DC-03` | Layer 3 (Unlinked manual recurring transition heuristic) | Historical manual expense matches active recurring rule (`same categoryId`, `±5%` amount, `±3 days` of `anchor_day`) while `is_recurring_generated = 0`. | Transition heuristic suppresses historical manual bill from variable baseline and emits `TRANSITION_DEDUP_APPLIED` assumption so user switching an existing bill to a recurring rule sees no double-count. |
| `FCT-DC-04` | Layer 4 (Loan installment isolation — Gate G1 Alignment) | Active `borrowed` loan has both historical `transactions` (`loan_id IS NOT NULL`) and upcoming `loan_installments`. | `IAnalyticsReadRepository` excludes `loan_id IS NOT NULL` from `variableExpenseMinor` / `variableIncomeMinor`; upcoming `LoanCommitmentDTO` adds scheduled loan repayment once only. |

### 4.2 `1 / 3 / 6 / 12`-Month Horizon Invariants, Confidence & Explainability

| Test ID | Verification Target | Test Scenario & Vectors | Expected Invariant / Assertion |
| :--- | :--- | :--- | :--- |
| `FCT-HR-01` | All horizons (`1`, `3`, `6`, `12` months) | Run `generateForecast()` for `horizonMonths ∈ {1, 3, 6, 12}` against identical snapshot. | Output `months.length === horizonMonths`; `1`-month projection equals `M_1` of `3`/`6`/`12`-month projections (prefix consistency). |
| `FCT-HR-02` | Balance continuity invariant | Inspect `startingTotalBalanceMinor`, `currentMonthRemainder`, and `months[0..H-1]`. | `currentMonthRemainder.projectedEndingTotalBalanceMinor === startingTotalBalanceMinor + remainderNetMinor`; for every `i`, `months[i].endingTotalBalanceMinor === prevEnding + months[i].projectedIncomeMinor - months[i].projectedExpenseMinor`. |
| `FCT-HR-03` | Current-month remainder stub guard (`TV-08`) | `asOfDate = 2026-12-15`, baseline `60k`, `mtdVariableExpenseMinor ∈ {20k, 55k, 75k}`. | Stub variable expense = `30,966.00` (`3_096_600`), `5,000.00` (`500_000`), and `0` respectively (never negative, never exceeds remaining baseline). |
| `FCT-HR-04` | Outlier Winsorization (`TV-03`) & Category Apportionment (`TV-04`) | 6-month series `[40k, 41k, 42k, 43k, 44k, 150k]`; category weights `[3n, 2n, 1n]`. | `150k` spike clamped to `63,750.00` (`6_375_000`) with `OUTLIER_DAMPENED` assumption; `SUM(categoryForecasts) === projectedVariableExpenseMinor` exactly (`4_666_667`). |
| `FCT-HR-05` | Sporadic variable income & YoY seasonality | Variable income active in `< 50%` of months (`1/6` months); separate test with `>= 12` months history. | Sporadic variable income applies `50%` certainty factor (`5000 bps`); `>= 12` months enables `30/70` YoY seasonality blend cleanly without float math. |
| `FCT-CNF-01` | Confidence tiers & hard guards (`TV-05`) | (a) `K = 6` low CV (`307 bps`), `H = 1`, recurring covered; (b) `K = 2` same low CV (`score = 8000 bps`); (c) `K = 0` empty ledger. | (a) `totalScoreBps = 10000` -> `'high'` (`"High"`); (b) `CONFIDENCE_GUARD_APPLIED` forces `'medium'` (`"Medium"`) because `K < 3`; (c) `'low'` (`"Low"`) because `K === 0`. |
| `FCT-EXP-01` | Explainability & UI DTO parity | Map `ForecastResult` via `toDashboardForecastCardDTO()`. | `methodologySteps.length > 0`, `assumptionsSummary` human-readable, `confidence_level` mapped `'high'|'medium'|'low'` -> `'High'|'Medium'|'Low'`, `projected_remaining_minor === M_1.projectedNetMinor` distinct from `projected_ending_balance_minor`. |

### 4.3 Financial Future Simulator (`MB-025`) What-If Verification

| Test ID | Adjustment Type | Test Case | Expected Behavior & Invariants |
| :--- | :--- | :--- | :--- |
| `SIM-01` | Baseline parity & DB immutability | Run simulator with `adjustments = []`; inspect SQLite `transactions`, `accounts`, `loans`, `recurring_rules` row hashes before/after. | Simulated series equals baseline `1:1` (`endingBalanceDeltaMinor === 0`); zero SQLite mutations. |
| `SIM-02` | `salary_change` & `expense_delta` | `+25,000` salary delta; `-100,000` expense reduction exceeding `40,000` baseline variable spend. | Income increases cleanly per month; expense delta clamps category/variable spend at `>= 0` (never produces negative expense). |
| `SIM-03` | `savings_contribution` | Monthly `savings_contribution = +20,000` with active Savings Goal. | `totalBalance` (net worth) preserved relative to unspent cash, `availableBalance` decreases by `20k/mo`, `savingsPool` increases by `20k/mo`, and goal ETA month shifts earlier accurately. |
| `SIM-04` | `new_loan` integer amortization (`TV-09`) | Borrowed `1,200,000.00` (`120_000_000`), `12.00%` (`1200 bps`), `12` months. | `EMI = 10_661_855`; Month 1 `principal = 9_461_855`, `interest = 1_200_000`; Month 12 `principal = 10_556_288`, `interest = 105_563`, `remaining = 0`; `SUM(principal) === 120_000_000` and `SUM(interest) === 7_942_256` exact. |
| `SIM-05` | `recurring_addition` & `large_planned_purchase` (`TV-10`) | Starting balance `50k`, `+15k/mo` net, `90k` purchase in `M_2`. | `M_1 = 65k`, `M_2 = -10k` (`NEGATIVE_BALANCE_RISK` critical flag emitted, `deficitMonths = [M_2]`), `M_3 = +5k`, `lowestSimulatedBalanceMinor = -10k`, `endingBalanceDeltaMinor = -90k`. |

---

## 5. Mobile UI/UX & Build Verification Gates

### 5.1 Theme Switching & WCAG 2.1 AA Contrast Matrix
Aligned with `MYBUDGET_UIUX_DESIGN_SPEC.md` Section 2:

| Gate ID | Check Area | Verification Criteria |
| :--- | :--- | :--- |
| `UI-THM-01` | 3-Way Theme Modes (`system`, `light`, `dark`) | Switching in Settings persists `app_settings.theme_preference` to SQLite, updates Zustand immediately in-place (zero navigation reset, zero splash flash), follows OS color scheme when set to `system`, adapts `expo-status-bar` icons (`dark` on Light, `light` on Dark), and matches Android nav bar background to `bgSurface`. |
| `UI-THM-02` | Semantic Token Alignment | `src/theme/tokens.ts` exports exact `ThemeColors`, `ThemeSpacing`, `ThemeRadius`, `ThemeTokens` matching `MYBUDGET_UIUX_DESIGN_SPEC.md` Section 2.2–2.3 (`bgCanvas`, `bgSurface`, `bgSurfaceElevated`, `bgSurfaceMuted`, `textPrimary`, `textSecondary`, `textMuted`, `textOnBrand`, `brandPrimary`, `income`, `expense`, `warning`, `info`, `transfer`, `forecast`, `borderSubtle`, `borderStrong`, `overlayScrim`). |
| `UI-THM-03` | WCAG 2.1 AA Contrast & Visual Isolation | Normal text `>= 4.5:1`, large text/icons/charts `>= 3.0:1` in both Light & Dark modes. Dark `bgSurfaceMuted` (`#1E293B`) labels use `textSecondary` (`#CBD5E1`) where needed for glare legibility. No state relies on color alone: `+` / `-` / `⇄` prefixes, `"Transfer • Excluded from totals"`, dashed `"Scheduled"`/`"Due"` bill borders, and `"Projected"` forecast badges are all present. |

### 5.2 One-Handed Ergonomics, Touch Targets & Viewport Matrix
Aligned with `MYBUDGET_UIUX_DESIGN_SPEC.md` Sections 1.2, 3.2, 7, and 8.1:

| Viewport Class | Target Widths | Horizontal Gutter | Mandatory QA Layout & Overflow Checks |
| :--- | :--- | :--- | :--- |
| **Compact Android** | `360px` | `16px` | 2-col KPI cards (`gap: 10px`), `monoAmountMd` auto-scales (`minimumFontScale={0.85}`), `10.5px` tab labels, zero horizontal scroll, zero clipped `LKR 99,999,999.00` values. |
| **Standard iOS / Android** | `375px` – `390px` | `16px` | 2-col KPI cards (`gap: 12px`), `monoAmountLg` (`20–22px`), bottom tab bar (`64px` + safe area inset) with 5 thumb-zone slots (`Home`, `Activity`, `+`, `Accounts`, `More`). |
| **Large Android / Pro Max** | `412px` – `430px` | `20px` | 2-col KPI cards (`gap: 14px`), no awkward stretched charts or misaligned tabular numerals (`fontVariant: ['tabular-nums']`). |

Additional Mobile UX Gates:
- **Touch Targets (`UI-ERG-01`):** Every tappable button, tab item, quick-date chip, and row action meets `>= 48×48dp` (Android) / `>= 44×44pt` (iOS) hit area (`hitSlop` verified where icon visual is smaller).
- **Keyboard & Form Reachability (`UI-ERG-02`):** Transaction, Transfer, Account, Budget, and Goal forms wrap inputs in `KeyboardAvoidingView` + `ScrollView` (`keyboardShouldPersistTaps="handled"`); primary Save CTA remains reachable above the soft keyboard.
- **Charts & Reduce Motion (`UI-CHT-01`):** Charts render cleanly on Android & iOS via verified library without native crash; dashed/55% opacity projected bars visually separate from solid actuals; `AccessibilityInfo.isReduceMotionEnabled()` disables mount animations when active.

### 5.3 TypeScript, Lint & Expo Build Verification Gates
All build checks MUST execute against the canonical repository **`C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget`**:

| Gate ID | Command / Check | Pass Criteria | Target Phases |
| :--- | :--- | :--- | :--- |
| `BLD-01` | `npx tsc --noEmit` | Exit code `0` (`0` errors) under `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitReturns: true`, `noFallthroughCasesInSwitch: true`. | Every Gate (`G1`–`G6`) |
| `BLD-02` | `npm run lint` (`expo lint`) | Exit code `0` (`0` lint errors). | `G1`–`G6` |
| `BLD-03` | `npx expo export --platform android` & `--platform ios` | Clean JS/asset bundle export with zero unresolved imports, zero missing font/image assets, and verified `app.json` plugins (`expo-router`, `expo-sqlite`, `expo-notifications`). | `G1` (smoke once dependencies installed), `G2`–`G6` |
| `BLD-04` | Automated Unit/Integration Suite (`Jest` / Node test runner) | `100%` pass on `FIN-*`, `RND-*`, `TRF-*`, `ACID-*`, `REC-*`, `RCL-*`, `FCT-*`, `SIM-*` (`TV-01`–`TV-10` included). | `G2`–`G6` |
| `BLD-05` | Android APK / EAS Preview Build & iOS Config Check | Installable Android build artifact verified on Android viewport/emulator + iOS bundle & config verified. | `G6` (`MB-038`) |

---

## 6. Phase 01 Exit Criteria & Independent Gate `G1` (`MB-008`) Sign-Off Checklist

Gate `G1` marks completion of **Phase 01 – Project Foundation** and authorizes Phase 02 implementation (`MB-009`–`MB-014`).

### 6.1 Mandatory Phase 01 Exit Criteria

| Criterion ID | Gate Requirement | Verification Method | Required Owner / Evidence |
| :--- | :--- | :--- | :--- |
| `G1-01` | **Deliverable Completeness & Mirroring** | Verify `MB-002`, `MB-003`, `MB-004`, `MB-005`, `MB-006`, `MB-007` are all delivered and mirrored inside `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget` (`PROJECT_BOARD.md`, `docs/UIUX_DESIGN_SPEC.md`, `docs/DB_ARCHITECTURE.md`, `docs/FORECASTING_AI_SPEC.md`, `docs/QA_STRATEGY.md`). | `Techknowlk_PM` + `Techknowlk_QA` |
| `G1-02` | **UX Token ↔ Mobile Theme Alignment** | Verify `src/theme/tokens.ts` and `ThemeContext` in `MyBudget` implement exact `MB-003` token keys (`ThemePreference`, `ResolvedTheme`, semantic colors, spacing, radius) with Light/Dark/System support. | `Techknowlk_UXUI` + `Techknowlk_MobileDev` + `Techknowlk_QA` |
| `G1-03` | **DB Schema ↔ Mobile & AI DTO Alignment** | Verify `src/types/domain.ts`, `repositories.ts`, and `analytics.ts` align 1:1 with `MB-004` & `MB-006`, including excluding `loan_id IS NOT NULL` from variable spending averages (`IAnalyticsReadRepository`) and mapping confidence casing (`'high'|'medium'|'low'` <-> `'High'|'Medium'|'Low'`). | `Techknowlk_BackEnd` + `TechknowLK_AI` + `Techknowlk_MobileDev` |
| `G1-04` | **Clean Expo/TS Foundation Build in `MyBudget`** | Run `npm install` (if pending) and `npx tsc --noEmit` inside `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget` -> **0 errors**; verify charting library compatibility and `app.json` plugins (`expo-router`, `expo-sqlite`, `expo-notifications`). | `Techknowlk_MobileDev` + `Techknowlk_QA` |
| `G1-05` | **Non-Negotiable Rules Embedded in Specs & Code Skeleton** | Confirm integer minor-unit helpers (`parseDecimalToMinor`, `formatMinorCurrency`), zero `REAL` financial columns, transfer exclusion rules, unpaid occurrence `CHECK` constraints, and `anchor_day` clamping rules are documented and reflected in foundation types. | `Techknowlk_QA` |

### 6.2 QA Pre-Gate `G1` Baseline Observation (Logged `2026-12-01`)
During `MB-007` inspection of `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget`:
- `docs/` contains `DB_ARCHITECTURE.md`, `FORECASTING_AI_SPEC.md`, and `UIUX_DESIGN_SPEC.md` (and now `QA_STRATEGY.md`).
- `src/` subdirectories (`components`, `db`, `services`, `store`, `theme`, `types`, `utils`) and `node_modules/` are not yet populated in `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget` (active `MB-005` work is pending sync from `MyBudget_app` per CEO repository directive).
- Running `npx tsc --noEmit` in `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget` currently exits `1` because `node_modules/` is absent.
- **QA Gate Condition:** `MB-008` (Gate `G1`) **MUST NOT** be signed off until `MB-005` source files and dependencies are synced into `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget` and `Techknowlk_QA` independently verifies `npx tsc --noEmit` = `0` errors and token/DTO parity (`G1-02`, `G1-03`, `G1-04`).

### 6.3 Independent QA Sign-Off Template (Used at `G1`–`G6`)
```markdown
- Gate: G[1-6] | Phase: [01-06] | Date: YYYY-MM-DD | Reviewer: Techknowlk_QA
- Repo Verified: C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget
- Build Checks: `npx tsc --noEmit` [PASS/FAIL] | `npm run lint` [PASS/FAIL] | `expo export` [PASS/FAIL]
- Financial & DB Checks: `runIntegrityAudit()` [PASS/FAIL] | Minor-Unit & Transfer Suites [PASS/FAIL]
- Recurrence & Calendar Checks: Clamping / Leap-Year / Idempotency / Unpaid Guard [PASS/FAIL]
- Forecasting & Simulator Checks: `TV-01`–`TV-10` [PASS/FAIL]
- Mobile UI/UX Checks: Light/Dark/System [PASS/FAIL] | 360px/390px/430px Viewports [PASS/FAIL]
- Open Defects: CRITICAL = [0], HIGH = [0], MEDIUM = [N], LOW = [N]
- QA Decision: [APPROVED FOR NEXT PHASE / BLOCKED — REASONS]
```

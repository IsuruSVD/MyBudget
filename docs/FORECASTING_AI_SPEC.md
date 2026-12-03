# MyBudget — Financial Forecasting Engine, Future Simulator & AI Architecture Specification

**Project:** MyBudget – Personal Finance Management App  
**Task ID:** `MB-006` (Phase 01: Project Foundation)  
**Owner:** `TechknowLK_AI` (AI & Financial Analytics Engineer)  
**Reviewers / Consumers:** `Techknowlk_BackEnd`, `Techknowlk_MobileDev`, `Techknowlk_UXUI`, `Techknowlk_QA`, `Techknowlk_PM`, `Techknowlk_CEO`  
**Canonical Shared Spec:** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_FORECASTING_AI_SPEC.md`  
**Repository Mirror:** `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\docs\FORECASTING_AI_SPEC.md`  
**Aligned With:**
- `MYBUDGET_PROJECT_BRIEF.md` (v2026-12-01)
- `MYBUDGET_DB_ARCHITECTURE.md` (`src/types/domain.ts`, `src/types/repositories.ts`, `src/types/analytics.ts`, `forecast_snapshots`)
- `MYBUDGET_UIUX_DESIGN_SPEC.md` (Section 4.1 Dashboard Forecast Card, Section 7.3 Chart Guidelines, Section 8.2 Handoff)

**Date:** 2026-12-01  
**Status:** `Review` (Phase 01 Deliverable)

---

## 1. Purpose, Scope & Non-Negotiable Financial Invariants

This document defines the deterministic mathematical specification, TypeScript service contracts, explainability schemas, scenario simulation formulas, and modular AI integration architecture for **Module G (Financial Forecasting)** and **Module K (Financial Future Simulator)** of **MyBudget**.

### 1.1 Ownership & Module Boundaries

| Component | Owner | Module Location (`MyBudget`) | Responsibility |
| :--- | :--- | :--- | :--- |
| Read-Only Analytics Queries & Snapshot Cache | `Techknowlk_BackEnd` | `src/db/repositories/analyticsRepository.ts` | Provides `IAnalyticsReadRepository` & `IForecastSnapshotRepository` DTOs in integer minor units. |
| Forecasting Engine & Calendar Projection | `TechknowLK_AI` | `src/services/forecasting/*` | Pure deterministic 1/3/6/12-month projection, double-count prevention, confidence scoring, explainability. |
| Future Scenario Simulator | `TechknowLK_AI` | `src/services/simulator/*` | Pure deterministic what-if simulation over baseline forecasts (zero ledger mutation). |
| Intelligence / Narration Adapter | `TechknowLK_AI` | `src/services/intelligence/*` | Offline template narrator + pluggable opt-in cloud LLM insight interface. |
| Forecast & Simulator UI / Charts | `Techknowlk_MobileDev` + `Techknowlk_UXUI` | `app/(tabs)/*`, `src/components/*` | Renders Dashboard Forecast Card, Forecast Breakdown, Assumptions Modal, and Interactive Simulator. |
| Math & Edge-Case Verification | `Techknowlk_QA` | `__tests__/forecasting/*` | Independently validates unit test vectors (`TV-01`–`TV-10`) and invariants. |

### 1.2 Non-Negotiable Engineering Rules

1. **Integer Minor-Unit Precision Only (`MinorAmount`):** Every monetary input, intermediate accumulator, category apportionment, loan amortization payment, and forecast output MUST use **integer minor currency units** (e.g., `LKR 1,250.50` = `125050` cents/paisa). Floating-point `number` arithmetic (`+`, `-`, `*`, `/` producing decimals) is strictly banned from monetary sums and balances.
2. **Double-Counting Prevention:** Historical variable averages MUST ONLY consume completed transactions where `is_recurring_generated = 0` (and `loan_id IS NULL`). Scheduled recurring items and loan installments are projected forward strictly from `recurring_occurrences` / `recurring_rules` and `loan_installments`.
3. **Internal Transfer Exclusion:** Transactions with `type = 'internal_transfer'` MUST NEVER enter income, expense, or category spending baselines. (Transfers into savings accounts affect `availableBalanceMinor` vs `savingsBalanceMinor` splits, never net worth or income/expense.)
4. **Unpaid & Cancelled Item Isolation:** Recurring occurrences with `status IN ('projected', 'due', 'snoozed', 'skipped', 'cancelled')` NEVER enter historical completed averages. Only `projected`, `due`, and `snoozed` occurrences enter forward commitments; `skipped`, `cancelled`, and `voided` items are excluded from forward projections.
5. **Civil Calendar Safety:** All recurrence extrapolation and month stepping MUST operate on pure civil `(year, month, day)` tuples (`YYYY-MM-DD`, `YYYY-MM`) with `anchor_day` clamping (`29/30/31` -> Feb `28/29`) and leap-year rules — never local-timezone `Date` timestamp offsets.
6. **100% Offline-First Determinism:** Core forecasting and scenario simulation execute entirely on-device with zero network dependency. Given identical `IAnalyticsReadRepository` inputs and `asOfDate`, outputs MUST be byte-identical across Android and iOS JS runtimes.
7. **Zero Ledger Pollution:** Forecasting and simulation modules are strictly read-only pure functions. Only the derived `forecast_snapshots` cache table may store generated forecast metadata, keyed by `sourceDataWatermark`.

---

## 2. Integer Arithmetic, Rounding & Civil Calendar Primitives

All forecasting and simulation modules share deterministic integer math utilities in `src/services/forecasting/integerMath.ts` and civil calendar utilities in `src/services/forecasting/calendarMath.ts` (conforming to `tsconfig.json` `strict: true` and `noUncheckedIndexedAccess: true`).

### 2.1 Integer Types & Safe-Integer Guards

- `MinorAmount = number`: Signed safe integer (`Number.isSafeInteger(v)`). Valid range: `[-9_007_199_254_740_991, +9_007_199_254_740_991]` (exceeds `LKR 90 trillion`, safe in JS and SQLite 64-bit `INTEGER`).
- `Bps = number`: Integer basis points where `10_000 = 100.00%`, `1_000 = 10.00%`, `1 = 0.01%`.
- `Micros = number`: Integer millionths where `1_000_000 = 1.000000` (for future multi-currency FX).
- Intermediate products (such as `amountMinor * weight` or `principalMinor * rateBps`) MUST be promoted to `bigint` before division, then narrowed back via `assertSafeMinor(Number(result))`.

### 2.2 Deterministic Rounding Rules

1. **Symmetric Half-Up Integer Division (`divRoundHalfUp(numerator: bigint, denominator: bigint): number`):**
   - Precondition: `denominator > 0n`.
   - Formula:
     $$\text{sign} = \begin{cases} -1 & \text{if } n < 0 \\ 1 & \text{otherwise} \end{cases}, \qquad q = \text{sign} \cdot \left\lfloor \frac{2|n| + d}{2d} \right\rfloor$$
   - Examples: `5 / 2 -> 3`, `-5 / 2 -> -3`, `100 / 3 -> 33`, `200 / 3 -> 67`.
2. **Basis Points Application (`applyBps(amountMinor: MinorAmount, bps: Bps): MinorAmount`):**
   - `divRoundHalfUp(BigInt(amountMinor) * BigInt(bps), 10_000n)`.
3. **Integer Square Root (`isqrtBigInt(n: bigint): bigint`):**
   - Uses Newton-Raphson integer convergence (`x_{k+1} = (x_k + n / x_k) >> 1n`), guaranteeing exact $\lfloor \sqrt{n} \rfloor$ with zero `Math.sqrt` floating-point drift when computing standard deviation and Coefficient of Variation (`CV_bps`).
4. **Largest Remainder Apportionment (`apportionLargestRemainder(targetTotal: MinorAmount, weights: readonly bigint[]): MinorAmount[]`):**
   - Used whenever category-level variable forecasts or zero-interest splits must sum **exactly** to the parent total without losing or gaining 1 minor unit.
   - Computes integer floors $\lfloor T \cdot w_i / \sum w \rfloor$, then distributes the remaining $T - \sum \text{floor}_i$ units `+1` at a time in descending order of exact remainder $(T \cdot w_i) \bmod \sum w$ (tie-breaking deterministically by smallest array index `i`).

### 2.3 Civil Calendar Math (`calendarMath.ts`)

Aligned 1:1 with `MYBUDGET_DB_ARCHITECTURE.md` Section 5.1:

- **`isLeapYear(year)`:** `(year % 4 === 0 && year % 100 !== 0) || (year % 400 === 0)`.
- **`daysInMonth(year, month)`:** Feb = `29` if leap else `28`; `{4, 6, 9, 11}` = `30`; all others = `31`.
- **`daysFromCivil(y, m, d)` / `civilFromDays(epochDay)`:** Howard Hinnant's pure integer civil-to-epoch-day bijections (zero `Date` timezone/DST errors) used for `daily`, `weekly`, and `custom(day | week)` intervals.
- **Month-End Clamping (`addMonthsClamped(year, month, anchorDay, deltaMonths)`):**
  - Always preserves `anchorDay` from the rule (`1..31`) rather than stepping from a previously clamped day:
    $$\text{targetDay} = \min(\text{anchorDay}, \text{daysInMonth}(\text{targetYear}, \text{targetMonth}))$$
  - Example: `startDate = 2024-01-31` (`anchorDay = 31`) $\rightarrow$ `2024-02-29` $\rightarrow$ `2024-03-31` $\rightarrow$ `2024-04-30`; `2025-01-31` $\rightarrow$ `2025-02-28` $\rightarrow$ `2025-03-31`.
  - Yearly leap day (`2024-02-29`, `anchorDay = 29`, `anchorMonth = 2`) $\rightarrow$ `2025-02-28` $\rightarrow$ `2028-02-29`.

---

## 3. Input Data Contracts & Cross-Team DTO Alignment

### 3.1 Consumed Backend Interfaces (`IAnalyticsReadRepository`)

The forecasting engine consumes **only** the read-only contracts defined by `Techknowlk_BackEnd` in `src/types/analytics.ts`:

| Backend Method | Consumed Fields | Purpose in Forecasting Engine |
| :--- | :--- | :--- |
| `getAccountBalanceSnapshot(currencyCode)` | `totalBalanceMinor`, `availableBalanceMinor`, `accounts[]` | Derives `startingTotalBalanceMinor`, `startingAvailableBalanceMinor`, and `startingSavingsBalanceMinor` (`accountType === 'savings'`). |
| `getMonthlyCashflowSeries({ fromMonth, toMonth, currencyCode })` | `variableIncomeMinor`, `variableExpenseMinor`, `recurringIncomeMinor`, `recurringExpenseMinor`, `internalTransferVolumeMinor`, `completedTransactionCount` | Computes historical variable baselines (lookback up to 18 months for WMA + optional seasonality) and reports excluded internal transfers. |
| `getCategorySpendHistory({ fromMonth, toMonth, currencyCode, kind })` | `categoryId`, `categoryName`, `month`, `variableAmountMinor`, `recurringAmountMinor` | Computes per-category variable expense proportions and detects recurring-covered categories. |
| `getScheduledRecurringCommitments({ fromDate, toDate, currencyCode })` | `ruleId`, `occurrenceId`, `title`, `type`, `categoryId`, `scheduledDate`, `effectiveDueDate`, `expectedAmountMinor`, `status` | Supplies forward unpaid recurring income & expenses (`projected`, `due`, `snoozed`) including extrapolated occurrences (`occurrenceId === null`). |
| `getActiveLoanCommitments({ fromDate, toDate, currencyCode })` | `loanId`, `installmentId`, `direction`, `title`, `dueDate`, `remainingScheduledMinor`, `status` | Adds `borrowed` repayment obligations to future commitments (`lent` receivables tracked separately unless enabled). |
| `getActiveSavingsGoalTargets(currencyCode)` | `goalId`, `name`, `remainingToGoalMinor`, `monthlyContributionTargetMinor`, `targetDate` | Computes planned monthly goal allocations and baseline goal ETA estimates. |
| `getSourceDataWatermark()` | `string` | Cache validation key for `IForecastSnapshotRepository`. |

### 3.2 Gate G1 Alignment Notes (BackEnd & MobileDev/UXUI)

1. **Loan-Linked Transaction Exclusion (`Techknowlk_BackEnd`):**
   - In `MonthlyCashflowBucketDTO` and `CategoryMonthlySpendDTO`, completed transactions with `loan_id IS NOT NULL` (repayments of tracked loans) MUST NOT be folded into `variableExpenseMinor` / `variableIncomeMinor` when active `loan_installments` exist for those loans, otherwise historical loan repayments would be averaged alongside forward `LoanCommitmentDTO` installments.
   - **Recommended alignment for `MB-023`:** Exclude `loan_id IS NOT NULL` from `variableIncomeMinor` / `variableExpenseMinor` (or add `loanRepaymentExpenseMinor` / `loanReceiptIncomeMinor` informational fields) in `IAnalyticsReadRepository`.
2. **Confidence Level Casing (`Techknowlk_BackEnd` vs `Techknowlk_UXUI`):**
   - SQLite `forecast_snapshots.confidence_level` stores lowercase `'high' | 'medium' | 'low'`.
   - `MYBUDGET_UIUX_DESIGN_SPEC.md` Section 4.1 displays `'High' | 'Medium' | 'Low'`.
   - `ForecastResult` preserves `confidenceLevel: 'high' | 'medium' | 'low'` for DB compatibility and exposes `confidenceLabel: 'High' | 'Medium' | 'Low'` plus `toDashboardForecastCardDTO()` for 1:1 UI mapping.
3. **Dashboard "Est. Remaining" Semantics (`Techknowlk_UXUI`):**
   - In `MYBUDGET_UIUX_DESIGN_SPEC.md` Section 4.1 (`Income 210k - Est. 91.6k = Est. Remaining: LKR 118,400.00`), `"Est. Remaining"` is **Next Month Projected Net Cashflow** (`projectedIncomeMinor - projectedExpenseMinor`), distinct from `projectedEndingBalanceMinor` (`startingBalanceMinor + remainderNet + nextMonthNet`). Both fields are explicitly exposed in `DashboardForecastCardDTO`.

---

## 4. Rule-Based Financial Forecasting Engine (`1, 3, 6, 12` Months)

The forecasting engine is a pure pipeline:
`generateForecast(input: ForecastEngineInput): ForecastResult`

### 4.1 Pipeline Architecture

```mermaid
flowchart TD
    A["1. Calendar & Horizon Window<br/>(asOfDate, baseMonth, H in {1,3,6,12})"] --> B["2. Historical Variable Extraction<br/>(is_recurring_generated = 0, no transfers)"]
    B --> C["3. Outlier Dampening & Recency WMA<br/>(Winsorize >=4m, Weights 1..K, Seasonality >=12m)"]
    A --> D["4. Forward Commitments Resolution<br/>(Recurring Occurrences + Extrapolated Rules + Borrowed Loans)"]
    C --> E["5. Double-Counting Guard & Category Allocation<br/>(Largest Remainder Exact Sum)"]
    D --> E
    E --> F["6. Current-Month Remainder + M_1..M_H Balance Chain<br/>(Income, Expense, Net, Ending Balance, Savings Goals)"]
    F --> G["7. Confidence Scoring & Explainability Builder<br/>(High/Medium/Low + Methodology + Assumptions)"]
```

### 4.2 Stage 1: Time Windows & Horizon Semantics

Given `asOfDate: IsoDateString` (e.g., `'2026-12-15'`) and `horizonMonths: 1 | 3 | 6 | 12`:
- **`baseMonth`:** `asOfDate.slice(0, 7)` (e.g., `'2026-12'`).
- **Lookback Window (Full Completed Months Only):**
  - Up to `6` full calendar months immediately preceding `baseMonth`: `[addMonths(baseMonth, -6) .. addMonths(baseMonth, -1)]`.
  - Optional seasonality lookback: up to `18` full calendar months `[addMonths(baseMonth, -18) .. addMonths(baseMonth, -1)]`.
  - **Partial Month Exclusion:** `baseMonth` is **excluded** from historical averages because an incomplete month (e.g., day 3 of 31) would artificially deflate monthly averages.
  - **Active History Count (`K`):** Number of full months in the 6-month lookback that have `completedTransactionCount > 0` (spanning from the user's earliest completed non-transfer transaction month, capped at `6`). Months with zero activity *between* the user's first active month and `baseMonth - 1` count as `0`-spend months (`K` includes active timeline span up to `6`).
- **Forward Horizon Months (`M_1 .. M_H`):**
  - `M_1 = addMonths(baseMonth, 1)` through `M_H = addMonths(baseMonth, H)`.
- **Current-Month Remainder Stub (`currentMonthRemainder`):**
  - Bridges `asOfDate`'s live `startingTotalBalanceMinor` to `estimatedEndOfBaseMonthBalanceMinor` (`endOf(baseMonth)`) so bills or variable spending remaining in `baseMonth` are never silently dropped from multi-month ending balances.

### 4.3 Stage 2: Explicit Double-Counting Prevention Algorithm

Double-counting occurs when a recurring expense (e.g., `LKR 45,000` Rent) is **both** averaged inside historical expenses **and** added again as an upcoming scheduled bill. MyBudget enforces a **4-Layer Double-Counting Prevention Protocol**:

1. **Layer 1 — Structural Ledger Partitioning (Primary Guarantee):**
   - All baseline historical calculations read exclusively `MonthlyCashflowBucketDTO.variableExpenseMinor` and `variableIncomeMinor` (`is_recurring_generated = 0`, `type IN ('income', 'expense')`, `status = 'completed'`, `deleted_at IS NULL`).
   - `recurringIncomeMinor` and `recurringExpenseMinor` (`is_recurring_generated = 1`) are **never** averaged into the variable baseline.
2. **Layer 2 — Occurrence Status & Effective-Date Placement:**
   - Only `ScheduledRecurringCommitmentDTO` rows with `status IN ('projected', 'due', 'snoozed')` are included in forward projections.
   - `paid` occurrences are already in `transactions` (`is_recurring_generated = 1`) and excluded from forward commitments.
   - `skipped` and `cancelled` occurrences are excluded from **both** historical averages and forward commitments.
   - **Snooze Placement:** Each occurrence is assigned to the calendar month of its `effectiveDueDate` (not `scheduledDate`). If a bill due `2027-01-29` is snoozed to `2027-02-03`, its cash outflow is placed in `2027-02`.
   - **Overdue Placement:** Any unpaid occurrence with `status IN ('due', 'snoozed')` and `effectiveDueDate < asOfDate` is placed in `currentMonthRemainder` (immediate near-term obligation) with an explicit assumption notice, never duplicated into `M_1..M_H`.
3. **Layer 3 — Category-Level Recurring Coverage & Unlinked Historical Heuristic:**
   - **Pure-Recurring Categories:** When an active `recurring_rule` exists for `categoryId` and historical `variableAmountMinor === 0` across all lookback months, the category's projected variable expense is strictly `0`.
   - **Transition Protection (Unlinked Prior Manual Bills):** When a user creates a new `recurring_rule` after previously logging that same bill manually (`is_recurring_generated = 0`), a deterministic advisory detector (`detectUnlinkedRecurringOverlap`) inspects recent variable history in the same `categoryId`:
     - Match criteria (all integer math):
       1. Same `categoryId` and `type`.
       2. Amount tolerance: $|tx.\text{amountMinor} - rule.\text{amountMinor}| \le \text{applyBps}(rule.\text{amountMinor}, 500)$ ($\pm 5\%$).
       3. Schedule proximity: `|dayOfMonth(tx.date) - clampedAnchorDay| <= 3` days (for `monthly`+ rules).
     - If `>= 2` historical months match and `deduplicateUnlinkedMatches` is enabled (default `true`), those matched historical amounts are subtracted from `CategoryMonthlySpendDTO.variableAmountMinor` before baseline averaging, and an explicit assumption (`"Detected and excluded N manual historical entries matching recurring rule '<title>' to prevent double-counting"`) is emitted.
4. **Layer 4 — Loan Installment Isolation:**
   - Active `borrowed` loan installments from `getActiveLoanCommitments()` are projected explicitly by `dueDate`. Historical `loan_id IS NOT NULL` transactions are excluded from variable baselines.

### 4.4 Stage 3: Baseline Variable Forecasting, Outlier Dampening & Seasonality

Let $V = [v_1, v_2, \dots, v_K]$ be the chronological series of full-month variable expenses (`oldest = 1` to `most recent = K`, where $0 \le K \le 6$).

1. **Cold-Start (`K = 0`):**
   - `baselineVariableExpenseMinor = 0`, `baselineVariableIncomeMinor = 0`.
   - Forecast contains scheduled recurring commitments + loan commitments only (`isColdStart = true`, `confidenceLevel = 'low'`).
2. **Outlier Dampening / Winsorization (`K >= 4`):**
   - Sort $V$ ascending to compute exact integer `Q1`, `median`, `Q3`, and `IQR = Q3 - Q1`.
   - Compute deterministic upper cap `capMinor`:
     - If `K = 4` or `K = 5`: $\text{capMinor} = \text{applyBps}(\text{median}, 20000)$ ($2.0\times$ median, when `median > 0`).
     - If `K >= 6`: $\text{capMinor} = \max\big(\text{applyBps}(\text{median}, 15000),\; Q_3 + \text{applyBps}(\text{IQR}, 15000)\big)$.
   - For any month $i$ where `capMinor > 0` and $v_i > \text{capMinor}$, clamp $v'_i = \text{capMinor}$ and log `dampenedOutlierMonths.push(month_i)`. Otherwise $v'_i = v_i$.
3. **Recency-Weighted Moving Average (WMA, `1 <= K <= 6`):**
   - Linear recency weights $w_i = i$ for $i = 1 \dots K$, total weight $W = \frac{K(K+1)}{2}$.
   - $$\text{baselineVariableExpenseMinor} = \text{divRoundHalfUp}\!\left(\sum_{i=1}^{K} \text{BigInt}(v'_i) \cdot \text{BigInt}(i),\; \text{BigInt}(W)\right)$$
4. **Conservative Variable Income Baseline:**
   - Compute `rawVarIncomeWma` using the same weights $w_i = i$ over `variableIncomeMinor` (without dampening upward unless single spike > $3\times$ median when `K >= 4`).
   - Count `activeVarIncomeMonths` (months in `1..K` with `variableIncomeMinor > 0`).
   - If `activeVarIncomeMonths * 2 < K` (sporadic variable income appearing in $< 50\%$ of months), apply a conservative `50%` certainty factor:
     `baselineVariableIncomeMinor = applyBps(rawVarIncomeWma, 5000)`
     and add an assumption explaining the 50% conservative haircut on irregular non-recurring income.
5. **Optional Seasonality Adjustment (`totalCompletedMonths >= 12`):**
   - Disabled (`seasonalFactorBps = 10000`) when fewer than `12` full completed months exist.
   - When `>= 12` full completed months exist (`[baseMonth - 18 .. baseMonth - 1]`), for target forecast calendar month $m \in \{1 \dots 12\}$:
     - Look up same-calendar-month historical variable expense $v_{\text{sameMonth}}$ (or average of up to 2 prior years if 24m exist) and trailing 12-month mean $\bar{v}_{12}$.
     - If $\bar{v}_{12} > 0$ and $v_{\text{sameMonth}}$ exists:
       - Raw index: $\text{rawIdxBps} = \text{clamp}\big(\text{divRoundHalfUp}(v_{\text{sameMonth}} \cdot 10000,\; \bar{v}_{12}),\; 7500,\; 13500\big)$.
       - Conservative 30/70 blend: $\text{seasonalFactorBps}[m] = 7000 + \text{applyBps}(\text{rawIdxBps}, 3000)$.
     - Month $k$ variable expense: `applyBps(baselineVariableExpenseMinor, seasonalFactorBps[monthOf(M_k)])`.
6. **Category-Wise Variable Expense Apportionment (Zero Drift):**
   - For each expense category $c$, compute its weighted historical variable spend `catWeight_c` over the same `K` lookback months (using dampened month scale factors if a month was Winsorized).
   - Apportion month $k$'s `projectedVariableExpenseMinor[k]` across categories using `apportionLargestRemainder(projectedVariableExpenseMinor[k], catWeights)`.
   - Guarantee: $\sum_c \text{categoryVariableMinor}_{k,c} \equiv \text{projectedVariableExpenseMinor}[k]$ to the exact minor unit.

### 4.5 Stage 4 & Stage 5: Remainder Stub, Multi-Month Accumulation & Savings

1. **Current-Month Remainder (`currentMonthRemainder`: `[asOfDate, endOf(baseMonth)]`):**
   - Let `daysInBase = daysInMonth(baseYear, baseMonth)` and `remainingDays = daysInBase - asOfDay` (`0` on the last day of the month).
   - `remainingRatioBps = divRoundHalfUp(BigInt(remainingDays) * 10000n, BigInt(daysInBase))`.
   - `remRecurringIncomeMinor` = sum of unpaid recurring income with `effectiveDueDate <= endOf(baseMonth)` (includes overdue + remaining current month).
   - `remRecurringExpenseMinor` = sum of unpaid recurring expense with `effectiveDueDate <= endOf(baseMonth)`.
   - `remLoanOutflowMinor` = sum of unpaid `borrowed` loan installments with `dueDate <= endOf(baseMonth)`.
   - `remVariableExpenseMinor` = $\min\big(\max(0,\; \text{baselineVariableExpenseMinor} - \text{mtdVariableExpenseMinor}),\; \text{applyBps}(\text{baselineVariableExpenseMinor},\; \text{remainingRatioBps})\big)$.
   - `remVariableIncomeMinor = 0` (conservative: unscheduled future windfalls in the remainder of the current month are not assumed).
   - `remainderNetMinor = (remRecurringIncomeMinor + remVariableIncomeMinor) - (remRecurringExpenseMinor + remLoanOutflowMinor + remVariableExpenseMinor)`.
   - `estimatedEndOfBaseMonthBalanceMinor = startingTotalBalanceMinor + remainderNetMinor`.
2. **Future Forecast Months (`M_1 .. M_H`):**
   - Initialize `runningBalance = estimatedEndOfBaseMonthBalanceMinor`.
   - Track remaining target per active savings goal `goalRemaining[g] = goal.remainingToGoalMinor`.
   - For each month $k = 1 \dots H$:
     - `projectedIncomeMinor[k] = recurringIncomeMinor[k] + variableIncomeMinor[k]`
     - `projectedExpenseMinor[k] = recurringExpenseMinor[k] + loanOutflowMinor[k] + variableExpenseMinor[k]`
     - `projectedNetMinor[k] = projectedIncomeMinor[k] - projectedExpenseMinor[k]`
     - `runningBalance += projectedNetMinor[k]`
     - `endingBalanceMinor[k] = runningBalance`
     - **Planned Savings Goal Allocation:**
       - For each active goal $g$ with `monthlyContributionTargetMinor > 0` and `goalRemaining[g] > 0`:
         - `alloc = Math.min(goalRemaining[g], goal.monthlyContributionTargetMinor)`
         - `goalRemaining[g] -= alloc`
         - Sum into `plannedGoalAllocationMinor[k]`.
     - **Expected Savings (`projectedSavingsMinor[k]`):**
       - If `projectedNetMinor[k] > 0`: `projectedSavingsMinor[k] = projectedNetMinor[k]` (split into `goalAllocatedSavingsMinor[k] = Math.min(projectedNetMinor[k], plannedGoalAllocationMinor[k])` and `unallocatedSurplusMinor[k] = projectedNetMinor[k] - goalAllocatedSavingsMinor[k]`).
       - If `projectedNetMinor[k] <= 0`: `projectedSavingsMinor[k] = 0` (`goalFundingShortfallMinor[k] = plannedGoalAllocationMinor[k]`).
3. **Horizon Aggregates:**
   - `projectedIncomeMinor = sum(M_1..M_H income)`
   - `projectedExpenseMinor = sum(M_1..M_H expense)`
   - `projectedNetMinor = projectedIncomeMinor - projectedExpenseMinor`
   - `projectedEndingBalanceMinor = endingBalanceMinor[H]`
   - `projectedSavingsMinor = sum(M_1..M_H projectedSavingsMinor)`
   - `upcomingRecurringExpenseMinor = sum(M_1..M_H recurringExpenseMinor) + remRecurringExpenseMinor`
   - `futureCommitmentsMinor = upcomingRecurringExpenseMinor + sum(M_1..M_H loanOutflowMinor) + remLoanOutflowMinor`

### 4.6 Stage 6: Deterministic Confidence Scoring (`High`, `Medium`, `Low`)

The engine computes `confidenceScoreBps` (`0..10000` bps) deterministically from four integer components:

| Component | Max Weight (`Bps`) | Deterministic Formula / Lookup |
| :--- | :--- | :--- |
| **1. History Depth (`historyDepthBps`)** | `3500` | `K = 0 -> 0`; `K = 1 -> 800`; `K = 2 -> 1500`; `K = 3 -> 2300`; `K = 4..5 -> 2900`; `K >= 6 -> 3500`. |
| **2. Variable Spend Stability (`stabilityBps`)** | `3000` | If `K < 2`: `500`. Else compute integer `mean`, `stdDev = isqrtBigInt(variance)` over clamped variable expenses `v'_1..v'_K`, and `cvBps = divRoundHalfUp(stdDev * 10000n, BigInt(mean))` (`0` if `mean = 0`). Lookup: `cvBps <= 1500 -> 3000`; `1501..3000 -> 2200`; `3001..5000 -> 1200`; `> 5000 -> 400`. |
| **3. Recurring Coverage (`recurringCoverageBps`)** | `2000` | Let `totalFlow = projectedIncomeMinor + projectedExpenseMinor`. `detFlow = recurringIncomeMinor + recurringExpenseMinor + loanOutflowMinor`. `coverageRatioBps = totalFlow > 0 ? divRoundHalfUp(BigInt(detFlow) * 10000n, BigInt(totalFlow)) : 0`. Score = `min(1500, applyBps(coverageRatioBps, 2000))` + `500` if at least 1 active recurring income rule exists. |
| **4. Horizon Decay (`horizonModifierBps`)** | `1500` | `1m -> 1500`; `3m -> 1200`; `6m -> 800`; `12m -> 400`. |

**Tier Classification & Hard Safety Guards:**
$$\text{confidenceScoreBps} = \text{historyDepthBps} + \text{stabilityBps} + \text{recurringCoverageBps} + \text{horizonModifierBps}$$
- **`'low'` (`"Low"`):** `confidenceScoreBps < 4500` **OR** `K === 0`.
- **`'medium'` (`"Medium"`):** `(4500 <= confidenceScoreBps < 7500)` **OR** `(confidenceScoreBps >= 7500 && K < 3)` *(hard guard: fewer than 3 completed months can never claim High confidence)*.
- **`'high'` (`"High"`):** `confidenceScoreBps >= 7500` **AND** `K >= 3`.

### 4.7 Stage 7: Explainability & Assumptions Payload

Every `ForecastResult` includes:
1. **`methodologySteps: ForecastMethodologyStep[]`**: Ordered pipeline trace (`stepId`, `title`, `formulaSummary`, `inputsUsed`, `outputMinor`).
2. **`assumptions: ForecastAssumption[]`**: Typed items (`code`, `severity: 'info' | 'warning'`, `message`, `impactMinor?`) covering:
   - Lookback window used & partial-month exclusion (`"Based on 6 completed months (2026-06 to 2026-11); current month 2026-12 excluded from averages"`).
   - Double-counting isolation (`"Separated 4 active recurring rules from historical variable spending"`).
   - Internal transfer exclusion (`"Excluded LKR 50,000.00 in internal account transfers from income/expense"`).
   - Outlier dampening, sporadic variable income haircut, overdue bills, seasonality status, and confidence tier rationale.
3. **`assumptionsSummary: string[]`**: Top 3–5 concise strings mapped directly to the Dashboard Forecast Card's `[ View Assumptions -> ]` modal.

---

## 5. Financial Future Simulator Specification (`MB-025`)

The simulator is a pure deterministic function:
`runFutureSimulation(request: SimulationRequest): SimulationResult`

It takes a baseline `ForecastResult` (over horizon `H ∈ {1, 3, 6, 12}`) and applies an ordered list of ephemeral `ScenarioAdjustment[]` without modifying SQLite.

### 5.1 Supported Scenario Models & Exact Math

Month index $t \in \{0, 1, \dots, H-1\}$ corresponds to `forecastMonths[t]` ($M_1 \dots M_H$).

1. **Salary / Income Change (`income_delta`):**
   - `mode: 'fixed_minor' | 'percent_bps'`
   - `target: 'recurring_income' | 'total_income'`
   - `startMonthIndex` (inclusive), optional `endMonthIndex` (inclusive, default `H - 1`).
   - For each active month $t$:
     - If `'fixed_minor'`: $\Delta \text{Income}_t = \text{deltaMinor}$ (may be positive for raise or negative for pay cut; final income clamped at $\ge 0$).
     - If `'percent_bps'`: $\Delta \text{Income}_t = \text{applyBps}(\text{baseTargetIncome}_t,\; \text{deltaBps})$.
2. **Expense Increase / Reduction (`expense_delta`):**
   - `mode: 'fixed_minor' | 'percent_bps'`
   - `categoryId: UUID | null` (`null` = applies to total variable expenses; non-null = applies to that category's projected variable expenses).
   - Clamped per category/month so simulated expense never drops below `0`:
     `simCategoryExpense = Math.max(0, baseCategoryExpense + delta)`.
3. **Monthly Savings Contribution (`savings_contribution`):**
   - `monthlyContributionMinor > 0`, optional `targetGoalId: UUID | null`, `startMonthIndex`, `endMonthIndex`.
   - **Accounting Honesty Rule:** Moving cash into a savings goal/account does **not** create or destroy net worth; it allocates `monthlyContributionMinor` from **Available Spendable Cash** (`simulatedAvailableBalanceMinor`) into **Savings Pool** (`simulatedSavingsPoolMinor`), and updates the goal's simulated completion month (`goalProgressDeltas[]`).
   - If `simulatedNetCashflow[t] < monthlyContributionMinor`, emits warning `SAVINGS_EXCEEDS_MONTHLY_SURPLUS` (contribution funded from existing available cash balance; triggers `NEGATIVE_AVAILABLE_BALANCE` alert if available cash drops below `0`).
4. **New Loan (`new_loan`):**
   - Inputs: `direction: 'borrowed' | 'lent'`, `principalMinor`, `annualInterestRateBps`, `termMonths >= 1`, `startMonthIndex`, `repaymentMethod: 'amortized_emi' | 'flat_interest' | 'zero_interest'`, `includeDisbursementInStartingMonth: boolean`.
   - **Exact Integer Amortization (`amortized_emi`):**
     - Uses `bigint` fixed-point scale $S = 10^{12}$.
     - If `annualInterestRateBps === 0`: falls back to `zero_interest` (equal integer division with `+1` minor remainder on the first `principalMinor % termMonths` installments).
     - Else monthly rate $r = \left\lfloor \frac{\text{BigInt}(\text{annualInterestRateBps}) \cdot S + 60000n}{120000n} \right\rfloor$, factor $F = (S + r)^{\text{termMonths}}$ computed via integer binary exponentiation with half-up rescaling by $S$:
       $$\text{EMI} = \text{divRoundHalfUp}\!\big(\text{BigInt}(P) \cdot r \cdot F,\; S \cdot (F - S)\big)$$
     - Monthly breakdown $m = 1 \dots \text{termMonths}$:
       - `interest_m = divRoundHalfUp(BigInt(remainingPrincipal) * r, S)`
       - `principal_m = (m === termMonths) ? remainingPrincipal : Math.min(remainingPrincipal, EMI - interest_m)`
       - `totalPayment_m = principal_m + interest_m`
       - `remainingPrincipal -= principal_m`
       - **Guarantee:** $\sum_{m=1}^{\text{termMonths}} \text{principal}_m \equiv \text{principalMinor}$ exactly.
   - **Flat Interest (`flat_interest`):**
     - `totalInterest = divRoundHalfUp(BigInt(principalMinor) * BigInt(annualInterestRateBps) * BigInt(termMonths), 120_000n)`.
     - Distributed deterministically via `apportionLargestRemainder` across `termMonths`.
   - **Cashflow Effect:**
     - `borrowed`: optional `+principalMinor` inflow in `startMonthIndex` (only if `includeDisbursementInStartingMonth = true`), followed by `-totalPayment_m` expense/debt outflow in months `[startMonthIndex .. min(H-1, startMonthIndex + termMonths - 1)]` (note: if disbursement happens in the same month as a planned purchase, users see net cash impact cleanly!).
     - `lent`: `-principalMinor` outflow in `startMonthIndex` (if `includeDisbursementInStartingMonth = true`), optional `+totalPayment_m` inflows.
5. **Additional Recurring Expense / Income (`recurring_addition`):**
   - Uses the exact same `calendarMath.ts` civil-calendar stepper (`frequency`, `intervalCount`, `customUnit`, `startDate`, `endDate`) to enumerate occurrences inside each month $M_1 \dots M_H$ and add to simulated recurring income or expense.
6. **Large Planned Purchase (`large_planned_purchase`):**
   - `amountMinor > 0`, `targetMonthIndex` ($0 \dots H-1$), `fundingSource: 'available_cash' | 'savings_drawdown'`.
   - Reduces `simulatedEndingBalanceMinor` by `amountMinor` starting at `targetMonthIndex`.
   - If `fundingSource === 'savings_drawdown'`, deducts first from `simulatedSavingsPoolMinor` (clamped at `0`, overflow hitting `availableBalanceMinor`).

### 5.2 Simulator Comparison Outputs

- **`monthlyComparisons: SimulatedMonthComparisonDTO[]`:** Baseline vs Simulated `incomeMinor`, `expenseMinor`, `netMinor`, `endingBalanceMinor`, `availableBalanceMinor`, `savingsPoolMinor`, and `balanceDeltaMinor` per month.
- **Summary & Risk Indicators:**
  - `endingBalanceDeltaMinor` (Simulated minus Baseline at month $H$)
  - `totalSavingsDeltaMinor`
  - `lowestProjectedBalanceMinor` & `lowestBalanceMonth`
  - `deficitMonths: MonthKey[]` (months where `simulatedEndingBalanceMinor < 0`)
  - `riskFlags: SimulationRiskFlag[]` (`NEGATIVE_BALANCE_RISK`, `MONTHLY_DEFICIT_ALERT`, `GOAL_DELAYED`, `SAVINGS_EXCEEDS_SURPLUS`)
  - `goalImpactSummaries: SimulatedGoalImpactDTO[]` (baseline ETA months vs simulated ETA months).

---

## 6. Future AI Integration Architecture (Offline-First + Opt-In Cloud Adapter)

MyBudget strictly separates **deterministic calculation** from **natural-language narrative intelligence**:

```mermaid
flowchart LR
    SQLite[("SQLite Ledger<br/>IAnalyticsReadRepository")] --> Core["Deterministic Core<br/>ForecastEngine + FutureSimulator<br/>(100% Offline, Integer Math)"]
    Core --> NumericDTO["Verified Numeric DTOs<br/>(Balances, Forecasts, Confidence, Deltas)"]
    NumericDTO --> Gate{"app_settings.ai_cloud_opt_in<br/>AND Network Available?"}
    Gate -- "No (Default)" --> Local["LocalRuleBasedInsightProvider<br/>(100% Offline Templates & XAI)"]
    Gate -- "Yes (Explicit Opt-In)" --> Sanitizer["SanitizedContextBuilder<br/>(Strip PII, Notes, Account #s)"]
    Sanitizer --> Cloud["CloudLlmInsightProvider<br/>(Schema-Validated, 4s Timeout)"]
    Cloud -- "Timeout / Error / Invalid Schema" --> Local
    Local --> UI["Insight Cards & Assumptions UI<br/>(Source Badge: Offline vs Cloud AI)"]
    Cloud --> UI
```

### 6.1 Architectural Guardrails

1. **Zero Math Delegation to LLMs:** LLMs NEVER compute balances, totals, loan EMIs, or confidence tiers. Every number displayed in UI originates from `DeterministicForecastEngine` or `FutureSimulatorEngine`.
2. **Explicit Opt-In & Privacy Scrubbing (`SanitizedContextBuilder`):**
   - Default `ai_cloud_opt_in = false`.
   - Before any future cloud call, PII is stripped: **no** account numbers, institution names, raw merchant titles, personal transaction `notes`, `receiptUri`, or counterparty names leave the device. Only anonymized category aggregates (e.g., `"Groceries": 22% of spend`, `"confidenceLevel": "medium"`, `"savingsRateBps": 1850`) are serialized.
3. **Strict Output Schema & Circuit Breaker:**
   - Cloud responses MUST pass strict schema validation (max 3 insight cards, bounded title/body lengths, no executable links, citation keys matching deterministic input metrics).
   - On timeout (`> 4000ms`), offline state, or validation failure, the adapter silently falls back to `LocalRuleBasedInsightProvider` so the user always sees fast, accurate insights.

---

## 7. Complete TypeScript Contracts (`src/services/forecasting/types.ts`, `simulator/types.ts`, `intelligence/types.ts`)

All types align strictly with `src/types/domain.ts` and `src/types/analytics.ts` from `MYBUDGET_DB_ARCHITECTURE.md`.

```typescript
// src/services/forecasting/types.ts

import type {
  Bps,
  CategoryKind,
  CurrencyCode,
  IsoDateString,
  IsoDateTimeString,
  MinorAmount,
  MonthKey,
  UUID,
} from '@/types/domain';
import type {
  AccountBalanceSnapshotDTO,
  LoanCommitmentDTO,
  MonthlyCashflowBucketDTO,
  CategoryMonthlySpendDTO,
  SavingsCommitmentDTO,
  ScheduledRecurringCommitmentDTO,
} from '@/types/analytics';

export type ForecastHorizonMonths = 1 | 3 | 6 | 12;
export type ConfidenceLevel = 'high' | 'medium' | 'low';
export type ConfidenceLabel = 'High' | 'Medium' | 'Low';

export interface ForecastEngineConfig {
  /** Max completed calendar months used in WMA lookback (default: 6) */
  lookbackMonths: number;
  /** Enable outlier Winsorization when >= 4 completed months exist (default: true) */
  enableOutlierDampening: boolean;
  /** Enable YoY seasonality adjustment when >= 12 completed months exist (default: true) */
  enableSeasonality: boolean;
  /** Include active 'lent' loan installments as expected inflows (default: false) */
  includeLentLoanInflows: boolean;
  /** Deduplicate unlinked manual bills matching active recurring rules (default: true) */
  deduplicateUnlinkedRecurringMatches: boolean;
}

export const DEFAULT_FORECAST_CONFIG: ForecastEngineConfig = {
  lookbackMonths: 6,
  enableOutlierDampening: true,
  enableSeasonality: true,
  includeLentLoanInflows: false,
  deduplicateUnlinkedRecurringMatches: true,
};

export interface UnlinkedRecurringHint {
  ruleId: UUID;
  categoryId: UUID;
  month: MonthKey;
  matchedAmountMinor: MinorAmount;
}

export interface ForecastEngineInput {
  asOfDate: IsoDateString;
  generatedAt: IsoDateTimeString;
  currencyCode: CurrencyCode;
  horizonMonths: ForecastHorizonMonths;
  accountSnapshot: AccountBalanceSnapshotDTO;
  /** Completed monthly cashflow buckets covering up to 18 months prior to baseMonth + baseMonth MTD */
  monthlyCashflows: MonthlyCashflowBucketDTO[];
  /** Completed category spend history for the same window */
  categoryHistory: CategoryMonthlySpendDTO[];
  /** Unpaid recurring commitments ('projected' | 'due' | 'snoozed') from <= baseMonth through M_H */
  scheduledRecurring: ScheduledRecurringCommitmentDTO[];
  /** Unpaid active loan installments through M_H */
  loanCommitments: LoanCommitmentDTO[];
  /** Active savings goals */
  savingsGoals: SavingsCommitmentDTO[];
  /** Optional pre-detected unlinked historical bill matches */
  unlinkedRecurringHints?: UnlinkedRecurringHint[];
  sourceDataWatermark: string;
  config?: Partial<ForecastEngineConfig>;
}

export interface CategoryForecastDTO {
  categoryId: UUID;
  categoryName: string;
  kind: CategoryKind;
  projectedRecurringMinor: MinorAmount;
  projectedVariableMinor: MinorAmount;
  projectedTotalMinor: MinorAmount;
}

export interface ScheduledCommitmentSummaryItem {
  source: 'recurring_rule' | 'loan_installment';
  sourceId: UUID;
  title: string;
  type: 'income' | 'expense';
  dueDate: IsoDateString;
  amountMinor: MinorAmount;
  categoryId: UUID | null;
  status: string;
}

export interface CurrentMonthRemainderDTO {
  baseMonth: MonthKey;
  asOfDate: IsoDateString;
  remainingDaysInMonth: number;
  remainingRatioBps: Bps;
  recurringIncomeMinor: MinorAmount;
  recurringExpenseMinor: MinorAmount;
  loanOutflowMinor: MinorAmount;
  estimatedVariableExpenseMinor: MinorAmount;
  remainderNetMinor: MinorAmount;
  estimatedEndOfBaseMonthBalanceMinor: MinorAmount;
  overdueIncludedCount: number;
}

export interface MonthlyForecastItemDTO {
  month: MonthKey;
  monthIndex: number; // 0 .. horizonMonths - 1
  projectedRecurringIncomeMinor: MinorAmount;
  projectedVariableIncomeMinor: MinorAmount;
  projectedIncomeMinor: MinorAmount;
  projectedRecurringExpenseMinor: MinorAmount;
  projectedLoanOutflowMinor: MinorAmount;
  projectedVariableExpenseMinor: MinorAmount;
  projectedExpenseMinor: MinorAmount;
  projectedNetMinor: MinorAmount;
  endingBalanceMinor: MinorAmount;
  plannedGoalAllocationMinor: MinorAmount;
  goalAllocatedSavingsMinor: MinorAmount;
  unallocatedSurplusMinor: MinorAmount;
  projectedSavingsMinor: MinorAmount;
  seasonalFactorBps: Bps;
  categoryBreakdown: CategoryForecastDTO[];
  scheduledItems: ScheduledCommitmentSummaryItem[];
}

export interface ConfidenceBreakdownDTO {
  historyDepthBps: Bps;
  stabilityBps: Bps;
  recurringCoverageBps: Bps;
  horizonModifierBps: Bps;
  totalScoreBps: Bps;
  fullHistoryMonthsUsed: number;
  variableSpendCvBps: Bps | null;
  level: ConfidenceLevel;
  label: ConfidenceLabel;
  guardApplied: string | null;
}

export interface ForecastMethodologyStep {
  stepId: string;
  title: string;
  formulaSummary: string;
  inputsUsed: Record<string, string | number | boolean>;
  outputMinor?: MinorAmount;
  outputBps?: Bps;
}

export type AssumptionCode =
  | 'LOOKBACK_WINDOW'
  | 'COLD_START_NO_HISTORY'
  | 'DOUBLE_COUNT_GUARD_ACTIVE'
  | 'INTERNAL_TRANSFERS_EXCLUDED'
  | 'OUTLIER_DAMPENED'
  | 'SPORADIC_VARIABLE_INCOME_HAIRCUT'
  | 'SEASONALITY_APPLIED'
  | 'SEASONALITY_SKIPPED'
  | 'OVERDUE_COMMITMENTS_INCLUDED'
  | 'LENT_LOANS_EXCLUDED'
  | 'UNLINKED_HISTORICAL_RECURRING_DETECTED'
  | 'CONFIDENCE_GUARD_APPLIED';

export interface ForecastAssumption {
  code: AssumptionCode;
  severity: 'info' | 'warning';
  message: string;
  impactMinor?: MinorAmount;
}

export interface ForecastResult {
  generatedAt: IsoDateTimeString;
  asOfDate: IsoDateString;
  baseMonth: MonthKey;
  horizonMonths: ForecastHorizonMonths;
  currencyCode: CurrencyCode;
  isColdStart: boolean;
  startingTotalBalanceMinor: MinorAmount;
  startingAvailableBalanceMinor: MinorAmount;
  startingSavingsBalanceMinor: MinorAmount;
  currentMonthRemainder: CurrentMonthRemainderDTO;
  /** Aggregate totals across M_1 .. M_H */
  projectedIncomeMinor: MinorAmount;
  projectedExpenseMinor: MinorAmount;
  projectedNetMinor: MinorAmount;
  projectedEndingBalanceMinor: MinorAmount;
  projectedSavingsMinor: MinorAmount;
  upcomingRecurringExpenseMinor: MinorAmount;
  futureCommitmentsMinor: MinorAmount;
  excludedInternalTransferVolumeMinor: MinorAmount;
  confidence: ConfidenceBreakdownDTO;
  monthlyForecasts: MonthlyForecastItemDTO[];
  categoryTotals: CategoryForecastDTO[];
  methodologySteps: ForecastMethodologyStep[];
  assumptions: ForecastAssumption[];
  assumptionsSummary: string[];
  sourceDataWatermark: string;
}

/** 1:1 adapter matching MYBUDGET_UIUX_DESIGN_SPEC.md Section 4.1 & 8.2 */
export interface DashboardForecastCardDTO {
  targetMonth: MonthKey;
  currencyCode: CurrencyCode;
  isColdStart: boolean;
  projected_income_minor: MinorAmount;
  projected_expense_minor: MinorAmount;
  /** Next-month projected net remaining (Income - Expense) */
  projected_remaining_minor: MinorAmount;
  projected_ending_balance_minor: MinorAmount;
  confidence_level: ConfidenceLabel;
  confidence_score_bps: Bps;
  assumptions: string[];
}
```

```typescript
// src/services/simulator/types.ts

import type {
  Bps,
  CurrencyCode,
  IsoDateString,
  MinorAmount,
  MonthKey,
  RecurrenceCustomUnit,
  RecurrenceFrequency,
  UUID,
} from '@/types/domain';
import type { SavingsCommitmentDTO } from '@/types/analytics';
import type { ForecastResult } from '@/services/forecasting/types';

export type ScenarioAdjustment =
  | {
      id: string;
      kind: 'salary_change';
      label: string;
      mode: 'fixed_minor' | 'percent_bps';
      target: 'recurring_income' | 'total_income';
      deltaMinor?: MinorAmount;
      deltaBps?: Bps;
      startMonthIndex: number;
      endMonthIndex?: number;
    }
  | {
      id: string;
      kind: 'expense_delta';
      label: string;
      mode: 'fixed_minor' | 'percent_bps';
      categoryId: UUID | null; // null = overall variable expenses
      deltaMinor?: MinorAmount; // negative = reduction, positive = increase
      deltaBps?: Bps;
      startMonthIndex: number;
      endMonthIndex?: number;
    }
  | {
      id: string;
      kind: 'savings_contribution';
      label: string;
      monthlyAmountMinor: MinorAmount;
      targetGoalId: UUID | null;
      startMonthIndex: number;
      endMonthIndex?: number;
    }
  | {
      id: string;
      kind: 'new_loan';
      label: string;
      direction: 'borrowed' | 'lent';
      principalMinor: MinorAmount;
      annualInterestRateBps: Bps;
      termMonths: number;
      startMonthIndex: number;
      repaymentMethod: 'amortized_emi' | 'flat_interest' | 'zero_interest';
      includeDisbursementInStartingMonth: boolean;
    }
  | {
      id: string;
      kind: 'recurring_addition';
      label: string;
      type: 'income' | 'expense';
      amountMinor: MinorAmount;
      frequency: RecurrenceFrequency;
      intervalCount: number;
      customUnit: RecurrenceCustomUnit | null;
      startDate: IsoDateString;
      endDate: IsoDateString | null;
      categoryId: UUID | null;
    }
  | {
      id: string;
      kind: 'large_planned_purchase';
      label: string;
      amountMinor: MinorAmount;
      targetMonthIndex: number;
      fundingSource: 'available_cash' | 'savings_drawdown';
      categoryId: UUID | null;
    };

export interface SimulationRequest {
  baselineForecast: ForecastResult;
  savingsGoals: SavingsCommitmentDTO[];
  adjustments: ScenarioAdjustment[];
}

export interface SimulatedMonthComparisonDTO {
  month: MonthKey;
  monthIndex: number;
  baselineIncomeMinor: MinorAmount;
  simulatedIncomeMinor: MinorAmount;
  baselineExpenseMinor: MinorAmount;
  simulatedExpenseMinor: MinorAmount;
  baselineNetMinor: MinorAmount;
  simulatedNetMinor: MinorAmount;
  baselineEndingBalanceMinor: MinorAmount;
  simulatedEndingBalanceMinor: MinorAmount;
  simulatedAvailableBalanceMinor: MinorAmount;
  simulatedSavingsPoolMinor: MinorAmount;
  balanceDeltaMinor: MinorAmount;
}

export type SimulationRiskCode =
  | 'NEGATIVE_BALANCE_RISK'
  | 'MONTHLY_DEFICIT_ALERT'
  | 'SAVINGS_EXCEEDS_SURPLUS'
  | 'GOAL_DELAYED';

export interface SimulationRiskFlag {
  code: SimulationRiskCode;
  severity: 'warning' | 'critical';
  month: MonthKey | null;
  message: string;
  amountMinor?: MinorAmount;
}

export interface SimulatedGoalImpactDTO {
  goalId: UUID;
  goalName: string;
  remainingToGoalMinor: MinorAmount;
  baselineEstimatedMonthsToGoal: number | null;
  simulatedEstimatedMonthsToGoal: number | null;
  deltaMonths: number | null;
}

export interface SimulationResult {
  currencyCode: CurrencyCode;
  horizonMonths: 1 | 3 | 6 | 12;
  baselineEndingBalanceMinor: MinorAmount;
  simulatedEndingBalanceMinor: MinorAmount;
  endingBalanceDeltaMinor: MinorAmount;
  baselineTotalSavingsMinor: MinorAmount;
  simulatedTotalSavingsMinor: MinorAmount;
  totalSavingsDeltaMinor: MinorAmount;
  lowestSimulatedBalanceMinor: MinorAmount;
  lowestSimulatedBalanceMonth: MonthKey;
  deficitMonths: MonthKey[];
  monthlyComparisons: SimulatedMonthComparisonDTO[];
  goalImpacts: SimulatedGoalImpactDTO[];
  riskFlags: SimulationRiskFlag[];
}
```

```typescript
// src/services/intelligence/types.ts

import type { Bps, CurrencyCode, IsoDateTimeString, MonthKey } from '@/types/domain';
import type { ConfidenceLevel, ForecastResult } from '@/services/forecasting/types';

export interface SanitizedCategoryShareDTO {
  categoryLabel: string; // e.g. system/generic label or hashed category key
  shareBps: Bps;
  trendDirection: 'up' | 'down' | 'flat';
}

/** Strictly PII-free aggregate snapshot permitted for optional opt-in cloud LLM calls */
export interface SanitizedFinancialContextDTO {
  currencyCode: CurrencyCode;
  baseMonth: MonthKey;
  horizonMonths: 1 | 3 | 6 | 12;
  confidenceLevel: ConfidenceLevel;
  savingsRateBps: Bps;
  recurringCoverageBps: Bps;
  projectedNetDirection: 'surplus' | 'balanced' | 'deficit';
  topExpenseCategoryShares: SanitizedCategoryShareDTO[];
  hasActiveDebtCommitments: boolean;
  hasActiveSavingsGoals: boolean;
}

export interface FinancialInsightCard {
  id: string;
  title: string;
  summary: string;
  category: 'cashflow' | 'spending' | 'savings' | 'risk';
  source: 'offline_rule_engine' | 'cloud_llm_opt_in';
  generatedAt: IsoDateTimeString;
}

export interface IFinancialIntelligenceProvider {
  readonly providerId: string;
  readonly isNetworkDependent: boolean;
  generateInsights(params: {
    forecast: ForecastResult;
    cloudOptInEnabled: boolean;
  }): Promise<FinancialInsightCard[]>;
}
```

---

## 8. Deterministic Unit Test Vectors (`TV-01` – `TV-10` for `Techknowlk_QA`)

All test vectors below are mathematically verified against integer minor-unit rules (where `100` minor units = `LKR 1.00`) and ready for automated unit testing in Phase 04 (`MB-024`, `MB-025`, `MB-028`).

### `TV-01`: Integer Half-Up Division & Basis Points
- **Input:**
  - `divRoundHalfUp(5n, 2n)` $\rightarrow$ `3`
  - `divRoundHalfUp(-5n, 2n)` $\rightarrow$ `-3`
  - `divRoundHalfUp(100n, 3n)` $\rightarrow$ `33`
  - `divRoundHalfUp(200n, 3n)` $\rightarrow$ `67`
  - `applyBps(123456, 1500)` (`LKR 1,234.56 * 15.00%`) $\rightarrow$ `18518` (`LKR 185.18`, exact $18518.4 \to 18518$).

### `TV-02`: Double-Counting Prevention + Internal Transfer & Unpaid Exclusion
- **Context:** `asOfDate = '2026-12-01'`, `baseMonth = '2026-12'`, `horizonMonths = 1` (`M_1 = '2027-01'`).
- **History (`3` full months: `2026-09`, `2026-10`, `2026-11`):**
  - Variable Expenses (`is_recurring_generated = 0`): `[4_000_000, 4_500_000, 5_000_000]` (`LKR 40k, 45k, 50k`).
  - Recurring Expenses already paid (`is_recurring_generated = 1`): `[4_500_000, 4_500_000, 4_500_000]` (`LKR 45k/mo` Rent — **MUST BE IGNORED** in variable baseline).
  - Internal Transfers (`internal_transfer`): `[2_500_000, 2_500_000, 2_500_000]` (**MUST BE IGNORED** in income & expense).
- **Forward Commitments for `2027-01`:**
  - Active recurring expense `Rent` (`projected`, `2027-01-05`): `4_500_000`.
  - Cancelled recurring expense `Gym` (`cancelled`, `2027-01-10`): `600_000` (**MUST BE IGNORED**).
  - Active recurring income `Salary` (`projected`, `2027-01-25`): `21_000_000`.
- **Expected Output (`M_1 = '2027-01'`):**
  - `projectedVariableExpenseMinor` = $\text{divRoundHalfUp}(4000000\cdot 1 + 4500000\cdot 2 + 5000000\cdot 3,\; 6) = \mathbf{4\_666\_667}$ (`LKR 46,666.67`).
  - `projectedRecurringExpenseMinor` = $\mathbf{4\_500\_000}$ (Rent only; Gym excluded).
  - `projectedExpenseMinor` = $4\_666\_667 + 4\_500\_000 = \mathbf{9\_166\_667}$ (Rent NOT double-counted!).
  - `projectedIncomeMinor` = $\mathbf{21\_000\_000}$.
  - `projectedNetMinor` = $21\_000\_000 - 9\_166\_667 = \mathbf{11\_833\_333}$.
  - `excludedInternalTransferVolumeMinor` = $\mathbf{7\_500\_000}$.

### `TV-03`: Outlier Dampening (Winsorization)
- **Case A (`K = 6` months):** `[4_000_000, 4_100_000, 4_200_000, 4_300_000, 4_400_000, 15_000_000]`.
  - Sorted lower half `[4_000_000, 4_100_000, 4_200_000]` $\rightarrow$ `Q1 = 4_100_000`.
  - Sorted upper half `[4_300_000, 4_400_000, 15_000_000]` $\rightarrow$ `Q3 = 4_400_000`.
  - `median = 4_250_000`, `IQR = 300_000`.
  - `capMinor = max(1.5 * 4_250_000, 4_400_000 + 1.5 * 300_000) = max(6_375_000, 4_850_000) = 6_375_000`? Wait — **important check:** `max` vs `min`! Wait: let's check both `TV-03` cases carefully in QA:
    - If `Q1 = 4_100_000, Q3 = 4_400_000, IQR = 300_000`: `Q3 + 1.5 * IQR = 4_850_000`, while `1.5 * median = 6_375_000`. Using `max(applyBps(median, 15000), Q3 + applyBps(IQR, 15000))` produces `6_375_000`, clamping `15_000_000` down to **`6_375_000`** (`1.5x` median) and protecting `[40k, 40k, 40k, 40k, 40k, 50k]` (`IQR = 0`) from false clamping!
    - Resulting dampened series: `[4_000_000, 4_100_000, 4_200_000, 4_300_000, 4_400_000, 6_375_000]` + `OUTLIER_DAMPENED` assumption emitted!

### `TV-04`: Largest Remainder Category Apportionment
- **Input:** `targetTotal = 4_666_667`, category weights `[3, 2, 1]` (sum = `6`).
- **Expected Output:** `[2_333_333, 1_555_556, 777_778]`.
- **Invariant Check:** `2_333_333 + 1_555_556 + 777_778 === 4_666_667` (exact).

### `TV-05`: Deterministic Confidence Scoring (`CV_bps` via `isqrtBigInt`)
- **Input:** `K = 6` dampened variable expenses `[4_000_000, 4_100_000, 4_200_000, 4_300_000, 4_400_000, 4_200_000]`, `horizonMonths = 1`, active recurring income rule exists, recurring flow = `25_500_000` out of `29_700_000` total flow.
- **Exact Intermediate Values:**
  - `mean = 4_200_000`, `variance = 16_666_666_666`, `stdDev = isqrtBigInt(variance) = 129_099`.
  - `cvBps = divRoundHalfUp(129099n * 10000n, 4200000n) = 307` (`3.07%` <= `15.00%`).
  - `historyDepthBps = 3500`, `stabilityBps = 3000`, `recurringCoverageBps = 1500 + 500 = 2000`, `horizonModifierBps = 1500`.
  - `totalScoreBps = 10000` $\rightarrow$ `confidenceLevel = 'high'` (`"High"`).
- **Guard Check (`K = 2`):** Same low volatility + `horizonMonths = 1` $\rightarrow$ `historyDepthBps = 1500`, `stabilityBps = 3000`, `recurringCoverageBps = 2000`, `horizonModifierBps = 1500` = `8000` bps $\ge 7500$, **BUT** `K < 3` triggers `CONFIDENCE_GUARD_APPLIED` $\rightarrow$ capped at `'medium'` (`"Medium"`).

### `TV-06`: Month-End Clamping & Leap-Year Recurrence Extrapolation
- **Rule A:** `startDate = '2025-01-31'`, `anchorDay = 31`, `frequency = 'monthly'`.
  - Projected dates: `'2025-01-31'`, `'2025-02-28'`, `'2025-03-31'`, `'2025-04-30'`, `'2025-05-31'`.
- **Rule B:** `startDate = '2024-01-31'`, `anchorDay = 31`, `frequency = 'monthly'`.
  - Projected dates: `'2024-01-31'`, `'2024-02-29'`, `'2024-03-31'`, `'2024-04-30'`.
- **Rule C:** `startDate = '2024-02-29'`, `anchorDay = 29`, `anchorMonth = 2`, `frequency = 'yearly'`.
  - Projected dates: `'2024-02-29'`, `'2025-02-28'`, `'2026-02-28'`, `'2027-02-28'`, `'2028-02-29'`.

### `TV-07`: Snoozed & Overdue Occurrence Routing
- **Input:** `asOfDate = '2026-12-15'`.
  - Bill A: `scheduledDate = '2026-12-10'`, `effectiveDueDate = '2026-12-10'`, `status = 'due'`, `amountMinor = 500_000`.
  - Bill B: `scheduledDate = '2026-12-28'`, `effectiveDueDate = '2027-01-03'`, `status = 'snoozed'`, `amountMinor = 1_200_000`.
- **Expected Output:**
  - Bill A placed in `currentMonthRemainder` (`2026-12`), `overdueIncludedCount = 1`.
  - Bill B placed in `M_1` (`2027-01`), **NOT** in `currentMonthRemainder` (`2026-12`).

### `TV-08`: Current-Month Remainder Stub Pro-Rata Guard
- **Input:** `asOfDate = '2026-12-15'` (`daysInBase = 31`, `remainingDays = 16`, `remainingRatioBps = 5161`), `baselineVariableExpenseMinor = 6_000_000`.
  - Case A (`mtdVariableExpenseMinor = 2_000_000`): $\min(4\_000\_000,\; \text{applyBps}(6\_000\_000, 5161)) = \min(4\_000\_000,\; 3\_096\_600) = \mathbf{3\_096\_600}$.
  - Case B (`mtdVariableExpenseMinor = 5_500_000`): $\min(500\_000,\; 3\_096\_600) = \mathbf{500\_000}$.
  - Case C (`mtdVariableExpenseMinor = 7_500_000`, already over baseline): $\min(0,\; 3\_096\_600) = \mathbf{0}$ (never negative).

### `TV-09`: Simulator — New Loan Integer Amortization & Final Reconciliation
- **Input:** `direction = 'borrowed'`, `principalMinor = 120_000_000` (`LKR 1,200,000.00`), `annualInterestRateBps = 1200` (`12.00%`), `termMonths = 12`, `repaymentMethod = 'amortized_emi'`, `startMonthIndex = 0`, `includeDisbursementInStartingMonth = false`.
- **Expected Exact Integer Schedule:**
  - Computed `EMI = 10_661_855` (`LKR 106,618.55`).
  - Month 1: `principal = 9_461_855`, `interest = 1_200_000`, `total = 10_661_855`, `remaining = 110_538_145`.
  - Month 12: `principal = 10_556_288`, `interest = 105_563`, `total = 10_661_851`, `remaining = 0`.
  - **Exact Invariant Check:** $\sum_{m=1}^{12} \text{principal}_m = \mathbf{120\_000\_000}$; $\sum_{m=1}^{12} \text{interest}_m = \mathbf{7\_942\_256}$.

### `TV-10`: Simulator — Large Planned Purchase Deficit Risk Detection
- **Input:** `horizonMonths = 3`, `startingTotalBalanceMinor = 5_000_000` (`LKR 50k`), monthly baseline net `+1_500_000` (`LKR +15k/mo`), `currentMonthRemainder.remainderNetMinor = 0`.
  - Baseline ending balances: `M_1 = 6_500_000`, `M_2 = 8_000_000`, `M_3 = 9_500_000`.
  - Adjustment: `large_planned_purchase` of `9_000_000` (`LKR 90k`) at `targetMonthIndex = 1` (`M_2`, `fundingSource = 'available_cash'`).
- **Expected Output:**
  - `M_1` simulated ending = `6_500_000`.
  - `M_2` simulated ending = $6\_500\_000 + 1\_500\_000 - 9\_000\_000 = \mathbf{-1\_000\_000}$ (`NEGATIVE_BALANCE_RISK` critical flag emitted for `M_2`).
  - `M_3` simulated ending = $-1\_000\_000 + 1\_500\_000 = \mathbf{+500\_000}$.
  - `lowestSimulatedBalanceMinor = -1_000_000`, `deficitMonths = [M_2]`, `endingBalanceDeltaMinor = -9_000_000`.

---

## 9. Cross-Team Handoff Summary

- **`Techknowlk_BackEnd`:** Confirm `IAnalyticsReadRepository` (`MB-023`) excludes `loan_id IS NOT NULL` from `variableIncomeMinor` / `variableExpenseMinor` (in addition to `is_recurring_generated = 0` and `type != 'internal_transfer'`) so loan installments are never double-counted.
- **`Techknowlk_MobileDev` & `Techknowlk_UXUI`:** `DashboardForecastCardDTO` maps 1:1 to Section 4.1 of `MYBUDGET_UIUX_DESIGN_SPEC.md`, clarifying `projected_remaining_minor` = next-month net cashflow and `projected_ending_balance_minor` = cumulative balance.
- **`Techknowlk_QA`:** Use Section 8 (`TV-01`–`TV-10`) as the deterministic Phase 04 calculation verification suite alongside `MYBUDGET_DB_ARCHITECTURE.md` Section 9 (`runIntegrityAudit()`).

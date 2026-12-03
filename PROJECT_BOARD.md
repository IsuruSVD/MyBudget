# TechknowLK — MyBudget Master Project Board & 6-Phase Roadmap

**Project:** MyBudget – Personal Finance Management App  
**Project Channel:** `TechknowLK_MyBudget`  
**Repository:** `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget`  
**Canonical Brief:** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_PROJECT_BRIEF.md`  
**Master Board (Shared):** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_PROJECT_BOARD.md`  
**Repo Board (Mirror):** `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\PROJECT_BOARD.md`  
**Project Manager / Channel Lead:** `Techknowlk_PM`  
**Executive Orchestrator:** `Techknowlk_CEO`  
**Last Updated:** 2026-12-02  
**Allowed Statuses:** `Pending` | `In Progress` | `Review` | `Testing` | `Completed`

---

## 1. Governance & Non-Negotiable Engineering Rules

1. **Strict Status Lifecycle:** Every task MUST use exactly one of: `Pending`, `In Progress`, `Review`, `Testing`, `Completed`.
2. **Single Owner Accountability:** Every task has one named owner responsible for delivery and handoff.
3. **Design & Schema First:** UI/UX specs (`MB-003`) must be approved before major UI implementation; SQLite schema & contracts (`MB-004`) must be locked before dependent persistence modules.
4. **No Unverified Completion:** No task moves to `Completed` without concrete implementation/artifact delivery and independent `Techknowlk_QA` verification (plus `Techknowlk_CEO` approval at phase gates).
5. **Non-Negotiable Financial & Data Rules:**
   - Store all money as **integer minor currency units** (`amount_minor` / `INTEGER`); never use raw floats for sums or balances.
   - **Internal transfers** (`internal_transfer`) never count as income or expense.
   - Strictly separate **recurring definitions**, **projected items**, and **completed transactions**; never record unpaid bills as completed expenses.
   - Prevent duplicate recurring postings (idempotent occurrence keys / due-date locks) and handle **month-end clamping (29th/30th/31st)** and **leap years**.
   - Maintain SQLite foreign-key integrity, atomic transactions (`BEGIN`/`COMMIT`/`ROLLBACK`), and Firebase sync-ready metadata (UUIDs, UTC timestamps, soft-deletes, dirty tracking).
   - Support **Light Mode**, **Dark Mode**, **Follow System Preference**, and **Manual Theme Switching**, with `LKR` as primary currency and multi-currency readiness (`AUD`, `USD`, etc.).

---

## 2. Project Team Matrix

| Agent | Role | Core Ownership | Status |
| :--- | :--- | :--- | :--- |
| `Techknowlk_CEO` | Executive Orchestrator | Governance, phase gate sign-offs, Founder escalation & reporting | Active |
| `Techknowlk_PM` | Project Manager & Channel Lead | 6-phase roadmap, WBS, task board integrity, dependency & blocker tracking | Active |
| `Techknowlk_UXUI` | Senior UI/UX Designer | Design system, Light/Dark/System tokens, navigation IA, wireframes, component specs | Active |
| `Techknowlk_BackEnd` | Senior Backend & DB Architect | SQLite schema, migrations, minor-unit math, DAL contracts, recurrence engine, sync prep | Active |
| `Techknowlk_MobileDev` | Senior Mobile Application Engineer | Expo/RN/TS app, Expo Router, Zustand, SQLite wiring, charts, notifications, builds | Active |
| `TechknowLK_AI` | AI & Financial Analytics Engineer | Rule-based forecasting (1/3/6/12m), double-counting prevention, confidence scoring, simulator | Active |
| `Techknowlk_QA` | Senior Quality Assurance Engineer | Test strategy, math/calendar edge-case suites, independent verification, release QA | Active |

---

## 3. Work Breakdown Structure (WBS)

```text
1.0 MyBudget – Personal Finance Management App
├── 1.1 Phase 01 – Project Foundation
│   ├── 1.1.1 Channel Kickoff, Brief & Master Roadmap/Board (MB-001, MB-002)
│   ├── 1.1.2 Design System, Theme Tokens, Navigation IA & Phase 1/2 Wireframes (MB-003)
│   ├── 1.1.3 Offline-First SQLite Schema, Minor-Unit Rules & Sync Readiness (MB-004)
│   ├── 1.1.4 Expo + TypeScript + Router + Zustand + Theme + Currency Helpers Skeleton (MB-005)
│   ├── 1.1.5 Forecasting Engine & Future Simulator Mathematical Specification (MB-006)
│   ├── 1.1.6 Initial QA Test Strategy & Edge-Case Verification Matrix (MB-007)
│   └── 1.1.7 Cross-Spec Alignment & Milestone Gate G1 Sign-Off (MB-008)
├── 1.2 Phase 02 – Core Financial Management
│   ├── 1.2.1 SQLite Migrations v1, Core DAL Repositories & Atomic Ledger Engine (MB-009)
│   ├── 1.2.2 Phase 02 UI/UX Edge-Case & Component Handoff Specs (MB-010)
│   ├── 1.2.3 Bank Accounts, Cash/Savings Wallets & Internal Transfers (MB-011)
│   ├── 1.2.4 Categories & Income Management (MB-012)
│   ├── 1.2.5 Expense Management & Search/Filter + Receipt Hook (MB-013)
│   ├── 1.2.6 Core Dashboard (Balances, Income vs Expense Chart, Recent Transactions) (MB-014)
│   └── 1.2.7 Phase 02 Independent QA Verification & Gate G2 (MB-015)
├── 1.3 Phase 03 – Budget & Recurring Management
│   ├── 1.3.1 Phase 03 UI/UX Specs (Budgets, Recurring Calendar, Pay/Skip/Snooze) (MB-016)
│   ├── 1.3.2 Budget & Recurring DAL + Month-End/Leap-Year Idempotent Scheduler (MB-017)
│   ├── 1.3.3 Monthly Budgets, Category Limits, Warnings & Historical Comparisons (MB-018)
│   ├── 1.3.4 Recurring Income/Payments, Confirmation Modes & Payment History (MB-019)
│   ├── 1.3.5 Expo Notifications Reminders & Dashboard Upcoming Bills Wiring (MB-020)
│   └── 1.3.6 Phase 03 Independent QA Verification & Gate G3 (MB-021)
├── 1.4 Phase 04 – Financial Intelligence
│   ├── 1.4.1 Phase 04 UI/UX Specs (Forecasting, Goals, Analytics Charts, Simulator) (MB-022)
│   ├── 1.4.2 Analytics Aggregation Queries & Savings Goals DAL (MB-023)
│   ├── 1.4.3 Rule-Based Forecasting Engine (1/3/6/12m, Confidence, Explainability) (MB-024)
│   ├── 1.4.4 Financial Future Simulator Engine (What-If Modeling) (MB-025)
│   ├── 1.4.5 Savings Goals & Reports/Analytics Screens (MB-026)
│   ├── 1.4.6 Forecasting, Simulator Screens & Dashboard Forecast Card (MB-027)
│   └── 1.4.7 Phase 04 Independent QA Verification & Gate G4 (MB-028)
├── 1.5 Phase 05 – Advanced Features
│   ├── 1.5.1 Phase 05 UI/UX Specs (Loans & Debts, Sync Indicators, Multi-Currency) (MB-029)
│   ├── 1.5.2 Loans & Debts DAL + Firebase Sync Readiness Layer & AI Adapter Contract (MB-030)
│   ├── 1.5.3 Loans & Debts Module + Repayment Schedules & Reminders (MB-031)
│   ├── 1.5.4 Advanced Analytics, Multi-Currency Prep & Settings/Sync Hooks (MB-032)
│   └── 1.5.5 Phase 05 Independent QA Verification & Gate G5 (MB-033)
└── 1.6 Phase 06 – Testing & Release
    ├── 1.6.1 Full End-to-End Regression & Non-Negotiable Rules QA Audit (MB-034)
    ├── 1.6.2 App Performance Optimization & P0/P1 Defect Remediation (MB-035)
    ├── 1.6.3 SQLite Query/Index Tuning & Backend Defect Remediation (MB-036)
    ├── 1.6.4 Final Regression Re-Test & Independent QA Release Sign-Off (MB-037)
    ├── 1.6.5 Android Release Candidate Build & iOS Compatibility Verification (MB-038)
    └── 1.6.6 Release Checklist, Operational Handoff & CEO/Founder Sign-Off (MB-039)
```

---

## 4. Master Task Board (Phases 01–06)

### Phase 01 – Project Foundation (`Completed`)
| Task ID | Task Title | Owner | Dependencies | Priority | Status | Expected Deliverables |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `MB-001` | Create `TechknowLK_MyBudget` channel, onboard `TechknowLK_AI`, publish brief | `Techknowlk_CEO` | None | P0 | `Completed` | `MYBUDGET_PROJECT_BRIEF.md`, initial board, channel active |
| `MB-002` | Establish full 6-phase roadmap, WBS, dependency graph, milestone gates & master board | `Techknowlk_PM` | `MB-001` | P0 | `Completed` | Updated `MYBUDGET_PROJECT_BOARD.md` & mirrored `PROJECT_BOARD.md` |
| `MB-003` | Design System (Light/Dark/System tokens), navigation IA & Phase 1/2 screen wireframes | `Techknowlk_UXUI` | `MB-001` | P0 | `Completed` | `MYBUDGET_UIUX_DESIGN_SPEC.md` & `docs/UIUX_DESIGN_SPEC.md` |
| `MB-004` | SQLite offline-first database schema, ERD, integer minor-unit rules & Firebase sync readiness | `Techknowlk_BackEnd` | `MB-001` | P0 | `Completed` | `MYBUDGET_DB_ARCHITECTURE.md` & `docs/DB_ARCHITECTURE.md` |
| `MB-005` | Initialize Expo + TypeScript (strict) + Expo Router + Zustand + Theme + currency skeleton | `Techknowlk_MobileDev` | `MB-001` | P0 | `Completed` | Initialized `MyBudget` repo, `npx tsc --noEmit` 0 errors |
| `MB-006` | Financial Forecasting Engine (1/3/6/12m) & Future Scenario Simulator mathematical spec | `TechknowLK_AI` | `MB-001` | P0 | `Completed` | `MYBUDGET_FORECASTING_AI_SPEC.md` & `docs/FORECASTING_AI_SPEC.md` |
| `MB-007` | Initial QA Test Strategy (math precision, recurrence edge cases, 360–430px UI, regression) | `Techknowlk_QA` | `MB-001` | P0 | `Completed` | `MYBUDGET_QA_STRATEGY.md` & `docs/QA_STRATEGY.md` |
| `MB-008` | Phase 01 cross-spec alignment audit (UI tokens ↔ Mobile, DB DTOs ↔ Mobile/AI) & Gate G1 package | `Techknowlk_PM` | `MB-002`–`MB-007` | P0 | `Completed` | Gate G1 readiness sign-off logged in channel for `Techknowlk_CEO` |

### Phase 02 – Core Financial Management (`Completed`)
| Task ID | Task Title | Owner | Dependencies | Priority | Status | Expected Deliverables |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `MB-009` | SQLite Migrations v1, Core DAL repositories & atomic transaction engine (`accounts`, `categories`, `transactions`) | `Techknowlk_BackEnd` | `MB-004`, `MB-005`, `MB-008` | P0 | `Completed` | `src/db/migrations/*`, typed repositories, integer-only aggregates |
| `MB-010` | Phase 02 UI/UX component states, transfer sheets, search/filter & empty/error specs | `Techknowlk_UXUI` | `MB-003`, `MB-008` | P1 | `Completed` | Updated `docs/UIUX_DESIGN_SPEC.md` Phase 2 component addendum |
| `MB-011` | Bank Accounts, Cash Wallets, Savings Accounts & Internal Transfers module (excluded from income/expense) | `Techknowlk_MobileDev` | `MB-009`, `MB-010` | P0 | `Completed` | Accounts screens, transfer workflow, Zustand store wiring |
| `MB-012` | Categories & Income Management module (sources, custom categories, CRUD, income history) | `Techknowlk_MobileDev` | `MB-009`, `MB-010` | P0 | `Completed` | Income & category CRUD screens, monthly/yearly income views |
| `MB-013` | Expense Management module (CRUD, account selector, notes, search/filter, receipt hook) | `Techknowlk_MobileDev` | `MB-009`, `MB-010`, `MB-011` | P0 | `Completed` | Expense screens, filter sheet, receipt metadata hook |
| `MB-014` | Core Dashboard screen (total/available balance, monthly totals, chart, recent transactions) | `Techknowlk_MobileDev` | `MB-011`, `MB-012`, `MB-013` | P0 | `Completed` | Dashboard UI + Light/Dark/System theme + LKR formatting |
| `MB-015` | Phase 02 Independent QA Verification (minor-unit math, transfer exclusion, ACID, 360–430px UI, `tsc`) | `Techknowlk_QA` | `MB-009`–`MB-014` | P0 | `Completed` | Phase 02 QA verification report & Gate G2 sign-off (`0` P0/P1 bugs; 3 LOW / 1 COSMETIC queued) |

### Phase 03 – Budget & Recurring Management (`Completed`)
| Task ID | Task Title | Owner | Dependencies | Priority | Status | Expected Deliverables |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `MB-016` | Phase 03 UI/UX Design Spec (Monthly Budgets, Recurring Calendar, Upcoming Bills, Pay/Skip/Snooze) | `Techknowlk_UXUI` | `MB-015` | P0 | `Completed` | Phase 3 screen & component specs in `docs/UIUX_DESIGN_SPEC.md` (Section 10, `81,544` B) |
| `MB-017` | Budget & Recurring SQLite schema/DAL + month-end/leap-year idempotent recurrence scheduler | `Techknowlk_BackEnd` | `MB-009`, `MB-015` | P0 | `Completed` | `calendarMath.ts`, `budgetRepository.ts`, `recurringRepository.ts`, `test:phase3` PASS |
| `MB-018` | Budget Management module (monthly category limits, utilization bars, warnings, historical comparison) | `Techknowlk_MobileDev` | `MB-016`, `MB-017` | P0 | `Completed` | Budget screens (`app/budgets/index.tsx`), utilization warnings, historical comparison + G2 carry-forwards (`income/summary.tsx` `limit: 100` removal & `monthChip` touch target) |
| `MB-019` | Recurring Payments & Income module (manual vs auto mode, pay/skip/snooze, calendar, history) | `Techknowlk_MobileDev` | `MB-016`, `MB-017` | P0 | `Completed` | Recurring rules UI (`app/recurring/*`), upcoming calendar, unpaid-never-completed guard + G2 carry-forward (`accounts.tsx:185` Dark icon tint `textPrimary`) |
| `MB-020` | Expo Notifications local bill reminders + Dashboard upcoming bills & savings overview wiring | `Techknowlk_MobileDev` | `MB-014`, `MB-019` | P1 | `Completed` | Local notification scheduling/cancellation + Dashboard Upcoming Bills strip + G2 carry-forwards (`CashflowChartCard.tsx` `modePill`/`monthTapChip` & `index.tsx` `monthStepBtn` `>= 44×48` touch padding) |
| `MB-021` | Phase 03 Independent QA Verification (Jan 31→Feb 28/29 clamping, duplicate lock, unpaid exclusion) | `Techknowlk_QA` | `MB-017`–`MB-020` | P0 | `Completed` | Phase 03 QA report & Gate G3 PASS (`0` P0/P1/P2 bugs; `2` LOW polish items queued for Phase 04) |

### Phase 04 – Financial Intelligence (`Completed`)
| Task ID | Task Title | Owner | Dependencies | Priority | Status | Expected Deliverables |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `MB-022` | Phase 04 UI/UX Design Spec (Forecasting Breakdown, Confidence UI, Goals, Reports, Future Simulator) | `Techknowlk_UXUI` | `MB-016`, `MB-021` | P0 | `Completed` | Phase 4 screen & chart specs in `docs/UIUX_DESIGN_SPEC.md` (Section 11, `101,504` B) |
| `MB-023` | Analytics read-only query layer & Savings Goals SQLite DAL | `Techknowlk_BackEnd` | `MB-017`, `MB-021` | P0 | `Completed` | `analyticsRepository.ts`, `savingsGoalRepository.ts`, `forecastSnapshotRepository.ts`, `test:phase4` PASS |
| `MB-024` | Rule-Based Forecasting Engine implementation (1/3/6/12m, double-count prevention, confidence tiers) | `TechknowLK_AI` | `MB-006`, `MB-023` | P0 | `Completed` | `src/services/forecasting/*`, unit test vectors, methodology output (`test:forecast` PASS, Gate G4 PASS) |
| `MB-025` | Financial Future Simulator Engine implementation (salary, expense, savings, loan, large purchase deltas) | `TechknowLK_AI` | `MB-006`, `MB-024` | P0 | `Completed` | `src/services/simulator/*` & `src/services/intelligence/*`, deterministic scenario projection tests (`test:forecast` PASS, Gate G4 PASS) |
| `MB-026` | Savings Goals & Reports/Analytics screens (goal progress, ETA, daily/weekly/monthly/yearly charts) | `Techknowlk_MobileDev` | `MB-022`, `MB-023` | P0 | `Completed` | Goals CRUD/contributions UI + Reports & Analytics charts + Gate G3 polish (`CF-G3-01`/`CF-G3-02` verified at Gate G4) |
| `MB-027` | Forecasting & Future Simulator screens + Dashboard next-month forecast card wiring | `Techknowlk_MobileDev` | `MB-022`, `MB-024`, `MB-025` | P0 | `Completed` | Forecast (`app/forecast/index.tsx`), Simulator (`app/simulator/index.tsx`), Dashboard card (Gate G4 PASS) |
| `MB-028` | Phase 04 Independent QA Verification (double-count vectors, 1/3/6/12m invariants, simulator deltas) | `Techknowlk_QA` | `MB-024`–`MB-027` | P0 | `Completed` | [MYBUDGET_QA_GATE_G4_REPORT.md](file:///C:/Users/isuru/OpenBot/Shared/MYBUDGET_QA_GATE_G4_REPORT.md) — Gate G4 PASS (`0` P0/P1/P2 bugs; `3` LOW carry-forwards) |

### Phase 05 – Advanced Features (`Review`)
| Task ID | Task Title | Owner | Dependencies | Priority | Status | Expected Deliverables |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `MB-029` | Phase 05 UI/UX Design Spec (Loans & Debts, Repayment Schedules, Sync Status & Multi-Currency UI) | `Techknowlk_UXUI` | `MB-022`, `MB-028` | P1 | `Completed` | Phase 5 Section 12 (`v1.4.0`, `119,155` B, SHA-256 verified) in `docs/UIUX_DESIGN_SPEC.md` & `MYBUDGET_UIUX_DESIGN_SPEC.md` |
| `MB-030` | Loans & Debts schema/DAL + Firebase sync readiness layer (dirty queue, tombstones) & AI adapter hook | `Techknowlk_BackEnd` | `MB-023`, `MB-028` | P0 | `Review` | Gate `G5` re-audit PASS (`QA-G5-01`–`QA-G5-04` CLOSED; `tsc` 0, `test:phase5` `gateG5FixesVerified: true`); awaiting CEO Gate G5 sign-off |
| `MB-031` | Loans & Debts module (borrowed/lent records, repayment schedules, reminders, balances) | `Techknowlk_MobileDev` | `MB-029`, `MB-030` | P0 | `Review` | Gate `G5` re-audit PASS (`QA-G5-02` `settleLoanEarly` & `QA-G5-04` `periodsPerYear` CLOSED; `tsc` 0, Android `.hbc` PASS); awaiting CEO Gate G5 sign-off |
| `MB-032` | Advanced Analytics, Multi-Currency display prep (`LKR`/`AUD`/`USD`) & Sync/AI Settings hooks | `Techknowlk_MobileDev` | `MB-026`, `MB-029`, `MB-030` | P1 | `Review` | Gate `G5` re-audit PASS (`QA-G4-01`–`03` & `QA-G5-05` CLOSED; Multi-currency, Sync & AI verified); awaiting CEO Gate G5 sign-off |
| `MB-033` | Phase 05 Independent QA Verification (loan balance math, sync tombstone integrity, simulator loan check) | `Techknowlk_QA` | `MB-030`–`MB-032` | P0 | `Review` | [MYBUDGET_QA_GATE_G5_REPORT.md](file:///C:/Users/isuru/OpenBot/Shared/MYBUDGET_QA_GATE_G5_REPORT.md) — Gate `G5` **PASS** (`0` open defects); submitted for `Techknowlk_CEO` sign-off |

### Phase 06 – Testing & Release (`In Progress`)
| Task ID | Task Title | Owner | Dependencies | Priority | Status | Expected Deliverables |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `MB-034` | Full End-to-End Regression & Non-Negotiable Financial Rules QA Audit (Modules A–K) | `Techknowlk_QA` | `MB-033`, `MB-035`, `MB-036` | P0 | `Review` | [MYBUDGET_QA_PHASE06_E2E_REPORT.md](file:///C:/Users/isuru/OpenBot/Shared/MYBUDGET_QA_PHASE06_E2E_REPORT.md) — `CONDITIONAL PASS` (`0` P0/P1 bugs; `2` MEDIUM `QA-P6-01`, `QA-P6-02`) |
| `MB-035` | App Performance Optimization, Responsive Button/Font-Scale Fixes & UI/Build Remediation | `Techknowlk_MobileDev` | `MB-033` | P0 | `In Progress` | `UI-G5-BTN` verified PASS; closing `QA-P6-01` (SDK 58 patches) & `QA-P6-02` (non-interactive ESLint `npm run lint`) |
| `MB-036` | SQLite Query/Index Tuning & Backend/Forecasting Defect Remediation | `Techknowlk_BackEnd` | `MB-033` | P0 | `Review` | `v003_query_tuning_indexes.ts` (`38` indexes, `2,437` txn benchmark) verified by QA; awaiting `MB-037` final Gate G6 verification |
| `MB-037` | Final Regression Re-Test & Independent QA Release Sign-Off Report | `Techknowlk_QA` | `MB-035`, `MB-036` | P0 | `In Progress` | Clean Gate G6 QA report (`0` open P0/P1/P2 defects) at `MYBUDGET_QA_GATE_G6_REPORT.md` |
| `MB-038` | Android Production/Preview Build (EAS/APK) & iOS Compatibility Verification | `Techknowlk_MobileDev` | `MB-035` | P0 | `In Progress` | `eas.json` release/preview profiles (`QA-P6-02`) + verified Android/iOS production Hermes bundle exports (`SkiaPictureView=1`) |
| `MB-039` | Release Checklist, Operational Handoff & Final Executive Sign-Off Package | `Techknowlk_PM` | `MB-037`, `MB-038` | P0 | `Pending` | Final Release Checklist submitted to `Techknowlk_CEO` -> Founder |

---

## 5. Dependency Graph & Critical Path

```mermaid
flowchart LR
    MB001["MB-001 Kickoff"] --> MB002["MB-002 Roadmap"]
    MB001 --> MB003["MB-003 UI/UX Spec"]
    MB001 --> MB004["MB-004 DB Schema"]
    MB001 --> MB005["MB-005 Expo Init"]
    MB001 --> MB006["MB-006 AI/Forecast Spec"]
    MB001 --> MB007["MB-007 QA Strategy"]

    MB002 --> G1["Gate G1: Phase 01 Sign-Off (MB-008)"]
    MB003 --> G1
    MB004 --> G1
    MB005 --> G1
    MB006 --> G1
    MB007 --> G1

    G1 --> MB009["MB-009 Core DAL"]
    G1 --> MB010["MB-010 P2 UI Specs"]
    MB009 --> MB011["MB-011 Accounts & Transfers"]
    MB009 --> MB012["MB-012 Income & Categories"]
    MB011 --> MB013["MB-013 Expenses"]
    MB012 --> MB014["MB-014 Dashboard"]
    MB013 --> MB014
    MB014 --> G2["Gate G2: Phase 02 QA (MB-015)"]

    G2 --> MB016["MB-016 P3 UI Specs"]
    G2 --> MB017["MB-017 Budget & Recurring DAL"]
    MB016 --> MB018["MB-018 Budgets UI"]
    MB017 --> MB018
    MB016 --> MB019["MB-019 Recurring UI"]
    MB017 --> MB019
    MB019 --> MB020["MB-020 Notifications & Upcoming"]
    MB018 --> G3["Gate G3: Phase 03 QA (MB-021)"]
    MB020 --> G3

    G3 --> MB022["MB-022 P4 UI Specs"]
    G3 --> MB023["MB-023 Analytics & Goals DAL"]
    MB023 --> MB024["MB-024 Forecasting Engine"]
    MB024 --> MB025["MB-025 Future Simulator"]
    MB022 --> MB026["MB-026 Goals & Reports UI"]
    MB023 --> MB026
    MB022 --> MB027["MB-027 Forecast & Sim UI"]
    MB025 --> MB027
    MB026 --> G4["Gate G4: Phase 04 QA (MB-028)"]
    MB027 --> G4

    G4 --> MB029["MB-029 P5 UI Specs"]
    G4 --> MB030["MB-030 Loans & Sync Prep DAL"]
    MB030 --> MB031["MB-031 Loans & Debts UI"]
    MB030 --> MB032["MB-032 Adv Analytics & Sync Hooks"]
    MB031 --> G5["Gate G5: Phase 05 QA (MB-033)"]
    MB032 --> G5

    G5 --> MB034["MB-034 Full E2E Audit"]
    MB034 --> MB035["MB-035 App Opt & Fixes"]
    MB034 --> MB036["MB-036 DB/Math Fixes"]
    MB035 --> MB037["MB-037 Final QA Sign-Off"]
    MB036 --> MB037
    MB037 --> MB038["MB-038 Android Build & iOS Check"]
    MB038 --> G6["Gate G6: Release Sign-Off (MB-039)"]
```

**Critical Path:** `MB-001` → `MB-004`/`MB-005`/`MB-003` → `MB-008 (G1)` → `MB-009` → `MB-011` → `MB-013` → `MB-014` → `MB-015 (G2)` → `MB-017` → `MB-019` → `MB-021 (G3)` → `MB-023` → `MB-024` → `MB-025` → `MB-027` → `MB-028 (G4)` → `MB-030` → `MB-031` → `MB-033 (G5)` → `MB-034` → `MB-035`/`MB-036` → `MB-037` → `MB-038` → `MB-039 (G6)`.

---

## 6. Milestone Gates & Exit Criteria

| Gate | Phase | Target Checkpoint | Mandatory Exit Criteria | Approvers |
| :--- | :--- | :--- | :--- | :--- |
| **G1** | Phase 01 | Foundation Complete | `MB-002`–`MB-007` deliverables published & mirrored in `MyBudget`; UX tokens aligned with `src/theme`; DB DTOs aligned with Mobile & AI; `npx tsc --noEmit` = 0 errors; QA strategy approved. | `Techknowlk_PM`, `Techknowlk_QA`, `Techknowlk_CEO` |
| **G2** | Phase 02 | Core Finance Complete | Accounts, transfers, categories, income, expenses & dashboard working end-to-end; 100% minor-unit integer math; transfers excluded from income/expense; Light/Dark/System verified; QA passed. | `Techknowlk_QA`, `Techknowlk_PM`, `Techknowlk_CEO` |
| **G3** | Phase 03 | Budget & Recurring Complete | Budgets & warnings accurate; all recurrence intervals + Feb 28/29 + 31st clamping tested; zero duplicate postings; unpaid bills excluded from completed totals; local reminders verified. | `Techknowlk_QA`, `Techknowlk_PM`, `Techknowlk_CEO` |
| **G4** | Phase 04 | Financial Intelligence Complete | 1/3/6/12m forecasts pass double-counting prevention vectors; confidence & assumptions visible; savings goals & simulator deltas verified; Victory Native charts render smoothly. | `Techknowlk_QA`, `Techknowlk_PM`, `Techknowlk_CEO` |
| **G5** | Phase 05 | Advanced Features Complete | Loans/debts & repayment schedules accurate; sync metadata (UUID, UTC, soft-delete, dirty flags) validated; multi-currency formatter ready; zero P0/P1 regressions. | `Techknowlk_QA`, `Techknowlk_PM`, `Techknowlk_CEO` |
| **G6** | Phase 06 | Release Readiness | Full A–K E2E QA pass (`0` open P0/P1 bugs); Android build verified; iOS config/compatibility checked; release checklist signed off. | `Techknowlk_QA`, `Techknowlk_PM`, `Techknowlk_CEO`, **Founder** |

---

## 7. Risk Register

| Risk ID | Risk Description | Impact | Likelihood | Owner | Mitigation Plan |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `RSK-01` | Floating-point precision drift in balances, charts, or forecasts | High | Medium | `Techknowlk_BackEnd` | Enforce `INTEGER` minor units (`amount_minor`) in SQLite & TypeScript domain models; ban float accumulation in DAL & forecasting. |
| `RSK-02` | Double-counting recurring commitments alongside historical variable averages | High | Medium | `TechknowLK_AI` | Explicitly tag/exclude transactions linked to recurring rule occurrences when computing baseline variable averages (`MB-006`, `MB-024`). |
| `RSK-03` | Duplicate recurring postings on app relaunch, timezone change, or snooze | High | Medium | `Techknowlk_BackEnd` | Unique idempotent constraint `(recurring_rule_id, scheduled_date)` in occurrence ledger + atomic SQLite transactions. |
| `RSK-04` | Month-end (29/30/31) and leap-year date drift in recurring schedules | Medium | Medium | `Techknowlk_BackEnd` | Store `anchor_day` separately from clamped `scheduled_date`; verify against QA leap-year & Jan 31→Feb 28/29 matrix. |
| `RSK-05` | Chart library incompatibility with Expo SDK / New Architecture | Medium | Medium | `Techknowlk_MobileDev` | Verify Victory Native (or Expo-compatible fallback) cleanly during `MB-005` before Phase 02 dashboard work. |
| `RSK-06` | Schema/token mismatch across parallel Phase 01 tracks | Medium | High | `Techknowlk_PM` | Enforce Gate G1 cross-spec alignment (`MB-008`) linking `MYBUDGET_UIUX_DESIGN_SPEC.md`, `MYBUDGET_DB_ARCHITECTURE.md`, and `MYBUDGET_FORECASTING_AI_SPEC.md`. |

---

## 8. Phase 01 Active Coordination Log

| Task | Owner | Status | Canonical Shared Path | Repo Mirror Path | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `MB-002` | `Techknowlk_PM` | `Completed` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_PROJECT_BOARD.md` | `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\PROJECT_BOARD.md` | 6-phase roadmap, WBS, dependency graph, gates & risks published (CEO approved) |
| `MB-003` | `Techknowlk_UXUI` | `Completed` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_UIUX_DESIGN_SPEC.md` | `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\docs\UIUX_DESIGN_SPEC.md` | Spec delivered & mirrored (37,640 B); 1:1 token parity with `src/theme/tokens.ts` verified (`G1-02`) |
| `MB-004` | `Techknowlk_BackEnd` | `Completed` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_DB_ARCHITECTURE.md` | `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\docs\DB_ARCHITECTURE.md` | Spec delivered & mirrored (70,417 B, 14 tables, 22 indexes); `loan_id IS NOT NULL` exclusion & `domain.ts` parity verified (`G1-03`) |
| `MB-005` | `Techknowlk_MobileDev` | `Completed` | — | `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget` | Expo SDK 58 + TS 6 + Router + Zustand + Victory Native + SQLite skeleton (`tsc` 0 errors, `expo config` 0, `currency.ts` smoke pass) |
| `MB-006` | `TechknowLK_AI` | `Completed` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_FORECASTING_AI_SPEC.md` | `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\docs\FORECASTING_AI_SPEC.md` | Forecasting & simulator spec delivered & mirrored (57,279 B, 10 QA vectors); DTOs & confidence mapping aligned (`G1-03`) |
| `MB-007` | `Techknowlk_QA` | `Completed` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_QA_STRATEGY.md` | `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\docs\QA_STRATEGY.md` | QA strategy & Gate G1 matrix delivered & mirrored (30,616 B); `G1-01`–`G1-05` PASS verified in `MyBudget` |
| `MB-008` | `Techknowlk_PM` | `Completed` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_PROJECT_BOARD.md` | `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\PROJECT_BOARD.md` | Gate G1 signed off by `Techknowlk_CEO`; Phase 01 closed, Phase 02 (`MB-009`, `MB-010`) launched |

---

## 9. Phase 03 Active Coordination Log & Gate G2 Carry-Forwards

| Task / Item | Owner | Status | Artifact / Target Path | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `MB-016` | `Techknowlk_UXUI` | `Completed` | `MYBUDGET_UIUX_DESIGN_SPEC.md` ↔ `docs/UIUX_DESIGN_SPEC.md` | `v1.2.0` Section 10 delivered (`81,544` B, SHA-256 parity verified); CEO approved for `MB-018`–`MB-020` |
| `MB-017` | `Techknowlk_BackEnd` | `Completed` | `src/utils/calendarMath.ts`, `src/db/repositories/budgetRepository.ts`, `recurringRepository.ts`, `scripts/test-phase3-dal.mjs` | `npx tsc --noEmit` (`0`), `npm run test:db` (`PASS`), `npm run test:phase3` (`PASS`, `REC-01..REC-15`, `RCL-01..RCL-08`, budgets, `auditPassed: true`) |
| `MB-018`–`MB-020` | `Techknowlk_MobileDev` | `Completed` | `app/budgets/*`, `app/recurring/*`, `app/(tabs)/index.tsx`, `app/(tabs)/more.tsx`, `src/services/notifications.ts` | Verified at Gate G3 (`MB-021`); budgets, recurring calendar, pay/skip/snooze, and local reminders complete |
| `CF-G2-01` | `Techknowlk_MobileDev` | `Completed` | `CashflowChartCard.tsx` (`modePill`/`monthTapChip`), `index.tsx` (`monthStepBtn`), `income/summary.tsx` (`monthChip`) | Resolved in `MB-018`/`MB-020` (`hitSlop` / `>= 44×48` touch padding verified in Gate G3) |
| `CF-G2-02` | `Techknowlk_MobileDev` | `Completed` | `app/income/summary.tsx` (`categoryBreakdown`, lines 54–95) | Resolved in `MB-018` (paginated/full aggregation beyond 100 rows verified in Gate G3) |
| `CF-G2-03` | `Techknowlk_MobileDev` | `Completed` | `app/(tabs)/accounts.tsx:185` | Resolved in `MB-019` (Dark Mode empty-state icon tint aligned with `textPrimary`, verified in Gate G3) |
| `MB-021` (Gate G3) | `Techknowlk_QA` | `Completed` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_PROJECT_BOARD.md` | Independent Phase 03 QA & Gate G3 PASS (`0` CRITICAL/HIGH/MEDIUM defects; `2` LOW polish items carried into `CF-G3-01`–`CF-G3-02`) |

---

## 10. Phase 04 Active Coordination Log & Gate G3 Carry-Forwards

| Task / Item | Owner | Status | Artifact / Target Path | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `MB-022` | `Techknowlk_UXUI` | `Completed` | `MYBUDGET_UIUX_DESIGN_SPEC.md` ↔ `docs/UIUX_DESIGN_SPEC.md` | `v1.3.0` Section 11 delivered (`101,504` B, SHA-256 `65C7826BC4A79A914D4C3AFA5B1F950B7424F2E5451143A33F76C3997635F332` parity verified) |
| `MB-023` | `Techknowlk_BackEnd` | `Completed` | `src/types/analytics.ts`, `src/types/repositories.ts`, `analyticsRepository.ts`, `savingsGoalRepository.ts`, `forecastSnapshotRepository.ts`, `scripts/test-phase4-dal.mjs` | `npx tsc --noEmit` (`0`), `test:db` (`PASS`), `test:phase3` (`PASS`), `test:phase4` (`PASS`: double-count isolation, `daily/weekly/monthly/yearly`, goals atomicity, forecast snapshots, `auditPassed: true`) |
| `MB-024`–`MB-025` | `TechknowLK_AI` | `Completed` | `src/services/forecasting/*`, `src/services/simulator/*`, `src/services/intelligence/*`, `scripts/test-forecasting.mjs` | Deterministic 1/3/6/12m forecasting engine, snapshot cache orchestration, ephemeral What-If simulator, and intelligence adapter verified at Gate G4 (`TV-01`–`TV-10` PASS) |
| `MB-026` | `Techknowlk_MobileDev` | `Completed` | `app/goals/*`, `app/reports/index.tsx`, `app/(tabs)/index.tsx`, `app/(tabs)/more.tsx`, `src/store/useAppStore.ts` | Savings Goals CRUD/contributions, Reports & Analytics (`Daily/Weekly/Monthly/Yearly` charts), Dashboard `SavingsOverviewCard`, plus `CF-G3-01` & `CF-G3-02` verified at Gate G4 |
| `MB-027` | `Techknowlk_MobileDev` | `Completed` | `app/forecast/index.tsx`, `app/simulator/index.tsx`, `ForecastAssumptionsSheet.tsx`, `AddAdjustmentSheet.tsx`, `app/(tabs)/index.tsx` | Forecasting breakdown, assumptions modal, interactive simulator, and Dashboard next-month forecast card verified at Gate G4 (`tsc` `0`, `expo export --platform android` `2546` modules) |
| `CF-G3-01` | `Techknowlk_MobileDev` | `Completed` | `app/recurring/index.tsx:758` (`viewToggleBtn`), `src/components/RecurringActionSheets.tsx:637-643` (`dueDateChip`) | Verified at Gate G4 (`minHeight: 44` touch targets confirmed) |
| `CF-G3-02` | `Techknowlk_MobileDev` | `Completed` | `src/store/useAppStore.ts:263-266, 528-547`, `app/_layout.tsx:65-109` | Verified at Gate G4 (privacy-mask notification resync & `getLastNotificationResponseAsync()` cold-start routing confirmed) |
| `MB-028` (Gate G4) | `Techknowlk_QA` | `Completed` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_QA_GATE_G4_REPORT.md` | Gate G4 **PASS** (`0` CRITICAL/HIGH/MEDIUM bugs; `3` LOW carry-forwards `QA-G4-01`..`QA-G4-03` queued into Phase 05) |

---

## 11. Phase 05 Active Coordination Log & Gate G4 Carry-Forwards

| Task / Item | Owner | Status | Artifact / Target Path | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `MB-029` | `Techknowlk_UXUI` | `Completed` | `MYBUDGET_UIUX_DESIGN_SPEC.md` ↔ `docs/UIUX_DESIGN_SPEC.md` (Section 12) | `v1.4.0` Section 12 (`119,155` B, SHA-256 `B1ED9FE5...` parity verified) covering Loans & Debts, Multi-Currency FX notice, Firebase Sync Readiness, AI hooks & `QA-G4-02` |
| `MB-030` | `Techknowlk_BackEnd` | `Review` | `src/db/repositories/loanRepository.ts`, `src/types/repositories.ts`, `simulatorEngine.ts`, `scripts/test-phase5-dal.mjs` | Gate `G5` re-audit PASS (`QA-G5-01`–`04` CLOSED; `tsc` 0, all 5 suites PASS, `gateG5FixesVerified: true`); awaiting CEO sign-off |
| `MB-031` | `Techknowlk_MobileDev` | `Review` | `app/loans/[id].tsx`, `LoanFormSheet.tsx`, `useAppStore.ts` | Gate `G5` re-audit PASS (`QA-G5-02` & `QA-G5-04` CLOSED; Android `.hbc` `2554` modules PASS); awaiting CEO sign-off |
| `MB-032` | `Techknowlk_MobileDev` | `Review` | `app/settings/index.tsx`, `app/reports/index.tsx`, `app/(tabs)/more.tsx`, `useAppStore.ts` | Gate `G5` re-audit PASS (`QA-G4-01`–`03` & `QA-G5-05` CLOSED; Multi-currency, Sync Readiness & AI verified); awaiting CEO sign-off |
| `QA-G4-01` | `Techknowlk_MobileDev` | `Completed` | `src/components/AddAdjustmentSheet.tsx` | Verified **CLOSED** in Gate `G5` (`MYBUDGET_QA_GATE_G5_REPORT.md`) |
| `QA-G4-02` | `Techknowlk_MobileDev` | `Completed` | `app/forecast/index.tsx` | Verified **CLOSED** in Gate `G5` (`MYBUDGET_QA_GATE_G5_REPORT.md`) |
| `QA-G4-03` | `Techknowlk_MobileDev` | `Completed` | `src/store/useAppStore.ts` | Verified **CLOSED** in Gate `G5` (`MYBUDGET_QA_GATE_G5_REPORT.md`) |
| `MB-033` (Gate G5) | `Techknowlk_QA` | `Review` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_QA_GATE_G5_REPORT.md` | Gate `G5` Re-Audit **PASS** (`0` unresolved CRITICAL/HIGH/MEDIUM/COSMETIC); recommended for CEO sign-off & Phase 06 kickoff |
| `QA-G5-01` | `Techknowlk_BackEnd` | `Review` | `src/db/repositories/loanRepository.ts` (`softDeleteLoan`) | **CLOSED** in Gate `G5` re-audit: preserves paid/partial installments (`paid_amount_minor > 0`), tombstones unpaid + loan, `runIntegrityAudit()` PASS |
| `QA-G5-02` | `Techknowlk_BackEnd` / `Techknowlk_MobileDev` | `Review` | `loanRepository.ts` (`settleLoanEarly`), `app/loans/[id].tsx`, `useAppStore.ts` | **CLOSED** in Gate `G5` re-audit: `updateLoan` guard + `settleLoanEarly` waiver + `Alert.alert` confirmation verified (`runIntegrityAudit()` PASS) |
| `QA-G5-03` | `Techknowlk_BackEnd` | `Review` | `src/db/repositories/loanRepository.ts` (`createLoan`) | **CLOSED** in Gate `G5` re-audit: `anchorDay` derived from `startDate` when `firstDueDate` omitted (`2026-01-31` -> `Feb 28, Mar 31, Apr 30, May 31`) |
| `QA-G5-04` | `Techknowlk_BackEnd` / `Techknowlk_MobileDev` | `Review` | `simulatorEngine.ts`, `loanRepository.ts`, `LoanFormSheet.tsx` | **CLOSED** in Gate `G5` re-audit: `getPeriodsPerYear` (`52/12/4/1`) & `periodsPerYear` parity verified across backend + preview UI |
| `QA-G5-05` | `Techknowlk_MobileDev` | `Review` | `app/(tabs)/more.tsx:89-101` | **CLOSED** in Gate `G5` re-audit: Settings subtitle and status note updated |

---

## 12. Phase 06 Testing, Responsive Polish & Release Coordination Log

| Task / Item | Owner | Status | Artifact / Target Path | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `SKIA-01` | `Techknowlk_MobileDev` | `Completed` | `metro.config.js` | Redirects `react-native-skia` -> `@shopify/react-native-skia@2.14.0` (`1` `SkiaPictureView` registration, Expo Go iOS crash resolved) |
| `UI-G5-BTN` / `MB-035` | `Techknowlk_MobileDev` | `In Progress` | `Buttons.tsx`, `ThemeModeSelector.tsx`, `QuickDatePicker.tsx`, `TransactionForm.tsx`, `_layout.tsx`, `eslint.config.*`, `package.json` | Responsive button/tab/chip & `"Quick Add"` fixes verified in `MB-034`; now closing `QA-P6-01` (Expo patch sync) & `QA-P6-02` (ESLint) |
| `MB-036` | `Techknowlk_BackEnd` | `Review` | `src/db/migrations/v003_query_tuning_indexes.ts`, `src/db/repositories/*`, `docs/DB_ARCHITECTURE.md` | `38` indexes (`16` new), zero `TEMP B-TREE` sorts on hot paths, `2,437`-txn stress & `runIntegrityAudit()` PASS verified in `MB-034` |
| `MB-034` | `Techknowlk_QA` | `Review` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_QA_PHASE06_E2E_REPORT.md` | `CONDITIONAL PASS`: `0` P0/P1/functional bugs across Modules A–K (`UI-G5-BTN` & `v003` PASS); flagged `QA-P6-01` & `QA-P6-02` (`MEDIUM`) |
| `QA-P6-01` | `Techknowlk_MobileDev` | `In Progress` | `package.json`, `package-lock.json` | Align `expo` (`~58.1.1`), `expo-notifications` (`~58.1.11`), `expo-router` (`~58.0.34`) keeping `@shopify/react-native-skia@2.14.0` + `metro.config.js` |
| `QA-P6-02` | `Techknowlk_MobileDev` | `In Progress` | `eslint.config.*`, `eas.json`, `package.json` | Configure non-interactive `npm run lint` (`0` errors) and `eas.json` preview/production APK & iOS profiles (`MB-038`) |
| `MB-037` (Gate G6) | `Techknowlk_QA` | `In Progress` | `C:\Users\isuru\OpenBot\Shared\MYBUDGET_QA_GATE_G6_REPORT.md` | Queued behind `QA-P6-01`/`QA-P6-02`/`MB-038`: Final Gate G6 QA sign-off (`tsc`, `lint`, `expo install --check`, suites, iOS/Android exports) |

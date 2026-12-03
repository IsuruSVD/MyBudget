# PROJECT BRIEF: MyBudget – Personal Finance Management App

**Organization:** TechknowLK  
**Project Name:** MyBudget – Personal Finance Management App  
**Project Channel:** `TechknowLK_MyBudget`  
**Repository Path:** `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget`  
**Initiated By:** TechknowLK_CEO (under Founder Directive)  
**Date:** 2026-12-01  

---

## 1. Executive Vision & Objective
Deliver a reliable, polished, offline-first, production-ready personal finance management mobile application (**MyBudget**) for Android (with iOS compatibility), engineered with strict financial precision, modern one-handed mobile UX, recurring schedule automation, rule-based forecasting, and scenario simulation.

---

## 2. Technical Stack & Platform Strategy
- **Target Platform:** Android initially, with full iOS compatibility in mind.
- **Strategy:** Offline-first local persistence; architecture prepared for future Firebase cloud sync.
- **Primary Currency:** `LKR` (multi-currency-ready schema supporting future `AUD`, `USD`, etc.).
- **Tech Stack:**
  - React Native + Expo + TypeScript (strict mode)
  - Expo Router (file-based navigation)
  - SQLite / `expo-sqlite` (offline relational persistence + migrations)
  - Zustand (state management)
  - Victory Native (or actively maintained compatible React Native chart library verified for Expo)
  - Expo Notifications (local bill & recurring reminders)
  - Firebase (future cloud sync readiness: sync metadata, UUIDs, `updated_at`, soft-deletes)

---

## 3. Core Application Modules
1. **A. Dashboard:** Total balance, monthly income, monthly expenses, available balance, savings overview, income vs. expense charts, recent transactions, upcoming bills, next-month financial forecast.
2. **B. Income Management:** Add/edit/delete income, multiple income sources, income categories, recurring income, income history, monthly/yearly reports.
3. **C. Expense Management:** Add/edit/delete expenses, custom categories, payment account selection, notes, search & filtering, future receipt attachment hook.
4. **D. Budget Management:** Monthly budget creation, category limits, utilization indicators, remaining budget, warnings, historical budget comparisons.
5. **E. Bank Accounts & Wallets:** Multiple bank accounts, cash wallets, savings accounts, balances, deposits/withdrawals, internal account transfers (**MUST NOT count as income or expenses**).
6. **F. Recurring Payments & Income:** Daily, weekly, monthly, quarterly, 6-month, yearly, custom intervals; Start/Next Due/Optional End date, reminder settings, active/inactive; Manual confirmation vs. Automatic recording modes; Mark as paid, Skip, Snooze, Edit schedule, Payment history, Upcoming calendar (**NEVER record unpaid payments as completed expenses**).
7. **G. Financial Forecasting:** Rule-based engine predicting 1, 3, 6, 12 months (income, expenses, remaining balance, savings, category expenses, upcoming recurring payments, commitments). Avoid double-counting recurring items in historical averages. Confidence levels (`High`, `Medium`, `Low`) + transparent methodology & assumptions.
8. **H. Savings Goals:** Create goals, target amounts, record contributions, track progress, estimate target completion dates.
9. **I. Loans & Debts:** Loan records, borrowed & lent money, repayment schedules, outstanding balances, payment reminders.
10. **J. Reports & Analytics:** Daily/weekly/monthly/yearly reports, category expenses, income vs. expenses, savings growth, account balance history.
11. **K. Financial Future Simulator:** Interactive what-if modeling (salary increase, expense delta, monthly savings, new loans, additional recurring expenses, large planned purchases) showing balance & savings impact.

---

## 4. Non-Negotiable Financial Data & Engineering Rules
- Store all monetary values as **integer minor currency units** (e.g., `amount_minor` / cents/paisa) — **never** use raw floating-point arithmetic for financial sums or balances.
- Strictly separate **recurring definitions** from **actual completed transactions** and **projected/simulated transactions**.
- **Never** count internal transfers as income or expense.
- **Never** record unpaid recurring bills as completed expenses.
- Prevent duplicate recurring postings (idempotent occurrence keys / due-date locks).
- Correctly handle **month-end dates** (e.g., 29th/30th/31st clamping) and **leap years**.
- Maintain full auditability, foreign-key integrity, and atomic SQLite transactions (`BEGIN` / `COMMIT` / `ROLLBACK`).

---

## 5. UI/UX Standards
- Premium, modern, one-handed mobile-first ergonomics.
- Clean dashboard, modern financial cards, interactive charts, minimal smooth animations.
- Full **Light Mode**, **Dark Mode**, **Follow System Preference**, and **Manual Theme Switching**.
- Consistent semantic design system (tokens, typography, spacing, accessible contrast).

---

## 6. Project Team & Responsibilities
| Agent | Role | Core Ownership |
| :--- | :--- | :--- |
| **`Techknowlk_CEO`** | Executive Orchestrator | Overall delivery, governance, architectural sign-offs, Founder reporting |
| **`Techknowlk_PM`** | Project Manager (Channel Lead) | Roadmap, WBS, task board (`Pending`/`In Progress`/`Review`/`Testing`/`Completed`), daily coordination |
| **`Techknowlk_UXUI`** | UI/UX Designer | Design system, Light/Dark theme tokens, wireframes, screen layouts, one-handed UX specs |
| **`Techknowlk_BackEnd`** | Database & Backend Engineer | SQLite schema, migrations, DAL/repositories, financial math utilities, Firebase sync readiness |
| **`Techknowlk_MobileDev`** | Mobile Application Engineer | Expo/TypeScript app initialization, Expo Router, Zustand, SQLite wiring, UI screens, Android/iOS build |
| **`TechknowLK_AI`** | AI & Financial Analytics Engineer | Rule-based forecasting engine, double-counting prevention, confidence scoring, future simulator, AI architecture |
| **`Techknowlk_QA`** | QA Engineer | Test strategy, calculation accuracy suites, recurrence & calendar edge-case verification, regression & release QA |

---

## 7. Governance & Delivery Phases
- **Phases:** Phase 01 (Foundation) -> Phase 02 (Core Finance) -> Phase 03 (Budget & Recurring) -> Phase 04 (Financial Intelligence) -> Phase 05 (Advanced Features) -> Phase 06 (Testing & Release).
- **Rules:**
  - UI/UX designs must be approved before major UI implementation.
  - Database structures must be established before dependent modules.
  - All important decisions must be communicated in `TechknowLK_MyBudget`.
  - Task board statuses: `Pending`, `In Progress`, `Review`, `Testing`, `Completed`.
  - Do not claim completion without implementation + QA verification.
  - Escalate major scope changes, paid services, or production deployments to CEO -> Founder.

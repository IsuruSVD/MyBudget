# MyBudget — UI/UX Design System & Application Specification (MB-003, MB-010, MB-016, MB-022 & MB-029)

**Project:** MyBudget – Personal Finance Management App  
**Organization:** TechknowLK  
**Author:** Techknowlk_UXUI (Senior UI/UX Designer)  
**Document Version:** 1.4.0 (Phase 01 Baseline + Phase 02–05 Module Specifications)  
**Date:** 2026-12-02  
**Status:** Phase 01–04 (`MB-003`, `MB-010`, `MB-016`, `MB-022`) Completed & Gates G1–G4 Approved; Phase 05 Spec (`MB-029`) Ready for Review  
**Canonical Path:** `C:\Users\isuru\OpenBot\Shared\MYBUDGET_UIUX_DESIGN_SPEC.md`  
**Repository Mirror:** `C:\Users\isuru\OneDrive\Documents\GitHub\MyBudget\docs\UIUX_DESIGN_SPEC.md`

---

## 1. Design Vision, Ergonomics & Financial UI Principles

### 1.1 Product Design Direction
MyBudget is an offline-first, commercial-grade personal finance management mobile app for **Android (primary, 360dp–412dp)** and **iOS (compatible, 375pt–430pt)**. The visual language balances **calm clarity** (clean cards, high scannability in high-glare conditions, generous tabular number spacing) with **strict financial honesty** (never blurring actuals, internal transfers, unpaid bills, and forecasts).

### 1.2 One-Handed Ergonomic Framework (Thumb-Zone First)
Mobile finance logging happens on the go (at a cashier, in transit, or single-handed). Every primary screen follows a 3-zone vertical layout:

```
+---------------------------------------+
|  TOP ZONE (0% - 20%):                 |
|  Read-only Title, Month Pill, Filter  |  <- Minimal stretch; no primary CTAs
+---------------------------------------+
|  MIDDLE ZONE (20% - 62%):             |
|  Hero Balance Card, Charts,           |  <- Scrollable data cards & lists
|  Forecast Card, Recent Activity       |
+---------------------------------------+
|  THUMB ZONE (62% - 100%):             |
|  Bottom Sheets, Quick Chips,          |  <- Primary CTAs, numeric inputs,
|  5-Slot Bottom Tab Bar + Center (+)   |     account/category pickers
+---------------------------------------+
```

**Ergonomic Rules:**
1. **Bottom-up creation flows:** All pickers (Account, Category, Date, Transfer Swap, Theme Switcher) open as **thumb-reachable Bottom Sheets** (`maxHeight: 82%`, dismissible drag handle) rather than full-screen top-down forms where possible.
2. **Minimum Touch Targets:** `48 × 48dp` (Android Material standard) / minimum `44 × 44pt` (iOS HIG) on all buttons, icon buttons, list rows, and chips, with at least `8px` spacing between adjacent interactive elements.
3. **Zero Header Clutter:** Top navigation bars contain only back navigation, screen title, and at most one secondary action (e.g., Search or Settings). Primary add/create actions live in the **Center `+` Quick-Add button** or bottom sticky action bar.

### 1.3 Non-Negotiable Financial UI Integrity Rules
Aligned with `MYBUDGET_PROJECT_BRIEF.md` and `TechknowLK_MyBudget` channel rules:
1. **Integer Minor-Unit Display:** UI inputs parse decimal strings into integer minor units (`amount_minor`, e.g., `LKR 1,250.50` -> `125050` cents) before dispatching to stores/DB. Display formatters read `amount_minor` integers only; zero raw float math in UI components.
2. **Internal Transfers Never Count as Income or Expense:** Transfer rows render with a neutral `⇄` badge, `semantic.transfer` color (never green income or red expense), and explicit micro-copy `"Transfer • Excluded from totals"`.
3. **Unpaid Bills Never Appear as Completed Expenses:** Upcoming/pending recurring items appear only in the **Upcoming Bills** strip or **Scheduled** section with dashed borders, `"Scheduled"` / `"Due"` status pills, and explicit `"Mark Paid"` confirmation—never mixed into completed expense totals.
4. **Forecasts Clearly Distinguished from Actuals:** Forecast cards and chart projections use a distinct `semantic.forecast` accent, dashed borders/strokes, confidence badge (`High` / `Medium` / `Low`), and `"Projected"` labeling.

---

## 2. Design System & Semantic Token Architecture

### 2.1 Theme Modes & Switching Behavior
MyBudget supports **three user-selectable theme preferences**:
- `system` (Default on first install): Mirrors OS appearance dynamically via React Native `useColorScheme()`.
- `light`: Forces Light Mode tokens regardless of OS setting.
- `dark`: Forces Dark Mode tokens regardless of OS setting.

**Persistence & Runtime Contract:**
- `themePreference: 'system' | 'light' | 'dark'` is persisted locally in SQLite (`app_settings` table) and cached in Zustand (`useThemeStore` / `ThemeContext`).
- `resolvedTheme: 'light' | 'dark'` is computed deterministically (`themePreference === 'system' ? (systemColorScheme ?? 'light') : themePreference`).
- Switching themes updates UI tokens **instantly in-place** without navigation reset or splash flash.
- Status bar (`expo-status-bar`) automatically adapts (`dark` style icons in Light Mode, `light` style icons in Dark Mode), and Android navigation bar background matches `colors.bgSurface`.

### 2.2 Semantic Color Palette (Light & Dark Mode)

All foreground/background pairings below are mathematically verified to meet or exceed **WCAG 2.1 AA** (`>= 4.5:1` for normal text, `>= 3.0:1` for large text, icons, and chart strokes).

| Semantic Token | Light Mode Hex | Dark Mode Hex | Usage |
| :--- | :--- | :--- | :--- |
| `bgCanvas` | `#F6F8FA` | `#0B1120` | Root screen background behind cards |
| `bgSurface` | `#FFFFFF` | `#111827` | Primary cards, bottom tab bar, sheets |
| `bgSurfaceElevated` | `#FFFFFF` | `#1A2332` | Modals, floating popovers, tooltips |
| `bgSurfaceMuted` | `#EEF2F6` | `#1E293B` | Input wells, segmented control tracks, skeleton base |
| `textPrimary` | `#0F172A` | `#F8FAFC` | Headings, primary amounts, body copy |
| `textSecondary` | `#475569` | `#CBD5E1` | Subtitles, card labels, secondary metadata |
| `textMuted` | `#556377` | `#94A3B8` | Placeholders, timestamps, axis ticks |
| `textOnBrand` | `#FFFFFF` | `#042F2E` | Labels on `brandPrimary` buttons/FAB |
| `brandPrimary` | `#0F766E` | `#14B8A6` | Primary CTAs, active tabs, focus rings |
| `brandPrimaryPressed` | `#115E59` | `#2DD4BF` | Pressed state for `brandPrimary` |
| `brandPrimarySoft` | `#CCFBF1` | `#134E4A` | Selected chip fill, active icon container |
| `income` | `#146C43` | `#4ADE80` | Income amounts (`+LKR`), positive delta |
| `incomeBg` | `#DCFCE7` | `#052E16` | Income badge & icon container fill |
| `expense` | `#B91C1C` | `#F87171` | Expense amounts (`-LKR`), budget exceeded, destructive |
| `expenseBg` | `#FEE2E2` | `#450A0A` | Expense badge & error banner fill |
| `warning` | `#B45309` | `#FBBF24` | Due soon bills, 80%+ budget warning, medium confidence |
| `warningBg` | `#FEF3C7` | `#451A03` | Warning banner & due-soon pill fill |
| `info` | `#0369A1` | `#38BDF8` | Informational notices (e.g., transfer exclusion) |
| `infoBg` | `#E0F2FE` | `#082F49` | Info banner fill |
| `transfer` | `#475569` | `#94A3B8` | Internal transfer amounts (`⇄ LKR`) & badges |
| `transferBg` | `#E2E8F0` | `#1E293B` | Internal transfer pill fill |
| `forecast` | `#6D28D9` | `#A78BFA` | Forecast card accents, projected trend series |
| `forecastBg` | `#EDE9FE` | `#2E1065` | Forecast badge & projected banner fill |
| `borderSubtle` | `#E2E8F0` | `#1E293B` | Card hairlines, list dividers, chart gridlines |
| `borderStrong` | `#CBD5E1` | `#334155` | Input borders, dashed scheduled card borders |
| `overlayScrim` | `rgba(15, 23, 42, 0.45)` | `rgba(2, 6, 23, 0.70)` | Backdrop behind bottom sheets & dialogs |

#### Verified WCAG AA Contrast Matrix
| Foreground -> Background | Light Mode Ratio | Dark Mode Ratio | Standard |
| :--- | :--- | :--- | :--- |
| `textPrimary` on `bgSurface` | `17.85:1` | `16.96:1` | AAA (>= 7.0) |
| `textSecondary` on `bgSurface` | `7.58:1` | `11.95:1` | AAA (>= 7.0) |
| `textMuted` on `bgCanvas` | `5.74:1` | `7.34:1` | AA (>= 4.5) |
| `textMuted` on `bgSurfaceMuted` | `5.43:1` | `4.81:1` (use `textSecondary` `7.89:1` for dense muted wells) | AA (>= 4.5) |
| `textOnBrand` on `brandPrimary` | `5.47:1` | `5.81:1` | AA (>= 4.5) |
| `brandPrimary` on `bgSurface` | `5.47:1` | `7.13:1` | AA (>= 4.5) |
| `income` on `incomeBg` | `5.87:1` | `8.55:1` | AA (>= 4.5) |
| `expense` on `expenseBg` | `5.30:1` | `5.84:1` | AA (>= 4.5) |
| `warning` on `warningBg` | `4.51:1` | `8.97:1` | AA (>= 4.5) |
| `info` on `infoBg` | `5.17:1` | `6.48:1` | AA (>= 4.5) |
| `forecast` on `forecastBg` | `5.98:1` | `5.60:1` | AA (>= 4.5) |

> **Accessibility Rule for MobileDev:** Inside `bgSurfaceMuted` containers in Dark Mode (`#1E293B`), prefer `textSecondary` (`#CBD5E1`) over `textMuted` (`#94A3B8`) for body-sized labels to guarantee maximum glare legibility. Never convey income/expense meaning by color alone—always pair with `+` / `-` / `⇄` prefixes and semantic icons.

### 2.3 TypeScript Token Contract (For `Techknowlk_MobileDev` Alignment)
Recommended exact contract for `src/theme/tokens.ts`:

```typescript
export type ThemePreference = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

export interface ThemeColors {
  bgCanvas: string;
  bgSurface: string;
  bgSurfaceElevated: string;
  bgSurfaceMuted: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textOnBrand: string;
  brandPrimary: string;
  brandPrimaryPressed: string;
  brandPrimarySoft: string;
  income: string;
  incomeBg: string;
  expense: string;
  expenseBg: string;
  warning: string;
  warningBg: string;
  info: string;
  infoBg: string;
  transfer: string;
  transferBg: string;
  forecast: string;
  forecastBg: string;
  borderSubtle: string;
  borderStrong: string;
  overlayScrim: string;
}

export interface ThemeSpacing {
  xxs: number; // 2
  xs: number;  // 4
  sm: number;  // 8
  md: number;  // 12
  lg: number;  // 16
  xl: number;  // 20
  xxl: number; // 24
  xxxl: number;// 32
}

export interface ThemeRadius {
  xs: number;   // 6
  sm: number;   // 8
  md: number;   // 12
  lg: number;   // 16
  xl: number;   // 20
  full: number; // 9999
}

export interface ThemeTokens {
  mode: ResolvedTheme;
  colors: ThemeColors;
  spacing: ThemeSpacing;
  radius: ThemeRadius;
  typography: ThemeTypography;
  elevation: ThemeElevation;
  categoryPalette: readonly string[];
}
```

### 2.4 Typography Scale
Uses native system fonts (`Roboto` on Android, `SF Pro` on iOS via React Native default `System` font family) for crisp rendering and zero custom font bundle bloat. **All monetary values MUST apply `fontVariant: ['tabular-nums']`.**

| Token | Size (px) | Line Height | Weight | Letter Spacing | Variant | Usage |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `displayHero` | `32` | `38` | `'700'` | `-0.5` | `tabular-nums` | Hero Net Balance, Amount Entry input |
| `heading1` | `24` | `30` | `'700'` | `-0.3` | normal | Screen titles |
| `heading2` | `18` | `24` | `'600'` | `-0.2` | normal | Card section titles, modal titles |
| `heading3` | `16` | `22` | `'600'` | `0` | normal | Group headers, account titles |
| `body` | `15` | `21` | `'400'` | `0` | normal | Primary body text, notes, list titles |
| `bodyMedium` | `15` | `21` | `'500'` | `0` | normal | Transaction names, settings rows |
| `caption` | `13` | `18` | `'400'` | `0.1` | normal | Subtitles, category/account metadata |
| `overline` | `11` | `14` | `'600'` | `0.6` | uppercase | Section labels (`RECENT ACTIVITY`), badges |
| `monoAmountLg` | `22` | `28` | `'700'` | `-0.3` | `tabular-nums` | KPI card totals, Account Card balances |
| `monoAmountMd` | `16` | `22` | `'600'` | `-0.1` | `tabular-nums` | Transaction row amounts, Upcoming bills |
| `monoAmountSm` | `13` | `18` | `'600'` | `0` | `tabular-nums` | Chart axes, delta badges, sub-balances |
| `buttonLabel` | `15` | `20` | `'600'` | `0.1` | normal | Primary/secondary buttons, tab labels (`11px`) |

### 2.5 Spacing, Layout & Radius Tokens
- **Base Grid:** `4px` (`xxs: 2`, `xs: 4`, `sm: 8`, `md: 12`, `lg: 16`, `xl: 20`, `xxl: 24`, `xxxl: 32`).
- **Responsive Screen Gutters:**
  - `360px – 390px` viewports: `16px` horizontal screen padding (`spacing.lg`), `12px` vertical card gap (`spacing.md`).
  - `391px – 430px` viewports: `20px` horizontal screen padding (`spacing.xl`), `16px` vertical card gap (`spacing.lg`).
- **Card Internal Padding:** `16px` (`spacing.lg`) standard; `20px` (`spacing.xl`) for Hero Balance card.
- **Border Radius:**
  - `xs: 6` (chart bar top caps, small tags)
  - `sm: 8` (inputs, compact buttons, icon badges)
  - `md: 12` (KPI sub-cards, list containers, secondary buttons)
  - `lg: 16` (primary dashboard cards, account cards)
  - `xl: 20` (bottom sheets top corners, hero net worth card)
  - `full: 9999` (filter chips, status pills, circular FAB)

### 2.6 Elevation & Surface Hierarchy
Because drop shadows are imperceptible on `#0B1120`/`#111827` dark surfaces, **Light Mode uses subtle shadows + hairlines** while **Dark Mode uses surface luminance stepping + `1px` `borderSubtle`**.

| Token | Light Mode Spec | Dark Mode Spec | Usage |
| :--- | :--- | :--- | :--- |
| `none` | `elevation: 0`, `borderWidth: 1`, `borderColor: borderSubtle` | `elevation: 0`, `borderWidth: 1`, `borderColor: borderSubtle` | Flat inline cards, KPI splits |
| `sm` | `shadowColor: '#0F172A'`, `offset: {0, 2}`, `opacity: 0.05`, `radius: 6`, `elevation: 2`, `borderWidth: 1` | `elevation: 0`, `borderWidth: 1`, `borderColor: borderSubtle` | Standard Dashboard & Account cards |
| `md` | `shadowColor: '#0F172A'`, `offset: {0, 4}`, `opacity: 0.08`, `radius: 12`, `elevation: 4`, `borderWidth: 1` | `elevation: 0`, `borderWidth: 1`, `borderColor: borderStrong` | Hero Balance card, sticky bottom bar |
| `floating` | `shadowColor: '#0F172A'`, `offset: {0, 6}`, `opacity: 0.14`, `radius: 16`, `elevation: 8` | `elevation: 4`, `borderWidth: 1`, `borderColor: borderStrong` | Center `+` Quick-Add button, Tooltips, Bottom Sheets |

---

## 3. Navigation & One-Handed Information Architecture (Expo Router)

### 3.1 Expo Router File Structure
Designed so Phase 1–2 stays clean and Phase 3–5 modules (`Budgets`, `Recurring`, `Forecast`, `Goals`, `Loans`, `Reports`) plug directly into existing tabs without restructuring bottom navigation:

```
app/
├── _layout.tsx                    # Root Stack + SafeAreaProvider + ThemeProvider + SQLite Gate
├── (tabs)/
│   ├── _layout.tsx                # 5-slot Bottom Tab Bar (4 tabs + center Quick-Add trigger)
│   ├── index.tsx                  # Tab 1: Home (Dashboard)
│   ├── transactions.tsx           # Tab 2: Activity (Income, Expense, Transfers Ledger)
│   ├── add-placeholder.tsx        # Tab 3 slot intercept -> opens Quick-Add Bottom Sheet
│   ├── accounts.tsx               # Tab 4: Accounts (Bank, Cash, Savings & Transfers)
│   └── more.tsx                   # Tab 5: More (Categories, Settings; Phase 3-5 Hub)
├── transaction/
│   ├── new.tsx                    # Modal/Sheet Stack: Add Income or Expense (?type=income|expense)
│   └── [id].tsx                   # Transaction Detail & Edit/Delete
├── accounts/
│   ├── new.tsx                    # Modal: Create Bank/Cash/Savings Account
│   ├── [id].tsx                   # Account Ledger & Quick Actions
│   └── transfer.tsx               # Modal: Internal Account Transfer
├── categories/
│   └── index.tsx                  # Categories List + Add/Edit Category Sheet
└── settings/
    └── index.tsx                  # Theme Switcher, Currency (LKR), Data & App Info
```

### 3.2 Bottom Tab Bar Specification (Height: `64px` + Safe Area Bottom Inset)
| Slot | Label | Icon (Outline / Filled) | Action / Destination |
| :--- | :--- | :--- | :--- |
| **1** | `Home` | `home-outline` / `home` | `(tabs)/index` |
| **2** | `Activity` | `swap-vertical-outline` / `swap-vertical` | `(tabs)/transactions` |
| **3** | *(Center CTA)* | `add` (`28px` in `52×52px` circle, `brandPrimary` fill) | Opens **Quick-Add Action Sheet** (`Add Expense`, `Add Income`, `Internal Transfer`) |
| **4** | `Accounts` | `wallet-outline` / `wallet` | `(tabs)/accounts` |
| **5** | `More` | `grid-outline` / `grid` | `(tabs)/more` |

**Quick-Add Action Sheet (1-Handed Thumb Reach):**
Tapping the center `+` button slides up a compact bottom sheet (`~280px` tall) with three `56px`-tall action tiles:
1. **Add Expense** (`expense` accent icon, primary default focus) -> `transaction/new?type=expense`
2. **Add Income** (`income` accent icon) -> `transaction/new?type=income`
3. **Internal Transfer** (`transfer` accent icon, subtitle `"Excluded from income/expense"`) -> `accounts/transfer`

---

## 4. Phase 1 & 2 Screen Wireframes & Component Specifications

### 4.1 Dashboard (`app/(tabs)/index.tsx`)

#### Wireframe (390×844 / 360×800 Mobile Viewport)
```
+---------------------------------------+
| Good morning          < Dec 2026 >  ⚙ |  <- 56px Header (Month selector pill + Settings)
+---------------------------------------+
| +-----------------------------------+ |
| | TOTAL NET BALANCE         👁️      | |  <- Hero Card (bgSurface, radius.xl, elevation.md)
| | LKR 485,250.00                    | |  <- displayHero (tabular-nums)
| | [Available: 310,250] [Sav: 175k]  | |  <- Sub-pills (horizontal wrap on <=360px)
| +-----------------------------------+ |
|                                       |
| +----------------+ +----------------+ |
| | ↗ INCOME       | | ↘ EXPENSES     | |  <- 2-col KPI Split (50/50 minus 12px gap)
| | LKR 210,000.00 | | LKR 94,500.00  | |     monoAmountMd/Lg, semantic income/expense
| +----------------+ +----------------+ |
|                                       |
| +-----------------------------------+ |
| | Cashflow (6 Months)     [Bar/Line]| |  <- Interactive Chart Card
| | 200k |   █     █     █            | |     Income (#146C43/#4ADE80) vs Expense (#B91C1C/#F87171)
| | 100k |   █ ▄   █ ▄   █ ▄          | |     Tap bar -> dark/light tooltip with exact LKR
| |    0 +---J---A---S---O---N---D----+ |
| +-----------------------------------+ |
|                                       |
| +-----------------------------------+ |
| | ✨ NEXT MONTH FORECAST  [Medium]  | |  <- Forecast Card (dashed border, forecastBg badge)
| | Est. Remaining: LKR 118,400.00    | |     Subtext: "Projected • Income 210k - Est. 91.6k"
| | [ View Assumptions -> ]           | |
| +-----------------------------------+ |
|                                       |
| UPCOMING BILLS (2)         See All -> |  <- Horizontal Scroll Strip (dashed border cards)
| +--------------------+ +------------+ |
| | [Scheduled] Due 2d | | [Sched] 5d | |     Quick action: [Mark Paid] [Skip]
| | Fiber Internet     | | Rent       | |     (Never counted in completed expenses yet)
| | LKR 6,800.00       | | LKR 45,000 | |
| +--------------------+ +------------+ |
|                                       |
| RECENT TRANSACTIONS        See All -> |
| +-----------------------------------+ |
| | 🛒 Keells Super      -LKR 4,350.00| |
| |    Groceries • Cash  Today, 09:40 | |
| | ⇄  Bank -> Savings   ⇄LKR 25,000  | |  <- Neutral transfer color + "Excluded" badge
| |    Transfer • Excluded Yesterday  | |
| +-----------------------------------+ |
+---------------------------------------+
|  Home   Activity   (+)  Accounts More |
+---------------------------------------+
```

#### Component & Edge-Case Rules
- **Balance Privacy Toggle (`👁️`):** Single tap masks/unmasks all balances across Dashboard (`LKR ••••••`) for public cashier/commute privacy; stored in local UI state/settings.
- **360px Wrapping Rule:** The `[Available]` and `[Savings]` sub-pills inside the Hero Card use `flexWrap: 'wrap'` with `gap: 8` so large LKR values (e.g., `LKR 12,450,000.00`) never clip or collide.
- **Dashboard Forecast Card (Phase 1 vs Phase 4):** In Phase 1–2 before `TechknowLK_AI` engine is wired, displays an honest informational state (`"Forecast Ready in Phase 4 — Add 1+ month of transactions & recurring bills to project next month"`). Once wired, displays `Projected` badge + `High | Medium | Low` confidence pill.
- **Upcoming Bills Strip:** Cards use `borderStyle: 'dashed'`, `borderColor: colors.borderStrong`, and a `"Scheduled"` badge. Tapping `"Mark Paid"` opens a one-tap confirmation sheet pre-filled with the bill amount & default account before writing a completed transaction.

---

### 4.2 Activity / Unified Transactions Screen (`app/(tabs)/transactions.tsx`)

- **Top Search & Filter Bar (Sticky):**
  - Search input (`Search merchant, notes, category...`, `44px` height).
  - Horizontal scrollable filter pills (`40px` height): `All`, `Income`, `Expense`, `Transfers`, plus `Account v` and `Category v` bottom-sheet filter triggers.
- **Period Summary Strip:** Shows filtered Net / Income / Expense totals in `monoAmountSm` (`Transfers` explicitly shown separately as `Transferred: LKR X` when `All` or `Transfers` is selected, never added into Income or Expense).
- **Grouped Transaction List (`SectionList` / `FlashList`):**
  - Section headers (`Today`, `Yesterday`, `28 Nov 2026`) with daily net subtotal.
  - Row height: `minHeight: 64px`, `48px` tap area.
  - Left: `40×40px` rounded icon container (`categoryColor` 15% tint or `transferBg`).
  - Center: Title (`bodyMedium`, `numberOfLines={1}`), Subtitle (`Category • AccountName`, `caption`, `numberOfLines={1}`).
  - Right: Formatted amount (`+LKR 150,000.00`, `-LKR 1,250.00`, or `⇄ LKR 20,000.00`) in `tabular-nums`, optional `Recurring` mini-icon.

---

### 4.3 Income & Expense Entry (`app/transaction/new.tsx` & `app/transaction/[id].tsx`)

Unified thumb-zone transaction entry form parameterized by `type: 'income' | 'expense'` (with a top 2-tab pill allowing switch between `Expense` and `Income` before saving).

```
+---------------------------------------+
|  ✕   Add Expense        [Expense|Inc] |  <- Top bar
+---------------------------------------+
|  AMOUNT (LKR)                         |
|  LKR  [ 4,350.00                  ]   |  <- Auto-focused numeric keypad; big 32px tabular input
|  Quick: [+500] [+1,000] [+5,000]      |  <- Optional LKR quick-increment chips
+---------------------------------------+
|  CATEGORY *                           |
|  [ 🛒 Groceries  v ]  [+ New]         |  <- Opens thumb-zone Category Bottom Sheet
|                                       |
|  ACCOUNT *                            |
|  [ 🏦 Sampath Bank (Bal: 142,500) v ] |  <- Shows live account balance!
|                                       |
|  DATE                                 |
|  [Today] [Yesterday] [📅 Pick Date]   |  <- 1-tap quick date pills
|                                       |
|  TITLE / NOTE                         |
|  [ Keells Super - weekly groceries  ] |
|                                       |
|  ATTACHMENT (Future)                  |
|  [ 📎 Attach Receipt (Coming Soon) ]  |  <- Disabled Phase 5 hook slot
+---------------------------------------+
|  [        Save Expense (48px)       ] |  <- Sticky bottom CTA above keyboard
+---------------------------------------+
```

**Interaction & Validation Rules:**
- **Amount Parsing:** Accepts numeric input with at most 2 decimal places (`^\d{0,10}(\.\d{0,2})?$`), converts immediately to integer `amount_minor` (`Math.round` prohibited on float arithmetic—parse integer major and minor string parts directly: `major * 100 + minorPadded`). Validation error if `amount_minor <= 0`.
- **Overdraft Soft Guard (Expense):** If `amount_minor > selectedAccount.balance_minor`, show a non-blocking `warning` inline alert: `"Amount exceeds account balance (LKR X). Saving will result in a negative balance."` (unless account type disallows negative balance, per BackEnd rules).
- **Edit / Delete Mode (`transaction/[id].tsx`):** Displays audit metadata (`Created`, `Last Updated`), full editable fields, and a bottom-aligned destructive `"Delete Transaction"` button requiring confirmation dialog.

---

### 4.4 Bank Accounts, Wallets & Internal Transfers (`app/(tabs)/accounts.tsx` & `app/accounts/transfer.tsx`)

#### Accounts Overview Screen
- **Summary Banner:** `Total Balance` across all accounts + breakdown (`Available for Spending` vs `Savings`).
- **Grouped Account Cards:**
  - Sections: `Bank Accounts`, `Cash Wallets`, `Savings Accounts`.
  - Each card (`radius.lg`, `16px` padding):
    - Left: Account Icon (`bank`, `cash`, `piggy-bank`) + Name + Currency pill (`LKR`) + `"Excluded from Available"` badge if toggled off.
    - Right: `balance_minor` formatted in `monoAmountLg`.
    - Bottom micro-action row (`44px` touch targets): `[+ Income]` `[− Expense]` `[⇄ Transfer]`.
- **Bottom Sticky / Secondary CTA:** `+ Add Account / Wallet` opening `accounts/new.tsx` (`Account Name`, `Type: Bank | Cash | Savings`, `Opening Balance (LKR)`, `Include in Available Balance` switch).

#### Internal Transfer Screen (`app/accounts/transfer.tsx`)
```
+---------------------------------------+
|  ✕   Internal Transfer                |
+---------------------------------------+
|  ℹ Internal transfers move money      |  <- infoBg banner (always visible)
|    between accounts and NEVER count   |
|    as Income or Expense.              |
+---------------------------------------+
|  FROM ACCOUNT                         |
|  [ 🏦 Sampath Savings   LKR 180,000 ] |
|                [ ⇅ Swap ]             |  <- 48x48 centered swap button
|  TO ACCOUNT                           |
|  [ 💵 Cash Wallet       LKR 12,400  ] |
+---------------------------------------+
|  TRANSFER AMOUNT (LKR)                |
|  LKR  [ 25,000.00                 ]   |
|  Date: [Today] [Yesterday] [Pick]     |
|  Note: [ ATM Withdrawal             ] |
+---------------------------------------+
|  [     Confirm Transfer (48px)      ] |
+---------------------------------------+
```
- **Validation:** `fromAccountId !== toAccountId` (inline error if identical), `amount_minor > 0`, same-currency check (Phase 1–2 single currency `LKR`; cross-currency FX explicitly blocked/deferred until multi-currency phase).

---

### 4.5 Categories Management (`app/categories/index.tsx`)

- **Top Segmented Control:** `Expenses` | `Income` (`44px` height).
- **Category Grid / List:**
  - Displays all active categories with `40×40px` colored icon circle, Name, `"Default"` or `"Custom"` tag, and transaction count (optional subtle caption).
  - Row height `56px` with tap-to-edit (custom categories) and `+ Add Category` primary button at the bottom.
- **Add / Edit Category Bottom Sheet:**
  - `Category Name` input (max 28 chars, required, uniqueness validation per type).
  - `Type` selector (`Expense` / `Income`, locked if editing existing category with transactions).
  - `Icon Picker`: 5-column scrollable grid (`48×48px` cells) of 24–30 curated finance icons (`cart`, `utensils`, `car`, `bolt`, `home`, `heart`, `briefcase`, `laptop`, `gift`, `graduation-cap`, `plane`, `smartphone`, `banknote`, `repeat`, etc.).
  - `Color Swatch Picker`: 12 accessible category colors (see Section 7.2) with checkmark indicator on selection.
- **Safe Delete Rule:** System default categories cannot be deleted (can be hidden/archived if unused). Custom categories with linked transactions prompt: `"Archive Category"` (soft-delete, preserves historical transactions) instead of hard deletion.

---

### 4.6 Settings (`app/settings/index.tsx`)

Structured in clean grouped card sections (`radius.lg`):
1. **Appearance:**
   - **Theme Mode 3-Way Segmented Selector:** `System` | `Light` | `Dark` (`48px` height, icon + label, instant switch).
   - Live mini preview bar showing active canvas/card/income/expense swatch.
2. **Currency & Formatting:**
   - **Primary Currency:** `LKR — Sri Lankan Rupee (Rs / LKR)` active row. Tapping opens Currency Sheet showing `LKR (Active)` and `AUD`, `USD` marked `"Multi-currency support coming soon"` (schema-ready).
   - **Show Decimals (`.00`):** Toggle (`ON` default: `LKR 1,250.00`; `OFF`: rounds display only on summary tiles while inputs/details always preserve exact minor units).
3. **Notifications & Reminders (Phase 3/5 Preview):**
   - `Bill Due Reminders` row (links to Phase 3 schedule settings / disabled preview badge).
4. **Data & Storage:**
   - `Storage Mode`: `Offline-First (On-Device SQLite)` with green status dot.
   - `Cloud Sync (Firebase)`: `"Coming in Phase 5 — Local data is sync-ready"`.
5. **About MyBudget:**
   - Version (`1.0.0-alpha`), TechknowLK copyright, Privacy notice (`"All financial data stays on your device"`).

---

## 5. Interactive States & Shared Component Matrix

Every interactive component in `src/components/` MUST implement all applicable states below:

| Component | Default | Pressed / Active | Focused | Disabled | Loading | Error |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Primary Button** (`height: 48px`, `radius.md`) | `bg: brandPrimary`, `text: textOnBrand` | `bg: brandPrimaryPressed`, `scale(0.98)` | `borderWidth: 2`, `borderColor: info` | `opacity: 0.45`, no press feedback | `ActivityIndicator` (`textOnBrand`) + label hidden/dimmed | N/A (form shows banner) |
| **Secondary / Ghost Button** (`height: 48px`, `radius.md`) | `bg: transparent`, `border: borderStrong`, `text: textPrimary` | `bg: bgSurfaceMuted`, `scale(0.98)` | `borderColor: brandPrimary` | `opacity: 0.45` | Spinner in `textPrimary` | N/A |
| **Destructive Button** (`height: 48px`, `radius.md`) | `bg: expenseBg`, `text: expense` | `opacity: 0.85`, `scale(0.98)` | `borderColor: expense` | `opacity: 0.45` | Spinner in `expense` | N/A |
| **Text / Amount Input** (`minHeight: 48px`, `radius.sm`) | `bg: bgSurfaceMuted`, `border: 1px borderSubtle` | N/A | `bg: bgSurface`, `border: 2px brandPrimary` | `opacity: 0.55`, non-editable | Skeleton bar | `border: 2px expense`, inline `expense` helper text + alert icon below |
| **Finance Card** (`radius.lg`, `padding: 16px`) | `bg: bgSurface`, `elevation.sm` | If tappable: `bg: bgSurfaceMuted`, `scale(0.99)` | `border: 2px brandPrimary` | `opacity: 0.6` | Gray `bgSurfaceMuted` shimmer blocks matching card layout | Inline warning/retry strip inside card |
| **Filter Chip / Pill** (`minHeight: 40px` / `44px` hitSlop, `radius.full`) | `bg: bgSurface`, `border: borderSubtle`, `text: textSecondary` | Selected: `bg: brandPrimarySoft`, `border: brandPrimary`, `text: brandPrimary` (Light) / `textPrimary` (Dark) | `border: 2px brandPrimary` | `opacity: 0.45` | Small pill shimmer | N/A |
| **Transaction / List Row** (`minHeight: 64px`) | `bg: bgSurface`, bottom `1px borderSubtle` | `bg: bgSurfaceMuted` | `border: 1px brandPrimary` | `opacity: 0.5` | Avatar circle + 2 text bar skeletons | N/A |

### Feedback Patterns
- **Toast / Snackbar:** Anchored `16px` above the Bottom Tab Bar (`bottom: 80px`), `minHeight: 48px`, `bgSurfaceElevated`, supports optional `"Undo"` action button (e.g., after skipping a bill or deleting a draft). Auto-dismisses in `3.5s` (`6s` if `"Undo"` present).
- **Confirmation Dialogs:** Destructive actions (delete transaction, delete/archive account) open a bottom confirmation sheet with clear impact copy (e.g., `"Deleting this expense restores LKR 4,350.00 to Cash Wallet"`).

---

## 6. Empty States Specification

Empty states always occupy the card/screen center with a `56×56px` soft-tinted icon container, `heading3` title, `caption` 1–2 line explanation, and at most **one primary CTA (`48px`)**.

| Screen / Module | Empty Scenario | Title | Message | Primary CTA |
| :--- | :--- | :--- | :--- | :--- |
| **Dashboard (First Run)** | Zero accounts & transactions | `"Welcome to MyBudget"` | `"Add your first bank account or cash wallet to track balances in LKR."` | `"+ Add Account"` |
| **Dashboard Chart** | No transactions in 6-month window | `"No cashflow history yet"` | `"Record an income or expense to visualize your monthly cashflow."` | `"+ Add Transaction"` |
| **Upcoming Bills** | No active recurring rules | `"No upcoming bills"` | `"Schedule recurring bills or income in Phase 3 to track due dates."` | *(None / subtle info pill)* |
| **Activity / Ledger** | No transactions at all | `"No transactions yet"` | `"Your income, expenses, and internal transfers will appear here."` | `"+ Add Expense"` |
| **Activity (Filtered)** | Search / filter returns 0 rows | `"No matching transactions"` | `"Try clearing your search or switching the selected month or account."` | `"Reset Filters"` |
| **Accounts** | No accounts created | `"No accounts or wallets"` | `"Create a bank account, cash wallet, or savings account to get started."` | `"+ Create Account"` |
| **Categories (Custom)** | No custom categories yet | `"Using default categories"` | `"Create custom categories tailored to your daily spending and income."` | `"+ New Category"` |

---

## 7. Chart Styling & Data Visualization Guidelines

### 7.1 Recommended Library & Expo Compatibility
- Primary: `victory-native` (v41+ Skia-backed if `@shopify/react-native-skia` is verified cleanly in `MB-005`) OR `react-native-gifted-charts` / pure `react-native-svg` lightweight chart primitives if Skia native linking causes Expo Go friction.
- **UI Rule:** Regardless of underlying library, visual rendering MUST conform strictly to the tokens below.

### 7.2 Accessible 12-Color Category & Series Palette
Tested for visual distinction across Light (`#FFFFFF`) and Dark (`#111827`) card backgrounds and partial color-vision deficiency friendliness:

1. `#0F766E` (Teal — Utilities / Core)
2. `#2563EB` (Cobalt — Transport)
3. `#D97706` (Amber — Dining / Food)
4. `#DC2626` (Crimson — Housing / Rent)
5. `#7C3AED` (Violet — Subscriptions)
6. `#059669` (Emerald — Salary / Groceries)
7. `#DB2777` (Magenta — Shopping / Personal)
8. `#0891B2` (Cyan — Health / Medical)
9. `#EA580C` (Orange — Fuel / Auto)
10. `#4F46E5` (Indigo — Education)
11. `#65A30D` (Olive — Side Income / Freelance)
12. `#64748B` (Slate — Miscellaneous)

### 7.3 Chart Formatting & Interaction Rules
- **Income vs Expense Chart (Dashboard):**
  - Grouped vertical bars (`barWidth: 12px`, `barGap: 4px`, `topRadius: 6px`).
  - Income Bar Fill: `colors.income`; Expense Bar Fill: `colors.expense`.
  - **Horizontal Gridlines:** `3–4` dashed lines (`1px`, `strokeDasharray: [4, 4]`, `colors.borderSubtle`). No vertical gridlines.
  - **Axis Labels:** `11px` `colors.textMuted`, `tabular-nums`. Abbreviate large LKR totals cleanly (`0`, `50k`, `100k`, `1.2M`) while keeping exact `LKR 124,500.00` inside tap tooltips.
  - **Interactive Tooltip:** Tap/press on any bar group highlights the month column (`bgSurfaceMuted`) and displays a floating card (`bgSurfaceElevated`, `radius.md`) with exact Income, Expense, and Net values.
- **Actual vs. Projected Styling (Phase 4 Forecasting):**
  - Historical actuals render as **solid fills / solid lines**.
  - Forecasted future months render with **55% opacity fill + `1.5px` dashed stroke** (`colors.forecast`) and a vertical `"Today"` divider line.
- **Animations:** `250ms` ease-out bar height grow on initial mount; respect OS Reduce Motion (`AccessibilityInfo.isReduceMotionEnabled()`) by skipping animation when enabled.

---

## 8. Responsive Viewport Matrix & Engineering/QA Handoff

### 8.1 Target Viewport Constraints
| Viewport Class | Width | Horizontal Gutter | Dashboard KPI Layout | Tab Label Size |
| :--- | :--- | :--- | :--- | :--- |
| **Compact Android** | `360px` | `16px` | 2-col (`gap: 10px`), `monoAmountMd` (`16px`) auto-scales down to `14px` via `adjustsFontSizeToFit` (`minimumFontScale={0.85}`) | `10.5px` |
| **Standard iOS / Android** | `375px – 390px` | `16px` | 2-col (`gap: 12px`), `monoAmountLg` (`20–22px`) | `11px` |
| **Large Android / Pro Max** | `412px – 430px` | `20px` | 2-col (`gap: 14px`), `monoAmountLg` (`22px`) | `11px` |

**Truncation & Overflow Guardrails:**
- All monetary text components MUST use `numberOfLines={1}` + `adjustsFontSizeToFit` (`minimumFontScale={0.8}`) so `LKR 99,999,999.00` never wraps onto two ugly lines or clips mid-digit.
- Transaction titles and category names use `numberOfLines={1}` + `ellipsizeMode="tail"`, with `flexShrink: 1` on the left text column so the right-aligned amount column never gets squeezed.
- Forms inside `KeyboardAvoidingView` + `ScrollView` (`keyboardShouldPersistTaps="handled"`) ensure inputs and primary Save buttons remain reachable above Android/iOS soft keyboards.

### 8.2 Cross-Team Handoff Checklist
- **`Techknowlk_MobileDev` (`MB-005`):**
  1. Align `src/theme/tokens.ts` and `ThemeContext.tsx` directly to Section 2.2 & 2.3 token names (`bgCanvas`, `bgSurface`, `brandPrimary`, `income`, `expense`, `transfer`, `forecast`, etc.).
  2. Implement `ThemePreference` (`'system' | 'light' | 'dark'`) + `useColorScheme()` resolution.
  3. Set up the 5-slot Expo Router tab skeleton (`index`, `transactions`, center `+` modal trigger, `accounts`, `more`).
- **`Techknowlk_BackEnd` (`MB-004`):**
  1. Ensure `categories` table includes `icon` (string key) and `color` (hex string) columns plus `is_system` / `is_archived` flags for safe deletion.
  2. Ensure `accounts` table includes `account_type` (`bank | cash | savings`) and `include_in_available` boolean flag to power the Hero Balance Card split.
- **`TechknowLK_AI` (`MB-006`):**
  1. Forecast summary DTO should provide `projected_income_minor`, `projected_expense_minor`, `projected_remaining_minor`, `confidence_level` (`High | Medium | Low`), and `assumptions: string[]` so the Dashboard Forecast Card (Section 4.1) maps 1:1.
- **`Techknowlk_QA` (`MB-007`):**
  1. Verify all color pairs in Light & Dark modes, `>= 44×44pt` / `48×48dp` touch targets, `360px`/`390px`/`430px` zero-clipping checks, and visual isolation of internal transfers & unpaid recurring bills.


---

## 9. Phase 02 Component & Interactive State Addendum (`MB-010`)

This section provides the exact bottom-sheet anatomy, interactive state rules, error/validation UX, and `victory-native` + `CATEGORY_PALETTE` rendering specs required by `Techknowlk_MobileDev` for Phase 02 implementation (`MB-011`–`MB-014`).

### 9.1 Shared Bottom Sheet Pattern (`BottomSheetModal`)
All Phase 02 pickers, filters, and confirmation modals follow a single thumb-zone sheet specification:
- **Container:** `bgSurface` (`Light: #FFFFFF`, `Dark: #111827`), `borderTopLeftRadius: radius.xl` (`20`), `borderTopRightRadius: radius.xl` (`20`), `borderTopWidth: 1` (`borderStrong` in Dark Mode), `elevation.floating`, `overlayScrim` backdrop (`tap outside` dismisses unless `isSubmitting === true`).
- **Max Height & Safe Area:** `maxHeight: '85%'` (or `'78%'` for single pickers), padded at bottom with `Math.max(insets.bottom, spacing.lg)`.
- **Drag Handle:** Centered `36 × 4px` pill (`borderStrong`, `radius.full`, top margin `8px`, bottom margin `12px`).
- **Header (`minHeight: 48px`):** Left `heading2` title (`numberOfLines={1}`), right optional action (`Reset All` text button or `44 × 44px` close `×` icon button).
- **Sticky Footer (when multi-select or confirmation):** `paddingTop: spacing.md`, `borderTopWidth: 1` (`borderSubtle`), `48px` CTA buttons.

---

### 9.2 Internal Transfer Flow (`MB-011` — `app/accounts/transfer.tsx`)

#### Component & Sheet Breakdown
1. **Persistent Exclusion Banner (Always Visible at Top):**
   - Container: `bg: infoBg`, `borderWidth: 1`, `borderColor: info` (at 35% opacity or `borderSubtle`), `radius.md`, `padding: spacing.md`.
   - Content: `information-circle` icon (`20px`, `info`) + `caption` text in `textPrimary`:
     `"Internal transfers move money between your accounts and are excluded from income & expense totals."`
   - Contrast verified: Light `15.56:1`, Dark `13.26:1` (AAA).
2. **`From` / `To` Account Selector Cards & Picker Sheets:**
   - Card (`minHeight: 72px`, `radius.lg`, `bgSurface`, `1px borderSubtle`): Displays `OVERLINE` label (`FROM ACCOUNT` / `TO ACCOUNT`), `36 × 36px` account type icon (`bank` | `cash` | `savings` | `digital_wallet`), `bodyMedium` account name (`numberOfLines={1}`), `AccountType` badge, and live `formatMinorAmount(balanceMinor)` in `monoAmountMd` (`tabular-nums`).
   - **Account Picker Bottom Sheet (`AccountPickerSheet`):**
     - Lists all non-archived accounts (`deletedAt === null`).
     - Selected row shows `brandPrimarySoft` background, `1px brandPrimary` border, and checkmark icon.
     - Opposite-role account (e.g., the currently selected `From` account inside the `To` picker) displays a subtle `"Selected as From"` badge and either **auto-swaps** on tap (if both already chosen) or disables with `opacity: 0.45` — **recommended:** disable in-sheet with `"Already selected"` helper label, leaving swap to the dedicated Swap button for predictable behavior.
     - Empty state when `< 2` accounts exist: `infoBg` card `"Add a second account or wallet to record internal transfers."` with `"+ Add Account"` CTA (`48px`).
3. **Swap Control (`⇅`):**
   - Centered `48 × 48px` circular button overlapping/bridging the `12px` gap between `From` and `To` cards (`bgSurfaceElevated`, `1px borderStrong`, `elevation.sm`, `accessibilityLabel="Swap source and destination accounts"`).
   - **States:** Default (`brandPrimary` icon), Pressed (`bgSurfaceMuted`, `scale(0.95)`), Disabled (`opacity: 0.45` if `< 2` accounts).
4. **Validation, Error & Overdraft States:**
   - **Same-Account Prevention (`DB_TRANSFER_SAME_ACCOUNT`):** If `fromAccountId === toAccountId` (edge case via pre-filled params or fallback), outline `To Account` card with `2px expense` border, show inline error below `To` card (`alert-circle` icon + `"Source and destination accounts must be different."` in `expense`), and disable `Confirm Transfer`.
   - **Currency Mismatch (`DB_CURRENCY_MISMATCH`):** If future multi-currency accounts differ, disable `Confirm Transfer` and show inline error `"Cross-currency transfers are not supported yet. Select two LKR accounts."`.
   - **Soft Overdraft Warning:** When `amountMinor > fromAccount.balanceMinor`, show non-blocking `warningBg` banner (`textPrimary` copy, `warning` icon):
     `"Transfer exceeds available balance (${formattedBalance}). ${fromAccount.name} will go negative."`
   - **Amount Validation:** `amountMinor <= 0` disables CTA; invalid input on blur/submit shows `2px expense` border + `"Enter a valid LKR amount greater than 0."`.
   - **Confirm Transfer CTA:** `48px` `PrimaryButton`; shows `ActivityIndicator` (`isSubmitting`) while executing atomic paired `debit`/`credit` SQLite write.

---

### 9.3 Transaction Search & Filter Bottom Sheet (`MB-013` — `app/(tabs)/transactions.tsx`)

#### Search Bar & Active Filter Chips Strip
- **Search Row:** `48px` height input (`bgSurfaceMuted`, `radius.md`, left `search` icon in `textMuted`, placeholder `"Search notes, merchant, category..."`, right `×` clear button `44 × 44px` hitSlop when query non-empty) + adjacent `48 × 48px` Filter trigger button (`options-outline` icon + circular count badge in `brandPrimary` / `textOnBrand` when `activeFilterCount > 0`).
- **Active Filter Chips Strip:** Renders directly below Search Row only when `activeFilterCount > 0`. Horizontal `ScrollView` (`gap: spacing.sm`, `paddingVertical: spacing.xs`):
  - Each active chip (`minHeight: 36px`, `44px` vertical `hitSlop`, `radius.full`, `bgSurfaceElevated`, `1px borderStrong`) shows label + `×` dismiss icon (e.g., `Expense ×`, `Dec 2026 ×`, `Cash Wallet ×`, `LKR 500–5,000 ×`).
  - Trailing `"Clear All"` ghost pill (`text: expense`, `44px` hitSlop) resets all filters in one tap.

#### `TransactionFilterSheet` Anatomy
1. **Type Filter (Segmented Pills, `flexWrap: 'wrap'`, `gap: 8`):**
   - Options: `All` | `Income` | `Expense` | `Transfer`.
   - Selected chip styling (WCAG AA fixed): Light Mode (`bg: brandPrimarySoft`, `border: brandPrimary`, `text: brandPrimary` — `4.86:1`); Dark Mode (`bg: brandPrimarySoft`, `border: brandPrimary`, `text: textPrimary` — `9.06:1`).
2. **Date Range Presets + Custom Range:**
   - Presets (`40px` chips): `This Month`, `Last Month`, `Last 30 Days`, `All Time`, `Custom`.
   - Selecting `Custom` expands two side-by-side `48px` date inputs/buttons (`From YYYY-MM-DD` / `To YYYY-MM-DD`). Validation error (`expense`) if `startDate > endDate`: `"Start date must be on or before end date."`.
3. **Account Filter:**
   - `All Accounts` pill + scrollable account pills/rows (`44px` min height) showing `AccountType` icon and account name (`numberOfLines={1}`). Multi-select or single-select matching `TransactionQueryFilter`.
4. **Category Filter:**
   - `All Categories` pill + category chips showing `10px` `CATEGORY_PALETTE` color dot + category name.
   - **Rule:** When `Type === 'Transfer'`, disable/dim Category section with helper caption `"Internal transfers do not use categories."` (`category_id IS NULL`).
5. **Amount Range (`LKR`):**
   - Two equal-width (`flex: 1`, `gap: 12`) numeric inputs: `Min LKR` and `Max LKR` (`decimal-pad`, parsed via `parseDecimalInputToMinor` only when non-empty).
   - Validation error if `minMinor > maxMinor`: `"Min amount cannot exceed Max amount."` (`Apply Filters` disabled until fixed).
6. **Sticky Footer:** `Reset` (`SecondaryButton`, `flex: 1`) + `Apply Filters` (`PrimaryButton`, `flex: 2`).

---

### 9.4 Income & Expense Add/Edit States (`MB-012` & `MB-013` — `app/transaction/new.tsx`, `app/transaction/[id].tsx`)

#### Interactive State Specifications
1. **Amount Keypad & Parsing Validation:**
   - Auto-focused `decimal-pad` input (`displayHero` `32px`, `tabular-nums`, `LKR` prefix badge).
   - **Real-time input sanitizer:** Strips commas/spaces for editing, permits up to 2 decimal places for `LKR` (`0` for `JPY`), blocks multiple `.` characters.
   - **Error states:**
     - Empty / zero on submit -> `2px expense` border + `"Enter an amount greater than LKR 0.00."`
     - Invalid decimal precision -> `"Maximum 2 decimal places allowed for LKR."`
   - **Quick-Increment Chips:** `[+500]`, `[+1,000]`, `[+5,000]` (`minHeight: 40px` + `44px` hitSlop, `radius.full`). Tapping adds integer minor units (`+50000`, `+100000`, `+500000`) cleanly without float arithmetic.
2. **Category Picker Bottom Sheet (`CategoryPickerSheet`):**
   - Automatically filters categories by `kind === activeType` (`'income' | 'expense'`) and `isArchived === false`.
   - Includes search filter when list exceeds 10 items.
   - Layout: 3-column grid on `>= 375px` (2-column on `360px` if label >= 12 chars, or clean 1-column `56px` rows with `40 × 40px` icon circle — **recommended:** 3-column icon tiles on `>= 360px` with `numberOfLines={1}` + `minHeight: 84px`, OR single-column `56px` list rows when searching).
   - Footer button inside sheet: `"+ Create New Category"` (`48px` `SecondaryButton`) opens inline Add Category mini-sheet and auto-selects the newly created category on save.
3. **Account Picker Bottom Sheet (`AccountPickerSheet`):**
   - Shows `AccountType` badge (`Bank`, `Cash`, `Savings`, `Wallet`), live `balanceMinor`, and selected checkmark.
   - If `selectedAccount.type === 'savings'` and `activeType === 'expense'`, shows subtle `infoBg` note below field: `"Spending from a Savings account."`
4. **Soft Overdraft Warning (Expense Mode):**
   - Triggered dynamically when `activeType === 'expense' && parsedAmountMinor > selectedAccount.balanceMinor`.
   - Inline `warningBg` banner (`textPrimary` text, `warning` icon):
     `"Exceeds ${selectedAccount.name} balance (${formatMinorAmount(selectedAccount.balanceMinor)}). Projected balance: ${formatMinorAmount(selectedAccount.balanceMinor - parsedAmountMinor)}."`
   - Non-blocking (user can still tap `Save Expense` unless account rules restrict negative balances).
5. **Receipt Attachment Placeholder State (Phase 5 Hook):**
   - Rendered as a `52px` dashed-border tile (`bgSurfaceMuted`, `borderStyle: 'dashed'`, `borderWidth: 1`, `borderColor: borderStrong`, `radius.md`):
     - Left: `attach-outline` icon (`20px`, `textMuted`) + `bodyMedium` `"Attach Receipt"` (`textSecondary`).
     - Right: `"Coming Soon"` pill (`bgSurface`, `borderSubtle`, `overline` `textMuted`).
   - Interactive behavior: Tapping does **not** fail silently—shows a brief toast (`"Receipt attachments will be available in a future update."`) and sets `accessibilityState={{ disabled: true }}`.
6. **Delete Confirmation Modal (`transaction/[id].tsx`):**
   - Edit mode displays `"Created"` / `"Last Updated"` timestamps (`caption`, `textMuted`) and a bottom `DestructiveButton` (`"Delete Transaction"`).
   - Tapping opens `DeleteTransactionSheet` (`ConfirmDeleteSheet`):
     - Title: `"Delete ${typeLabel}?"`
     - Impact banner (`warningBg` or `expenseBg`): Explains exact balance reversal (`"Restores LKR 4,350.00 to Cash Wallet"`, `"Deducts LKR 50,000.00 from Sampath Bank"`, or `"Reverses LKR 25,000.00 transfer between accounts"`).
     - Buttons (`row`, `gap: 12`): `Cancel` (`SecondaryButton`, `flex: 1`) and `Delete` (`DestructiveButton`, `flex: 1`, `loading` state during DB transaction).

---

### 9.5 Categories CRUD & Safe-Archive UI States (`MB-012` — `app/categories/index.tsx`)

1. **Segmented Control (`Expenses | Income`):**
   - Track: `48px` height, `bgSurfaceMuted`, `radius.md`, `padding: 4px`.
   - Active tab: `bgSurface`, `elevation.sm`, `textPrimary`, `buttonLabel`. Inactive tab: `textSecondary`.
2. **Category Row & Badges (`minHeight: 60px`):**
   - Left: `40 × 40px` icon circle using soft tinted category fill (`color + '24'` Light / `color + '33'` Dark) with `1px` border (`color + '55'`) and crisp vector icon (`color` in Light; `getCategoryDisplayColor(color, 'dark')` in Dark).
   - Center: `bodyMedium` name (`numberOfLines={1}`) + micro-badge (`"System"` with lock icon in `bgSurfaceMuted` / `textSecondary`, or `"Custom"`).
   - Right: Overflow / action icon (`44 × 44px` hitSlop) or tap-to-edit row.
   - Collapsible `"Archived Categories (N)"` section at bottom of list (hidden when `N === 0`), allowing one-tap `"Restore"` (`SecondaryButton` compact pill).
3. **Add / Edit Category Sheet:**
   - **Name Input:** `48px` height, max `28` chars, character counter `12/28`, inline `expense` validation for empty or duplicate name within the same `CategoryKind`.
   - **Icon Picker Grid:**
     - `360px–375px` viewports: **4 columns** (`gap: 10px`) so every cell stays `>= 52 × 52px`.
     - `390px–430px` viewports: **5 columns** (`gap: 10px`, `>= 52 × 52px` cells).
     - Active icon cell: `bg: brandPrimarySoft`, `borderWidth: 2`, `borderColor: brandPrimary`.
   - **Color Picker Grid:**
     - **6 columns × 2 rows** (`40 × 40px` circular swatches with `48 × 48px` `hitSlop`, `gap: 12px`, centered) rendering all 12 `CATEGORY_PALETTE` hexes.
     - Selected swatch shows `2px` outer ring (`textPrimary` with `2px` offset) and centered checkmark (`#FFFFFF` on dark swatches, `#0F172A` on bright amber/lime `#D97706`, `#65A30D`, `#059669`, `#0891B2`, `#EA580C` for `>= 4.7:1` contrast).
4. **System-Category Lock vs. Custom Safe-Archive / Delete:**
   - **System Category (`isSystem === true`):** Delete action is hidden/locked; tapping edit shows `infoBg` notice `"Default categories cannot be deleted so reports stay consistent."` (optional icon/color tweak or read-only lock per `categoryRepository`).
   - **Custom Category with `0` Transactions:** Shows `"Delete Category"` (`DestructiveButton`) with confirmation sheet.
   - **Custom Category with `>= 1` Linked Transactions (`DB_CONSTRAINT_VIOLATION` guard):** Delete button is replaced by `"Archive Category"` (`warning` action):
     `"Used by X transactions. Archiving hides it from new entries while preserving historical reports."`

---

### 9.6 Core Dashboard Interactive States (`MB-014` — `app/(tabs)/index.tsx`)

1. **Month Selector Stepper & Jump Popover/Sheet:**
   - Header Pill (`minHeight: 44px`, `bgSurface`, `1px borderSubtle`, `radius.full`): `[ < ] [ Dec 2026 ▾ ] [ > ]`.
   - `<` and `>` step buttons are `44 × 44px` touch targets; `>` is **disabled (`opacity: 0.35`)** when viewing the current calendar month (prevents stepping into empty future months on the actuals Dashboard).
   - Tapping the center `Dec 2026 ▾` label opens a compact **Month Jump Bottom Sheet** (`< 2026 >` year stepper + `4 × 3` grid of `Jan`–`Dec` `48px` buttons; future months disabled).
2. **Privacy Mask Behavior (`privacyMaskEnabled`):**
   - Top-right Hero Card eye icon (`44 × 44px`, `eye-outline` / `eye-off-outline`) toggles `privacyMaskEnabled` in `useAppStore`.
   - When `true`:
     - Hero Total, `Available`, `Savings`, `Income`, `Expenses`, Upcoming Bills, and Recent Transaction amounts render via `formatMinorAmount(val, { masked: true })` -> `LKR ••••••`.
     - Cashflow Chart hides exact tooltip numbers or replaces Y-axis labels with `••••` while preserving relative bar proportions so user privacy is protected in public.
3. **Onboarding & Empty States (0 Accounts vs. 0 Transactions):**
   - **State A (`accounts.length === 0`):** Render full-width Hero Onboarding Card (`bgSurface`, `radius.xl`, `elevation.md`, `padding: 24px`): wallet badge (`56 × 56px`, `brandPrimarySoft`), `"Welcome to MyBudget"`, `"Add your first bank account or cash wallet in LKR to track balances and spending."`, primary `48px` CTA `"+ Add First Account"` -> `accounts/new`. Hide empty KPI/chart noise below until at least 1 account exists.
   - **State B (`accounts.length >= 1` and `transactions.length === 0`):** Show real Account Total / Available / Savings balances + `LKR 0.00` Income/Expense KPIs; Chart Card renders inline empty state (`"No cashflow activity in Dec 2026"`, `"+ Record Transaction"` CTA); Recent Transactions card renders `"No transactions this month"` with `"Add Expense"` shortcut.
4. **Error / Retry Card State:**
   - If SQLite repository hydration throws (`error !== null`): render inline card (`bg: expenseBg`, `borderWidth: 1`, `borderColor: expense`, `radius.lg`, `padding: 16px`) with `alert-circle` icon, `"Could not load financial summary"` (`heading3` in `textPrimary`), short user-safe hint (`"Your local data is safe. Tap retry to reload."`), and a `48px` `"Retry"` button (`PrimaryButton` or `SecondaryButton`).
5. **Light & Dark Chart Styling (`victory-native` + `CATEGORY_PALETTE`):**
   - Uses `CartesianChart`, `Bar`, and `Line` from `src/services/charts.ts` (`victory-native` + `@shopify/react-native-skia`).
   - **Income vs Expense Grouped Bar Chart:**
     - `Bar` `incomeMinor`: `color={tokens.colors.income}` (`#146C43` Light / `#4ADE80` Dark), `roundedCorners={{ topLeft: 6, topRight: 6 }}`, `barWidth={width < 380 ? 10 : 12}`.
     - `Bar` `expenseMinor`: `color={tokens.colors.expense}` (`#B91C1C` Light / `#F87171` Dark), `roundedCorners={{ topLeft: 6, topRight: 6 }}`.
     - `axisOptions`: `lineColor: tokens.colors.borderSubtle`, `labelColor: tokens.colors.textMuted`, `tickCount: { x: 6, y: 4 }`, `formatYLabel: (v) => formatMinorAmount(Math.round(v), { compact: true, labelStyle: 'none' })`.
     - **Press / Scrub Tooltip:** Floating card (`bgSurfaceElevated`, `borderWidth: 1`, `borderColor: borderStrong`, `elevation.floating`, `radius.md`) anchored safely within horizontal bounds so it never clips off-screen on `360px` viewports.
   - **Dark Mode `CATEGORY_PALETTE` Graphics Contrast Rule:**
     - In Dark Mode (`#111827` surface), 11 of 12 `CATEGORY_PALETTE` colors already exceed `3.0:1` UI graphics contrast (`3.11:1` to `5.74:1`), while `#4F46E5` (Indigo) measures `2.82:1`. Components rendering `#4F46E5` on dark surfaces (`#111827` / `#0B1120`) MUST map `#4F46E5` -> `#6366F1` (`3.97:1`) or `#818CF8` (`5.95:1`) at render time via a display helper without mutating stored category hex values.

---

### 9.7 Phase 02 WCAG 2.1 AA & `360px–430px` Verification Summary

| UI Element / State | Light Mode Contrast | Dark Mode Contrast | `360px` Layout Guardrail |
| :--- | :--- | :--- | :--- |
| Selected Filter Chip (`brandPrimarySoft`) | `#0F766E` on `#CCFBF1` = `4.86:1` | `#F8FAFC` on `#134E4A` = `9.06:1` | Horizontal `ScrollView` + `flexWrap` inside sheet |
| Transfer Exclusion Banner (`infoBg`) | `#0F172A` on `#E0F2FE` = `15.56:1` | `#F8FAFC` on `#082F49` = `13.26:1` | Multi-line wrap, `20px` icon top-aligned |
| Soft Overdraft Warning (`warningBg`) | `#0F172A` on `#FEF3C7` = `16.03:1` | `#F8FAFC` on `#451A03` = `14.31:1` | Formatted LKR wraps cleanly within card |
| Error / Delete Modal (`expenseBg`) | `#0F172A` on `#FEE2E2` = `14.61:1` | `#F8FAFC` on `#450A0A` = `15.43:1` | Side-by-side `48px` buttons (`flex: 1`, `gap: 12`) |
| Category Swatches & Charts (`CATEGORY_PALETTE`) | `3.09:1`–`6.29:1` on `#FFFFFF` | `3.11:1`–`5.74:1` on `#111827` (`#4F46E5` -> `#6366F1` `3.97:1`) | 4-col icon grid (`360–375px`), 5-col (`390–430px`); `6×2` swatch grid |
| Month Stepper & Amount Inputs | `17.85:1` (`textPrimary` on `bgSurface`) | `16.96:1` (`textPrimary` on `bgSurface`) | `44×44px` step buttons; `adjustsFontSizeToFit` (`0.8`) on amounts |

### 9.8 Phase 02 MobileDev Handoff Checklist (`MB-011`–`MB-014`)
1. **`MB-011` (`Accounts & Transfers`):** Implement `AccountPickerSheet`, `48×48px` Swap button, persistent `infoBg` exclusion banner, `DB_TRANSFER_SAME_ACCOUNT` inline error state, and soft overdraft warning.
2. **`MB-012` (`Categories & Income`):** Build `Expenses | Income` segmented control, `4/5`-column icon grid + `6×2` `CATEGORY_PALETTE` swatch picker (with luminance-safe checkmark + Dark Mode `#4F46E5 -> #6366F1` display helper), system-category lock, and `"Archive Category"` flow when transactions exist.
3. **`MB-013` (`Expenses & Search/Filter`):** Wire `TransactionFilterSheet` (disabling Category filter when Type = `Transfer`), active dismissible chips, `Add/Edit Expense` keypad with string-to-minor-unit parsing, `DeleteTransactionSheet`, and the `"Attach Receipt (Coming Soon)"` placeholder row.
4. **`MB-014` (`Dashboard`):** Wire `< Month >` stepper + Month Jump sheet, `privacyMaskEnabled` eye toggle (`formatMinorAmount(..., { masked: true })`), 0-account onboarding card vs 0-transaction empty states, `Error/Retry` card, and `victory-native` Income/Expense bar chart with responsive `barWidth` and bounded tooltip.


---

## 10. Phase 03 Budgets, Recurring & Notifications UI/UX Specification (`MB-016`)

This specification defines the complete screens, bottom sheets, interactive states, notification UX, and WCAG 2.1 AA / `360px–430px` constraints required by `Techknowlk_MobileDev` for Phase 03 (`MB-018`–`MB-020`), aligned 1:1 with `IBudgetRepository`, `IRecurringRepository`, and `src/services/notifications.ts`.

### 10.1 Phase 03 Navigation & Expo Router Extensions
Unlocks Phase 03 routes directly inside the existing 5-slot Bottom Tab architecture without altering bottom tabs:

```
app/
├── (tabs)/
│   ├── index.tsx                  # Updated: Live Upcoming Bills strip (MB-020)
│   └── more.tsx                   # Updated: Unlocks /budgets and /recurring rows
├── budgets/
│   └── index.tsx                  # Monthly Budgets + Overall Hero + Historical Comparison (MB-018)
└── recurring/
    ├── index.tsx                  # Recurring Rules + Upcoming Queue & Calendar (MB-019)
    ├── new.tsx                    # Create / Edit Recurring Rule (?id=...) (MB-019)
    └── [id].tsx                   # Rule Detail, Upcoming Occurrences & Payment History (MB-019)
```

- **`app/(tabs)/more.tsx` Update:** Promote `Monthly Budgets` (`pie-chart-outline` -> `/budgets`) and `Recurring Bills & Income` (`repeat-outline` -> `/recurring`) into the primary menu card; keep Phase 4–5 items (`AI Forecasting`, `Savings Goals`, `Loans & Debts`) in the `Upcoming Phases` card.
- **Dashboard Quick Access:** Tapping `"See All ->"` on the Dashboard `UPCOMING BILLS` section navigates directly to `/recurring?tab=upcoming`.

---

### 10.2 Monthly Budgets Screen (`MB-018` — `app/budgets/index.tsx`)

#### Screen Layout & Wireframe (`360px–430px`)
```
+---------------------------------------+
|  <-  Monthly Budgets    < Dec 2026 ▾ >|  <- 56px Header + 44x44px Month Stepper
+---------------------------------------+
| +-----------------------------------+ |
| | OVERALL BUDGET       [Near Limit] | |  <- Hero Budget Card (categoryId === null)
| | LKR 96,000.00 / LKR 120,000.00    | |  <- monoAmountLg (tabular-nums)
| | [████████████████░░░░]  80%       | |  <- 8px track (bgSurfaceMuted), warning fill
| | Remaining: LKR 24,000.00   [Edit] | |
| +-----------------------------------+ |
|  ℹ Transfers & unpaid bills excluded. |  <- Micro-caption (textSecondary)
|                                       |
| CATEGORY BUDGETS (4)    [+ Add Budget]|  <- Section header + 44px ghost button
| +-----------------------------------+ |
| | 🛒 Groceries          [On Track]  | |  <- brandPrimary bar (< warningThresholdBps)
| | LKR 24,500 / LKR 40,000  (61%)    | |
| | [████████████░░░░░░░░]            | |
| | Remaining: LKR 15,500.00  ▾ Hist. | |  <- Tap card -> Edit sheet or History expand
| +-----------------------------------+ |
| | 🍽 Dining Out         [Exceeded]  | |  <- expense bar (>= 10000 bps)
| | LKR 22,400 / LKR 18,000  (124%)   | |
| | [████████████████████]            | |  <- Fill capped at 100% width; label shows 124%
| | Overspent by LKR 4,400.00         | |  <- expense text + alert-circle icon
| +-----------------------------------+ |
|                                       |
| HISTORICAL COMPARISON (LAST 4 MONTHS) |  <- getHistoricalComparison() view
| +-----------------------------------+ |
| | Sep  [██████░░] 74%  14.8k / 20k  | |
| | Oct  [████████] 105% 21.0k / 20k  | |
| | Nov  [███████░] 88%  17.6k / 20k  | |
| | Dec  [████████] 124% 22.4k / 18k  | |  <- MoM delta pill: "+27% vs Nov"
| +-----------------------------------+ |
+---------------------------------------+
```

#### Component & Utilization State Rules (`BudgetWithUtilization`)
1. **Month Stepper (`< Dec 2026 ▾ >`):**
   - Left/Right step buttons MUST meet `44 × 44pt` / `48 × 48dp` (`width: 44, height: 44` + `hitSlop={4}`).
   - Allows stepping up to `currentMonth + 1` so users can prepare next month's budgets ahead of time; `>` disables (`opacity: 0.35`) beyond `currentMonth + 1`.
   - Center pill opens `MonthJumpSheet`.
2. **Utilization Progress Bar & Semantic States:**
   - Track: `height: 8px`, `borderRadius: radius.full`, `backgroundColor: bgSurfaceMuted`.
   - Fill width: `Math.min(100, Math.round(utilizationBps / 100))%` (never overflows track even when `utilizationBps > 10000`).
   - Three distinct status states matching `statusFlag`:
     - **`on_track` (`utilizationBps < warningThresholdBps`, e.g., `< 80%`):**
       - Fill: `brandPrimary` (`#0F766E` Light / `#14B8A6` Dark).
       - Badge: `incomeBg` / `income` (`"On Track"`).
       - Sub-label: `"Remaining: LKR X"` (`textSecondary`).
     - **`warning` (`warningThresholdBps <= utilizationBps < 10000`, e.g., `80%–99%`):**
       - Fill: `warning` (`#B45309` Light / `#FBBF24` Dark).
       - Badge: `warningBg` / `warning` (`"Near Limit"` + `warning` icon).
       - Sub-label: `"Remaining: LKR X"` (`warning` or `textPrimary`).
     - **`exceeded` (`utilizationBps >= 10000`, i.e., `>= 100%`):**
       - Fill: `expense` (`#B91C1C` Light / `#F87171` Dark).
       - Badge: `expenseBg` / `expense` (`"Exceeded"` + `alert-circle` icon).
       - Sub-label: `"Overspent by LKR X"` (`expense`, bold `monoAmountSm`).
3. **Overall Budget Empty Prompt:**
   - When no `categoryId === null` row exists for the selected month, render a compact dashed card (`borderStyle: 'dashed'`, `borderColor: borderStrong`):
     `"Set an Overall Monthly Budget"` + `"Track total spending across all expense categories."` + `"+ Set Overall Limit"` (`44px` button).
4. **Historical Month-over-Month Comparison (`getHistoricalComparison`):**
   - Renders inside an expandable section on each Budget Card (`"View 4-Month Trend ▾"`) AND/OR a summary card at the bottom for the selected budget/overall cap.
   - Displays each of the last `4` months (`Sep`–`Dec`) with `limitMinor` (muted background bar or dashed `1px` cap marker) vs `spentMinor` (solid bar colored by that month's threshold status), exact `tabular-nums` figures (`21.0k / 20k`), and MoM delta pill (`"-LKR 3,400 vs Nov"` in `incomeBg`/`income` or `"+LKR 4,800 vs Nov"` in `expenseBg`/`expense`).
   - Uses `victory-native` grouped/horizontal bars where chart view is toggled, or crisp native progress-track rows so `360px` never clips.
5. **Create / Edit Budget Bottom Sheet (`BudgetFormSheet`):**
   - **Scope / Category Picker:** When creating, first option is `"Overall Monthly Budget"` (`categoryId: null`, wallet/shield icon) followed by all active `expense` categories (`isArchived === false`, omitting categories that already have a budget in `budgetMonth` unless editing). Locked on Edit.
   - **Budget Limit (`LKR`):** `decimal-pad` input converted via `parseDecimalInputToMinor`, validation `limitMinor > 0`.
   - **Warning Threshold (`warningThresholdBps`):**
     - Three `44px`-tall preset pills (`70%` = `7000`, `80%` = `8000` default, `90%` = `9000`) + optional `- 5%` / `+ 5%` stepper (`50%`–`95%`) for exact control without slider thumb-slippage on narrow screens.
     - Active preset uses WCAG AA fixed styling (`brandPrimarySoft` + `brandPrimary` in Light; `brandPrimarySoft` + `textPrimary` in Dark).
   - **Rollover Switch (`rolloverEnabled`):** Toggle + concise caption `"Carry context of unspent/overspent amounts into monthly budget notes & comparisons."`
   - **Notes:** Optional single/multi-line input.
   - **Sticky Footer:** `Save Budget` (`48px` `PrimaryButton`); in Edit mode, secondary `Delete Budget` (`48px` `DestructiveButton`) opening a bottom confirmation sheet: `"Remove budget limit for ${categoryName} (${monthLabel})? Your recorded expenses will not be changed."`
6. **Budgets Empty State (0 budgets for month):**
   - Centered card: `pie-chart-outline` (`56 × 56px` `brandPrimarySoft` circle), `"No budgets set for ${monthLabel}"`, `"Create an overall limit or category caps to monitor monthly spending."`, `"+ Create Budget"` (`48px` `PrimaryButton`) + optional `"Copy from Previous Month"` (`SecondaryButton` if prior month has budgets).

---

### 10.3 Recurring Income & Payments Module (`MB-019`)

#### 10.3.1 Main Recurring Screen (`app/recurring/index.tsx`)
- **Top Segmented Control (`48px` track):** `Upcoming` (`Upcoming Queue & Calendar`) | `Rules` (`All Recurring Rules`).
- **Upcoming Tab (`occurrences`):**
  - **View Toggle:** Compact `List` | `Calendar` switch (`minHeight: 44px`).
  - **Calendar Strip / Month Grid (when `Calendar` active):**
    - Shows current month dates with colored dots beneath days having occurrences (`expense` dot for bills, `income` dot for recurring income, `warning` ring for due/overdue).
    - Tapping a date filters the queue below to that day (`"Showing 15 Dec 2026 • Clear"`).
  - **Upcoming Queue Cards (Strict Unpaid Visual Separation):**
    - Every unpaid occurrence card MUST render with **`borderStyle: 'dashed'`, `borderWidth: 1.5`**, visually separating scheduled/projected items from completed transactions.
    - **Status Pill Variants (Mandatory):**
      | Occurrence State | Condition | Badge Label | Background / Text Token | Border Accent |
      | :--- | :--- | :--- | :--- | :--- |
      | **Overdue** | `status IN ('due', 'projected', 'snoozed') && effectiveDueDate < today` | `"Overdue • Xd"` | `expenseBg` / `expense` | `expense` (dashed) |
      | **Due Today** | `effectiveDueDate === today` | `"Due Today"` | `warningBg` / `warning` | `warning` (dashed) |
      | **Snoozed** | `status === 'snoozed' && effectiveDueDate > today` | `"Snoozed • DD MMM"` | `infoBg` / `info` | `info` (dashed) |
      | **Scheduled** | `status === 'projected' && effectiveDueDate > today` | `"Scheduled"` | `bgSurfaceMuted` / `textSecondary` | `borderStrong` (dashed) |
    - **Card Content:** Category icon (`40 × 40px`), Title (`bodyMedium`, `numberOfLines={1}`), `"Due: ${effectiveDueDate} • ${accountName}"`, Mode micro-tag (`Manual` vs `Auto`), formatted `expectedAmountMinor` (`-LKR X` / `+LKR X` in `tabular-nums`).
    - **Action Row (`minHeight: 44px` per button, `gap: 8`):**
      - `[ Mark Paid ]` (`brandPrimarySoft`, `textPrimary` Dark / `brandPrimary` Light; label `"Confirm Receipt"` when `type === 'income'`)
      - `[ Snooze ]` (`bgSurfaceMuted`, `textSecondary`)
      - `[ Skip ]` (`bgSurfaceMuted`, `textSecondary`)
    - **Privacy Banner:** Subtle header note `"Scheduled & overdue items are NOT included in completed expenses until marked paid."`
- **Rules Tab (`RecurringRule[]`):**
  - **Filter Chips (`minHeight: 40px` + `hitSlop={4}`):** `All` | `Expenses` | `Income` | `Active` | `Paused`.
  - **Rule Row Card (`radius.lg`, solid `1px borderSubtle`):**
    - Displays Title, Frequency summary (`"Monthly (Day 31)"`, `"Every 2 Weeks"`), Category & Account caption, Mode badge (`"Manual Confirm"` in `infoBg`/`info` vs `"Auto Record"` in `warningBg`/`warning`), `"Paused"` badge if `!isActive`, Amount (`tabular-nums`), and `"Next: ${nextDueDate}"` (or `"Ended"` if past `endDate`).
    - Tapping opens `app/recurring/[id].tsx` (Rule Detail + Payment History).
  - **Bottom Sticky / Header Action:** `"+ New Recurring Rule"` (`48px` `PrimaryButton` -> `app/recurring/new`).

#### 10.3.2 Create / Edit Recurring Rule Form (`app/recurring/new.tsx`)
1. **Type Switch (`48px` segmented):** `Expense (Bill / Subscription)` | `Income (Salary / Retainer)`.
2. **Core Fields:**
   - **Title:** Required (`"Fiber Internet"`, `"Monthly Salary"`).
   - **Expected Amount (`LKR`):** `decimal-pad`, parsed to integer `amountMinor > 0`.
   - **Category Picker Sheet** (filtered by `type`) + **Account Picker Sheet** (`accountId`, live balance shown).
3. **Schedule & Frequency Controls:**
   - **Frequency Chips (`flexWrap: 'wrap'`, `minHeight: 44px`):** `Daily` | `Weekly` | `Monthly` | `Quarterly` | `6 Months` (`semi_annual`) | `Yearly` | `Custom`.
   - **Custom Interval Drawer (shown only when `frequency === 'custom'`):**
     - `Every [ - ] [ 2 ] [ + ]` stepper (`intervalCount >= 1`, `44 × 44px` buttons) + Unit chips (`Days` | `Weeks` | `Months` | `Years`).
   - **Start Date & Optional End Date:**
     - `Start Date` quick chips (`Today` | `1st of Next Month` | `Pick Date`).
     - `End Date` toggle (`No End Date` default vs `Set End Date` -> date picker validating `endDate >= startDate`).
   - **`anchor_day` Clamping Explanation Helper (Conditional `infoBg` Banner):**
     - Shown automatically whenever `frequency` is monthly-aligned (`monthly`, `quarterly`, `semi_annual`, `yearly`, or `custom` with `month`/`year`) AND `anchorDay >= 29`:
     - Copy: `"Day ${anchorDay} Anchor Rule: In shorter months (e.g., Feb 28/29 or 30-day months), the due date adjusts to the last day of the month and automatically restores to the ${ordinal(anchorDay)} on longer months."`
4. **Processing Mode (`recordingMode`):**
   - Two selectable `minHeight: 68px` radio cards (`radius.md`, active: `brandPrimarySoft` + `2px brandPrimary` border):
     - **Manual Confirmation (`manual_confirm`, Default):** `"Sends a reminder when due. Nothing posts to your accounts until you tap Mark Paid."`
     - **Automatic Recording (`auto_record`):** `"Automatically posts the transaction on the due date when you open MyBudget."`
       - When selected, reveals an inline `warningBg` control notice: `"Auto-recorded items write immediately on their due date using the expected amount. You can still edit or delete posted transactions in Payment History."`
5. **Reminder Settings (`reminderEnabled`, `reminderDaysBefore`, `reminderTimeLocal`):**
   - `Remind me before due date` toggle switch.
   - When `ON`:
     - Lead-time chips (`minHeight: 44px`): `On due date` (`0`) | `1 day before` (`1`, default) | `3 days before` (`3`) | `7 days before` (`7`).
     - Time row: `"Reminder Time"` -> `"09:00 AM"` (`48px` row opening time picker).
     - If OS permission status is `'denied'`, shows inline `warningBg` prompt: `"System notifications are off. Enable permissions in device settings to receive bill alerts."` + `"Open Settings"` button.
6. **Active / Inactive Toggle (`isActive`):**
   - Shown in Edit mode (`"Rule Active"` switch: pausing stops future occurrence generation without deleting past history).
7. **Sticky Footer:** `"Save Recurring Rule"` (`48px` `PrimaryButton`); Edit mode adds `"Delete Rule"` (`DestructiveButton` with confirmation: `"Deletes this recurring schedule and cancels future unpaid occurrences. Already-paid transactions remain in your ledger."`).

#### 10.3.3 Occurrence Action Sheets & Payment History (`app/recurring/[id].tsx`)
1. **`MarkPaidSheet` (Bottom Sheet):**
   - Header: `"Confirm Payment"` (or `"Confirm Income Receipt"`).
   - Summary pill: Rule title + scheduled due date (`"Scheduled for 31 Dec 2026"`).
   - Editable **Actual Amount (`LKR`)**: Pre-filled with `expectedAmountMinor` (supports variable utility bills), validated `> 0`.
   - **Account Picker**: Pre-filled with rule's `accountId`, shows live balance + soft overdraft warning if expense exceeds balance.
   - **Payment Date Chips**: `[Today]` `[Due Date]` `[Pick Date]`.
   - **Notes**: Optional override note.
   - **Idempotency Hint:** `"Creates 1 completed transaction and marks this occurrence Paid."`
   - Sticky Footer: `Cancel` (`SecondaryButton`) + `Confirm & Record` (`PrimaryButton`, loading spinner during atomic write).
2. **`SkipConfirmationSheet`:**
   - Title: `"Skip ${rule.title}?"`
   - Body: `"Marks the ${formattedDueDate} occurrence as Skipped. No transaction will be recorded, and your next due date will advance normally."`
   - Footer: `Cancel` + `Skip Occurrence` (`48px` buttons).
3. **`SnoozeSheet`:**
   - Title: `"Snooze Reminder & Due Date"`
   - Four `52px` list/grid options: `+1 Day`, `+3 Days`, `+1 Week`, `Custom Date...` (date picker validating `snoozeUntilDate >= today`).
   - Selecting a preset shows new target date preview (`"New reminder: 04 Jan 2027"`) + `"Confirm Snooze"` (`48px` `PrimaryButton`).
4. **Rule Detail & Payment History (`app/recurring/[id].tsx`):**
   - Top Summary Card: Rule title, amount, frequency (`"Monthly • Day 31"`), mode badge, `"Edit Rule"` & `"Pause/Resume"` actions.
   - **Upcoming Occurrences Section:** Next 3 upcoming/snoozed items with inline `Mark Paid` / `Snooze` / `Skip`.
   - **Payment History Section (`listPaymentHistory(ruleId)`):**
     - `paid`: `incomeBg`/`income` `"Paid"` badge, actual paid amount (`LKR X` — flags if different from expected), payment date, and `"View Tx ->"` tap link to `app/transaction/[linkedTransactionId]`.
     - `skipped`: `bgSurfaceMuted`/`textSecondary` `"Skipped"` badge + skipped date.
     - `cancelled`: `bgSurfaceMuted`/`textMuted` `"Cancelled"` badge.

---

### 10.4 Dashboard Upcoming Bills & Expo Notifications UX (`MB-020`)

#### 10.4.1 Live Dashboard Upcoming Bills Section (`app/(tabs)/index.tsx`)
Replaces the Phase 2 `"Scheduled • Phase 3"` placeholder card directly below the Forecast placeholder:
- **Section Header:** `UPCOMING BILLS (${dueCount})` + `"See All ->"` (`minHeight: 44px` hit target -> `/recurring?tab=upcoming`).
- **Context Pill (when items exist):** `"Pending next 14 days: ${formatMinorAmount(pendingTotalMinor, { masked })} • Not in spent"` (`caption`, `textSecondary`).
- **Horizontal Scroll Strip (`showsHorizontalScrollIndicator={false}`, `gap: 12px`):**
  - Displays up to `5` soonest `overdue | due | snoozed | projected` occurrences within the next 14 days.
  - Card width: `268px` on `360–390px` viewports; `288px` on `412–430px` viewports (`borderStyle: 'dashed'`, `borderWidth: 1.5`, `radius.lg`, `padding: 14px`).
  - Top Row: Semantic status badge (`Overdue` / `Due Today` / `Snoozed` / `Scheduled`) + due date (`"28 Nov"` / `"Today"`).
  - Middle Row: Title (`bodyMedium`, `numberOfLines={1}`) + Masked-aware Amount (`monoAmountMd`, `tabular-nums`).
  - Bottom Quick-Action Row (`flexDirection: 'row'`, `gap: 6px`):
    - `[ Pay ]` (`flex: 1.2`, `minHeight: 44px`, `brandPrimarySoft`, `textPrimary` Dark / `brandPrimary` Light)
    - `[ Snooze ]` (`flex: 1`, `minHeight: 44px`, `bgSurfaceMuted`, `textSecondary`)
    - `[ Skip ]` (`flex: 0.9`, `minHeight: 44px`, `bgSurfaceMuted`, `textSecondary`)
    - Compact text (`fontSize: 12`, `fontWeight: '600'`, `numberOfLines={1}`) ensures all 3 buttons fit on a `268px` card with `44px` tap height and zero wrapping/collision!
- **Dashboard Empty State (0 upcoming occurrences in 14 days):**
  - Compact dashed card: `calendar-outline` icon + `"No bills due in the next 14 days"` + `"+ Add Recurring Rule"` (`44px` ghost CTA -> `/recurring/new`).

#### 10.4.2 Expo Notifications UX & Deep-Link Contract (`src/services/notifications.ts`)
1. **Permission Prompt Timing:**
   - Never prompt on initial app launch. Trigger `initializeNotificationsHookAsync({ promptIfUndetermined: true })` contextually only when the user enables `"Bill Reminders"` inside `app/recurring/new.tsx` or `app/settings/index.tsx`.
2. **Notification Copy & Channel Mapping:**
   - Uses `BILL_REMINDERS_CHANNEL_ID` (`mybudget-bill-reminders`).
   - **Expense Bill Copy:**
     - Title: `"Bill Due ${whenText}: ${rule.title}"` (`"Today"` | `"Tomorrow"` | `"in ${days} days"`)
     - Body: `"${formattedAmount} • Tap to Pay, Snooze, or Skip (not recorded yet)"`
   - **Recurring Income Copy:**
     - Title: `"Expected Income ${whenText}: ${rule.title}"`
     - Body: `"${formattedAmount} scheduled for ${accountName}"`
   - **Privacy Consideration:** When `privacyMaskEnabled === true` in Settings/Store, optionally mask amount in notification body (`"Scheduled bill due • Tap to review in MyBudget"`).
3. **Notification Tap Deep-Link:**
   - Payload data: `{ occurrenceId: string, recurringRuleId: string, targetRoute: '/recurring' }`.
   - Listener in `app/_layout.tsx` (`Notifications.addNotificationResponseReceivedListener`) navigates to `/recurring?occurrenceId=${occurrenceId}&action=review`, opening `MarkPaidSheet` / occurrence review directly—**never** recording a transaction automatically solely from tapping a notification.
4. **Reschedule & Cancellation Rules (UI Feedback):**
   - Marking an occurrence `Paid`, `Skipped`, `Snoozed`, or pausing/deleting a rule immediately cancels its pending `notificationId` and schedules the next due notification cleanly; Snooze schedules a new local reminder for the snoozed date.

---

### 10.5 Phase 03 WCAG 2.1 AA & `360px–430px` Verification Matrix

| Component / State | Light Mode Contrast | Dark Mode Contrast | Touch Target & `360px` Fit |
| :--- | :--- | :--- | :--- |
| Budget Track Fill (`brandPrimary` on `bgSurfaceMuted`) | `4.87:1` (`#0F766E` / `#EEF2F6`) | `5.88:1` (`#14B8A6` / `#1E293B`) | `8px` pill bar; `100%` max fill clamp |
| Budget Near-Limit Fill (`warning` on `bgSurfaceMuted`) | `4.46:1` (`#B45309` / `#EEF2F6`) | `8.76:1` (`#FBBF24` / `#1E293B`) | Paired with `"Near Limit"` `warningBg` pill (`4.51:1` / `8.97:1`) |
| Budget Exceeded Fill (`expense` on `bgSurfaceMuted`) | `5.75:1` (`#B91C1C` / `#EEF2F6`) | `5.29:1` (`#F87171` / `#1E293B`) | `"Overspent by LKR X"` (`6.47:1` / `6.41:1` on `bgSurface`) |
| Threshold Preset Pills (`70% \| 80% \| 90%`) | `4.86:1` (`#0F766E` / `#CCFBF1`) | `9.06:1` (`#F8FAFC` / `#134E4A`) | `minHeight: 44px` + `hitSlop={4}` (`>= 48dp`) |
| Upcoming Bill Action Pills (`Pay \| Snooze \| Skip`) | `4.86:1` / `7.58:1` | `9.06:1` / `11.95:1` | `minHeight: 44px` (`Pay` `1.2x`, `Snooze` `1x`, `Skip` `0.9x` in `268px` card) |
| Overdue / Due / Snoozed Badges | `5.30:1` / `4.51:1` / `5.17:1` | `5.84:1` / `8.97:1` / `6.48:1` | `1.5px dashed` border distinguishes unpaid from completed |
| Month Stepper & Category Mode Pills | `17.85:1` | `16.96:1` | `>= 44 × 44px` + `hitSlop` (resolving Gate G2 `LOW` sizing note) |

### 10.6 Phase 03 MobileDev Handoff Checklist (`MB-018`–`MB-020`)
1. **Gate G2 Non-Blocking Touch-Target Carry-Forwards:** While updating `app/(tabs)/index.tsx`, ensure `monthStepBtn` (`>= 44 × 44px` + `hitSlop`), `CashflowChartCard` `modePill` (`minHeight: 44px` or `hitSlop`), and `accounts.tsx` empty-state icon (`textPrimary` in Dark Mode) are polished cleanly.
2. **`MB-018` (`Monthly Budgets`):** Build `app/budgets/index.tsx` + `BudgetFormSheet` + historical MoM comparison rows wired to `IBudgetRepository`, using the 3-state progress bar (`< warningThresholdBps`, `warning`, `>= 10000` exceeded) and excluding internal transfers/unpaid recurring items.
3. **`MB-019` (`Recurring Rules, Queue & History`):** Build `app/recurring/index.tsx`, `new.tsx`, `[id].tsx`, `MarkPaidSheet`, `SnoozeSheet`, and `SkipConfirmationSheet` wired to `IRecurringRepository`, including the conditional `anchor_day >= 29` clamping helper and dashed unpaid card styling.
4. **`MB-020` (`Dashboard Upcoming Bills & Notifications`):** Replace the Phase 3 Dashboard placeholder in `app/(tabs)/index.tsx` with the horizontal Upcoming Bills strip (`Pay` / `Snooze` / `Skip`), unlock `/budgets` & `/recurring` in `app/(tabs)/more.tsx`, and wire `src/services/notifications.ts` contextual permission prompt, reminder scheduling/cancellation, and `/recurring?occurrenceId=...` deep-link handler.


---

## 11. Phase 04 Financial Intelligence UI/UX Specification (`MB-022`)

This specification defines the complete screen layouts, bottom sheets, chart configurations, and interactive states for **Savings Goals**, **Reports & Analytics**, **Financial Forecasting**, and the **Financial Future Simulator** (`MB-026`, `MB-027`), aligned 1:1 with `docs/FORECASTING_AI_SPEC.md` and `docs/DB_ARCHITECTURE.md` (`ISavingsGoalRepository`, `IAnalyticsReadRepository`, `DashboardForecastCardDTO`, `ForecastResult`, `SimulationResult`).

### 11.1 Navigation, Routes & Dashboard Wiring (`MB-026`, `MB-027`)

```
app/
├── (tabs)/
│   ├── index.tsx                  # Updated: Live DashboardForecastCard + SavingsOverviewCard
│   └── more.tsx                   # Updated: Unlocks Forecast & Simulator, Savings Goals, Reports
├── goals/
│   ├── index.tsx                  # Savings Goals Overview + GoalFormSheet + GoalContributionSheet
│   └── [id].tsx                   # Goal Detail, ETA & Contribution History
├── reports/
│   └── index.tsx                  # Reports & Analytics (Daily/Weekly/Monthly/Yearly, 4 chart modules)
├── forecast/
│   └── index.tsx                  # Financial Forecasting (1M/3M/6M/12M) + ForecastAssumptionsSheet
└── simulator/
    └── index.tsx                  # Interactive What-If Future Simulator + AddAdjustmentSheet
```

1. **`app/(tabs)/more.tsx` Promotion:**
   - Move **Forecast & Simulator** (`sparkles-outline` -> `/forecast`, with quick action or subtitle referencing Simulator), **Savings Goals** (`flag-outline` -> `/goals`), and **Reports & Analytics** (`bar-chart-outline` -> `/reports`) into the active main list.
   - Keep only Phase 5 (`Loans, Debts & Cloud Sync Prep`) inside `Upcoming Phases`.
2. **Dashboard Forecast Card (`app/(tabs)/index.tsx` — `DashboardForecastCardDTO`):**
   - Replaces the Phase 4 placeholder card (`borderStyle: 'dashed'`, `borderWidth: 1.5`, `borderColor: colors.forecast`, `radius.lg`, `padding: 16px`).
   - **Header Row:** `sparkles-outline` (`18px`, `forecast`) + `"NEXT MONTH FORECAST (${targetMonth})"` (`overline`, `forecast`) + two compact status pills:
     - `"Projected"` (`forecastBg` / `forecast`)
     - Confidence Pill (`confidence_level`: `High` -> `incomeBg`/`income`, `Medium` -> `warningBg`/`warning`, `Low` -> `expenseBg`/`expense`).
   - **Primary Metric (`isColdStart === false`):**
     - Label: `"Est. Remaining (Next Month Net)"` (`caption`, `textSecondary`)
     - Value: `formatMinorAmount(projected_remaining_minor, { signMode: 'arithmetic', masked })` (`monoAmountLg`, `tabular-nums`, colored `income` if `>= 0` else `expense`)
     - Subline: `"Income ${inc} − Est. ${exp} • Ending Bal: ${ending}"` (`caption`, `textSecondary`, `numberOfLines={2}`).
   - **Cold-Start State (`isColdStart === true`):**
     - `warningBg` / `infoBg` compact callout: `"Limited history — projection reflects scheduled recurring items & current balances only."`
   - **Action Row (`minHeight: 44px`, `flexWrap: 'wrap'`, `gap: 8`):**
     - `[ View Assumptions ]` (`bgSurfaceMuted`, `textPrimary`, `minHeight: 44px`) -> opens `ForecastAssumptionsSheet` directly on Dashboard.
     - `[ Full Forecast -> ]` (`forecastBg`, `forecast`, `minHeight: 44px`) -> `/forecast`.
     - `[ What-If ]` (`brandPrimarySoft`, `brandPrimary` Light / `textPrimary` Dark, `minHeight: 44px`) -> `/simulator`.
3. **Dashboard Savings Overview Card (`app/(tabs)/index.tsx`):**
   - Positioned below/above Recent Transactions (`bgSurface`, `elevation.sm`, `radius.lg`, `padding: 16px`):
   - **Header:** `SAVINGS GOALS (${activeCount})` + `"Manage ->"` (`minHeight: 44px` hit target -> `/goals`).
   - **When `activeCount > 0`:** Aggregate saved (`currentSavedMinor`) vs total target (`targetAmountMinor`), `8px` progress bar (`brandPrimary`), plus top-priority active goal pill (`"Emergency Fund • 48% • ETA Oct 2027"`), respecting `balancesMasked`.
   - **When `activeCount === 0`:** Compact prompt `"Set a savings target to track progress and forecast ETAs"` + `"+ New Goal"` (`44px` ghost button -> `/goals`).

---

### 11.2 Savings Goals UI (`MB-026` — `app/goals/index.tsx`, `app/goals/[id].tsx`)

#### 11.2.1 Goals Overview Screen (`app/goals/index.tsx`)
- **Summary Header Card:** Total Saved across active goals (`monoAmountLg`, `tabular-nums`), total remaining to targets, and active goal count (`balancesMasked` aware).
- **Status Filter Chips (`minHeight: 44px` via `hitSlop`, `gap: 8`):** `Active` | `Completed` | `Paused` | `All`.
- **Goal Card (`SavingsGoal`):**
  - Top Row: `40 × 40px` tinted icon circle (`colorToken` from `CATEGORY_PALETTE` with Dark Mode `#4F46E5 -> #6366F1` display helper) + Goal Name (`heading3`, `numberOfLines={1}`) + Status Badge (`Active` `brandPrimarySoft`, `Completed` `incomeBg`/`income`, `Paused` `bgSurfaceMuted`/`textSecondary`).
  - Progress Row: `formatMinorAmount(currentSavedMinor)` / `formatMinorAmount(targetAmountMinor)` (`tabular-nums`) + percentage (`48%`).
  - Progress Track: `8px` pill (`bgSurfaceMuted`, fill `brandPrimary` or `income` when `>= 100%`, clamped `<= 100%`).
  - Metadata Row (`flexWrap: 'wrap'`, `gap: 8`):
    - Monthly Target chip (if set): `"Target: LKR 15,000/mo"`
    - **ETA Chip:** `"ETA: Oct 2027"` (deterministic months remaining from `remainingToGoalMinor / monthlyContributionTargetMinor`, `"Target Reached"` when complete, or `"Set monthly target for ETA"` if null).
    - Linked Account chip (if `linkedAccountId !== null`): `"🏦 ${accountName}"`.
  - Quick Action (`minHeight: 44px`): `[ + Record Contribution ]` (`brandPrimarySoft`, opens `GoalContributionSheet` pre-selected for this goal).
- **Empty State (0 goals):** `flag-outline` (`56 × 56px` `brandPrimarySoft` circle), `"No savings goals yet"`, `"Create a goal for emergencies, travel, or big purchases and track completion ETAs."`, `"+ Create Savings Goal"` (`48px` `PrimaryButton`).

#### 11.2.2 Goal Detail & Contribution History (`app/goals/[id].tsx`)
- **Hero Progress Card:** Saved vs Target, progress bar, Target Date vs Estimated Completion (`ETA`), and `44px` action pills (`Edit Goal`, `Pause` / `Resume`, `Mark Completed`).
- **Contribution History List (`listContributions(goalId)`):**
  - Each row (`minHeight: 60px`):
    - `deposit`: `arrow-up-circle` (`income`), `"+LKR X"` (`tabular-nums`, `income`).
    - `withdrawal`: `arrow-down-circle` (`warning`), `"-LKR X"` (`tabular-nums`, `warning`).
    - Subtitle: Date (`YYYY-MM-DD`), optional `"Internal Transfer Linked"` pill when `linkedTransactionId !== null` (tapping navigates to `transaction/[id]`), and notes.

#### 11.2.3 Bottom Sheets (`GoalFormSheet` & `GoalContributionSheet`)
- **`GoalFormSheet` (Create / Edit Goal):**
  - Goal Name (`max 40 chars`, required), Target Amount (`LKR` > 0), Linked Account (optional `AccountPickerSheet` favoring `savings` accounts), Target Date (optional), Monthly Contribution Target (`LKR`, optional — shows live `"Est. completion: X months"` preview), Icon & `CATEGORY_PALETTE` Color Picker (reusing Section 9.5 4/5-col + `6 × 2` grid), Notes.
- **`GoalContributionSheet` (Record Contribution):**
  - **Type Switch (`48px` segmented):** `Deposit (+)` | `Withdrawal (−)`.
  - **Amount (`LKR`):** `decimal-pad`, validated `> 0`; if `withdrawal` and `amountMinor > goal.currentSavedMinor`, show inline `expense` error: `"Cannot withdraw more than currently saved (${formatMinorAmount(goal.currentSavedMinor)})."`
  - **Account & Transfer Mode (`transferFundsBetweenAccounts`):**
    - Account Selector (`sourceAccountId` for Deposit; `destinationAccountId` for Withdrawal).
    - Toggle: `"Also move funds between accounts (Internal Transfer)"` (visible when `linkedAccountId !== null` and selected source/dest differs from `linkedAccountId`):
      - `ON`: `infoBg` inline banner: `"Creates an internal transfer between accounts. Updates your goal progress WITHOUT counting as Income or Expense."`
      - `OFF`: `"Tracks progress toward this goal without altering account balances or Income/Expense totals."`
  - **Date Quick-Chips (`minHeight: 44px`):** `Today` | `Yesterday` | `Pick Date` + Notes.
  - **Sticky Footer:** `Save Deposit` / `Save Withdrawal` (`48px` `PrimaryButton`).

---

### 11.3 Reports & Analytics UI (`MB-026` — `app/reports/index.tsx`)

- **Header & Timeframe Controls:**
  - **Timeframe Segmented Control (`48px` track, `minHeight: 44px` tabs):** `Daily` | `Weekly` | `Monthly` | `Yearly`.
  - **Period Navigator (`< Dec 2026 ▾ >` / `< 2026 >`):** `44 × 44px` step buttons; respects `balancesMasked` across all numbers & chart tooltips.
  - **Transfer Exclusion Banner (`infoBg`):** `"Internal transfers are strictly excluded from Income, Expense, and Category totals."`
- **Four Modular Report Cards (`ScrollView`, `gap: 16px`):**
  1. **Income vs Expenses Trend (`victory-native` `CartesianChart` + `Bar`/`Line`):**
     - Summary KPI strip (`Total Income`, `Total Expenses`, `Net`, plus muted footnote `"Internal Transfers: LKR X"`).
     - Interactive chart with `income` (`#146C43` / `#4ADE80`) and `expense` (`#B91C1C` / `#F87171`), dashed horizontal gridlines, `tabular-nums` compact Y-axis, and bounded press tooltip.
  2. **Category-Wise Expense Breakdown:**
     - Header toggle (`Chart` | `List`, `minHeight: 44px`).
     - Chart view: Horizontal proportional bar list or `victory-native` bar/ring chart colored via `CATEGORY_PALETTE` (with `#4F46E5 -> #6366F1` Dark Mode helper).
     - List view (`CategoryMonthlySpendDTO[]` sorted descending by `totalAmountMinor`): Category icon circle, Name, Percentage share (`tabular-nums`), Total (`LKR X`), and sub-caption `"Variable: X • Recurring: Y"` (plus `"Loan: Z"` if `loanAmountMinor > 0`).
  3. **Savings Growth Curve (`victory-native` `Area` + `Line`):**
     - Plots cumulative savings balance + goal contributions across the selected horizon (`brandPrimary` stroke + translucent fill), showing period net growth (`+LKR X`).
  4. **Account Balance History (`victory-native` `Line`):**
     - Account filter pill (`All Accounts` or specific account via `AccountPickerSheet`) plotting period-end balance progression (`info` stroke).
- **Empty State (per timeframe):** When `completedTransactionCount === 0`, display clean empty card (`"No completed activity in this period"`, `"Switch Period"` or `"+ Add Transaction"`).

---

### 11.4 Financial Forecasting & Assumptions UI (`MB-027` — `app/forecast/index.tsx`)

#### Visual Distinction Rule
All forecast surfaces use **`colors.forecast` (`#6D28D9` Light / `#A78BFA` Dark)**, `forecastBg` badges (`"Projected"`), and **`1.5px` dashed strokes/borders** so users never mistake projections for completed actuals.

#### Screen Anatomy
1. **Horizon Selector (`48px` segmented bar):** `1M` | `3M` | `6M` | `12M` (`ForecastHorizonMonths`), triggering `DeterministicForecastEngine` (or cached `ForecastSnapshotRecord`).
2. **Horizon Summary KPI Grid (`2 × 2` cards, `gap: 12px`, `adjustsFontSizeToFit`):**
   - `Projected Income` (`income`)
   - `Projected Expenses` (`expense`)
   - `Expected Net` (`projectedNetMinor`, signed `+`/`-`)
   - `Expected Savings` (`projectedSavingsMinor`, `brandPrimary`)
3. **Ending Balance & Confidence Strip:**
   - Shows `Starting Total` -> `Projected Ending Balance` (`projectedEndingBalanceMinor`, `tabular-nums`).
   - **Confidence Badge (`44px` tap target -> opens `ForecastAssumptionsSheet`):**
     - `High` (`incomeBg`/`income`) | `Medium` (`warningBg`/`warning`) | `Low` (`expenseBg`/`expense`) + score (`"${Math.round(totalScoreBps / 100)}%"`) + `"How this is calculated ->"`.
4. **Actual vs. Forecast Trajectory Chart (`victory-native`):**
   - Left side: Historical completed months (**solid** bars/line).
   - Vertical `"Today"` marker (`borderStrong`).
   - Right side: `M_1 .. M_H` forecast (`55%` opacity fill + **`1.5px` dashed `colors.forecast` stroke**).
   - Tap tooltip displays exact `Projected Income`, `Projected Expense`, `Net`, `Ending Balance`.
5. **Category-Wise Projected Breakdown (`categoryTotals: CategoryForecastDTO[]`):**
   - Filterable (`Expenses | Income`), sorted by `projectedTotalMinor` descending.
   - Each row explicitly displays `"Scheduled Recurring: LKR X + Est. Variable: LKR Y"` alongside `projectedTotalMinor`—making double-counting prevention transparent to the user!
6. **Upcoming Commitments (`scheduledItems` across `M_1 .. M_H`):**
   - Grouped by month (`Dec 2026`, `Jan 2027`, ...), dashed card border, showing `Recurring` vs `Loan Installment` badge (`source`), due date, and `amountMinor`.
7. **Methodology & Assumptions Bottom Sheet (`ForecastAssumptionsSheet`):**
   - **Confidence Factors (`ConfidenceBreakdownDTO`):** Four `8px` progress rows (`History Depth`, `Spending Stability`, `Recurring Coverage`, `Horizon Modifier`) + `fullHistoryMonthsUsed` caption.
   - **Plain-Word Assumptions (`assumptions: ForecastAssumption[]`):** Cards colored `infoBg` (`info`) or `warningBg` (`warning`, e.g., `COLD_START_NO_HISTORY`, `UNLINKED_HISTORICAL_RECURRING_DETECTED`, `OUTLIER_DAMPENED`), showing `impactMinor` chip when present.
   - **Step-by-Step Calculation Log (`methodologySteps: ForecastMethodologyStep[]`):** Numbered collapsible rows showing `title`, plain-word `formulaSummary`, and `outputMinor` / `outputBps`.
   - **Sticky Footer CTA:** `"Open Future Simulator ->"` (`48px` `PrimaryButton` -> `/simulator`).

---

### 11.5 Financial Future Simulator UI (`MB-027` — `app/simulator/index.tsx`)

1. **Persistent Simulation Banner (`infoBg`):**
   - `"Simulation Only — What-if changes run in memory and never modify your accounts, budgets, or transactions."`
2. **Horizon & Reset Bar:**
   - Horizon pills (`1M | 3M | 6M | 12M`, `minHeight: 44px`) + `"Reset"` (`44px` ghost button clearing all `ScenarioAdjustment[]`).
   - Optional quick starter presets (`"+20% Salary"`, `"Cut Dining 25%"`, `"New Purchase"`) when `adjustments.length === 0`.
3. **Risk Flag Banners (`riskFlags: SimulationRiskFlag[]`):**
   - `NEGATIVE_BALANCE_RISK` (`severity === 'critical'`): High-visibility `expenseBg` / `2px expense` banner with `alert-circle` icon:
     `"Negative Balance Risk: Projected balance drops to ${formatMinorAmount(lowestSimulatedBalanceMinor)} in ${lowestSimulatedBalanceMonth}."`
   - `MONTHLY_DEFICIT_ALERT`, `SAVINGS_EXCEEDS_SURPLUS`, `GOAL_DELAYED` (`severity === 'warning'`): `warningBg` / `warning` banner with `warning` icon and `message`.
4. **Baseline vs. Simulated Comparison Chart (`victory-native` `Line`):**
   - **Baseline Curve:** Dashed `1.5px` line (`colors.textMuted`) representing unmodified forecast.
   - **Simulated Curve:** Solid `2.5px` line (`colors.brandPrimary`, or `colors.expense` dot/segment when ending balance `< 0`).
   - **Delta Summary Strip (`flexWrap: 'wrap'`, `gap: 10`):**
     - `Simulated Ending`: `formatMinorAmount(simulatedEndingBalanceMinor)`
     - `vs. Baseline`: signed `endingBalanceDeltaMinor` (`+LKR X` in `incomeBg`/`income` or `-LKR X` in `expenseBg`/`expense`)
     - `Savings Delta`: signed `totalSavingsDeltaMinor`.
5. **Goal ETA Impact Cards (`goalImpacts: SimulatedGoalImpactDTO[]`):**
   - Lists active savings goals showing `Baseline ETA` -> `Simulated ETA` (`"8 mos -> 6 mos"`) + delta pill (`"2 mos faster"` in `incomeBg`/`income`, `"3 mos delayed"` in `expenseBg`/`expense`, or `"Unchanged"`).
6. **What-If Adjustments List & `AddAdjustmentSheet`:**
   - Each added `ScenarioAdjustment` renders as a removable card (`44 × 44px` edit & delete icons) summarizing its delta (`"+15% Salary from Month 1"`, `"New Car Loan: LKR 1.5M @ 12% for 36m"`).
   - `"+ Add What-If Scenario"` (`48px` `PrimaryButton`) opens `AddAdjustmentSheet` with 6 cards matching `ScenarioAdjustment['kind']`:
     1. **Salary / Income Change (`salary_change`):** Target (`Recurring Income | Total Income`), Mode (`Fixed LKR | % Change`), Value, Start/End Month offset.
     2. **Expense Adjustment (`expense_delta`):** Scope (`All Variable Expenses | Specific Category`), Direction (`Reduce − | Increase +`), Mode (`Fixed LKR | %`), Start/End Month.
     3. **Monthly Savings Contribution (`savings_contribution`):** Monthly `LKR` amount, Optional Target Goal picker, Start/End Month.
     4. **New Loan (`new_loan`):** Direction (`Borrowed | Lent`), Principal (`LKR`), Annual Interest Rate (`%` -> integer `bps`), Term (`Months`), Repayment Method (`Amortized EMI | Flat Interest | 0%`), Include Disbursement toggle, plus **live calculated Monthly EMI preview** (`tabular-nums`) before adding.
     5. **Additional Recurring Item (`recurring_addition`):** Type (`Expense | Income`), Title, Amount (`LKR`), Frequency (`Monthly | Weekly | Quarterly | Yearly | Custom`), Start/End Date.
     6. **Large Planned Purchase (`large_planned_purchase`):** Title, Amount (`LKR`), Target Month (`M_1 .. M_H`), Funding Source (`Available Cash | Savings Drawdown`).

---

### 11.6 Phase 04 WCAG 2.1 AA & `360px–430px` Verification Summary

| UI Element / State | Light Mode Contrast | Dark Mode Contrast | `360px–430px` Responsive Guardrail |
| :--- | :--- | :--- | :--- |
| Forecast Dashed Card & `"Projected"` Badge | `#6D28D9` on `#FFFFFF` = `7.10:1`; on `#EDE9FE` = `5.98:1` | `#A78BFA` on `#111827` = `6.52:1`; on `#2E1065` = `5.60:1` | Dashboard action pills use `flexWrap: 'wrap'`, `minHeight: 44px` |
| Confidence Pills (`High / Medium / Low`) | `5.87:1` / `4.51:1` / `5.30:1` | `8.55:1` / `8.97:1` / `5.84:1` | Single-line pill with `numberOfLines={1}` |
| `NEGATIVE_BALANCE_RISK` Banner (`expenseBg`) | `#0F172A` on `#FEE2E2` = `14.61:1` | `#F8FAFC` on `#450A0A` = `15.43:1` | Multi-line wrap; `20px` icon top-aligned |
| Reports Category Charts (`CATEGORY_PALETTE`) | `3.09:1`–`6.29:1` on `#FFFFFF` | `3.11:1`–`5.74:1` (`#4F46E5 -> #6366F1` `3.97:1`) | Ranked list fallback & bounded tooltips |
| Forecast `2×2` KPI Grid & Simulator Deltas | `17.85:1` (`textPrimary` on `bgSurface`) | `16.96:1` (`textPrimary` on `bgSurface`) | `adjustsFontSizeToFit` (`0.8`) + `tabular-nums` |
| Timeframe / Horizon Segmented Bars | `4.86:1` (`brandPrimary` on `brandPrimarySoft`) | `9.06:1` (`textPrimary` on `brandPrimarySoft`) | `minHeight: 44px` per segment across `360–430px` |

### 11.7 Phase 04 MobileDev Handoff Checklist (`MB-026`, `MB-027`)
1. **Gate G3 Touch-Target Carry-Forwards:** While touching navigation/recurring files, bump `viewToggleBtn` (`app/recurring/index.tsx:757`) and `dueDateChip` (`src/components/RecurringActionSheets.tsx:637-643`) to `minHeight: 44` (or add `hitSlop={4}`) and consider `getLastNotificationResponseAsync()` for cold-start deep-links (`app/_layout.tsx`).
2. **`MB-026` (`Savings Goals & Reports`):**
   - Implement `app/goals/index.tsx`, `app/goals/[id].tsx`, `GoalFormSheet`, and `GoalContributionSheet` wired to `ISavingsGoalRepository` (keeping `transferFundsBetweenAccounts` internal-transfer safe).
   - Implement `app/reports/index.tsx` (`Daily | Weekly | Monthly | Yearly`, Income vs Expense, Category Breakdown with Dark Mode Indigo helper, Savings Growth, Account Balance History) wired to `IAnalyticsReadRepository`, strictly excluding internal transfers.
   - Unlock Goals, Reports, Forecast & Simulator in `app/(tabs)/more.tsx` and wire Dashboard `SavingsOverviewCard` in `app/(tabs)/index.tsx`.
3. **`MB-027` (`Forecasting & Future Simulator`):**
   - Wire `DashboardForecastCardDTO` + `ForecastAssumptionsSheet` into `app/(tabs)/index.tsx`.
   - Implement `app/forecast/index.tsx` (`1M | 3M | 6M | 12M`, confidence pill, solid-vs-dashed `victory-native` trajectory, category recurring/variable split, scheduled commitments, `ForecastAssumptionsSheet`).
   - Implement `app/simulator/index.tsx` + `AddAdjustmentSheet` (6 `ScenarioAdjustment` forms, live EMI preview for `new_loan`, Baseline vs Simulated `victory-native` curves, `SimulationRiskFlag` alerts, `SimulatedGoalImpactDTO` ETA cards).


---

## 12. Phase 05 Loans & Debts, Multi-Currency, Sync Readiness & AI Settings Specification (`MB-029`)

This specification defines the Phase 05 UI/UX design contracts for **Loans & Debts**, **Multi-Currency Display Prep**, **Firebase Sync Readiness**, **Optional AI Adapter Settings**, and the **Gate G4 Forecast KPI Reconciliation (`QA-G4-02`)** required by `Techknowlk_MobileDev` (`MB-031`, `MB-032`), aligned 1:1 with `docs/DB_ARCHITECTURE.md` (`loans`, `loan_installments`, `ILoanRepository`, `AppSettings`) and `src/theme/tokens.ts`.

### 12.1 Phase 05 Navigation & Routes (`MB-031`, `MB-032`)

```
app/
├── (tabs)/
│   └── more.tsx                   # Updated: Unlocks Loans & Debts (/loans); retires Phase 5 placeholder
├── loans/
│   ├── index.tsx                  # Loans & Debts Overview + Net Debt Card + LoanFormSheet
│   └── [id].tsx                   # Loan Detail, Installment Schedule + LoanRepaymentSheet
├── forecast/
│   └── index.tsx                  # Updated (MB-032): QA-G4-02 KPI Card 3 & Ending Balance strip alignment
└── settings/
    └── index.tsx                  # Updated (MB-032): Multi-Currency Sheet, Sync Readiness & AI Adapter cards
```

- **`app/(tabs)/more.tsx` Update:** Promote **Loans & Debts** (`card-outline` or `receipt-outline` -> `/loans`, subtitle `"Borrowed & lent balances, installment schedules & reminders"`) into the primary menu list, and remove the `"Upcoming Phases"` Phase 5 placeholder section (or replace with `"All Core & Intelligence Modules Active"` subtle footer).

---

### 12.2 Loans & Debts Module (`MB-031` — `app/loans/index.tsx`, `app/loans/[id].tsx`)

#### 12.2.1 Loans Overview Screen (`app/loans/index.tsx`)
```
+---------------------------------------+
|  <-  Loans & Debts          [+ Add]   |  <- 56px Header + 44x44px Add icon/pill
+---------------------------------------+
| +-----------------------------------+ |
| | NET DEBT POSITION          👁️     | |  <- Hero Debt Card (bgSurface, elevation.md)
| | -LKR 185,000.00  (Net Owed)       | |  <- monoAmountLg (tabular-nums, masked-aware)
| | Borrowed: 245,000 | Lent: 60,000  | |  <- flexWrap: 'wrap', gap: 8
| | [ ⏰ Next Due: 05 Dec • LKR 18.5k]| |  <- warningBg/warning pill (or overdue expenseBg)
| +-----------------------------------+ |
|                                       |
| [   All   |  Borrowed  |   Lent   ]   |  <- 48px Segmented Track (direction filter)
| [ Active ]  [ Settled ]  [ All Sts ]  |  <- 44px touch chips (status filter)
|                                       |
| +-----------------------------------+ |
| | ↙ Car Lease       [Borrowed][Act] | |  <- Direction icon + badge + status pill
| | Sampath Finance • Monthly (0% /12)| |
| | Paid: 120,000 / 365,000   (33%)   | |
| | [███████░░░░░░░░░░░░░]            | |  <- brandPrimary (lent) / warning (borrowed)
| | Remaining: LKR 245,000.00 🔔      | |
| | Next Installment: 05 Dec • 18,500 | |
| +-----------------------------------+ |
+---------------------------------------+
```

1. **Net Debt Position Summary Card (`balancesMasked` Aware):**
   - Aggregates active loans in `primaryCurrency` (`LKR`):
     - **Total Borrowed Remaining:** Sum of `outstandingPrincipalMinor` where `direction === 'borrowed' && status === 'active'` (`expense` or `warning` color).
     - **Total Lent Receivable:** Sum of `outstandingPrincipalMinor` where `direction === 'lent' && status === 'active'` (`income` color).
     - **Net Debt Position:** `totalLentRemainingMinor - totalBorrowedRemainingMinor` (`tabular-nums`, signed `+LKR X (Net Receivable)` in `income` or `-LKR X (Net Owed)` in `expense`).
     - **Next Installment Due Pill:** Displays soonest `pending | partial | overdue` installment across active loans (`"Overdue • LKR X"` in `expenseBg`/`expense` or `"Next Due: DD MMM • LKR X"` in `warningBg`/`warning`).
   - **Multi-Currency Safety Rule:** If loans exist in currencies other than `primaryCurrency`, render an inline `infoBg` note: `"Summary reflects ${primaryCurrency} loans only. Other currency loans are listed separately below."`
2. **Segmented Direction & Status Filters (`>= 44 × 44px`):**
   - **Direction Segmented Control (`48px` track):** `All` | `Borrowed` | `Lent`.
   - **Status Chips (`minHeight: 40px` + `hitSlop={4}` = `48dp`):** `Active` (default) | `Settled` | `All` (includes `defaulted` / `written_off` with clear badges).
3. **Loan Card (`Loan`):**
   - **Colorblind-Safe Direction Pill:**
     - `borrowed`: `arrow-down-circle-outline` + `"Borrowed"` (`warningBg` / `warning`).
     - `lent`: `arrow-up-circle-outline` + `"Lent"` (`infoBg` / `info`).
   - **Metadata & Progress:** Title (`heading3`, `numberOfLines={1}`), `counterpartyName`, frequency & interest tag (`"Monthly • 0% Interest"` vs `"Monthly • 12.00% APR"`), paid vs principal (`principalMinor - outstandingPrincipalMinor` / `principalMinor`), progress bar (`8px`, `radius.full`), remaining balance (`tabular-nums`), and reminder bell indicator (`notifications-outline` when `reminderEnabled === true`).
   - **Empty State:** `card-outline` (`56 × 56px` `brandPrimarySoft` circle), `"No loans or debts recorded"`, `"Track money you borrowed or lent with installment schedules and payment reminders."`, `"+ Add Loan / Debt"` (`48px` `PrimaryButton`).

#### 12.2.2 Loan Detail & Installment Schedule (`app/loans/[id].tsx`)
1. **Loan Summary Card:**
   - Displays `title`, `counterpartyName`, direction badge, `status` badge (`Active | Settled | Defaulted | Written Off`), optional `linkedAccountId` pill (`"Linked: Sampath Bank"`), and schedule mode (`"Zero-Interest Schedule"` when `interestRateBps === 0` vs `"Amortized / Interest-Bearing (${formatBpsPercent(interestRateBps)})"` when `interestRateBps > 0`).
   - **Paid vs. Remaining Progress Bar:** Displays `Paid Principal`, `Remaining Principal` (`outstandingPrincipalMinor`), and completion `%` (`tabular-nums`).
   - **Loan Reminder Toggle (`reminderEnabled`):** `Switch` (`48px` row) wired to `LOAN_REMINDERS_CHANNEL_ID` (`mybudget-loan-reminders`), triggering contextual `initializeNotificationsHookAsync({ promptIfUndetermined: true })` when enabled and scheduling/cancelling pending installment reminders.
2. **Numbered Installment Schedule List (`listInstallments(loanId)`):**
   - Ordered by `installmentNumber` (`#1`, `#2`, ...).
   - Each installment card/row (`minHeight: 68px`):
     - Left: `#${installmentNumber}` circle (`36 × 36px`, `bgSurfaceMuted`) + `dueDate` (`YYYY-MM-DD`).
     - Center: `scheduledTotalMinor` (`monoAmountMd`, `tabular-nums`), split caption `"Principal: X • Interest: Y"` (`caption`, `textSecondary`), and if `status === 'partial'`, `"Paid: X • Left: Y"`.
     - Right: **Colorblind-Safe Status Badge** (icon + text, never color alone):
       | Status | Icon | Background / Text Token | Action Available |
       | :--- | :--- | :--- | :--- |
       | `pending` | `time-outline` | `bgSurfaceMuted` / `textSecondary` | `[ Record Payment ]` / `[ Record Receipt ]` |
       | `partial` | `pie-chart-outline` | `infoBg` / `info` | `[ Pay Remaining ]` |
       | `overdue` | `alert-circle` | `expenseBg` / `expense` | `[ Pay Now ]` (emphasized) |
       | `paid` | `checkmark-circle` | `incomeBg` / `income` | `[ View Tx -> ]` (if `linkedTransactionId`) |
       | `waived` | `remove-circle-outline` | `bgSurfaceMuted` / `textMuted` | None |
     - Action buttons on actionable rows MUST have `minHeight: 44px` (`hitSlop={4}`).

#### 12.2.3 Create Loan Sheet (`LoanFormSheet`) & Repayment Sheet (`LoanRepaymentSheet`)
1. **`LoanFormSheet` (Create Loan + Auto-Generated Installments):**
   - **Direction (`48px` segmented):** `I Borrowed (Debt)` | `I Lent (Receivable)`.
   - **Title & Counterparty Name:** Both required (`> 0` trimmed chars).
   - **Principal (`LKR`):** `decimal-pad`, parsed to integer `principalMinor > 0`.
   - **Interest / Schedule Mode:** `Zero-Interest (0%)` | `Amortized (EMI)` | `Flat Interest`.
     - When not `Zero-Interest`, reveals **Annual Interest Rate (`%`)** input converted to integer `interestRateBps` (`12.5% -> 1250`).
   - **Frequency & Term:** `weekly | monthly | quarterly | yearly | lump_sum` chips (`minHeight: 44px`) + `Total Installments` numeric stepper (`>= 1`; locked to `1` for `lump_sum`).
   - **Start Date & Linked Account:** Quick date chips (`Today | Pick Date`), optional `AccountPickerSheet` (`linkedAccountId`), `Reminder Enabled` toggle, and Notes.
   - **Live Installment Preview Card (`bgSurfaceMuted`, `radius.md`):** Displays deterministic integer preview before saving (e.g., `"12 monthly installments • Est. LKR 14,500.00/mo"`).
2. **`LoanRepaymentSheet` (Partial / Full Repayment):**
   - **Header:** `"Record Repayment"` (`borrowed`) or `"Record Receipt"` (`lent`) + Installment `#${installmentNumber}` due date subtitle.
   - **Remaining Due Summary:** `Scheduled: X`, `Already Paid: Y`, `Remaining on Installment: Z` (`tabular-nums`).
   - **Payment Amount (`LKR`):** Pre-filled with `remainingOnInstallmentMinor` (`scheduledTotalMinor - paidAmountMinor`); supports partial payments (`0 < amountMinor <= remainingOnInstallmentMinor`).
   - **Principal Portion Preview / Input:** Defaults deterministically (interest first up to remaining scheduled interest, remainder to principal, clamped to `outstandingPrincipalMinor`).
   - **Account Selector (`AccountPickerSheet`):** Required (`accountId`), shows live balance + **soft overdraft warning** (`warningBg`) if `direction === 'borrowed'` and `amountMinor > account.balanceMinor`.
   - **Payment Date Quick-Chips (`minHeight: 44px`):** `Today` | `Due Date` | `Pick Date` + Notes.
   - **Overpayment Guard Feedback (`expense` Inline Error):**
     - If `amountMinor > remainingOnInstallmentMinor` OR `principalPortionMinor > loan.outstandingPrincipalMinor`:
       Render `2px expense` input border + inline error `"Amount exceeds remaining installment balance (${formatMinorAmount(remainingOnInstallmentMinor)})."` and disable `Confirm` CTA.
   - **Sticky Footer:** `Cancel` (`SecondaryButton`) + `Confirm Payment` (`PrimaryButton`, `48px`, `loading` spinner during atomic transaction).

---

### 12.3 Multi-Currency Display & Settings Prep (`MB-032` — `app/settings/index.tsx`)

1. **Currency Selector Sheet (`Currency & Multi-Currency`):**
   - Lists `LKR` (Primary), `AUD`, `USD` at the top, followed by `EUR`, `GBP`, `JPY` from `CURRENCY_CONFIGS`.
   - Each row (`minHeight: 68px`, `44px+` tappable):
     - Title: `"${cfg.code} — ${cfg.name} (${cfg.symbol})"`
     - Metadata caption: `"Precision: ${cfg.minorUnitDigits === 0 ? '0 decimals (whole units)' : `${cfg.minorUnitDigits} decimals`} • Preview: ${formatMinorAmount(125050, { currencyCode: cfg.code, showDecimals })}"`
     - Status badge: `"Active"` (`brandPrimarySoft`) vs `"Supported Display"` (`bgSurfaceMuted`).
   - **Offline Multi-Currency Disclaimer (`warningBg` / `infoBg` Banner at top of sheet):**
     - `"Offline FX Notice: MyBudget does not fetch live exchange rates. Switching display currency formats numbers in the selected currency, and accounts in different currencies are NEVER silently summed without explicit conversion."`
   - **Settings Row Update (`app/settings/index.tsx`):**
     - Shows active `primaryCurrency` + live sample formatted amount + subtitle `"LKR primary • AUD/USD multi-currency ready (no auto-FX)"`.
   - **`QA-G4-01` Note:** Ensure `AddAdjustmentSheet` (and all numeric prefill helpers) use `minorToEditableString(amountMinor, currencyCode)` instead of `/ 100` so 0-decimal currencies (`JPY`) never divide by 100.

---

### 12.4 Firebase Sync Readiness & Optional AI Adapter Settings UI (`MB-032` — `app/settings/index.tsx`)

1. **Data & Sync Readiness Card (Replaces `"Cloud Sync: Coming in Phase 5"` placeholder):**
   - **Storage Mode Header:** `Storage: Offline-First Active (SQLite v${appliedMigrationVersion})` with `income` status badge (`"On Device"`).
   - **Sync Prep Telemetry Grid (`bgSurfaceMuted`, `radius.md`, `padding: 12px`):**
     - `Pending Dirty Records`: integer count of rows with `sync_status = 'dirty'` (`tabular-nums`).
     - `Last Prep Snapshot`: timestamp of last local integrity audit / export prep (`"Never"` or formatted local date/time).
   - **Conflict Policy Summary (`caption`, `textSecondary`):**
     - `"Conflict Rule: Last-Write-Wins (UTC updated_at) + Soft-Delete Tombstones (deleted_at) • UUID v4 keys active."`
   - **Cloud Sync Switch (Prep Mode — Disabled):**
     - Row: `"Cloud Sync (Firebase)"` + `"Prep Mode"` pill (`bgSurfaceMuted` / `textSecondary`) + `Switch` with `disabled={true}` (`value={false}`, `opacity: 0.55`).
     - Helper caption: `"Local sync metadata is active and ready. Live Firebase upload unlocks once cloud credentials are configured in Phase 06+."`
   - Keep `"Run Ledger Integrity Audit"` (`SecondaryButton`) directly below inside this card.
2. **AI & Forecasting Settings Card:**
   - **Active Engine Row:**
     - Title: `"Financial Forecasting Engine"`
     - Subtitle: `"Deterministic Rule-Based Engine (Active Offline)"`
     - Badge: `"Active • 100% On-Device"` (`incomeBg` / `income`).
   - **Optional AI Insights Adapter Toggle (`settings.aiInsightsOptIn`):**
     - Row: `"AI Commentary Adapter (Opt-In)"` + `Switch` bound to `updateAppSettings({ aiInsightsOptIn })`.
     - Helper caption (`caption`, `textSecondary`):
       `"When enabled and a cloud provider is configured, only anonymized category summaries are shared—never raw merchant names or account IDs. All financial math stays 100% deterministic offline."`
     - Status sub-badge when `aiInsightsOptIn === true`: `"Local Insight Provider Active (No External Key Configured)"` (`infoBg` / `info`).

---

### 12.5 Gate G4 Polish Reconciliation (`QA-G4-02` & `QA-G4-03`)

To resolve `QA-G4-02` cleanly in `MB-032` without confusion between Dashboard `"Est. Remaining"` (`projected_remaining_minor` = next-month net) and Forecast cumulative balance (`projectedEndingBalanceMinor`):
1. **`app/forecast/index.tsx` KPI Card 3 Contract (Standardized):**
   - **KPI Card 3 Title:** `"Projected Net Cashflow"` -> displays `activeForecast.projectedNetMinor` (`signMode: 'arithmetic'`, colored `income` if `>= 0` else `expense`).
   - **KPI Card 4 Title:** `"Expected Savings"` -> displays `activeForecast.projectedSavingsMinor` (`brandPrimary`).
2. **Ending Balance & Confidence Strip (`app/forecast/index.tsx` directly below the `2 × 2` KPI grid):**
   - **Strip Label:** `"Projected Ending Balance (${forecastHorizon}M)"`
   - **Strip Primary Value:** `activeForecast.projectedEndingBalanceMinor` (`monoAmountLg`, `tabular-nums`, colored `textPrimary` if `>= 0` else `expense`)
   - **Strip Subline:** `"From Starting Total ${formatMinorAmount(activeForecast.startingTotalBalanceMinor)} • Net ${formatMinorAmount(activeForecast.projectedNetMinor, { signMode: 'arithmetic' })}"`.
3. **`QA-G4-03` Race Guard Note:** `refreshForecasts` in `src/store/useAppStore.ts` should track a monotonic request ID so rapid `1M -> 6M -> 12M` horizon taps never overwrite the latest selection with an earlier stale result.

---

### 12.6 Phase 05 WCAG 2.1 AA & `360px–430px` Verification Matrix

| UI Element / State | Light Mode Contrast | Dark Mode Contrast | `360px–430px` & Token Rule |
| :--- | :--- | :--- | :--- |
| Net Debt Hero & Borrowed/Lent Splits | `17.85:1` / `6.47:1` / `6.45:1` | `16.96:1` / `6.41:1` / `10.18:1` | `flexWrap: 'wrap'`, `adjustsFontSizeToFit` (`0.8`) |
| Loan Direction Badges (`Borrowed` / `Lent`) | `4.51:1` (`warning`) / `5.17:1` (`info`) | `8.97:1` (`warning`) / `6.48:1` (`info`) | Paired with `arrow-down-circle` / `arrow-up-circle` icons |
| Installment Status Pills (`Pending/Partial/Paid/Overdue`) | `7.58:1` / `5.17:1` / `5.87:1` / `5.30:1` | `11.95:1` / `6.48:1` / `8.55:1` / `5.84:1` | Distinct icon + label per status (`>= 44px` action CTA) |
| Overpayment Guard Inline Error (`expense`) | `6.47:1` on `#FFFFFF` | `6.41:1` on `#111827` | `2px` `expense` border + message below input |
| Offline FX & Sync Conflict Panels | `15.56:1` (`textPrimary` on `infoBg`) | `13.26:1` (`textPrimary` on `infoBg`) | Multi-line wrap; Cloud Sync toggle disabled at `0.55` |
| Direction Segmented Track & Status Chips | `4.86:1` (`brandPrimary` on `brandPrimarySoft`) | `9.06:1` (`textPrimary` on `brandPrimarySoft`) | `minHeight: 44px` (`hitSlop={4}`) on all chips |

### 12.7 Phase 05 MobileDev Handoff Checklist (`MB-031`, `MB-032`)
1. **`MB-031` (`Loans & Debts`):**
   - Implement `app/loans/index.tsx`, `app/loans/[id].tsx`, `LoanFormSheet`, and `LoanRepaymentSheet` wired to `ILoanRepository` (`createLoanWithSchedule`, `recordInstallmentPayment`, `listInstallments`) and `LOAN_REMINDERS_CHANNEL_ID`.
   - Enforce Net Debt Position card (`balancesMasked` aware), `All | Borrowed | Lent` + `Active | Settled` filters (`>= 44×44px`), colorblind-safe status pills, overpayment guard, and `more.tsx` route unlock.
2. **`MB-032` (`Multi-Currency, Sync Prep, AI Settings & Gate G4 Polish`):**
   - Update `app/settings/index.tsx`: Currency selector sheet with offline FX disclaimer, Data & Sync Readiness panel (dirty count, conflict rule, disabled Cloud Sync prep switch), and AI Engine (`Deterministic Rule-Based (Active Offline)`) + `aiInsightsOptIn` switch.
   - Reconcile `app/forecast/index.tsx` KPI Card 3 (`Projected Net Cashflow`) & Ending Balance strip (`QA-G4-02`), fix `AddAdjustmentSheet` `minorToEditableString` (`QA-G4-01`), and add `refreshForecasts` stale-request guard (`QA-G4-03`).

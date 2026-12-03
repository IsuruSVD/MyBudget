import type { Ionicons } from '@expo/vector-icons';
import type { AccountType } from '@/types';

export interface AccountTypeMeta {
  type: AccountType;
  label: string;
  sectionTitle: string;
  shortLabel: string;
  icon: keyof typeof Ionicons.glyphMap;
}

export const ACCOUNT_TYPE_META: Record<AccountType, AccountTypeMeta> = {
  bank: {
    type: 'bank',
    label: 'Bank Account',
    sectionTitle: 'Bank Accounts',
    shortLabel: 'Bank',
    icon: 'business-outline',
  },
  cash: {
    type: 'cash',
    label: 'Cash Wallet',
    sectionTitle: 'Cash Wallets',
    shortLabel: 'Cash',
    icon: 'cash-outline',
  },
  savings: {
    type: 'savings',
    label: 'Savings Account',
    sectionTitle: 'Savings Accounts',
    shortLabel: 'Savings',
    icon: 'shield-checkmark-outline',
  },
  digital_wallet: {
    type: 'digital_wallet',
    label: 'Digital Wallet',
    sectionTitle: 'Digital Wallets',
    shortLabel: 'Wallet',
    icon: 'phone-portrait-outline',
  },
};

export const ACCOUNT_TYPE_ORDER: readonly AccountType[] = [
  'bank',
  'cash',
  'savings',
  'digital_wallet',
];
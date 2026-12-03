import type { Ionicons } from '@expo/vector-icons';

export interface CuratedCategoryIcon {
  name: keyof typeof Ionicons.glyphMap;
  label: string;
}

export const CURATED_CATEGORY_ICONS: readonly CuratedCategoryIcon[] = [
  { name: 'cart-outline', label: 'Groceries' },
  { name: 'restaurant-outline', label: 'Dining' },
  { name: 'car-outline', label: 'Transport' },
  { name: 'flash-outline', label: 'Utilities' },
  { name: 'home-outline', label: 'Housing' },
  { name: 'medkit-outline', label: 'Health' },
  { name: 'school-outline', label: 'Education' },
  { name: 'bag-handle-outline', label: 'Shopping' },
  { name: 'film-outline', label: 'Entertainment' },
  { name: 'people-outline', label: 'Family' },
  { name: 'card-outline', label: 'Loan / Card' },
  { name: 'ellipsis-horizontal-circle-outline', label: 'Other' },
  { name: 'cash-outline', label: 'Salary' },
  { name: 'laptop-outline', label: 'Freelance' },
  { name: 'briefcase-outline', label: 'Business' },
  { name: 'trending-up-outline', label: 'Invest' },
  { name: 'gift-outline', label: 'Gifts' },
  { name: 'add-circle-outline', label: 'Extra' },
  { name: 'wallet-outline', label: 'Wallet' },
  { name: 'bus-outline', label: 'Transit' },
  { name: 'airplane-outline', label: 'Travel' },
  { name: 'fitness-outline', label: 'Fitness' },
  { name: 'cafe-outline', label: 'Coffee' },
  { name: 'phone-portrait-outline', label: 'Mobile' },
  { name: 'wifi-outline', label: 'Internet' },
  { name: 'receipt-outline', label: 'Bills' },
  { name: 'shirt-outline', label: 'Apparel' },
  { name: 'build-outline', label: 'Repairs' },
  { name: 'paw-outline', label: 'Pets' },
  { name: 'musical-notes-outline', label: 'Music' },
];

const VALID_IONICON_SET = new Set<string>(CURATED_CATEGORY_ICONS.map((item) => item.name));

export function resolveCategoryIconName(iconName: string | null | undefined): keyof typeof Ionicons.glyphMap {
  if (iconName && VALID_IONICON_SET.has(iconName)) {
    return iconName as keyof typeof Ionicons.glyphMap;
  }
  return 'pricetag-outline';
}
import React, { useMemo, useState } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  CATEGORY_PALETTE,
  getCategoryDisplayColor,
  getSelectedChipTextColor,
  getSwatchCheckColor,
  useTheme,
} from '@/theme';
import type { Category, CategoryKind, UUID } from '@/types';
import { BottomSheetModal } from './BottomSheetModal';
import { PrimaryButton, SecondaryButton } from './Buttons';
import { CURATED_CATEGORY_ICONS, resolveCategoryIconName } from './categoryIcons';

export interface CategoryPickerSheetProps {
  visible: boolean;
  title?: string;
  kind: CategoryKind;
  categories: readonly Category[];
  selectedCategoryId: UUID | null;
  onSelect: (category: Category) => void;
  onCreateCategory?: (input: {
    name: string;
    kind: CategoryKind;
    iconName: string;
    colorToken: string;
  }) => Promise<Category>;
  onClose: () => void;
}

export function CategoryPickerSheet({
  visible,
  title,
  kind,
  categories,
  selectedCategoryId,
  onSelect,
  onCreateCategory,
  onClose,
}: CategoryPickerSheetProps) {
  const { tokens } = useTheme();
  const { width } = useWindowDimensions();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const [searchQuery, setSearchQuery] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newIcon, setNewIcon] = useState<string>(
    kind === 'income' ? 'cash-outline' : 'cart-outline',
  );
  const [newColor, setNewColor] = useState<string>(CATEGORY_PALETTE[0] ?? '#0F766E');
  const [createError, setCreateError] = useState<string | null>(null);
  const [isSavingNew, setIsSavingNew] = useState(false);

  const activeKindCategories = useMemo(
    () =>
      categories.filter(
        (cat) => cat.kind === kind && !cat.isArchived && cat.deletedAt === null,
      ),
    [categories, kind],
  );

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return activeKindCategories;
    return activeKindCategories.filter((cat) => cat.name.toLowerCase().includes(q));
  }, [activeKindCategories, searchQuery]);

  const showSearch = activeKindCategories.length > 10;
  const isSearching = searchQuery.trim().length > 0;
  const iconCols = width >= 390 ? 5 : 4;

  const resetCreateForm = () => {
    setIsCreating(false);
    setNewName('');
    setNewIcon(kind === 'income' ? 'cash-outline' : 'cart-outline');
    setNewColor(CATEGORY_PALETTE[0] ?? '#0F766E');
    setCreateError(null);
  };

  const handleClose = () => {
    if (isSavingNew) return;
    setSearchQuery('');
    resetCreateForm();
    onClose();
  };

  const handleCreateSubmit = async () => {
    if (!onCreateCategory) return;
    const trimmed = newName.trim();
    if (!trimmed) {
      setCreateError('Category name is required.');
      return;
    }
    if (trimmed.length > 28) {
      setCreateError('Category name must be 28 characters or fewer.');
      return;
    }

    setIsSavingNew(true);
    setCreateError(null);
    try {
      const created = await onCreateCategory({
        name: trimmed,
        kind,
        iconName: newIcon,
        colorToken: newColor,
      });
      resetCreateForm();
      setSearchQuery('');
      onSelect(created);
      onClose();
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : 'Failed to create category.');
    } finally {
      setIsSavingNew(false);
    }
  };

  const sheetTitle = isCreating
    ? `New ${kind === 'income' ? 'Income' : 'Expense'} Category`
    : title ?? `Select ${kind === 'income' ? 'Income' : 'Expense'} Category`;

  return (
    <BottomSheetModal
      visible={visible}
      title={sheetTitle}
      onClose={handleClose}
      isSubmitting={isSavingNew}
      footer={
        isCreating ? (
          <View style={styles.footerRow}>
            <SecondaryButton
              label="Back"
              disabled={isSavingNew}
              onPress={resetCreateForm}
              style={{ flex: 1 }}
            />
            <PrimaryButton
              label="Save Category"
              loading={isSavingNew}
              onPress={handleCreateSubmit}
              style={{ flex: 2 }}
            />
          </View>
        ) : onCreateCategory ? (
          <SecondaryButton
            label="+ Create New Category"
            onPress={() => {
              setNewIcon(kind === 'income' ? 'cash-outline' : 'cart-outline');
              setCreateError(null);
              setIsCreating(true);
            }}
          />
        ) : undefined
      }
    >
      {isCreating ? (
        <View style={{ gap: tokens.spacing.md }}>
          <View style={{ gap: tokens.spacing.xs }}>
            <View style={styles.labelRow}>
              <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                Category Name *
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
                {newName.length}/28
              </Text>
            </View>
            <TextInput
              value={newName}
              onChangeText={(text) => {
                setNewName(text);
                if (createError) setCreateError(null);
              }}
              maxLength={28}
              placeholder={kind === 'income' ? 'e.g. Consulting' : 'e.g. Subscriptions'}
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
                tokens.typography.body,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.sm,
                  borderColor: createError ? tokens.colors.expense : tokens.colors.borderSubtle,
                  borderWidth: createError ? 2 : 1,
                },
              ]}
            />
            {createError ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
                {createError}
              </Text>
            ) : null}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Color Swatch
            </Text>
            <View style={styles.swatchGrid}>
              {CATEGORY_PALETTE.map((hex) => {
                const isSelected = newColor.toUpperCase() === hex.toUpperCase();
                return (
                  <Pressable
                    key={hex}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isSelected }}
                    onPress={() => setNewColor(hex)}
                    hitSlop={4}
                    style={[
                      styles.swatchHit,
                      {
                        borderColor: isSelected ? tokens.colors.textPrimary : 'transparent',
                        borderRadius: tokens.radius.full,
                      },
                    ]}
                  >
                    <View style={[styles.swatchCircle, { backgroundColor: hex }]}>
                      {isSelected ? (
                        <Ionicons name="checkmark" size={18} color={getSwatchCheckColor(hex)} />
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Icon
            </Text>
            <View style={styles.iconGrid}>
              {CURATED_CATEGORY_ICONS.slice(0, 20).map((item) => {
                const isSelected = newIcon === item.name;
                return (
                  <Pressable
                    key={item.name}
                    onPress={() => setNewIcon(item.name)}
                    style={[
                      styles.iconCell,
                      {
                        width: `${Math.floor(100 / iconCols) - 2}%`,
                        backgroundColor: isSelected
                          ? tokens.colors.brandPrimarySoft
                          : tokens.colors.bgSurfaceMuted,
                        borderColor: isSelected ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                        borderWidth: isSelected ? 2 : 1,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <Ionicons
                      name={item.name}
                      size={22}
                      color={isSelected ? selectedTextColor : tokens.colors.textPrimary}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      ) : (
        <View style={{ gap: tokens.spacing.md }}>
          {showSearch ? (
            <View
              style={[
                styles.searchWrap,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.md,
                  borderColor: tokens.colors.borderSubtle,
                },
              ]}
            >
              <Ionicons name="search" size={18} color={tokens.colors.textMuted} />
              <TextInput
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search categories..."
                placeholderTextColor={tokens.colors.textMuted}
                style={[styles.searchInput, tokens.typography.body, { color: tokens.colors.textPrimary }]}
              />
              {searchQuery.length > 0 ? (
                <Pressable
                  accessibilityLabel="Clear category search"
                  onPress={() => setSearchQuery('')}
                  hitSlop={10}
                >
                  <Ionicons name="close-circle" size={18} color={tokens.colors.textMuted} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {filteredCategories.length === 0 ? (
            <Text
              style={[
                tokens.typography.body,
                { color: tokens.colors.textSecondary, textAlign: 'center', paddingVertical: 20 },
              ]}
            >
              No matching categories found.
            </Text>
          ) : isSearching ? (
            <View style={{ gap: tokens.spacing.xs }}>
              {filteredCategories.map((cat) => {
                const isSelected = cat.id === selectedCategoryId;
                const displayColor = getCategoryDisplayColor(cat.colorToken, tokens.mode);
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => {
                      onSelect(cat);
                      handleClose();
                    }}
                    style={[
                      styles.searchRow,
                      {
                        backgroundColor: isSelected
                          ? tokens.colors.brandPrimarySoft
                          : tokens.colors.bgSurfaceMuted,
                        borderColor: isSelected ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.rowIconCircle,
                        {
                          backgroundColor: `${cat.colorToken}26`,
                          borderColor: `${cat.colorToken}55`,
                        },
                      ]}
                    >
                      <Ionicons
                        name={resolveCategoryIconName(cat.iconName)}
                        size={20}
                        color={displayColor}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      style={[
                        tokens.typography.bodyMedium,
                        {
                          flex: 1,
                          color: isSelected ? selectedTextColor : tokens.colors.textPrimary,
                        },
                      ]}
                    >
                      {cat.name}
                    </Text>
                    {isSelected ? (
                      <Ionicons name="checkmark-circle" size={18} color={selectedTextColor} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : (
            <View style={styles.tileGrid}>
              {filteredCategories.map((cat) => {
                const isSelected = cat.id === selectedCategoryId;
                const displayColor = getCategoryDisplayColor(cat.colorToken, tokens.mode);
                return (
                  <Pressable
                    key={cat.id}
                    onPress={() => {
                      onSelect(cat);
                      handleClose();
                    }}
                    style={({ pressed }) => [
                      styles.tile,
                      {
                        backgroundColor: isSelected
                          ? tokens.colors.brandPrimarySoft
                          : pressed
                            ? tokens.colors.bgSurfaceMuted
                            : tokens.colors.bgSurfaceMuted,
                        borderColor: isSelected ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                        borderWidth: isSelected ? 2 : 1,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.tileIconCircle,
                        {
                          backgroundColor: `${cat.colorToken}26`,
                          borderColor: `${cat.colorToken}55`,
                        },
                      ]}
                    >
                      <Ionicons
                        name={resolveCategoryIconName(cat.iconName)}
                        size={20}
                        color={displayColor}
                      />
                    </View>
                    <Text
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={[
                        tokens.typography.caption,
                        {
                          color: isSelected ? selectedTextColor : tokens.colors.textPrimary,
                          fontWeight: isSelected ? '600' : '500',
                          textAlign: 'center',
                        },
                      ]}
                    >
                      {cat.name}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}
        </View>
      )}
    </BottomSheetModal>
  );
}

const styles = StyleSheet.create({
  footerRow: {
    flexDirection: 'row',
    gap: 12,
  },
  labelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
  },
  swatchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  swatchHit: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
  },
  swatchCircle: {
    width: 36,
    height: 36,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  iconCell: {
    minHeight: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchWrap: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    gap: 8,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
  },
  searchRow: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    gap: 12,
  },
  rowIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tile: {
    width: '31.5%',
    minHeight: 84,
    padding: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  tileIconCircle: {
    width: 38,
    height: 38,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
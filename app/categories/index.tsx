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
  BottomSheetModal,
  CURATED_CATEGORY_ICONS,
  DestructiveButton,
  PrimaryButton,
  ScreenShell,
  SecondaryButton,
  resolveCategoryIconName,
} from '@/components';
import { transactionRepository } from '@/db';
import { useAppStore } from '@/store';
import {
  CATEGORY_PALETTE,
  getCategoryDisplayColor,
  getSelectedChipTextColor,
  getSwatchCheckColor,
  useTheme,
} from '@/theme';
import { AppDatabaseError, type Category, type CategoryKind } from '@/types';

export default function CategoriesScreen() {
  const { tokens } = useTheme();
  const { width } = useWindowDimensions();
  const selectedTextColor = getSelectedChipTextColor(tokens);

  const categories = useAppStore((s) => s.categories);
  const createCategory = useAppStore((s) => s.createCategory);
  const updateCategory = useAppStore((s) => s.updateCategory);
  const archiveCategory = useAppStore((s) => s.archiveCategory);
  const deleteCategory = useAppStore((s) => s.deleteCategory);

  const [activeKind, setActiveKind] = useState<CategoryKind>('expense');
  const [showArchived, setShowArchived] = useState(false);

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [linkedTxCount, setLinkedTxCount] = useState<number>(0);

  const [draftName, setDraftName] = useState('');
  const [draftIcon, setDraftIcon] = useState<string>('cart-outline');
  const [draftColor, setDraftColor] = useState<string>(CATEGORY_PALETTE[0] ?? '#0F766E');
  const [formError, setFormError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);

  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const activeList = useMemo(
    () =>
      categories.filter(
        (c) => c.kind === activeKind && !c.isArchived && c.deletedAt === null,
      ),
    [categories, activeKind],
  );

  const archivedList = useMemo(
    () =>
      categories.filter(
        (c) => c.kind === activeKind && c.isArchived && c.deletedAt === null,
      ),
    [categories, activeKind],
  );

  const iconCols = width >= 390 ? 5 : 4;

  const openCreateSheet = () => {
    setEditingCategory(null);
    setLinkedTxCount(0);
    setDraftName('');
    setDraftIcon(activeKind === 'income' ? 'cash-outline' : 'cart-outline');
    setDraftColor(CATEGORY_PALETTE[0] ?? '#0F766E');
    setFormError(null);
    setSheetOpen(true);
  };

  const openEditSheet = async (cat: Category) => {
    setEditingCategory(cat);
    setDraftName(cat.name);
    setDraftIcon(cat.iconName);
    setDraftColor(cat.colorToken);
    setFormError(null);
    setLinkedTxCount(0);
    setSheetOpen(true);

    try {
      const linked = await transactionRepository.list({ categoryId: cat.id, limit: 1 });
      setLinkedTxCount(linked.length);
    } catch {
      setLinkedTxCount(0);
    }
  };

  const handleSave = async () => {
    const trimmed = draftName.trim();
    if (!trimmed) {
      setFormError('Category name is required.');
      return;
    }
    if (trimmed.length > 28) {
      setFormError('Category name must be 28 characters or fewer.');
      return;
    }

    const duplicate = categories.some(
      (c) =>
        c.kind === (editingCategory ? editingCategory.kind : activeKind) &&
        c.deletedAt === null &&
        c.id !== editingCategory?.id &&
        c.name.trim().toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      setFormError(`"${trimmed}" already exists under ${activeKind} categories.`);
      return;
    }

    setIsBusy(true);
    setFormError(null);
    try {
      if (editingCategory) {
        await updateCategory(editingCategory.id, {
          name: trimmed,
          iconName: draftIcon,
          colorToken: draftColor,
        });
      } else {
        await createCategory({
          name: trimmed,
          kind: activeKind,
          iconName: draftIcon,
          colorToken: draftColor,
        });
      }
      setSheetOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to save category.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleArchiveFromSheet = async () => {
    if (!editingCategory) return;
    setIsBusy(true);
    setFormError(null);
    try {
      await archiveCategory(editingCategory.id, true);
      setSheetOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not archive category.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteConfirmed = async () => {
    if (!editingCategory) return;
    setIsBusy(true);
    setFormError(null);
    try {
      await deleteCategory(editingCategory.id);
      setConfirmDeleteOpen(false);
      setSheetOpen(false);
    } catch (err) {
      setConfirmDeleteOpen(false);
      if (err instanceof AppDatabaseError && err.code === 'DB_CONSTRAINT_VIOLATION') {
        setLinkedTxCount(1);
        setFormError('Linked records exist. Archive this category instead to preserve reports.');
      } else {
        setFormError(err instanceof Error ? err.message : 'Could not delete category.');
      }
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <ScreenShell
      title="Categories"
      subtitle="Organize Income & Expense Categories"
      rightSlot={
        <Pressable
          accessibilityLabel="Add category"
          onPress={openCreateSheet}
          style={[
            styles.addIconBtn,
            { backgroundColor: tokens.colors.brandPrimarySoft, borderRadius: tokens.radius.full },
          ]}
        >
          <Ionicons name="add" size={22} color={selectedTextColor} />
        </Pressable>
      }
    >
      <View
        style={[
          styles.segmentedTrack,
          {
            backgroundColor: tokens.colors.bgSurfaceMuted,
            borderRadius: tokens.radius.md,
            borderColor: tokens.colors.borderSubtle,
          },
        ]}
      >
        {(
          [
            { key: 'expense', label: 'Expenses' },
            { key: 'income', label: 'Income' },
          ] as const
        ).map((tab) => {
          const active = activeKind === tab.key;
          return (
            <Pressable
              key={tab.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setActiveKind(tab.key)}
              style={[
                styles.segmentedTab,
                active ? tokens.elevation.sm : undefined,
                {
                  backgroundColor: active ? tokens.colors.bgSurface : 'transparent',
                  borderRadius: tokens.radius.sm,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.8}
                maxFontSizeMultiplier={1.35}
                style={[
                  tokens.typography.buttonLabel,
                  {
                    color: active ? tokens.colors.textPrimary : tokens.colors.textSecondary,
                    flexShrink: 1,
                    textAlign: 'center',
                  },
                ]}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {activeList.length === 0 ? (
        <View
          style={[
            tokens.elevation.sm,
            styles.emptyCard,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderRadius: tokens.radius.lg,
              padding: tokens.spacing.xxl,
            },
          ]}
        >
          <Text style={[tokens.typography.heading3, { color: tokens.colors.textPrimary }]}>
            No active {activeKind} categories
          </Text>
          <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary, textAlign: 'center' }]}>
            Create custom categories tailored to your daily tracking.
          </Text>
          <PrimaryButton label="+ New Category" onPress={openCreateSheet} style={{ width: '100%' }} />
        </View>
      ) : (
        <View
          style={[
            tokens.elevation.sm,
            {
              backgroundColor: tokens.colors.bgSurface,
              borderRadius: tokens.radius.lg,
              overflow: 'hidden',
            },
          ]}
        >
          {activeList.map((cat, idx) => {
            const displayColor = getCategoryDisplayColor(cat.colorToken, tokens.mode);
            const tintBg = `${cat.colorToken}${tokens.mode === 'dark' ? '33' : '24'}`;

            return (
              <Pressable
                key={cat.id}
                onPress={() => openEditSheet(cat)}
                style={({ pressed }) => [
                  styles.catRow,
                  {
                    backgroundColor: pressed ? tokens.colors.bgSurfaceMuted : tokens.colors.bgSurface,
                    borderBottomWidth: idx < activeList.length - 1 ? 1 : 0,
                    borderBottomColor: tokens.colors.borderSubtle,
                    paddingHorizontal: tokens.spacing.lg,
                  },
                ]}
              >
                <View
                  style={[
                    styles.catIconCircle,
                    {
                      backgroundColor: tintBg,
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

                <View style={{ flex: 1, flexShrink: 1, gap: 2 }}>
                  <Text
                    numberOfLines={1}
                    ellipsizeMode="tail"
                    style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}
                  >
                    {cat.name}
                  </Text>
                  <View style={styles.badgeLine}>
                    <View
                      style={[
                        styles.typeBadge,
                        {
                          backgroundColor: tokens.colors.bgSurfaceMuted,
                          borderRadius: tokens.radius.xs,
                        },
                      ]}
                    >
                      {cat.isSystem ? (
                        <Ionicons name="lock-closed-outline" size={11} color={tokens.colors.textSecondary} />
                      ) : null}
                      <Text style={[tokens.typography.caption, { fontSize: 11, color: tokens.colors.textSecondary }]}>
                        {cat.isSystem ? 'System' : 'Custom'}
                      </Text>
                    </View>
                  </View>
                </View>

                <Ionicons name="chevron-forward" size={18} color={tokens.colors.textMuted} />
              </Pressable>
            );
          })}
        </View>
      )}

      <PrimaryButton label="+ Add Category" onPress={openCreateSheet} />

      {archivedList.length > 0 ? (
        <View style={{ gap: tokens.spacing.sm }}>
          <Pressable
            onPress={() => setShowArchived((p) => !p)}
            style={[
              styles.archiveHeader,
              {
                backgroundColor: tokens.colors.bgSurfaceMuted,
                borderRadius: tokens.radius.md,
                paddingHorizontal: tokens.spacing.md,
              },
            ]}
          >
            <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textSecondary }]}>
              Archived Categories ({archivedList.length})
            </Text>
            <Ionicons
              name={showArchived ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={tokens.colors.textSecondary}
            />
          </Pressable>

          {showArchived
            ? archivedList.map((cat) => (
                <View
                  key={cat.id}
                  style={[
                    tokens.elevation.none,
                    styles.archivedRow,
                    {
                      backgroundColor: tokens.colors.bgSurface,
                      borderRadius: tokens.radius.md,
                      padding: tokens.spacing.md,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.catIconCircle,
                      {
                        backgroundColor: `${cat.colorToken}24`,
                        borderColor: `${cat.colorToken}55`,
                      },
                    ]}
                  >
                    <Ionicons
                      name={resolveCategoryIconName(cat.iconName)}
                      size={18}
                      color={getCategoryDisplayColor(cat.colorToken, tokens.mode)}
                    />
                  </View>
                  <Text
                    numberOfLines={1}
                    style={[tokens.typography.bodyMedium, { flex: 1, color: tokens.colors.textPrimary }]}
                  >
                    {cat.name}
                  </Text>
                  <SecondaryButton
                    label="Restore"
                    onPress={() => archiveCategory(cat.id, false)}
                    style={{ minHeight: 44, paddingHorizontal: 14 }}
                  />
                </View>
              ))
            : null}
        </View>
      ) : null}

      <BottomSheetModal
        visible={sheetOpen}
        title={
          editingCategory
            ? `Edit ${editingCategory.name}`
            : `New ${activeKind === 'income' ? 'Income' : 'Expense'} Category`
        }
        onClose={() => setSheetOpen(false)}
        isSubmitting={isBusy}
        footer={
          <View style={{ gap: tokens.spacing.sm }}>
            <PrimaryButton
              label={editingCategory ? 'Save Changes' : 'Create Category'}
              loading={isBusy}
              onPress={handleSave}
            />
            {editingCategory ? (
              editingCategory.isSystem ? null : linkedTxCount > 0 ? (
                <SecondaryButton
                  label="Archive Category"
                  disabled={isBusy}
                  onPress={handleArchiveFromSheet}
                />
              ) : (
                <DestructiveButton
                  label="Delete Category"
                  disabled={isBusy}
                  onPress={() => setConfirmDeleteOpen(true)}
                />
              )
            ) : null}
          </View>
        }
      >
        <View style={{ gap: tokens.spacing.md }}>
          {editingCategory?.isSystem ? (
            <View
              style={[
                styles.noticeBanner,
                {
                  backgroundColor: tokens.colors.infoBg,
                  borderColor: tokens.colors.borderSubtle,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.md,
                },
              ]}
            >
              <Ionicons name="lock-closed-outline" size={18} color={tokens.colors.info} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                Default categories cannot be deleted so reports stay consistent. You can customize its icon or color.
              </Text>
            </View>
          ) : null}

          {editingCategory && !editingCategory.isSystem && linkedTxCount > 0 ? (
            <View
              style={[
                styles.noticeBanner,
                {
                  backgroundColor: tokens.colors.warningBg,
                  borderColor: tokens.colors.warning,
                  borderRadius: tokens.radius.md,
                  padding: tokens.spacing.md,
                },
              ]}
            >
              <Ionicons name="archive-outline" size={18} color={tokens.colors.warning} />
              <Text style={[tokens.typography.caption, { color: tokens.colors.textPrimary, flex: 1 }]}>
                Used by existing transactions. Archiving hides it from new entries while preserving historical reports.
              </Text>
            </View>
          ) : null}

          <View style={{ gap: tokens.spacing.xs }}>
            <View style={styles.labelRow}>
              <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
                Category Name *
              </Text>
              <Text style={[tokens.typography.caption, { color: tokens.colors.textMuted }]}>
                {draftName.length}/28
              </Text>
            </View>
            <TextInput
              value={draftName}
              onChangeText={(text) => {
                setDraftName(text);
                if (formError) setFormError(null);
              }}
              maxLength={28}
              placeholder="Enter category name"
              placeholderTextColor={tokens.colors.textMuted}
              style={[
                styles.input,
                tokens.typography.body,
                {
                  color: tokens.colors.textPrimary,
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.sm,
                  borderColor: formError ? tokens.colors.expense : tokens.colors.borderSubtle,
                  borderWidth: formError ? 2 : 1,
                },
              ]}
            />
            {formError ? (
              <Text style={[tokens.typography.caption, { color: tokens.colors.expense }]}>
                {formError}
              </Text>
            ) : null}
          </View>

          <View style={{ gap: tokens.spacing.xs }}>
            <Text style={[tokens.typography.overline, { color: tokens.colors.textSecondary }]}>
              Color Swatch (12 Accessible Colors)
            </Text>
            <View style={styles.swatchGrid}>
              {CATEGORY_PALETTE.map((hex) => {
                const selected = draftColor.toUpperCase() === hex.toUpperCase();
                return (
                  <Pressable
                    key={hex}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    onPress={() => setDraftColor(hex)}
                    hitSlop={4}
                    style={[
                      styles.swatchHit,
                      {
                        borderColor: selected ? tokens.colors.textPrimary : 'transparent',
                        borderRadius: tokens.radius.full,
                      },
                    ]}
                  >
                    <View style={[styles.swatchCircle, { backgroundColor: hex }]}>
                      {selected ? (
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
              {CURATED_CATEGORY_ICONS.map((item) => {
                const selected = draftIcon === item.name;
                return (
                  <Pressable
                    key={item.name}
                    onPress={() => setDraftIcon(item.name)}
                    style={[
                      styles.iconCell,
                      {
                        width: `${Math.floor(100 / iconCols) - 2}%`,
                        backgroundColor: selected
                          ? tokens.colors.brandPrimarySoft
                          : tokens.colors.bgSurfaceMuted,
                        borderColor: selected ? tokens.colors.brandPrimary : tokens.colors.borderSubtle,
                        borderWidth: selected ? 2 : 1,
                        borderRadius: tokens.radius.md,
                      },
                    ]}
                  >
                    <Ionicons
                      name={item.name}
                      size={22}
                      color={selected ? selectedTextColor : tokens.colors.textPrimary}
                    />
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={confirmDeleteOpen}
        title="Delete Category?"
        onClose={() => setConfirmDeleteOpen(false)}
        isSubmitting={isBusy}
        maxHeight="50%"
        scrollable={false}
        footer={
          <View style={styles.rowGap12}>
            <SecondaryButton
              label="Cancel"
              disabled={isBusy}
              onPress={() => setConfirmDeleteOpen(false)}
              style={{ flex: 1 }}
            />
            <DestructiveButton
              label="Delete"
              loading={isBusy}
              onPress={handleDeleteConfirmed}
              style={{ flex: 1 }}
            />
          </View>
        }
      >
        <Text style={[tokens.typography.body, { color: tokens.colors.textSecondary }]}>
          Delete custom category &ldquo;{editingCategory?.name}&rdquo; permanently? This category has 0 linked transactions.
        </Text>
      </BottomSheetModal>
    </ScreenShell>
  );
}

const styles = StyleSheet.create({
  addIconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  segmentedTrack: { minHeight: 48, flexDirection: 'row', padding: 4, borderWidth: 1, gap: 4 },
  segmentedTab: { flex: 1, minHeight: 40, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  emptyCard: { alignItems: 'center', gap: 10 },
  catRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  catIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 9999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeLine: { flexDirection: 'row', alignItems: 'center' },
  typeBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 2 },
  archiveHeader: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  archivedRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  noticeBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, borderWidth: 1 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  input: { minHeight: 48, paddingHorizontal: 14 },
  swatchGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' },
  swatchHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 2 },
  swatchCircle: { width: 38, height: 38, borderRadius: 9999, alignItems: 'center', justifyContent: 'center' },
  iconGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  iconCell: { minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  rowGap12: { flexDirection: 'row', gap: 12 },
});
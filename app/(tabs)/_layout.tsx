import React, { useState } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';

export default function TabLayout() {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [quickAddOpen, setQuickAddOpen] = useState(false);

  const openQuickAction = (route: '/transaction/new' | '/accounts/transfer', type?: string) => {
    setQuickAddOpen(false);
    if (route === '/transaction/new') {
      router.push({ pathname: '/transaction/new', params: { type: type ?? 'expense' } });
    } else {
      router.push('/accounts/transfer');
    }
  };

  return (
    <>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: tokens.colors.brandPrimary,
          tabBarInactiveTintColor: tokens.colors.textMuted,
          tabBarLabel: ({ color, children }) => (
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.85}
              maxFontSizeMultiplier={1.2}
              style={{
                fontSize: 11,
                fontWeight: '600',
                color: typeof color === 'string' ? color : tokens.colors.textMuted,
              }}
            >
              {children}
            </Text>
          ),
          tabBarStyle: {
            minHeight: 64 + insets.bottom,
            paddingBottom: Math.max(insets.bottom, 8),
            paddingTop: 6,
            backgroundColor: tokens.colors.bgSurface,
            borderTopColor: tokens.colors.borderSubtle,
            borderTopWidth: 1,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Home',
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? 'home' : 'home-outline'} size={22} color={typeof color === 'string' ? color : tokens.colors.textMuted} />
            ),
          }}
        />
        <Tabs.Screen
          name="transactions"
          options={{
            title: 'Activity',
            tabBarIcon: ({ color, focused }) => (
              <Ionicons
                name={focused ? 'swap-vertical' : 'swap-vertical-outline'}
                size={22}
                color={typeof color === 'string' ? color : tokens.colors.textMuted}
              />
            ),
          }}
        />
        <Tabs.Screen
          name="add-placeholder"
          options={{
            title: '',
            tabBarButton: () => (
              <View style={styles.fabSlot}>
                <Pressable
                  accessibilityLabel="Quick add transaction or transfer"
                  accessibilityRole="button"
                  onPress={() => setQuickAddOpen(true)}
                  style={({ pressed }) => [
                    styles.fabButton,
                    tokens.elevation.floating,
                    {
                      backgroundColor: pressed
                        ? tokens.colors.brandPrimaryPressed
                        : tokens.colors.brandPrimary,
                      borderRadius: tokens.radius.full,
                    },
                  ]}
                >
                  <Ionicons name="add" size={28} color={tokens.colors.textOnBrand} />
                </Pressable>
              </View>
            ),
          }}
          listeners={{
            tabPress: (e) => {
              e.preventDefault();
              setQuickAddOpen(true);
            },
          }}
        />
        <Tabs.Screen
          name="accounts"
          options={{
            title: 'Accounts',
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? 'wallet' : 'wallet-outline'} size={22} color={typeof color === 'string' ? color : tokens.colors.textMuted} />
            ),
          }}
        />
        <Tabs.Screen
          name="more"
          options={{
            title: 'More',
            tabBarIcon: ({ color, focused }) => (
              <Ionicons name={focused ? 'grid' : 'grid-outline'} size={22} color={typeof color === 'string' ? color : tokens.colors.textMuted} />
            ),
          }}
        />
      </Tabs>

      <Modal
        animationType="slide"
        transparent
        visible={quickAddOpen}
        onRequestClose={() => setQuickAddOpen(false)}
      >
        <Pressable
          style={[styles.scrim, { backgroundColor: tokens.colors.overlayScrim }]}
          onPress={() => setQuickAddOpen(false)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.sheet,
              {
                backgroundColor: tokens.colors.bgSurfaceElevated,
                borderTopLeftRadius: tokens.radius.xl,
                borderTopRightRadius: tokens.radius.xl,
                paddingBottom: Math.max(insets.bottom, tokens.spacing.xl),
                borderColor: tokens.colors.borderStrong,
              },
            ]}
          >
            <View style={[styles.handle, { backgroundColor: tokens.colors.borderStrong }]} />
            <Text
              style={[
                tokens.typography.heading2,
                { color: tokens.colors.textPrimary, marginBottom: tokens.spacing.md },
              ]}
            >
              Quick Add
            </Text>

            <Pressable
              onPress={() => openQuickAction('/transaction/new', 'expense')}
              style={[
                styles.sheetRow,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Ionicons name="arrow-down-circle-outline" size={22} color={tokens.colors.expense} />
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                Add Expense
              </Text>
            </Pressable>

            <Pressable
              onPress={() => openQuickAction('/transaction/new', 'income')}
              style={[
                styles.sheetRow,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Ionicons name="arrow-up-circle-outline" size={22} color={tokens.colors.income} />
              <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                Add Income
              </Text>
            </Pressable>

            <Pressable
              onPress={() => openQuickAction('/accounts/transfer')}
              style={[
                styles.sheetRow,
                {
                  backgroundColor: tokens.colors.bgSurfaceMuted,
                  borderRadius: tokens.radius.md,
                },
              ]}
            >
              <Ionicons name="swap-horizontal-outline" size={22} color={tokens.colors.transfer} />
              <View style={{ flex: 1 }}>
                <Text style={[tokens.typography.bodyMedium, { color: tokens.colors.textPrimary }]}>
                  Internal Transfer
                </Text>
                <Text style={[tokens.typography.caption, { color: tokens.colors.textSecondary }]}>
                  Excluded from income & expense totals
                </Text>
              </View>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  fabSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabButton: {
    width: 52,
    height: 52,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -10,
  },
  scrim: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    gap: 10,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 9999,
    alignSelf: 'center',
    marginBottom: 8,
  },
  sheetRow: {
    minHeight: 56,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});
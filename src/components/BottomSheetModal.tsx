import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  type DimensionValue,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/theme';

export interface BottomSheetModalProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  isSubmitting?: boolean;
  maxHeight?: DimensionValue;
  headerRight?: React.ReactNode;
  footer?: React.ReactNode;
  scrollable?: boolean;
  children: React.ReactNode;
}

export function BottomSheetModal({
  visible,
  title,
  onClose,
  isSubmitting = false,
  maxHeight = '85%',
  headerRight,
  footer,
  scrollable = true,
  children,
}: BottomSheetModalProps) {
  const { tokens } = useTheme();
  const insets = useSafeAreaInsets();

  const handleBackdropPress = () => {
    if (!isSubmitting) {
      onClose();
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={handleBackdropPress}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.flex}
      >
        <Pressable
          onPress={handleBackdropPress}
          style={[styles.scrim, { backgroundColor: tokens.colors.overlayScrim }]}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            style={[
              styles.container,
              tokens.elevation.floating,
              {
                maxHeight,
                backgroundColor: tokens.colors.bgSurface,
                borderTopLeftRadius: tokens.radius.xl,
                borderTopRightRadius: tokens.radius.xl,
                borderTopWidth: 1,
                borderColor: tokens.mode === 'dark' ? tokens.colors.borderStrong : tokens.colors.borderSubtle,
                paddingBottom: Math.max(insets.bottom, tokens.spacing.lg),
              },
            ]}
          >
            <View
              style={[
                styles.dragHandle,
                {
                  backgroundColor: tokens.colors.borderStrong,
                  borderRadius: tokens.radius.full,
                },
              ]}
            />

            <View
              style={[
                styles.header,
                {
                  paddingHorizontal: tokens.spacing.lg,
                  borderBottomColor: tokens.colors.borderSubtle,
                },
              ]}
            >
              <Text
                numberOfLines={1}
                style={[
                  tokens.typography.heading2,
                  { color: tokens.colors.textPrimary, flex: 1, flexShrink: 1 },
                ]}
              >
                {title}
              </Text>
              <View style={styles.headerActions}>
                {headerRight}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close sheet"
                  disabled={isSubmitting}
                  onPress={handleBackdropPress}
                  style={({ pressed }) => [
                    styles.closeBtn,
                    {
                      borderRadius: tokens.radius.full,
                      backgroundColor: pressed ? tokens.colors.bgSurfaceMuted : 'transparent',
                      opacity: isSubmitting ? 0.45 : 1,
                    },
                  ]}
                >
                  <Ionicons name="close" size={22} color={tokens.colors.textSecondary} />
                </Pressable>
              </View>
            </View>

            {scrollable ? (
              <ScrollView
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{
                  paddingHorizontal: tokens.spacing.lg,
                  paddingTop: tokens.spacing.md,
                  paddingBottom: tokens.spacing.md,
                  gap: tokens.spacing.md,
                }}
              >
                {children}
              </ScrollView>
            ) : (
              <View
                style={{
                  paddingHorizontal: tokens.spacing.lg,
                  paddingTop: tokens.spacing.md,
                  paddingBottom: tokens.spacing.md,
                  gap: tokens.spacing.md,
                }}
              >
                {children}
              </View>
            )}

            {footer ? (
              <View
                style={{
                  paddingHorizontal: tokens.spacing.lg,
                  paddingTop: tokens.spacing.md,
                  borderTopWidth: 1,
                  borderTopColor: tokens.colors.borderSubtle,
                }}
              >
                {footer}
              </View>
            ) : null}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrim: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  container: {
    width: '100%',
    overflow: 'hidden',
  },
  dragHandle: {
    width: 36,
    height: 4,
    alignSelf: 'center',
    marginTop: 8,
    marginBottom: 12,
  },
  header: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    paddingBottom: 8,
    gap: 8,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  closeBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
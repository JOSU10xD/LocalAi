import React, { useCallback, useEffect, useRef, type ReactNode } from 'react';
import {
  AccessibilityInfo, Animated, findNodeHandle, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fontMono, radius, typeScale, useThemedStyles, type Palette } from '../theme';
import { FolioIcon } from './FolioIcon';
import { FolioSurface } from './FolioSurface';
import { useFolioSettle, useTactile } from './motion';
import { useReduceMotion } from './useReduceMotion';

interface Props {
  open: boolean;
  title: string;
  description?: string;
  avoidKeyboard?: boolean;
  closeLabel?: string;
  onClose: () => void;
  children: ReactNode;
}

export function ModelSheet({ open, title, description, avoidKeyboard = false, closeLabel = 'Done', onClose, children }: Props) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const reduceMotion = useReduceMotion();
  const heading = useRef<Text>(null);
  const ios = Platform.OS === 'ios';
  const { opacity, translateY } = useFolioSettle(reduceMotion, palette.paper + palette.pine + palette.moss, open);

  const focusHeading = useCallback(() => {
    if (!ios) return;
    const tag = findNodeHandle(heading.current);
    if (tag != null) AccessibilityInfo.setAccessibilityFocus(tag);
  }, [ios]);

  const previousTitle = useRef(title);
  useEffect(() => {
    const changed = title !== previousTitle.current;
    previousTitle.current = title;
    if (!open || !changed || !ios) return;
    const frame = requestAnimationFrame(focusHeading);
    return () => cancelAnimationFrame(frame);
  }, [focusHeading, ios, open, title]);

  return (
    <Modal
      visible={open}
      transparent={!ios}
      presentationStyle={ios ? 'pageSheet' : undefined}
      allowSwipeDismissal={ios}
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={onClose}
      onShow={focusHeading}>
      <KeyboardAvoidingView style={ios ? styles.nativeSheet : styles.scrim} enabled={avoidKeyboard} behavior={ios ? 'padding' : undefined}>
        {!ios && <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />}
        <Animated.View
          accessibilityViewIsModal
          onAccessibilityEscape={onClose}
          style={[styles.sheet, ios && styles.iosSheet, { opacity, transform: [{ translateY }] }]}>
          <FolioSurface borderRadius={ios ? 0 : radius.sheet} tone="paper" style={styles.sheetSurface}>
            {!ios && <View style={styles.grabber} accessible={false} />}
            <View style={[styles.heading, ios && {
              marginLeft: Math.max(22, insets.left),
              marginRight: Math.max(22, insets.right),
            }]}>
              <Text ref={heading} accessibilityRole="header" style={styles.title}>{title}</Text>
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [styles.done, pressed && styles.pressed]}
                onPress={onClose}>
                <Text style={styles.doneText}>{closeLabel}</Text>
              </Pressable>
            </View>
            <ScrollView
              bounces={false}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              style={styles.scroll}
              contentContainerStyle={[
                styles.content,
                ios && {
                  paddingBottom: Math.max(24, insets.bottom + 14),
                  paddingLeft: Math.max(22, insets.left),
                  paddingRight: Math.max(22, insets.right),
                },
              ]}>
              {!!description && <Text style={styles.description}>{description}</Text>}
              {children}
            </ScrollView>
          </FolioSurface>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function ModelRow({ name, meta, active, onPress }: {
  name: string;
  meta: string;
  active: boolean;
  onPress: () => void;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const tactile = useTactile();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: active }}
      accessibilityLabel={`${name}. ${meta}`}
      onPress={() => {
        if (!active) tactile('selection');
        onPress();
      }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <View style={styles.rowText}>
        <Text style={[styles.rowName, active && styles.rowNameActive]}>{name}</Text>
        <Text style={styles.rowMeta}>{meta}</Text>
      </View>
      {active && <FolioIcon name="check" size={17} color={palette.pine} weight="semibold" />}
    </Pressable>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  scrim: { flex: 1, backgroundColor: palette.scrim, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '90%',
    borderTopLeftRadius: radius.sheet,
    borderTopRightRadius: radius.sheet,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
    overflow: 'hidden',
  },
  sheetSurface: {
    flexShrink: 1,
    maxHeight: '100%',
  },
  grabber: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.line,
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 2,
  },
  nativeSheet: { flex: 1, backgroundColor: palette.paper },
  iosSheet: { flex: 1, maxHeight: '100%', width: '100%', maxWidth: 650, alignSelf: 'center', borderRadius: 0 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 22, paddingTop: 16, paddingBottom: 32 },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginHorizontal: 22,
    minHeight: 62,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colorLine(palette),
  },
  title: { flexShrink: 1, ...typeScale.sheetTitle, color: palette.ink },
  done: { minWidth: 48, minHeight: 44, justifyContent: 'center', alignItems: 'flex-end', paddingHorizontal: 4, borderRadius: radius.xs },
  doneText: { color: palette.pine, fontSize: 16, fontWeight: '600' },
  description: { fontSize: 14.5, lineHeight: 21, color: palette.muted, marginBottom: 14 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
    paddingVertical: 14,
    minHeight: 56,
  },
  rowText: { flex: 1 },
  rowName: { fontSize: 16, fontWeight: '600', color: palette.ink },
  rowNameActive: { color: palette.pine },
  rowMeta: { marginTop: 3, fontFamily: fontMono, fontSize: 12.5, color: palette.muted, fontVariant: ['tabular-nums'] },
  check: { color: palette.pine, fontSize: 18, fontWeight: '700', minWidth: 28, textAlign: 'right' },
  pressed: { backgroundColor: palette.cardTint },
});

function colorLine(palette: Palette) {
  return palette.line;
}

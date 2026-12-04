import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Animated, BackHandler, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View, type GestureResponderEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { SessionAccess } from '../services/storage';
import { fontDisplay, fontMono, radius, typeScale, useAppearance, useThemedStyles, type Palette, type WaveOrigin } from '../theme';
import type { DaybookSection } from './Daybook';
import { FolioIcon, type FolioIconName } from './FolioIcon';
import { FolioSurface } from './FolioSurface';
import { folioEase, MOTION_TIMING, useEffectiveMotion, useTactile } from './motion';
import { useReduceMotion } from './useReduceMotion';
import { VerdantMark } from './VerdantMark';

type SessionItem = ReturnType<SessionAccess['page']>['items'][number];

interface Props {
  open: boolean;
  section: DaybookSection;
  agendaCount: number;
  modelLabel: string;
  sessions: SessionAccess;
  activeSession?: string;
  temporary: boolean;
  workspace: string | null;
  busy: boolean;
  onClose: () => void;
  onSelectSection: (section: DaybookSection) => void;
  onNewChat: () => void;
  onTemporary: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onSelectWorkspace: (id: string | null) => void;
  onCreateWorkspace: (title: string) => void;
  onOpenTools: () => void;
  onOpenModels: () => void;
  onOpenSettings: () => void;
  onSetAppearanceMode: (mode: 'dark' | 'light', origin?: WaveOrigin) => void;
}

function eventOrigin(event: GestureResponderEvent): WaveOrigin | undefined {
  const ne = event.nativeEvent as { pageX?: number; pageY?: number };
  return typeof ne.pageX === 'number' && typeof ne.pageY === 'number' ? { x: ne.pageX, y: ne.pageY } : undefined;
}

export function SidebarDrawer({
  open, section, agendaCount, modelLabel, sessions, activeSession, temporary, workspace, busy,
  onClose, onSelectSection, onNewChat, onTemporary, onSelectSession, onDeleteSession,
  onSelectWorkspace, onCreateWorkspace, onOpenTools, onOpenModels, onOpenSettings, onSetAppearanceMode,
}: Props) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const { dark } = useAppearance();
  const reduceMotion = useReduceMotion();
  const effectiveMotion = useEffectiveMotion(reduceMotion);
  const tactile = useTactile();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const drawerWidth = Math.min(316, Math.round(width * 0.84));

  const [mounted, setMounted] = useState(open);
  const [search, setSearch] = useState('');
  const [showWorkspaces, setShowWorkspaces] = useState(false);
  const [newWorkspaceName, setNewWorkspaceName] = useState<string>();
  const [workspaceError, setWorkspaceError] = useState('');
  const [items, setItems] = useState<SessionItem[]>([]);
  const [workspaces, setWorkspaces] = useState(() => sessions.workspaces());

  const translateX = useRef(new Animated.Value(open ? 0 : -drawerWidth)).current;
  const drawerAnim = useRef<Animated.CompositeAnimation | null>(null);

  useEffect(() => {
    if (!open || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [onClose, open]);

  useEffect(() => {
    drawerAnim.current?.stop();
    if (open) {
      setMounted(true);
      try {
        setItems(sessions.page(null, workspace).items);
        setWorkspaces(sessions.workspaces());
      } catch {
        setItems([]);
      }
      if (effectiveMotion === 'off') {
        translateX.setValue(0);
        return;
      }
      const anim = Animated.spring(translateX, {
        toValue: 0,
        tension: effectiveMotion === 'full' ? 76 : 96,
        friction: 13,
        useNativeDriver: true,
      });
      drawerAnim.current = anim;
      anim.start();
      return () => anim.stop();
    } else if (mounted) {
      if (effectiveMotion === 'off') {
        translateX.setValue(-drawerWidth);
        setMounted(false);
        return;
      }
      const anim = Animated.timing(translateX, {
        toValue: -drawerWidth,
        duration: MOTION_TIMING.navMs - 40,
        easing: folioEase,
        useNativeDriver: true,
      });
      drawerAnim.current = anim;
      anim.start(({ finished }) => {
        if (finished) setMounted(false);
      });
      return () => anim.stop();
    }
  }, [drawerWidth, effectiveMotion, mounted, open, sessions, translateX, workspace]);

  const panResponder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_evt, gesture) =>
      open && Math.abs(gesture.dx) > 10 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.4 && gesture.dx < 0,
    onPanResponderMove: (_evt, gesture) => {
      const next = Math.max(-drawerWidth, Math.min(0, gesture.dx));
      translateX.setValue(next);
    },
    onPanResponderRelease: (_evt, gesture) => {
      if (gesture.dx < -drawerWidth * 0.28 || gesture.vx < -0.5) {
        tactile('light');
        onClose();
      } else {
        Animated.spring(translateX, {
          toValue: 0,
          tension: 90,
          friction: 12,
          useNativeDriver: true,
        }).start();
      }
    },
  }), [drawerWidth, onClose, open, tactile, translateX]);

  const backdropOpacity = translateX.interpolate({
    inputRange: [-drawerWidth, 0],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  const filteredItems = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    return q ? items.filter(item => item.title.toLocaleLowerCase().includes(q)) : items;
  }, [items, search]);

  const activeWorkspaceTitle = workspaces.find(w => w.id === workspace)?.title ?? 'Personal';

  if (!mounted) return null;

  const navRow = (
    label: string,
    sub: string,
    icon: FolioIconName,
    active: boolean,
    onPress: () => void,
    badge?: string,
  ) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={() => {
        tactile('selection');
        onPress();
      }}
      style={({ pressed }) => [styles.navRow, active && styles.navRowActive, pressed && styles.pressed]}>
      <FolioIcon name={icon} size={18} color={active ? palette.pine : palette.muted} weight={active ? 'semibold' : 'regular'} />
      <View style={styles.navCopy}>
        <Text style={[styles.navLabel, active && styles.navLabelActive]}>{label}</Text>
        <Text style={styles.navSub} numberOfLines={1}>{sub}</Text>
      </View>
      {!!badge && (
        <View style={styles.badgePill}>
          <Text style={styles.badgeText}>{badge}</Text>
        </View>
      )}
    </Pressable>
  );

  return (
    <View style={[StyleSheet.absoluteFill, styles.portal]} pointerEvents={open ? 'auto' : 'none'}>
      <Animated.View style={[styles.backdrop, { opacity: backdropOpacity }]}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={onClose} />
      </Animated.View>

      <Animated.View
        {...panResponder.panHandlers}
        accessibilityViewIsModal
        style={[
          styles.drawerWrap,
          { width: drawerWidth, transform: [{ translateX }] },
        ]}>
        <FolioSurface
          borderRadius={0}
          tone="paper"
          intensity="overlay"
          style={[
            styles.drawerSurface,
            {
              paddingTop: Math.max(14, insets.top + 8),
              paddingBottom: Math.max(12, insets.bottom + 8),
            },
          ]}>
          {/* Top Brand + Nocturne Studio + Workspace */}
          <View style={styles.brandRow}>
            <View style={styles.brandLeft}>
              <VerdantMark size={26} />
              <View>
                <Text style={styles.wordmark}>Verdant</Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: showWorkspaces }}
                  onPress={() => setShowWorkspaces(v => !v)}
                  style={styles.workspaceBtn}>
                  <Text style={styles.workspaceText}>{activeWorkspaceTitle}</Text>
                  <FolioIcon name="chevron-down" size={12} color={palette.muted} />
                </Pressable>
              </View>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close sidebar"
              onPress={onClose}
              style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}>
              <FolioIcon name="close" size={17} color={palette.muted} />
            </Pressable>
          </View>

          {showWorkspaces && (
            <View style={styles.workspaceDrawer}>
              {workspaces.map(entry => {
                const selected = entry.id === workspace;
                return (
                  <Pressable
                    key={entry.id ?? 'personal'}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    disabled={busy}
                    onPress={() => {
                      tactile('selection');
                      setShowWorkspaces(false);
                      onSelectWorkspace(entry.id);
                    }}
                    style={({ pressed }) => [styles.wsItem, selected && styles.wsItemActive, pressed && styles.pressed]}>
                    <Text style={[styles.wsLabel, selected && styles.navLabelActive]}>{entry.title}</Text>
                    {selected && <FolioIcon name="check" size={14} color={palette.pine} weight="semibold" />}
                  </Pressable>
                );
              })}
              {newWorkspaceName !== undefined && (
                <TextInput
                  value={newWorkspaceName}
                  onChangeText={setNewWorkspaceName}
                  maxLength={80}
                  accessibilityLabel="Workspace name"
                  placeholder="Workspace name"
                  placeholderTextColor={palette.faint}
                  style={styles.wsInput}
                />
              )}
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={() => {
                  if (newWorkspaceName === undefined) {
                    setNewWorkspaceName('');
                    setWorkspaceError('');
                  } else {
                    try {
                      onCreateWorkspace(newWorkspaceName);
                      setNewWorkspaceName(undefined);
                      setShowWorkspaces(false);
                    } catch (err) {
                      setWorkspaceError(err instanceof Error ? err.message : 'Could not create workspace.');
                    }
                  }
                }}
                style={styles.wsAction}>
                <FolioIcon name="plus" size={14} color={palette.pine} weight="medium" />
                <Text style={styles.wsActionText}>
                  {newWorkspaceName === undefined ? 'New workspace' : 'Create workspace'}
                </Text>
              </Pressable>
              {!!workspaceError && <Text style={styles.errorText}>{workspaceError}</Text>}
            </View>
          )}

          {/* Primary Conversation Actions */}
          <View style={styles.ctaRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New conversation"
              disabled={busy}
              onPress={() => { tactile('light'); onNewChat(); }}
              style={({ pressed }) => [styles.newChatBtn, busy && styles.disabled, pressed && styles.ctaPressed]}>
              <FolioIcon name="compose" size={16} color={palette.onAccent} weight="medium" />
              <Text style={styles.newChatText}>New chat</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Temporary chat"
              disabled={busy}
              onPress={() => { tactile('selection'); onTemporary(); }}
              style={({ pressed }) => [styles.tempBtn, temporary && styles.tempBtnActive, busy && styles.disabled, pressed && styles.pressed]}>
              <FolioIcon name="eye-slash" size={16} color={temporary ? palette.pine : palette.muted} />
            </Pressable>
          </View>

          <ScrollView style={styles.scroll} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            {/* Core Destinations matching Nocturne Studio */}
            <View style={styles.navGroup}>
              {navRow('Today', 'Your day, plans & reminders', 'today', section === 'Today', () => onSelectSection('Today'), agendaCount > 0 ? String(agendaCount) : undefined)}
              {navRow('Library', 'Documents, materials & memory', 'library', section === 'Library', () => onSelectSection('Library'))}
              {navRow('Chat', 'Sourced offline assistant', 'chat', section === 'Chat', () => onSelectSection('Chat'))}
              {navRow('Models', `${modelLabel} · Local GGUF`, 'models', false, onOpenModels)}
              {navRow('Tools', 'Calculator, checklists & reminders', 'tools', false, onOpenTools)}
              {navRow('Settings', 'Appearance, materials & motion', 'settings', false, onOpenSettings)}
            </View>

            {/* Searchable Recent Conversations */}
            <View style={styles.recentSection}>
              <Text style={styles.eyebrow}>Recent Conversations</Text>
              <View style={styles.searchWrap}>
                <FolioIcon name="search" size={14} color={palette.faint} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search chats…"
                  placeholderTextColor={palette.faint}
                  accessibilityLabel="Search conversations"
                  style={styles.searchInput}
                />
                {!!search && (
                  <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setSearch('')}>
                    <FolioIcon name="close" size={13} color={palette.muted} />
                  </Pressable>
                )}
              </View>

              {!filteredItems.length ? (
                <Text style={styles.emptyRecent}>
                  {items.length ? 'No matching chats' : 'Conversations you save appear here.'}
                </Text>
              ) : (
                filteredItems.slice(0, 12).map(item => {
                  const isActive = !temporary && item.id === activeSession && section === 'Chat';
                  return (
                    <View key={item.id} style={[styles.recentRow, isActive && styles.recentRowActive]}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ selected: isActive }}
                        disabled={busy && item.id !== activeSession}
                        onPress={() => { tactile('selection'); onSelectSession(item.id); }}
                        style={styles.recentBtn}>
                        <Text style={[styles.recentTitle, isActive && styles.navLabelActive]} numberOfLines={1}>
                          {item.title}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Delete ${item.title}`}
                        onPress={() => {
                          Alert.alert('Delete chat?', item.title, [
                            { text: 'Keep', style: 'cancel' },
                            {
                              text: 'Delete', style: 'destructive', onPress: () => {
                                onDeleteSession(item.id);
                                try { setItems(sessions.page(null, workspace).items); } catch { /* noop */ }
                              },
                            },
                          ]);
                        }}
                        style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}>
                        <FolioIcon name="trash" size={13.5} color={palette.muted} />
                      </Pressable>
                    </View>
                  );
                })
              )}
            </View>
          </ScrollView>

          {/* Nocturne Studio Dark | Light Segmented Footer */}
          <View style={styles.footer}>
            <View style={styles.modeSwitch}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Switch to Dark mode"
                accessibilityState={{ selected: dark }}
                onPress={e => { tactile('light'); onSetAppearanceMode('dark', eventOrigin(e)); }}
                style={[styles.modePill, dark && styles.modePillActive]}>
                <FolioIcon name="moon" size={14} color={dark ? palette.onAccent : palette.muted} />
                <Text style={[styles.modeText, dark && styles.modeTextActive]}>Dark</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Switch to Light mode"
                accessibilityState={{ selected: !dark }}
                onPress={e => { tactile('light'); onSetAppearanceMode('light', eventOrigin(e)); }}
                style={[styles.modePill, !dark && styles.modePillActive]}>
                <FolioIcon name="sun" size={14} color={!dark ? palette.onAccent : palette.muted} />
                <Text style={[styles.modeText, !dark && styles.modeTextActive]}>Light</Text>
              </Pressable>
            </View>
          </View>
        </FolioSurface>
      </Animated.View>
    </View>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  portal: { zIndex: 40 },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: palette.scrim,
  },
  drawerWrap: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    ...Platform.select({
      ios: { shadowColor: palette.shadow, shadowOffset: { width: 6, height: 0 }, shadowOpacity: 1, shadowRadius: 24 },
      web: { boxShadow: `8px 0 32px ${palette.shadow}` } as object,
      default: { elevation: 12 },
    }),
  },
  drawerSurface: {
    flex: 1,
    borderRightWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  brandLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  wordmark: {
    fontFamily: fontDisplay,
    fontSize: 21,
    lineHeight: 24,
    letterSpacing: -0.35,
    color: palette.ink,
  },
  workspaceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 1,
  },
  workspaceText: {
    fontSize: 12,
    color: palette.muted,
    fontWeight: '500',
  },
  iconBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workspaceDrawer: {
    marginHorizontal: 14,
    marginBottom: 10,
    padding: 8,
    borderRadius: radius.md,
    backgroundColor: palette.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  wsItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 38,
    paddingHorizontal: 10,
    borderRadius: radius.xs,
  },
  wsItemActive: { backgroundColor: palette.mintSoft },
  wsLabel: { color: palette.ink, fontSize: 14, fontWeight: '500' },
  wsInput: {
    marginTop: 6,
    minHeight: 38,
    paddingHorizontal: 10,
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    backgroundColor: palette.paper,
    color: palette.ink,
    fontSize: 14,
  },
  wsAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 10,
    marginTop: 2,
  },
  wsActionText: { color: palette.pine, fontSize: 13.5, fontWeight: '600' },
  errorText: { color: palette.danger, fontSize: 12.5, paddingHorizontal: 10, paddingBottom: 4 },

  ctaRow: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 16,
    marginBottom: 12,
  },
  newChatBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 42,
    borderRadius: radius.pill,
    backgroundColor: palette.pine,
  },
  newChatText: { color: palette.onAccent, fontSize: 14.5, fontWeight: '700' },
  tempBtn: {
    width: 44,
    minHeight: 42,
    borderRadius: radius.pill,
    backgroundColor: palette.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tempBtnActive: { backgroundColor: palette.mintSoft, borderColor: palette.pine },
  ctaPressed: { opacity: 0.85 },
  disabled: { opacity: 0.48 },

  scroll: { flex: 1, paddingHorizontal: 12 },
  navGroup: {
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
    gap: 2,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 46,
    paddingHorizontal: 10,
    borderRadius: radius.md,
  },
  navRowActive: {
    backgroundColor: palette.mintSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  navCopy: { flex: 1 },
  navLabel: { color: palette.ink, fontSize: 14.5, fontWeight: '600' },
  navLabelActive: { color: palette.pine },
  navSub: { color: palette.muted, fontSize: 11.5, marginTop: 1 },
  badgePill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.pill,
    backgroundColor: palette.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  badgeText: { color: palette.inkSoft, fontFamily: fontMono, fontSize: 11, fontVariant: ['tabular-nums'] },

  recentSection: { paddingTop: 14, paddingBottom: 20 },
  eyebrow: { ...typeScale.eyebrow, color: palette.muted, paddingHorizontal: 8, marginBottom: 8 },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 38,
    paddingHorizontal: 10,
    marginBottom: 8,
    borderRadius: radius.md,
    backgroundColor: palette.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  searchInput: {
    flex: 1,
    color: palette.ink,
    fontSize: 14,
    paddingVertical: 6,
  },
  emptyRecent: { color: palette.muted, fontSize: 13, paddingHorizontal: 8, paddingVertical: 8 },
  recentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    borderRadius: radius.sm,
    paddingLeft: 10,
    paddingRight: 4,
  },
  recentRowActive: { backgroundColor: palette.mintSoft },
  recentBtn: { flex: 1, minHeight: 40, justifyContent: 'center' },
  recentTitle: { color: palette.inkSoft, fontSize: 14 },
  deleteBtn: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: radius.xs },

  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
  },
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: palette.card,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    padding: 3,
    gap: 4,
  },
  modePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 36,
    borderRadius: radius.pill,
  },
  modePillActive: {
    backgroundColor: palette.pine,
  },
  modeText: { color: palette.muted, fontSize: 13.5, fontWeight: '600' },
  modeTextActive: { color: palette.onAccent },
  pressed: { backgroundColor: palette.cardTint },
});

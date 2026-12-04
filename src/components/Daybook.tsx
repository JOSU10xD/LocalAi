import React, { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Animated, AppState, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { deviceZone, displayAgenda, type AgendaItem } from '../services/agenda';
import type { CommandRegistry } from '../services/commands';
import { fontDisplay, fontMono, radius, typeScale, useAppearance, useThemedStyles, type Palette } from '../theme';
import { FolioIcon, type FolioIconName } from './FolioIcon';
import { FolioSurface } from './FolioSurface';
import { useEffectiveMotion, useFolioSettle, usePressScale, useTactile } from './motion';
import { useReduceMotion } from './useReduceMotion';
import { VerdantMark } from './VerdantMark';

const sections = ['Today', 'Chat', 'Library'] as const;
export type DaybookSection = typeof sections[number];

export function useDaybookFade(reduceMotion: boolean, key: string, visible = true) {
  return useFolioSettle(reduceMotion, key, visible).opacity;
}

const DOCK_ITEMS: Array<{ key: DaybookSection | 'Tools'; label: string; icon: FolioIconName }> = [
  { key: 'Today', label: 'Today', icon: 'today' },
  { key: 'Chat', label: 'Chat', icon: 'chat' },
  { key: 'Library', label: 'Library', icon: 'library' },
  { key: 'Tools', label: 'Tools', icon: 'tools' },
];

function DockTab({ item, active, hasTravellingPill, reduceMotion, onPress }: {
  item: { key: DaybookSection | 'Tools'; label: string; icon: FolioIconName };
  active: boolean;
  hasTravellingPill: boolean;
  reduceMotion: boolean;
  onPress: () => void;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const { scale, onPressIn, onPressOut } = usePressScale(reduceMotion);
  return (
    <Animated.View style={[styles.tabWrap, { transform: [{ scale }] }]}>
      <Pressable
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onPress={onPress}
        style={({ pressed }) => [styles.tab, active && !hasTravellingPill && styles.tabActive, pressed && styles.tabPressed]}>
        <FolioIcon
          name={item.icon}
          size={17}
          color={active ? palette.pine : palette.muted}
          weight={active ? 'semibold' : 'regular'}
        />
        <Text style={[styles.tabText, active && styles.selectedText]}>{item.label}</Text>
      </Pressable>
    </Animated.View>
  );
}

/** Floating translucent 4-tab dock with travelling selection indicator. */
export function DaybookTabs({ current, onSelect, onTools }: {
  current: DaybookSection;
  onSelect: (section: DaybookSection) => void;
  onTools?: () => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const reduceMotion = useReduceMotion();
  const effectiveMotion = useEffectiveMotion(reduceMotion);
  const tactile = useTactile();
  const [rowWidth, setRowWidth] = useState(0);
  const innerWidth = Math.max(0, rowWidth - 12);
  const slotWidth = innerWidth / DOCK_ITEMS.length;
  const activeIndex = Math.max(0, DOCK_ITEMS.findIndex(item => item.key === current));
  const pillX = useRef(new Animated.Value(0)).current;
  const initialized = useRef(false);

  useEffect(() => {
    if (slotWidth <= 0) return;
    const targetX = activeIndex * slotWidth;
    if (!initialized.current || effectiveMotion === 'off') {
      initialized.current = true;
      pillX.setValue(targetX);
      return;
    }
    const anim = Animated.spring(pillX, {
      toValue: targetX,
      speed: effectiveMotion === 'full' ? 20 : 26,
      bounciness: effectiveMotion === 'full' ? 5 : 2,
      useNativeDriver: true,
    });
    anim.start();
    return () => anim.stop();
  }, [activeIndex, effectiveMotion, pillX, slotWidth]);

  return (
    <View style={styles.dockWrap} pointerEvents="box-none">
      <FolioSurface borderRadius={radius.pill} tone="card" interactive grouped style={styles.dock}>
        <View
          style={styles.dockRow}
          accessibilityRole="tablist"
          onLayout={e => setRowWidth(e.nativeEvent.layout.width)}>
          {slotWidth > 0 && (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.travellingPill,
                { width: Math.max(0, slotWidth - 2), transform: [{ translateX: pillX }] },
              ]}
            />
          )}
          {DOCK_ITEMS.map(item => (
            <DockTab
              key={item.key}
              item={item}
              active={item.key === current}
              hasTravellingPill={slotWidth > 0}
              reduceMotion={reduceMotion}
              onPress={() => {
                tactile('selection');
                if (item.key === 'Tools') onTools?.();
                else onSelect(item.key);
              }}
            />
          ))}
        </View>
      </FolioSurface>
    </View>
  );
}

export function DaybookPage({ title, subtitle, accessory, onMenu, children, wordmark = false }: {
  title: string; subtitle?: string; accessory?: ReactNode; onMenu?: () => void; children: ReactNode; wordmark?: boolean;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const reduceMotion = useReduceMotion();
  const tactile = useTactile();
  const { opacity, translateY } = useFolioSettle(reduceMotion, palette.paper + palette.pine);
  return (
    <Animated.View style={[styles.page, { opacity, transform: [{ translateY }] }]}>
      <View style={styles.pageHeader}>
        {onMenu ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open sidebar"
            onPress={() => { tactile('light'); onMenu(); }}
            style={({ pressed }) => [styles.circleBtnWrap, pressed && styles.pressedFade]}>
            <FolioSurface borderRadius={19} tone="card" style={styles.circleBtn}>
              <FolioIcon name="sidebar" size={18} color={palette.ink} />
            </FolioSurface>
          </Pressable>
        ) : <View style={styles.circleSpacer} />}

        <View style={styles.headerCenter}>
          {wordmark ? (
            <VerdantMark size={24} />
          ) : (
            <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
          )}
          {!!subtitle && <Text style={styles.headerMeta}>{subtitle}</Text>}
        </View>

        <View style={styles.headerRight}>{accessory}</View>
      </View>

      <ScrollView
        contentContainerStyle={styles.pageBody}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="never">
        {children}
      </ScrollView>
    </Animated.View>
  );
}

export function DaybookAction({ label, onPress, disabled = false, primary = false, accessibilityLabel }: {
  label: string; onPress: () => void; disabled?: boolean; primary?: boolean; accessibilityLabel?: string;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const reduceMotion = useReduceMotion();
  const tactile = useTactile();
  const { scale, onPressIn, onPressOut } = usePressScale(reduceMotion);
  return (
    <Animated.View style={{ transform: [{ scale }] }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? label}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
        onPress={() => { tactile('selection'); onPress(); }}
        style={({ pressed }) => [
          styles.action,
          primary && styles.primary,
          disabled && styles.disabled,
          pressed && (primary ? styles.primaryPressed : styles.pressed),
        ]}>
        <Text style={[styles.actionText, primary && styles.primaryText]}>{label}</Text>
      </Pressable>
    </Animated.View>
  );
}

function greetingForHour(hour: number) {
  if (hour < 12) return 'Good morning.';
  if (hour < 17) return 'Good afternoon.';
  return 'Good evening.';
}

export function TodayPage({ commands, documentCount = 0, memoryCount = 0, onMenu, onAgenda, onEdit, onPlan, onLibrary, onMemory }: {
  commands: CommandRegistry;
  documentCount?: number;
  memoryCount?: number;
  onMenu?: () => void;
  onAgenda: () => void;
  onEdit: (item: AgendaItem) => void;
  onPlan: (prompt: string) => void;
  onLibrary?: () => void;
  onMemory?: () => void;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const { dark } = useAppearance();
  const tactile = useTactile();
  const [now, setNow] = useState(() => new Date());
  useSyncExternalStore(commands.subscribe, commands.getVersion);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') setNow(new Date());
    });
    const midnight = new Date(now);
    midnight.setHours(24, 0, 0, 25);
    const timeout = setTimeout(() => setNow(new Date()), Math.max(25, midnight.getTime() - now.getTime()));
    return () => { clearTimeout(timeout); subscription.remove(); };
  }, [now]);

  const agenda = commands.execute({ command: 'agenda.list', range: 'today' }, { kind: 'manual' });
  const items = agenda.status === 'result' ? agenda.value : [];
  const upcoming = commands.execute({ command: 'agenda.list', range: 'upcoming' }, { kind: 'manual' });
  const reminderCount = upcoming.status === 'result'
    ? upcoming.value.filter(entry => entry.reminderAt !== undefined).length || upcoming.value.length
    : items.length;

  const dateLine = now.toLocaleDateString(undefined, { weekday: 'short', month: 'long', day: 'numeric' }).toUpperCase();
  const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', timeZone: deviceZone() });
  const greeting = greetingForHour(now.getHours());

  const planPrompt = () => {
    const events = items.slice(0, 8).map(item => `${displayAgenda(item)} — ${item.title}`);
    onPlan(events.length ? `Help me plan my day around these events:\n${events.join('\n')}` : 'Help me plan my day.');
  };

  return (
    <DaybookPage
      title="Verdant"
      wordmark
      onMenu={onMenu}
      accessory={(
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Agenda"
          onPress={() => { tactile('selection'); onAgenda(); }}
          style={({ pressed }) => [styles.circleBtnWrap, pressed && styles.pressedFade]}>
          <FolioSurface borderRadius={19} tone="card" style={styles.circleBtn}>
            <FolioIcon name="bell" size={18} color={palette.ink} />
            {items.length > 0 && <View style={styles.bellBadge} />}
          </FolioSurface>
        </Pressable>
      )}>

      <View style={styles.heroBlock}>
        <Text accessibilityRole="header" style={styles.todayTitle}>Today</Text>
        <Text style={styles.dateEyebrow}>{dateLine}</Text>
        <Text style={styles.greeting}>{greeting}</Text>
        <Text style={styles.subline}>
          {items.length > 0 ? "Here's what's on your plate." : 'Your local schedule is open.'}
        </Text>
      </View>

      {/* Translucent Timeline Card */}
      <FolioSurface borderRadius={radius.lg} tone="card" style={styles.timelineCard}>
        {agenda.status === 'result' && items.length > 0 ? (
          <View style={styles.timelineInner}>
            <View style={styles.timelineRail} />
            {items.map((item, idx) => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityLabel={`Edit ${item.title}, ${displayAgenda(item)}`}
                onPress={() => { tactile('selection'); onEdit(item); }}
                style={({ pressed }) => [
                  styles.eventRow,
                  idx === items.length - 1 && styles.eventRowLast,
                  pressed && styles.pressedRow,
                ]}>
                <View style={[styles.dot, idx === 0 && styles.dotActive]} />
                <Text style={styles.time}>{item.instant === undefined ? 'All day' : time.format(item.instant)}</Text>
                <Text style={styles.eventTitle} numberOfLines={2}>{item.title}</Text>
                <FolioIcon name="chevron-right" size={14} color={palette.muted} />
              </Pressable>
            ))}
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => { tactile('selection'); onAgenda(); }}
            style={({ pressed }) => [styles.emptyTimeline, pressed && styles.pressedRow]}>
            <Text style={styles.emptyTitle}>{agenda.status === 'result' ? 'Nothing scheduled' : 'Agenda unavailable'}</Text>
            <Text style={styles.detail}>Tap to add an event or reminder locally.</Text>
          </Pressable>
        )}
      </FolioSurface>

      {/* 3-Column Summary Tiles */}
      <View style={styles.tileRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${documentCount} Documents`}
          onPress={() => { tactile('selection'); onLibrary?.(); }}
          style={({ pressed }) => [styles.tileBtn, pressed && styles.pressedFade]}>
          <FolioSurface borderRadius={radius.md} tone="card" style={styles.tileSurface}>
            <FolioIcon name="doc" size={17} color={palette.inkSoft} />
            <Text style={styles.tileNumber}>{documentCount}</Text>
            <Text style={styles.tileLabel}>Documents</Text>
          </FolioSurface>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Memory"
          onPress={() => { tactile('selection'); (onMemory ?? onLibrary)?.(); }}
          style={({ pressed }) => [styles.tileBtn, pressed && styles.pressedFade]}>
          <FolioSurface borderRadius={radius.md} tone="card" style={styles.tileSurface}>
            <FolioIcon name="layers" size={17} color={palette.inkSoft} />
            <Text style={styles.tileNumber}>{memoryCount > 0 ? memoryCount : 'Memory'}</Text>
            <Text style={styles.tileLabel}>{memoryCount > 0 ? 'Memory' : 'Saved locally'}</Text>
          </FolioSurface>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${reminderCount} Reminders`}
          onPress={() => { tactile('selection'); onAgenda(); }}
          style={({ pressed }) => [styles.tileBtn, pressed && styles.pressedFade]}>
          <FolioSurface borderRadius={radius.md} tone="card" style={styles.tileSurface}>
            <FolioIcon name="bell" size={17} color={palette.inkSoft} />
            <Text style={styles.tileNumber}>{reminderCount}</Text>
            <Text style={styles.tileLabel}>Reminders</Text>
          </FolioSurface>
        </Pressable>
      </View>

      {/* Plan with Verdant Pill Bar */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Plan with Verdant"
        onPress={() => { tactile('light'); planPrompt(); }}
        style={({ pressed }) => [styles.planWrap, pressed && styles.pressedFade]}>
        <FolioSurface borderRadius={radius.pill} tone="card" style={[styles.planPill, dark && styles.planPillDark]}>
          <View style={styles.planLeft}>
            <VerdantMark size={18} />
            <Text style={styles.planLabel}>Plan with Verdant</Text>
          </View>
          <View style={styles.planCircle}>
            <FolioIcon name="arrow-right" size={15} color={palette.onAccent} weight="semibold" />
          </View>
        </FolioSurface>
      </Pressable>
    </DaybookPage>
  );
}

const makeStyles = (color: Palette) => StyleSheet.create({
  dockWrap: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 10,
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  dock: {
    width: '100%',
    maxWidth: 348,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    ...Platform.select({
      ios: { shadowColor: color.shadow, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 1, shadowRadius: 18 },
      web: { boxShadow: `0 6px 22px ${color.shadow}` } as object,
      default: { elevation: 5 },
    }),
  },
  dockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 5,
    gap: 2,
  },
  travellingPill: {
    position: 'absolute',
    left: 6,
    top: 5,
    bottom: 5,
    borderRadius: radius.pill,
    backgroundColor: color.mintSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  tabWrap: { flex: 1 },
  tab: {
    width: '100%',
    minHeight: 46,
    borderRadius: radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    paddingVertical: 4,
  },
  tabActive: {
    backgroundColor: color.mintSoft,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  tabPressed: { opacity: 0.72 },
  tabText: { color: color.muted, fontSize: 11, fontWeight: '600', textAlign: 'center', letterSpacing: 0.2 },
  selectedText: { color: color.pine, fontWeight: '700' },

  page: { flex: 1 },
  pageHeader: {
    paddingHorizontal: 18,
    minHeight: 54,
    paddingTop: 8,
    paddingBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  circleBtnWrap: { borderRadius: 19 },
  circleBtn: {
    width: 38,
    height: 38,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleSpacer: { width: 38, height: 38 },
  bellBadge: {
    position: 'absolute',
    top: 8,
    right: 9,
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: color.pine,
  },
  headerCenter: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  headerRight: { minWidth: 38, alignItems: 'flex-end' },
  sectionTitle: { ...typeScale.sheetTitle, color: color.ink },
  headerMeta: { fontFamily: fontMono, fontSize: 10, letterSpacing: 0.9, color: color.muted, marginTop: 1 },
  pageBody: { paddingHorizontal: 18, paddingTop: 10, paddingBottom: 96 },

  heroBlock: { marginBottom: 16 },
  todayTitle: { fontFamily: fontDisplay, fontSize: 38, lineHeight: 42, letterSpacing: -0.9, color: color.ink },
  dateEyebrow: { ...typeScale.eyebrow, color: color.muted, marginTop: 4, letterSpacing: 1.8 },
  greeting: { fontSize: 18, lineHeight: 24, fontWeight: '600', color: color.ink, marginTop: 14 },
  subline: { fontSize: 14.5, lineHeight: 20, color: color.muted, marginTop: 2 },

  timelineCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    marginBottom: 14,
  },
  timelineInner: {
    paddingVertical: 6,
    paddingHorizontal: 14,
  },
  timelineRail: {
    position: 'absolute',
    left: 20,
    top: 22,
    bottom: 22,
    width: 1.5,
    backgroundColor: color.line,
  },
  eventRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    minHeight: 48,
    paddingVertical: 10,
    paddingLeft: 18,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.lineSoft,
  },
  eventRowLast: { borderBottomWidth: 0 },
  dot: {
    position: 'absolute',
    left: 3,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: color.sage,
  },
  dotActive: {
    backgroundColor: color.pine,
    width: 8,
    height: 8,
    borderRadius: 4,
    left: 2.5,
  },
  time: { color: color.muted, fontFamily: fontMono, fontVariant: ['tabular-nums'], fontSize: 12, minWidth: 58 },
  eventTitle: { flex: 1, color: color.ink, fontSize: 15, lineHeight: 20, fontWeight: '500' },
  emptyTimeline: { padding: 16 },
  emptyTitle: { color: color.ink, fontSize: 15.5, fontWeight: '600' },
  detail: { color: color.muted, fontSize: 13.5, lineHeight: 19, marginTop: 3 },

  tileRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 14,
  },
  tileBtn: { flex: 1 },
  tileSurface: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    padding: 13,
    minHeight: 96,
    justifyContent: 'space-between',
  },
  tileNumber: { color: color.ink, fontSize: 19, fontWeight: '600', marginTop: 8, fontVariant: ['tabular-nums'] },
  tileLabel: { color: color.muted, fontSize: 12, marginTop: 2 },

  planWrap: { marginTop: 2 },
  planPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  planPillDark: { borderColor: color.line },
  planLeft: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  planLabel: { color: color.ink, fontSize: 15.5, fontWeight: '600' },
  planCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: color.pine,
    alignItems: 'center',
    justifyContent: 'center',
  },

  pressed: { backgroundColor: color.cardTint },
  pressedRow: { backgroundColor: color.cardTint, borderRadius: radius.sm },
  pressedFade: { opacity: 0.78 },
  action: { minHeight: 42, minWidth: 44, paddingVertical: 8, justifyContent: 'center', alignSelf: 'flex-start' },
  actionText: { color: color.pine, fontSize: 15, fontWeight: '600' },
  primary: {
    backgroundColor: color.pine,
    paddingHorizontal: 18,
    borderRadius: radius.md,
    alignSelf: 'stretch',
    alignItems: 'center',
  },
  primaryPressed: { opacity: 0.84 },
  primaryText: { color: color.onAccent, fontWeight: '600' },
  disabled: { opacity: 0.45 },
});

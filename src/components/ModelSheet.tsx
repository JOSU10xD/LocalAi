import React, { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo, Animated, findNodeHandle, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DEFAULT_MODEL, LEGACY_MODELS, MODELS, VOICE_MODELS, type ModelInfo } from '../models';
import { hasOfflineVoice, voiceCapabilities } from '../services/voice';
import { modelExists } from '../services/downloader';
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
          <FolioSurface borderRadius={ios ? 0 : radius.sheet} tone="paper" intensity="overlay" style={styles.sheetSurface}>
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

const CAPABILITY_LABEL: Record<ModelInfo['capabilities'][number], string> = {
  text: 'Chat',
  vision: 'Vision',
  tools: 'Tools',
  documents: 'Docs',
};

export function ModelCatalogPicker({
  selectedId,
  activeId,
  installedIds,
  downloadingId,
  downloadProgress,
  deviceMemoryMb,
  fixture = false,
  onSelect,
  onDelete,
}: {
  selectedId: string;
  activeId?: string;
  installedIds: Set<string>;
  downloadingId?: string;
  downloadProgress?: number;
  deviceMemoryMb?: number;
  fixture?: boolean;
  onSelect: (id: string) => void;
  onDelete?: (id: string) => void;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const reduceMotion = useReduceMotion();
  const tactile = useTactile();
  const [tab, setTab] = useState<'conversation' | 'voice'>('conversation');
  const tabSettle = useFolioSettle(reduceMotion, tab);
  const voiceCaps = voiceCapabilities();
  const [offlineSpeech, setOfflineSpeech] = useState(false);
  const [installedVoice, setInstalledVoice] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (tab !== 'voice') return;
    let open = true;
    hasOfflineVoice().then(available => { if (open) setOfflineSpeech(available); });
    if (voiceCaps.sttSupported) {
      Promise.all(VOICE_MODELS.map(async model =>
        model.asset && (await modelExists(model.asset).catch(() => ({ exists: false }))).exists ? model.id : '',
      )).then(ids => { if (open) setInstalledVoice(new Set(ids.filter(Boolean))); });
    }
    return () => { open = false; };
  }, [tab, voiceCaps.sttSupported]);

  const visibleModels = [
    ...MODELS,
    ...LEGACY_MODELS.filter(m => installedIds.has(m.id) || m.id === selectedId || m.id === DEFAULT_MODEL.id),
  ];

  return (
    <View style={styles.catalogWrap}>
      <View style={styles.tabRow}>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'conversation' }}
          onPress={() => { tactile('selection'); setTab('conversation'); }}
          style={[styles.tabPill, tab === 'conversation' && styles.tabPillActive]}>
          <FolioIcon name="models" size={14} color={tab === 'conversation' ? palette.onAccent : palette.muted} />
          <Text style={[styles.tabText, tab === 'conversation' && styles.tabTextActive]}>Conversation</Text>
        </Pressable>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'voice' }}
          onPress={() => { tactile('selection'); setTab('voice'); }}
          style={[styles.tabPill, tab === 'voice' && styles.tabPillActive]}>
          <FolioIcon name="mic" size={14} color={tab === 'voice' ? palette.onAccent : palette.muted} />
          <Text style={[styles.tabText, tab === 'voice' && styles.tabTextActive]}>Voice & Audio</Text>
        </Pressable>
      </View>

      <Animated.View style={{ opacity: tabSettle.opacity, transform: [{ translateY: tabSettle.translateY }] }}>
      {tab === 'conversation' ? (
        <View style={styles.cardList}>
          {visibleModels.map(m => {
            const isActive = m.id === activeId;
            const isSelected = m.id === selectedId;
            const isInstalled = installedIds.has(m.id);
            const isDownloading = downloadingId === m.id;
            const lowRam = typeof deviceMemoryMb === 'number' && Number.isFinite(deviceMemoryMb) && deviceMemoryMb > 0
              && typeof m.minRamMb === 'number' && deviceMemoryMb < m.minRamMb;
            const pct = isDownloading && typeof downloadProgress === 'number' ? Math.round(downloadProgress * 100) : undefined;
            const statusText = isActive && isInstalled
              ? 'Active'
              : isDownloading
                ? `Downloading ${pct ?? 0}%`
                : isInstalled
                  ? 'Installed'
                  : 'Downloadable';

            return (
              <FolioSurface key={m.id} borderRadius={radius.md} tone="card" style={[styles.modelCard, isSelected && styles.modelCardActive]}>
                <View style={styles.cardTop}>
                  <View style={styles.cardTitleWrap}>
                    <Text style={[styles.rowName, isSelected && styles.rowNameActive]}>{m.label}</Text>
                    <View style={styles.badgeRow}>
                      <View style={[styles.roleBadge, m.recommended && styles.roleBadgeRec]}>
                        <Text style={[styles.roleBadgeText, m.recommended && styles.roleBadgeTextRec]}>
                          {m.recommended ? `Recommended · ${m.role}` : m.role}
                        </Text>
                      </View>
                      <Text style={styles.statusText}>{statusText}</Text>
                    </View>
                  </View>
                </View>

                <Text style={styles.cardDesc}>{m.description}</Text>

                <View style={styles.capRow}>
                  {m.capabilities.map(cap => (
                    <View key={cap} style={styles.capPill}>
                      <Text style={styles.capText}>{CAPABILITY_LABEL[cap]}</Text>
                    </View>
                  ))}
                  <Text style={styles.sizeMeta}>
                    {m.sizeLabel}{m.projector?.sizeLabel ? ` + ${m.projector.sizeLabel} vision` : ''}
                  </Text>
                </View>

                {lowRam && (
                  <Text style={styles.compatWarn}>
                    Low RAM notice: device reports ~{Math.round(deviceMemoryMb / 1024)} GB RAM (recommends {Math.round((m.minRamMb ?? 2048) / 1024)} GB+; uses compact 2K context).
                  </Text>
                )}

                {isDownloading && typeof downloadProgress === 'number' && (
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${Math.max(4, Math.min(100, Math.round(downloadProgress * 100)))}%` }]} />
                  </View>
                )}

                <View style={styles.cardActions}>
                  {!isActive && !isDownloading && (!isSelected || !isInstalled) && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => { tactile('selection'); onSelect(m.id); }}
                      style={({ pressed }) => [styles.useBtn, pressed && styles.pressed]}>
                      <Text style={styles.useBtnText}>
                        {fixture ? 'Preview' : isInstalled ? 'Activate' : isSelected ? 'Download model' : 'Select & Download'}
                      </Text>
                    </Pressable>
                  )}
                  {isSelected && (
                    <View style={styles.activeTag}>
                      <FolioIcon name="check" size={14} color={palette.pine} weight="semibold" />
                      <Text style={styles.activeTagText}>Selected</Text>
                    </View>
                  )}
                  {!fixture && isInstalled && onDelete && (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Delete ${m.shortLabel}`}
                      onPress={() => { tactile('light'); onDelete(m.id); }}
                      style={({ pressed }) => [styles.deleteBtn, pressed && styles.pressed]}>
                      <FolioIcon name="trash" size={14} color={palette.danger} />
                      <Text style={styles.deleteBtnText}>Delete</Text>
                    </Pressable>
                  )}
                </View>
              </FolioSurface>
            );
          })}
        </View>
      ) : (
        <View style={styles.cardList}>
          {VOICE_MODELS.map(v => {
            const activeHere = v.id === 'native-tts' ? offlineSpeech : Boolean(v.asset && voiceCaps.sttSupported);
            const note = v.gateReason ?? (activeHere
              ? v.asset ? 'Choose Voice in the composer to use this model.' : 'Use Read aloud on an assistant reply.'
              : voiceCaps.ttsSupported && v.id === 'native-tts' ? 'Install an offline system voice to enable playback.' : voiceCaps.gateNote);
            return (
              <FolioSurface key={v.id} borderRadius={radius.md} tone="card" style={styles.modelCard}>
                <View style={styles.cardTop}>
                  <View style={styles.cardTitleWrap}>
                    <Text style={styles.rowName}>{v.label}</Text>
                    <View style={styles.badgeRow}>
                      <View style={[styles.roleBadge, activeHere && styles.roleBadgeRec]}>
                        <Text style={[styles.roleBadgeText, activeHere && styles.roleBadgeTextRec]}>
                          {activeHere ? v.asset ? installedVoice.has(v.id) ? 'Installed' : 'Downloadable' : 'Available' : 'Unavailable'}
                        </Text>
                      </View>
                      <Text style={styles.sizeMeta}>{v.sizeLabel} · {v.license}</Text>
                    </View>
                  </View>
                </View>
                <Text style={styles.cardDesc}>{v.description}</Text>
                {!!note && (
                  <Text style={styles.gateText}>{note}</Text>
                )}
              </FolioSurface>
            );
          })}
        </View>
      )}
      </Animated.View>
    </View>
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
  catalogWrap: { gap: 12 },
  tabRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  tabPill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 38,
    borderRadius: radius.sm,
    backgroundColor: palette.paperDeep,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
  },
  tabPillActive: { backgroundColor: palette.pine, borderColor: palette.pine },
  tabText: { color: palette.muted, fontSize: 13.5, fontWeight: '600' },
  tabTextActive: { color: palette.onAccent },
  cardList: { gap: 10 },
  modelCard: {
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
    gap: 8,
  },
  modelCardActive: { borderColor: palette.pine, backgroundColor: palette.mintSoft },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  cardTitleWrap: { flex: 1, gap: 5 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.xs,
    backgroundColor: palette.paperDeep,
  },
  roleBadgeRec: { backgroundColor: palette.mintSoft },
  roleBadgeText: { fontSize: 11, fontWeight: '600', color: palette.muted },
  roleBadgeTextRec: { color: palette.pine },
  statusText: { fontFamily: fontMono, fontSize: 11.5, color: palette.pine, fontWeight: '600' },
  cardDesc: { fontSize: 13.5, lineHeight: 19, color: palette.muted },
  capRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  capPill: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.xs,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  capText: { fontFamily: fontMono, fontSize: 11, color: palette.inkSoft },
  sizeMeta: { fontFamily: fontMono, fontSize: 11.5, color: palette.muted, fontVariant: ['tabular-nums'] },
  compatWarn: { fontSize: 12, lineHeight: 17, color: palette.danger },
  gateText: { fontSize: 12, lineHeight: 17, color: palette.faint, fontStyle: 'italic' },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: palette.paperDeep, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: palette.pine },
  cardActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 2 },
  useBtn: {
    paddingHorizontal: 14,
    minHeight: 36,
    borderRadius: radius.sm,
    backgroundColor: palette.pine,
    justifyContent: 'center',
    alignItems: 'center',
  },
  useBtnText: { color: palette.onAccent, fontSize: 13.5, fontWeight: '600' },
  activeTag: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  activeTagText: { color: palette.pine, fontSize: 13, fontWeight: '600' },
  deleteBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    minHeight: 34,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.danger,
  },
  deleteBtnText: { color: palette.danger, fontSize: 12.5, fontWeight: '600' },
});

function colorLine(palette: Palette) {
  return palette.line;
}

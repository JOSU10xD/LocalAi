import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fontDisplay, fontMono, radius, useThemedStyles, type Palette } from '../theme';
import { FolioIcon } from './FolioIcon';
import { FolioSurface } from './FolioSurface';
import { useTactile } from './motion';
import { VerdantMark } from './VerdantMark';

export function ChatHeader({ temporary, modelLabel, modeLabel, downloadStatus, downloadFraction, onMenu, onNewChat, onModelPress, onDownloadPress, onSettings }: {
  temporary: boolean;
  modelLabel?: string;
  modeLabel?: string;
  downloadStatus?: string;
  downloadFraction?: number;
  onMenu: () => void;
  onNewChat: () => void;
  onModelPress: () => void;
  onDownloadPress?: () => void;
  onSettings: () => void;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const tactile = useTactile();

  return (
    <View style={styles.bar}>
      <View style={styles.leading}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open sidebar"
          onPress={() => { tactile('light'); onMenu(); }}
          style={({ pressed }) => [styles.circleWrap, pressed && styles.pressedFade]}>
          <FolioSurface borderRadius={19} tone="card" style={styles.circleBtn}>
            <FolioIcon name="sidebar" size={18} color={palette.ink} />
          </FolioSurface>
        </Pressable>
      </View>

      <View style={styles.center}>
        <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>
          {temporary ? 'Temporary chat' : 'Chat'}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Switch model or mode"
          onPress={() => { tactile('selection'); onModelPress(); }}
          style={({ pressed }) => [styles.modelPillWrap, pressed && styles.pressedFade]}>
          <FolioSurface borderRadius={radius.pill} tone="card" style={styles.modelPill}>
            <VerdantMark size={13} />
            <Text style={styles.subtitle} numberOfLines={1}>
              {[modelLabel, modeLabel].filter(Boolean).join(' · ')}
            </Text>
            <FolioIcon name="chevron-down" size={11} color={palette.muted} />
          </FolioSurface>
        </Pressable>
        {!!downloadStatus && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Model download: ${downloadStatus}`}
            accessibilityHint="Open model download details"
            onPress={() => { tactile('selection'); onDownloadPress?.(); }}
            style={({ pressed }) => [styles.downloadPillWrap, pressed && styles.pressedFade]}>
            <FolioSurface borderRadius={radius.pill} tone="card" style={styles.downloadPill}>
              <Text style={styles.downloadText} numberOfLines={1}>{downloadStatus}</Text>
              <View style={styles.downloadTrack}>
                <View
                  style={[
                    styles.downloadFill,
                    { width: `${Math.round(Math.max(0, Math.min(1, downloadFraction ?? 0)) * 100)}%` },
                  ]}
                />
              </View>
            </FolioSurface>
          </Pressable>
        )}
      </View>

      <View style={styles.trailing}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="New chat"
          onPress={() => { tactile('light'); onNewChat(); }}
          style={({ pressed }) => [styles.circleWrap, pressed && styles.pressedFade]}>
          <FolioSurface borderRadius={19} tone="card" style={styles.circleBtn}>
            <FolioIcon name="compose" size={17} color={palette.ink} />
          </FolioSurface>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Settings"
          onPress={() => { tactile('selection'); onSettings(); }}
          style={({ pressed }) => [styles.circleWrap, pressed && styles.pressedFade]}>
          <FolioSurface borderRadius={19} tone="card" style={styles.circleBtn}>
            <FolioIcon name="settings" size={17} color={palette.ink} />
          </FolioSurface>
        </Pressable>
      </View>
    </View>
  );
}

const makeStyles = (color: Palette) => StyleSheet.create({
  bar: {
    flexDirection: 'row',
    minHeight: 62,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 6,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  leading: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start' },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    maxWidth: '62%',
  },
  title: { fontSize: 21, fontFamily: fontDisplay, color: color.ink, letterSpacing: -0.35, textAlign: 'center' },
  modelPillWrap: { marginTop: 4, borderRadius: radius.pill },
  modelPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  subtitle: { fontFamily: fontMono, fontSize: 11, color: color.inkSoft, letterSpacing: 0.2 },
  downloadPillWrap: { marginTop: 4, borderRadius: radius.pill, maxWidth: '100%' },
  downloadPill: { paddingHorizontal: 10, paddingVertical: 4, gap: 3, alignItems: 'center' },
  downloadText: { fontFamily: fontMono, fontSize: 10, color: color.pine, fontWeight: '600', fontVariant: ['tabular-nums'] },
  downloadTrack: { width: 84, height: 2, borderRadius: 1, backgroundColor: color.lineSoft, overflow: 'hidden' },
  downloadFill: { height: '100%', backgroundColor: color.pine, borderRadius: 1 },
  trailing: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 6 },
  circleWrap: { borderRadius: 19 },
  circleBtn: {
    width: 38,
    height: 38,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  pressedFade: { opacity: 0.78 },
});

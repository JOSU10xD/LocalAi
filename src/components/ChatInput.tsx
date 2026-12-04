import React, { useEffect, useState } from 'react';
import {
  Keyboard,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { radius, useThemedStyles, type Palette } from '../theme';
import { FolioIcon } from './FolioIcon';
import { FolioSurface } from './FolioSurface';
import { useTactile } from './motion';

interface Props {
  ready: boolean;
  generating: boolean;
  draft?: string;
  onDraftChange?: (text: string) => void;
  onSend: (text: string) => boolean | void;
  onStop: () => void;
  suggestion?: { text: string };
  attachment?: { label: string; active: boolean; progress?: number; onPress: () => void };
  onOpenTools?: () => void;
  onOpenLibrary?: () => void;
}

export function ChatInput({
  ready, generating, draft, onDraftChange, onSend, onStop, suggestion, attachment, onOpenTools, onOpenLibrary,
}: Props) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const tactile = useTactile();
  const [localValue, setLocalValue] = useState(draft ?? '');
  const [trayOpen, setTrayOpen] = useState(false);
  const value = draft !== undefined ? draft : localValue;
  const setValue = (next: string) => {
    if (onDraftChange) onDraftChange(next);
    else setLocalValue(next);
  };

  const { height, fontScale } = useWindowDimensions();
  const ios = Platform.OS === 'ios';
  const minHeight = Math.max(38, Math.ceil(22 * fontScale) + 10);
  const maxHeight = Math.max(minHeight, Math.min(132, Math.floor(height * 0.22)));
  const disabled = !ready || !value.trim();

  useEffect(() => {
    if (suggestion && !value) setValue(suggestion.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [suggestion]);

  const send = () => {
    const t = value.trim();
    if (!t || !ready || generating) return;
    tactile('light');
    if (onSend(t) === false) return;
    setValue('');
    setTrayOpen(false);
    if (ios) Keyboard.dismiss();
  };

  const hasTray = Boolean(attachment || onOpenTools || onOpenLibrary);

  return (
    <View style={styles.wrap}>
      {attachment?.progress !== undefined && (
        <Text style={styles.attachmentStatus} accessibilityLiveRegion="polite">
          Vision add-on · {Math.round(attachment.progress * 100)}%
        </Text>
      )}

      {trayOpen && hasTray && (
        <FolioSurface borderRadius={radius.md} tone="card" style={styles.tray}>
          <View style={styles.trayRow}>
            {attachment && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={attachment.label}
                disabled={generating}
                onPress={() => { tactile('selection'); setTrayOpen(false); attachment.onPress(); }}
                style={({ pressed }) => [styles.trayItem, attachment.active && styles.trayItemActive, pressed && styles.pressed]}>
                <FolioIcon name="paperclip" size={15} color={attachment.active ? palette.pine : palette.ink} />
                <Text style={[styles.trayLabel, attachment.active && styles.trayLabelActive]}>
                  {attachment.active ? 'Remove photo' : 'Photo'}
                </Text>
              </Pressable>
            )}
            {onOpenTools && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open tools"
                onPress={() => { tactile('selection'); setTrayOpen(false); onOpenTools(); }}
                style={({ pressed }) => [styles.trayItem, pressed && styles.pressed]}>
                <FolioIcon name="tools" size={15} color={palette.ink} />
                <Text style={styles.trayLabel}>Tools</Text>
              </Pressable>
            )}
            {onOpenLibrary && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Open Library"
                onPress={() => { tactile('selection'); setTrayOpen(false); onOpenLibrary(); }}
                style={({ pressed }) => [styles.trayItem, pressed && styles.pressed]}>
                <FolioIcon name="library" size={15} color={palette.ink} />
                <Text style={styles.trayLabel}>Sources</Text>
              </Pressable>
            )}
          </View>
        </FolioSurface>
      )}

      <View style={styles.composerRow}>
        {hasTray && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={trayOpen ? 'Close actions' : 'Attach or open tools'}
            accessibilityState={{ expanded: trayOpen }}
            disabled={generating}
            onPress={() => { tactile('selection'); setTrayOpen(v => !v); }}
            style={({ pressed }) => [styles.plusWrap, pressed && styles.pressedFade]}>
            <FolioSurface borderRadius={22} tone="card" style={[styles.plusBtn, (trayOpen || attachment?.active) && styles.plusBtnActive]}>
              <FolioIcon
                name={trayOpen ? 'close' : 'plus'}
                size={18}
                color={trayOpen || attachment?.active ? palette.pine : palette.ink}
                weight="medium"
              />
            </FolioSurface>
          </Pressable>
        )}

        <FolioSurface borderRadius={radius.xl} tone="card" style={styles.pill}>
          <View style={styles.pillRow}>
            <TextInput
              value={value}
              onChangeText={setValue}
              placeholder="Message Verdant…"
              placeholderTextColor={palette.faint}
              accessibilityLabel={ios ? 'Message' : undefined}
              multiline
              numberOfLines={1}
              maxLength={4000}
              onSubmitEditing={ios ? undefined : send}
              submitBehavior={ios ? 'newline' : undefined}
              blurOnSubmit={ios ? undefined : false}
              style={[styles.input, ios && { minHeight, maxHeight }]}
              returnKeyType={ios ? 'default' : 'send'}
            />
            {onOpenTools && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Quick tools"
                onPress={() => { tactile('selection'); onOpenTools(); }}
                style={({ pressed }) => [styles.toolIconBtn, pressed && styles.pressed]}>
                <FolioIcon name="sliders" size={15} color={palette.muted} />
              </Pressable>
            )}
            {generating ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => { tactile('light'); onStop(); }}
                style={({ pressed }) => [styles.sendBtn, styles.stopBtn, pressed && styles.sendPressed]}
                accessibilityLabel="Stop generating">
                <FolioIcon name="stop" size={14} color={palette.paper} />
              </Pressable>
            ) : (
              <Pressable
                onPress={send}
                disabled={disabled}
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.sendBtn,
                  disabled ? styles.sendDisabled : styles.sendEnabled,
                  pressed && !disabled && styles.sendPressed,
                ]}
                accessibilityLabel="Send message">
                <FolioIcon
                  name="arrow-up"
                  size={16}
                  color={disabled ? palette.muted : palette.onAccent}
                  weight="semibold"
                />
              </Pressable>
            )}
          </View>
        </FolioSurface>
      </View>
    </View>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  wrap: {
    paddingHorizontal: 14,
    paddingTop: 6,
    paddingBottom: 10,
    backgroundColor: 'transparent',
  },
  tray: {
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  trayRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 8,
  },
  trayItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
    backgroundColor: palette.paperDeep,
  },
  trayItemActive: { backgroundColor: palette.mintSoft },
  trayLabel: { color: palette.ink, fontSize: 13.5, fontWeight: '500' },
  trayLabelActive: { color: palette.pine, fontWeight: '600' },

  composerRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  plusWrap: { borderRadius: 22, marginBottom: 1 },
  plusBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  plusBtnActive: { borderColor: palette.pine, backgroundColor: palette.mintSoft },

  pill: {
    flex: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    ...Platform.select({
      ios: { shadowColor: palette.shadow, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.85, shadowRadius: 14 },
      web: { boxShadow: `0 4px 18px ${palette.shadow}` } as object,
      default: { elevation: 3 },
    }),
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 4,
    gap: 4,
  },
  input: {
    flex: 1,
    fontSize: 15.5,
    lineHeight: 22,
    minHeight: 36,
    maxHeight: 120,
    color: palette.ink,
    paddingVertical: 6,
  },
  toolIconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attachmentStatus: { color: palette.muted, fontSize: 12, paddingHorizontal: 10, paddingBottom: 6 },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendEnabled: { backgroundColor: palette.pine },
  stopBtn: { backgroundColor: palette.ink },
  sendDisabled: { backgroundColor: palette.cardTint },
  sendPressed: { opacity: 0.84 },
  pressed: { backgroundColor: palette.cardTint },
  pressedFade: { opacity: 0.78 },
});

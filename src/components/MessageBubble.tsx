import React, { memo, useMemo } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { fontMono, radius, useThemedStyles, type Palette } from '../theme';
import type { ToolCard, UIMessage } from '../agent/orchestrator';
import { FolioIcon } from './FolioIcon';
import { FolioSurface } from './FolioSurface';
import { MarkdownText } from './MarkdownText';
import { NocturneThumbnail } from './NocturneThumbnail';
import { VerdantMark } from './VerdantMark';

function timeOf(id: string) {
  const n = parseInt(id.split('-')[0] ?? '', 36);
  const date = new Date(n);
  return Number.isFinite(date.getTime()) ? date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
}

export interface CitationMeta {
  title: string;
  locator?: string;
}

export const MessageBubble = memo(function MessageBubble({ msg, onCitation, resolveCitation, onRemember, renderCard, onSpeak, speaking }: {
  msg: UIMessage;
  onCitation: (id: string) => void;
  resolveCitation?: (id: string) => CitationMeta | undefined;
  onRemember?: (id: string) => void;
  renderCard?: (card: ToolCard) => React.ReactNode;
  onSpeak?: (msg: UIMessage) => void;
  speaking?: boolean;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const isUser = msg.role === 'user';
  const time = useMemo(() => timeOf(msg.id), [msg.id]);

  if (isUser) {
    return (
      <View style={styles.userWrap}>
        <Pressable
          accessibilityLabel={Platform.OS === 'ios' ? `You: ${msg.text}` : undefined}
          accessibilityActions={onRemember ? [{ name: 'remember', label: 'Remember message' }] : undefined}
          onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'remember') onRemember?.(msg.id); }}
          onLongPress={onRemember ? () => onRemember(msg.id) : undefined}
          style={({ pressed }) => [styles.userBlock, pressed && styles.userPressed]}>
          <Text style={styles.prompt}>{msg.text || '…'}</Text>
        </Pressable>
        {!msg.streaming && !!time && <Text style={styles.userTime}>{time}</Text>}
      </View>
    );
  }

  return (
    <View style={styles.assistantWrap}>
      <View style={styles.byline}>
        <View style={styles.bylineLeft}>
          <VerdantMark size={15} />
          <Text style={styles.speaker}>Verdant</Text>
        </View>
        <View style={styles.bylineRight}>
          {!msg.streaming && !!onSpeak && !!msg.text.trim() && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={speaking ? 'Stop playback' : 'Listen to reply'}
              onPress={() => onSpeak(msg)}
              style={({ pressed }) => [styles.speakBtn, pressed && styles.pressedFade]}>
              <FolioIcon name={speaking ? 'stop' : 'speaker'} size={13} color={speaking ? palette.pine : palette.muted} />
            </Pressable>
          )}
          {!msg.streaming && !!time && <Text style={styles.time}>{time}</Text>}
        </View>
      </View>
      <MarkdownText text={msg.text} streaming={!!msg.streaming} />
      {msg.card && renderCard?.(msg.card)}
      {!!msg.citations?.length && (
        <View style={styles.sources}>
          {msg.citations.map((id, index) => {
            const urlMatch = /^(.*?)\s+—\s+(https:\/\/\S+)$/.exec(id);
            if (urlMatch) {
              const title = urlMatch[1];
              const url = urlMatch[2];
              return (
                <Pressable
                  key={id}
                  accessibilityRole="link"
                  accessibilityLabel={`${title}, opens ${url}`}
                  onPress={() => Linking.openURL(url).catch(() => {})}
                  style={({ pressed }) => [pressed && styles.pressedFade]}>
                  <FolioSurface borderRadius={radius.md} tone="card" style={styles.citationCard}>
                    <NocturneThumbnail seed={url} size={40} />
                    <View style={styles.citationBody}>
                      <View style={styles.citationTitleRow}>
                        <FolioIcon name="search" size={13} color={palette.inkSoft} />
                        <Text style={styles.citationTitle} numberOfLines={1}>{title}</Text>
                      </View>
                      <Text style={styles.citationMeta} numberOfLines={1}>{url}</Text>
                    </View>
                    <FolioIcon name="external" size={15} color={palette.muted} />
                  </FolioSurface>
                </Pressable>
              );
            }
            const meta = resolveCitation?.(id);
            return (
              <Pressable
                key={id}
                accessibilityRole="button"
                accessibilityLabel={meta ? `${meta.title}, ${meta.locator ?? ''}` : `Source ${index + 1}`}
                onPress={() => onCitation(id)}
                style={({ pressed }) => [pressed && styles.pressedFade]}>
                <FolioSurface borderRadius={radius.md} tone="card" style={styles.citationCard}>
                  <NocturneThumbnail seed={id + (meta?.title ?? '')} size={40} />
                  <View style={styles.citationBody}>
                    <View style={styles.citationTitleRow}>
                      <FolioIcon name="doc" size={13} color={palette.inkSoft} />
                      <Text style={styles.citationTitle} numberOfLines={1}>
                        {meta?.title ?? `Source ${index + 1}`}
                      </Text>
                    </View>
                    <Text style={styles.citationMeta} numberOfLines={1}>
                      {meta?.locator ?? 'Local document excerpt'}
                    </Text>
                  </View>
                  <FolioIcon name="external" size={15} color={palette.muted} />
                </FolioSurface>
              </Pressable>
            );
          })}
        </View>
      )}
      {msg.stopped && <Text style={styles.stopped}>Reply stopped</Text>}
    </View>
  );
});

const makeStyles = (color: Palette) => StyleSheet.create({
  userWrap: {
    paddingHorizontal: 18,
    marginTop: 14,
    marginBottom: 6,
    alignItems: 'flex-end',
  },
  userBlock: {
    backgroundColor: color.mintSoft,
    borderRadius: radius.md,
    borderBottomRightRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    paddingHorizontal: 15,
    paddingVertical: 11,
    maxWidth: '86%',
  },
  userPressed: { backgroundColor: color.cardTint },
  prompt: { color: color.ink, fontSize: 15.5, lineHeight: 22.5, fontWeight: '500' },
  userTime: { color: color.faint, fontFamily: fontMono, fontSize: 10.5, marginTop: 4, fontVariant: ['tabular-nums'] },

  assistantWrap: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 18,
  },
  byline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  bylineLeft: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  bylineRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  speakBtn: { padding: 4, borderRadius: 10 },
  speaker: { color: color.inkSoft, fontSize: 13.5, fontWeight: '600' },
  time: { color: color.faint, fontFamily: fontMono, fontSize: 10.5, fontVariant: ['tabular-nums'] },

  sources: {
    gap: 8,
    marginTop: 14,
  },
  citationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    padding: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  citationBody: { flex: 1 },
  citationTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  citationTitle: { color: color.ink, fontSize: 14.5, fontWeight: '600', flexShrink: 1 },
  citationMeta: { color: color.muted, fontFamily: fontMono, fontSize: 11.5, marginTop: 2 },
  pressedFade: { opacity: 0.78 },
  stopped: { color: color.muted, fontSize: 12.5, fontStyle: 'italic', marginTop: 8 },
});

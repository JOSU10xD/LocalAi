import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert, FlatList, Platform, Pressable, StyleSheet, Text, View, type ListRenderItem, type NativeScrollEvent,
} from 'react-native';
import type { AgentOrchestrator, ToolCard, UIMessage } from '../agent/orchestrator';
import { EmptyState } from './EmptyState';
import { MessageBubble, type CitationMeta } from './MessageBubble';
import { TypingDots } from './TypingDots';
import { useThemedStyles, type Palette } from '../theme';

const messageKey = (message: UIMessage) => message.id;

export function shouldFollowReply(following: boolean, gap: number, scrolledUp: boolean) {
  return gap <= 80 || (following && !scrolledUp);
}
const maintainPosition = { minIndexForVisible: 1 };

const LiveReply = memo(function LiveReply({ initial, orchestrator, onCitation, resolveCitation }: {
  initial: UIMessage;
  orchestrator: AgentOrchestrator;
  onCitation: (id: string) => void;
  resolveCitation?: (id: string) => CitationMeta | undefined;
}) {
  const [message, setMessage] = useState(initial);
  useEffect(() => orchestrator.subscribe((messages, streaming) => {
    if (!streaming && messages.at(-1)?.streaming !== true) return;
    const latest = messages.at(-1);
    if (latest?.id === initial.id) setMessage(latest);
  }), [initial.id, orchestrator]);
  return message.text ? <MessageBubble msg={message} onCitation={onCitation} resolveCitation={resolveCitation} /> : <TypingDots />;
});

export const ChatTranscript = memo(function ChatTranscript({ orchestrator, ready, onCitation, resolveCitation, onRemember, renderCard, onSpeak, speakingId }: {
  orchestrator: AgentOrchestrator;
  ready: boolean;
  onCitation: (id: string) => void;
  resolveCitation?: (id: string) => CitationMeta | undefined;
  onRemember?: (id: string) => void;
  renderCard?: (card: ToolCard) => React.ReactNode;
  onSpeak?: (msg: UIMessage) => void;
  speakingId?: string | null;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const renderMessage = useCallback<ListRenderItem<UIMessage>>(({ item }) => (
    item.role === 'assistant' && (item.streaming || !item.text)
      ? <LiveReply key={item.id} initial={item} orchestrator={orchestrator} onCitation={onCitation} resolveCitation={resolveCitation} />
      : <MessageBubble msg={item} onCitation={onCitation} resolveCitation={resolveCitation} onRemember={onRemember} renderCard={renderCard} onSpeak={onSpeak} speaking={speakingId === item.id} />
  ), [onCitation, onRemember, onSpeak, orchestrator, renderCard, resolveCitation, speakingId]);
  const [messages, setMessages] = useState(() => orchestrator.snapshot());
  const list = useRef<FlatList<UIMessage>>(null);
  const scroll = useRef({ following: true, dragging: false, offset: 0, view: 0, content: 0 });
  const frame = useRef<number | undefined>(undefined);
  useEffect(() => orchestrator.subscribe((next, streaming) => {
    if (!streaming) setMessages(next);
  }), [orchestrator]);
  useEffect(() => () => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current);
  }, []);

  const follow = () => {
    if (!scroll.current.following || scroll.current.dragging || frame.current !== undefined) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = undefined;
      const { following, dragging, content, view } = scroll.current;
      if (following && !dragging && view) {
        const offset = Math.max(0, content - view);
        list.current?.scrollToOffset({ offset, animated: false });
      }
    });
  };

  const trackScroll = ({ contentOffset, contentSize, layoutMeasurement }: NativeScrollEvent) => {
    const position = scroll.current;
    const offset = Math.max(0, contentOffset.y);
    const gap = contentSize.height - layoutMeasurement.height - offset;
    position.following = shouldFollowReply(position.following, gap, position.dragging || offset < position.offset - 1);
    position.offset = offset;
  };

  return (
    <FlatList
      ref={list}
      style={styles.list}
      data={messages}
      keyExtractor={messageKey}
      renderItem={renderMessage}
      maintainVisibleContentPosition={maintainPosition}
      ListHeaderComponent={orchestrator.canLoadEarlier ? (
        <Pressable accessibilityRole="button" style={styles.earlier} onPress={() => {
          try {
            scroll.current.following = false;
            orchestrator.loadEarlier();
          } catch {
            Alert.alert('Could not open earlier messages');
          }
        }}>
          <Text style={styles.earlierText}>Load earlier messages</Text>
        </Pressable>
      ) : null}
      ListEmptyComponent={ready ? <EmptyState /> : <View style={styles.waking}><TypingDots /></View>}
      contentContainerStyle={messages.length ? styles.content : undefined}
      onLayout={event => {
        scroll.current.view = event.nativeEvent.layout.height;
        follow();
      }}
      onContentSizeChange={(_width, height) => {
        scroll.current.content = height;
        follow();
      }}
      onScroll={event => trackScroll(event.nativeEvent)}
      onScrollBeginDrag={event => {
        scroll.current.dragging = true;
        trackScroll(event.nativeEvent);
      }}
      onScrollEndDrag={event => {
        trackScroll(event.nativeEvent);
        scroll.current.dragging = false;
      }}
      scrollEventThrottle={32}
      contentInsetAdjustmentBehavior="never"
      keyboardDismissMode={Platform.OS === 'ios' ? 'on-drag' : 'none'}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    />
  );
});

const makeStyles = (palette: Palette) => StyleSheet.create({
  list: { flex: 1 },
  content: { paddingTop: 10, paddingBottom: 92 },
  waking: { paddingTop: 30 },
  earlier: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  earlierText: { color: palette.pine, fontWeight: '600', fontSize: 14 },
});

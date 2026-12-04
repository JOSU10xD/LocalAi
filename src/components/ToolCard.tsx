import React, { useState, useSyncExternalStore } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ToolCard } from '../agent/orchestrator';
import { displayAgenda, type AgendaItem } from '../services/agenda';
import type { ChartPoint, CommandRegistry } from '../services/commands';
import { fontMono, radius, typeScale, useThemedStyles, type Palette } from '../theme';
import { FolioIcon } from './FolioIcon';
import { usePressScale, useTactile } from './motion';
import { useReduceMotion } from './useReduceMotion';

const manual = { kind: 'manual' } as const;

export function ToolCardView({ card, commands, onEditEvent }: {
  card: ToolCard; commands: CommandRegistry; onEditEvent: (event: AgendaItem) => void;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const reduceMotion = useReduceMotion();
  const tactile = useTactile();
  const cardPress = usePressScale(reduceMotion);
  const [error, setError] = useState('');
  const [undo, setUndo] = useState<{ id: string; expected: boolean }>();
  useSyncExternalStore(commands.subscribe, commands.getVersion);
  if (card.kind === 'chart') return <Chart points={commands.chart(card.id)} />;
  const item = card.kind === 'agenda' ? commands.event(card.id) : commands.checklist(card.id);
  if (!item) return <Text style={styles.detail}>This item is no longer available.</Text>;

  if (!('items' in item)) {
    return (
      <Animated.View style={{ transform: [{ scale: cardPress.scale }] }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Edit ${item.title}`}
          onPressIn={cardPress.onPressIn}
          onPressOut={cardPress.onPressOut}
          onPress={() => { tactile('selection'); onEditEvent(item); }}
          style={({ pressed }) => [styles.card, pressed && styles.pressed]}>
          <Text style={styles.eyebrow}>Local Agenda</Text>
          <Text style={styles.title}>{item.title}</Text>
          <Text style={styles.detail}>{displayAgenda(item)}</Text>
          <Text style={styles.action}>Edit event →</Text>
        </Pressable>
      </Animated.View>
    );
  }

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Checklist</Text>
      <Text accessibilityRole="header" style={styles.title}>{item.title}</Text>
      <View style={styles.list}>
        {item.items.map(entry => (
          <Pressable
            key={entry.id}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: entry.done }}
            onPress={() => {
              const result = commands.execute({
                command: 'checklist.item.toggle',
                checklistId: item.id,
                id: entry.id,
                expected: entry.done,
              }, manual);
              if (result.status === 'result') setUndo({ id: entry.id, expected: !entry.done });
              setError(result.status === 'result' ? '' : 'Could not update this item.');
            }}
            style={({ pressed }) => [styles.checkRow, pressed && styles.pressed]}>
            <View style={[styles.checkCircle, entry.done && styles.checkCircleDone]}>
              {entry.done && <FolioIcon name="check" size={11} color={palette.onAccent} weight="semibold" />}
            </View>
            <Text style={[styles.checkText, entry.done && styles.done]}>{entry.text}</Text>
          </Pressable>
        ))}
      </View>
      {!item.items.length && <Text style={styles.detail}>Add items from Agenda.</Text>}
      {undo && (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            const result = commands.execute({ command: 'checklist.item.toggle', checklistId: item.id, ...undo }, manual);
            setUndo(undefined);
            setError(result.status === 'result' ? '' : 'The item changed before undo.');
          }}
          style={styles.target}>
          <Text style={styles.action}>Undo toggle</Text>
        </Pressable>
      )}
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    </View>
  );
}

function Chart({ points }: { points?: ChartPoint[] }) {
  const { styles } = useThemedStyles(makeStyles);
  const [selected, select] = useState<number>();
  if (!points?.length) return <Text style={styles.detail}>This chart is no longer available.</Text>;
  const largest = Math.max(1, ...points.map(point => Math.abs(point.value)));
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Chart</Text>
      {points.map(({ label, value }, index) => (
        <Pressable
          key={index}
          accessibilityRole="button"
          accessibilityLabel={`${label}, ${value}`}
          accessibilityState={{ selected: selected === index }}
          onPress={() => select(index)}
          style={({ pressed }) => [styles.chartRow, selected === index && styles.chartRowSelected, pressed && styles.pressed]}>
          <View style={styles.chartHeader}>
            <Text style={styles.chartLabel}>{label}</Text>
            <Text style={styles.chartValue}>{value}</Text>
          </View>
          <View style={styles.track}>
            <View style={[value < 0 ? styles.minus : styles.plus, { width: `${Math.abs(value) / largest * 100}%` }]} />
          </View>
        </Pressable>
      ))}
      {selected !== undefined && (
        <Text accessibilityLiveRegion="polite" style={styles.selectedReadout}>
          Selected: {points[selected].label} ({points[selected].value})
        </Text>
      )}
    </View>
  );
}

const makeStyles = (color: Palette) => StyleSheet.create({
  card: {
    backgroundColor: color.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    borderLeftWidth: 3,
    borderLeftColor: color.pine,
    padding: 14,
    marginTop: 12,
  },
  pressed: { backgroundColor: color.cardTint },
  eyebrow: { ...typeScale.eyebrow, color: color.muted, marginBottom: 4 },
  target: { minHeight: 44, justifyContent: 'center' },
  title: { color: color.ink, fontWeight: '600', fontSize: 16.5, lineHeight: 22 },
  detail: { color: color.muted, marginTop: 4, fontSize: 14, fontVariant: ['tabular-nums'] },
  action: { color: color.pine, fontSize: 14, fontWeight: '600', marginTop: 10 },
  list: { marginTop: 6 },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.lineSoft,
  },
  checkCircle: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: color.muted,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkCircleDone: { backgroundColor: color.pine, borderColor: color.pine },
  checkMark: { color: color.onAccent, fontSize: 11, fontWeight: '700' },
  checkText: { flex: 1, color: color.ink, fontSize: 15, lineHeight: 21 },
  done: { textDecorationLine: 'line-through', color: color.muted },
  error: { color: color.danger, fontSize: 13.5, marginTop: 6 },
  chartRow: { minHeight: 44, justifyContent: 'center', paddingVertical: 6, borderRadius: radius.xs, paddingHorizontal: 4 },
  chartRowSelected: { backgroundColor: color.mintSoft },
  chartHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  chartLabel: { color: color.ink, fontSize: 14.5, fontWeight: '500', flex: 1 },
  chartValue: { color: color.muted, fontFamily: fontMono, fontSize: 13.5, fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, backgroundColor: color.paperDeep, marginTop: 6, overflow: 'hidden' },
  plus: { height: 6, borderRadius: 3, backgroundColor: color.pine },
  minus: { height: 6, borderRadius: 3, backgroundColor: color.amber },
  selectedReadout: { color: color.pine, fontSize: 13.5, fontWeight: '600', marginTop: 8 },
});

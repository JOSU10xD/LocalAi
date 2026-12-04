import React, { useState, useSyncExternalStore } from 'react';
import { Animated, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { ToolCard } from '../agent/orchestrator';
import { addDays, dayAt, displayAgenda, type AgendaFields, type AgendaItem } from '../services/agenda';
import type { ChartPoint, CommandRegistry } from '../services/commands';
import type { StudySolution } from '../services/homework';
import { fontMono, radius, typeScale, useThemedStyles, type Palette } from '../theme';
import { FolioIcon } from './FolioIcon';
import { FolioSurface } from './FolioSurface';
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
  if (card.kind === 'study') return <StudyCardView solution={card.solution} />;
  if (card.kind === 'table') return <TableCardView title={card.title} headers={card.headers} rows={card.rows} />;
  if (card.kind === 'quiz') return <QuizCardView title={card.title} items={card.items} />;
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
          <Text style={styles.eyebrow}>{item.reminderAt !== undefined ? 'Local Agenda · Reminder' : 'Local Agenda'}</Text>
          <Text style={styles.title}>{item.title}</Text>
          <Text style={styles.detail}>{displayAgenda(item)}</Text>
          <Text style={styles.action}>Edit or delete →</Text>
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

function StudyCardView({ solution }: { solution: StudySolution }) {
  const { styles } = useThemedStyles(makeStyles);
  const [showHint, setShowHint] = useState(false);
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>{solution.subject} · Verified</Text>
      <Text style={styles.title}>{solution.title}</Text>
      <Text style={styles.selectedReadout}>{solution.verifiedAnswer}</Text>
      <View style={styles.list}>
        {solution.steps.map((step, i) => (
          <Text key={i} style={styles.detail}>{i + 1}. {step}</Text>
        ))}
      </View>
      {solution.table && (
        <View style={styles.tableWrap}>
          <View style={styles.tableHeaderRow}>
            {solution.table.headers.map((h, i) => (
              <Text key={i} style={[styles.tableCell, styles.tableHeaderCell]}>{h}</Text>
            ))}
          </View>
          {solution.table.rows.map((row, r) => (
            <View key={r} style={styles.tableRow}>
              {row.map((cell, c) => (
                <Text key={c} style={styles.tableCell}>{cell}</Text>
              ))}
            </View>
          ))}
        </View>
      )}
      <Pressable accessibilityRole="button" onPress={() => setShowHint(v => !v)} style={styles.target}>
        <Text style={styles.action}>{showHint ? 'Hide hint & practice' : 'Show hint & practice'}</Text>
      </Pressable>
      {showHint && (
        <View style={styles.list}>
          <Text style={styles.detail}>Hint: {solution.hint}</Text>
          <Text style={styles.detail}>Practice: {solution.practicePrompt}</Text>
        </View>
      )}
    </View>
  );
}

function TableCardView({ title, headers, rows }: { title: string; headers: string[]; rows: string[][] }) {
  const { styles } = useThemedStyles(makeStyles);
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Structured Table</Text>
      <Text style={styles.title}>{title}</Text>
      <View style={styles.tableWrap}>
        <View style={styles.tableHeaderRow}>
          {headers.map((h, i) => (
            <Text key={i} style={[styles.tableCell, styles.tableHeaderCell]}>{h}</Text>
          ))}
        </View>
        {rows.map((row, r) => (
          <View key={r} style={styles.tableRow}>
            {row.map((cell, c) => (
              <Text key={c} style={styles.tableCell}>{cell}</Text>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

function QuizCardView({
  title,
  items,
}: {
  title: string;
  items: Array<{ question: string; options: string[]; answerIndex: number; hint?: string }>;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const score = items.reduce((acc, q, idx) => acc + (answers[idx] === q.answerIndex ? 1 : 0), 0);
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Practice Quiz · {score}/{items.length}</Text>
      <Text style={styles.title}>{title}</Text>
      {items.map((q, qIdx) => {
        const picked = answers[qIdx];
        return (
          <View key={qIdx} style={styles.quizItem}>
            <Text style={styles.checkText}>{qIdx + 1}. {q.question}</Text>
            <View style={styles.pendingChips}>
              {q.options.map((opt, oIdx) => {
                const chosen = picked === oIdx;
                const correct = picked !== undefined && oIdx === q.answerIndex;
                return (
                  <Pressable
                    key={oIdx}
                    accessibilityRole="button"
                    onPress={() => setAnswers(prev => ({ ...prev, [qIdx]: oIdx }))}
                    style={[styles.chip, (chosen || correct) && styles.chipActive]}>
                    <Text style={[styles.chipText, (chosen || correct) && styles.chipTextActive]}>{opt}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        );
      })}
    </View>
  );
}

export function PendingAgendaCard({
  fields,
  onChange,
  onConfirm,
  onEditSheet,
  onCancel,
  error,
  busy = false,
}: {
  fields: AgendaFields;
  onChange: (next: AgendaFields) => void;
  onConfirm: () => void;
  onEditSheet: () => void;
  onCancel: () => void;
  error?: string;
  busy?: boolean;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const tactile = useTactile();
  const today = dayAt(Date.now(), fields.timezone);
  const tomorrow = addDays(today, 1);

  return (
    <FolioSurface borderRadius={radius.md} tone="card" intensity="overlay" style={styles.pendingWrap}>
      <Text style={styles.eyebrow}>Pending Local Agenda · Review to Save</Text>
      <TextInput
        value={fields.title}
        onChangeText={title => onChange({ ...fields, title })}
        placeholder="Event title"
        placeholderTextColor={palette.faint}
        accessibilityLabel="Pending event title"
        style={styles.pendingInput}
      />
      <View style={styles.pendingRow}>
        <TextInput
          value={fields.date}
          onChangeText={date => onChange({ ...fields, date })}
          placeholder="YYYY-MM-DD"
          placeholderTextColor={palette.faint}
          accessibilityLabel="Pending event date"
          style={[styles.pendingInput, styles.pendingHalf]}
        />
        <TextInput
          value={fields.time}
          onChangeText={time => onChange({ ...fields, time })}
          placeholder="HH:MM (24h)"
          placeholderTextColor={palette.faint}
          accessibilityLabel="Pending event time"
          style={[styles.pendingInput, styles.pendingHalf]}
        />
      </View>
      <View style={styles.pendingChips}>
        <Pressable
          accessibilityRole="button"
          onPress={() => { tactile('selection'); onChange({ ...fields, date: today }); }}
          style={[styles.chip, fields.date === today && styles.chipActive]}>
          <Text style={[styles.chipText, fields.date === today && styles.chipTextActive]}>Today</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => { tactile('selection'); onChange({ ...fields, date: tomorrow }); }}
          style={[styles.chip, fields.date === tomorrow && styles.chipActive]}>
          <Text style={[styles.chipText, fields.date === tomorrow && styles.chipTextActive]}>Tomorrow</Text>
        </Pressable>
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: fields.reminder }}
          onPress={() => { tactile('selection'); onChange({ ...fields, reminder: !fields.reminder }); }}
          style={[styles.chip, fields.reminder && styles.chipActive]}>
          <Text style={[styles.chipText, fields.reminder && styles.chipTextActive]}>
            {fields.reminder ? 'Reminder: On' : 'Reminder: Off'}
          </Text>
        </Pressable>
      </View>
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
      <View style={styles.pendingActions}>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => { tactile('light'); onConfirm(); }}
          style={({ pressed }) => [styles.confirmBtn, pressed && styles.pressed]}>
          <Text style={styles.confirmBtnText}>Confirm & Save</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => { tactile('selection'); onEditSheet(); }}
          style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
          <Text style={styles.secondaryBtnText}>More</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={() => { tactile('light'); onCancel(); }}
          style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}>
          <Text style={styles.cancelBtnText}>Cancel</Text>
        </Pressable>
      </View>
    </FolioSurface>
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
  pendingWrap: {
    marginHorizontal: 16,
    marginBottom: 8,
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  pendingInput: {
    marginTop: 6,
    minHeight: 40,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    backgroundColor: color.paper,
    color: color.ink,
    paddingHorizontal: 10,
    fontSize: 14.5,
  },
  pendingRow: { flexDirection: 'row', gap: 8 },
  pendingHalf: { flex: 1, fontFamily: fontMono },
  pendingChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    backgroundColor: color.paperDeep,
  },
  chipActive: { backgroundColor: color.mintSoft, borderColor: color.pine },
  chipText: { fontSize: 12, fontWeight: '600', color: color.muted },
  chipTextActive: { color: color.pine },
  pendingActions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  confirmBtn: {
    flex: 1,
    minHeight: 42,
    borderRadius: radius.sm,
    backgroundColor: color.pine,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  confirmBtnText: { color: color.onAccent, fontSize: 14, fontWeight: '600' },
  secondaryBtn: {
    minHeight: 42,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    backgroundColor: color.paperDeep,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  secondaryBtnText: { color: color.ink, fontSize: 13.5, fontWeight: '600' },
  cancelBtn: {
    minHeight: 42,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.danger,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  cancelBtnText: { color: color.danger, fontSize: 13.5, fontWeight: '600' },
  tableWrap: {
    marginTop: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    borderRadius: radius.xs,
    overflow: 'hidden',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: color.paperDeep,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.lineSoft,
  },
  tableCell: {
    flex: 1,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 12.5,
    color: color.ink,
    fontVariant: ['tabular-nums'],
  },
  tableHeaderCell: { fontWeight: '600', color: color.muted },
  quizItem: { marginTop: 10 },
});

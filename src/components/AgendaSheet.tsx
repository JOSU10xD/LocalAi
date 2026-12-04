import React, { useEffect, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { displayAgenda, fieldsFor, normalizeAgenda, type AgendaFields, type AgendaItem } from '../services/agenda';
import { newId } from '../services/chatStore';
import { parseChatCommand } from '../services/chatCommands';
import type {
  AgendaOperation, AgendaReceipt, Checklist, CommandOrigin, CommandRegistry, CommandResult,
} from '../services/commands';
import type { NudgeHours, ReminderStatus } from '../services/reminders';
import type { AgendaServices } from '../services/storage';
import { fontMono, radius, typeScale, useThemedStyles, type Palette } from '../theme';
import { DaybookAction } from './Daybook';
import { triggerTactileSelection } from './motion';
import { ModelSheet } from './ModelSheet';

const manual = { kind: 'manual' } as const;

export interface ChatAgendaRequest {
  fields: AgendaFields;
  origin: { kind: 'chat'; sessionId: string };
}

interface EditorState {
  operation: AgendaOperation;
  origin: CommandOrigin;
  fields: AgendaFields;
  item?: AgendaItem;
}

type Preview = Extract<CommandResult<AgendaReceipt>, { status: 'needs confirmation' }>;
type Panel = 'today' | 'upcoming' | 'calculator' | 'checklists';

export function AgendaSheet({ services, request, editing, onClose, onSaved }: {
  services: AgendaServices;
  request?: ChatAgendaRequest;
  editing?: AgendaItem;
  onClose: () => void;
  onSaved: (item: AgendaReceipt, origin: CommandOrigin) => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const { commands, reminders } = services;
  const [panel, setPanel] = useState<Panel>('today');
  const [editor, setEditor] = useState<EditorState | null>(() => request ? {
    operation: { command: 'agenda.create', operationId: newId() }, origin: request.origin, fields: request.fields,
  } : editing ? {
    operation: { command: 'agenda.update', operationId: newId() },
    origin: manual, fields: fieldsFor(editing), item: editing,
  } : null);
  const [preview, setPreview] = useState<Preview>();
  const [choices, setChoices] = useState<number[]>([]);
  const [message, setMessage] = useState<string>();
  const [expression, setExpression] = useState('');
  const [calculation, setCalculation] = useState<string>();
  const [status, setStatus] = useState<ReminderStatus>();
  const [nudge, setNudge] = useState(() => reminders.nudgeHours);

  useEffect(() => {
    let mounted = true;
    const refresh = () => { reminders.reconcile().then(next => { if (mounted) setStatus(next); }); };
    refresh();
    const listener = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { mounted = false; listener.remove(); };
  }, [reminders]);

  const leaveEditor = () => {
    if (editor) {
      try {
        commands.discard(editor.operation, editor.origin);
      } catch {
        Alert.alert('Could not discard the preview');
      }
    }
    setEditor(null);
    setPreview(undefined);
    setChoices([]);
    setMessage(undefined);
  };
  const close = () => { leaveEditor(); onClose(); };

  const openEditor = (item?: AgendaItem, deleting = false) => {
    const operation = {
      command: deleting ? 'agenda.delete' : item ? 'agenda.update' : 'agenda.create', operationId: newId(),
    } as const;
    const next = { operation, origin: manual, fields: fieldsFor(item), item };
    setEditor(next);
    setMessage(undefined);
    if (deleting) {
      const result = commands.propose({ ...operation, arguments: { id: item?.id } }, manual);
      if (result.status === 'needs confirmation') setPreview(result);
      else if (result.status !== 'result') setMessage(result.message);
    }
  };

  const update = (changes: Partial<AgendaFields>) => {
    if (!editor) return;
    setEditor({ ...editor, fields: { ...editor.fields, choice: undefined, ...changes } });
    setPreview(undefined);
    setChoices([]);
    setMessage(undefined);
  };

  const prepare = () => {
    if (!editor) return;
    const normalized = normalizeAgenda(editor.fields);
    if (!normalized.draft) {
      setMessage(normalized.message);
      setChoices(normalized.choices ?? []);
      return;
    }
    const args = editor.item ? { id: editor.item.id, draft: normalized.draft } : normalized.draft;
    const result = commands.propose({ ...editor.operation, arguments: args }, editor.origin);
    if (result.status === 'needs confirmation') {
      setPreview(result);
      setMessage(undefined);
    } else if (result.status !== 'result') {
      setMessage(result.message);
    }
  };

  const save = () => {
    if (!editor || !preview) return;
    const result = commands.confirm({ ...editor.operation, revision: preview.revision }, editor.origin);
    if (result.status !== 'result') {
      if (result.status !== 'needs confirmation') setMessage(result.message);
      return;
    }
    triggerTactileSelection();
    reminders.reconcile().then(setStatus);
    if (editor.origin.kind === 'chat') {
      onSaved(result.value, editor.origin);
      close();
    } else {
      leaveEditor();
    }
  };

  const selectNudge = (hours: NudgeHours) => {
    try {
      triggerTactileSelection();
      const result = reminders.setNudgeHours(hours);
      setNudge(hours);
      result.then(setStatus);
    } catch {
      Alert.alert('Could not save the inactivity reminder');
    }
  };

  const runCalculation = () => {
    const route = parseChatCommand(expression) ?? { command: 'calculator', expression } as const;
    if (route.command !== 'calculator' && route.command !== 'convert') {
      setCalculation('Enter a calculation or a unit conversion.');
      return;
    }
    const result = commands.execute(route, manual);
    setCalculation(result.status === 'result' ? String(result.value)
      : result.status === 'needs confirmation' ? 'Enter a calculation.' : result.message);
  };

  const entries = !editor && (panel === 'today' || panel === 'upcoming')
    ? commands.execute({ command: 'agenda.list', range: panel }, manual) : undefined;
  const deleting = editor?.operation.command === 'agenda.delete';

  return (
    <ModelSheet
      open
      avoidKeyboard
      closeLabel={editor ? 'Cancel' : 'Done'}
      title={editor ? (deleting ? 'Delete event' : editor.item ? 'Edit event' : 'New event') : 'Agenda'}
      onClose={close}>
      {editor ? (
        <>
          {!deleting && (
            <>
              <Field label="Title" value={editor.fields.title} onChangeText={title => update({ title })} />
              <Field label="Date (YYYY-MM-DD)" value={editor.fields.date} onChangeText={date => update({ date })} />
              <Field label="Time (HH:MM, blank for all day)" value={editor.fields.time} onChangeText={time => update({ time })} />
              {!!(editor.fields.time || editor.fields.reminder) && (
                <Field label="Time zone" value={editor.fields.timezone} onChangeText={timezone => update({ timezone })} />
              )}
              <Action
                label={editor.fields.time ? 'Remind at event time' : 'Remind at 09:00 local time'}
                selected={editor.fields.reminder}
                onPress={() => update({ reminder: !editor.fields.reminder })}
              />
              {choices.map(at => (
                <Action
                  key={at}
                  label={displayAgenda({ title: '', instant: at, timezone: editor.fields.timezone })}
                  selected={editor.fields.choice === at}
                  onPress={() => update({ choice: at })}
                />
              ))}
              <View style={styles.btnSpace}>
                <DaybookAction label="Review event" primary onPress={prepare} />
              </View>
            </>
          )}
          {!!preview && (
            <View style={styles.previewCard}>
              <Text style={styles.eyebrow}>Preview</Text>
              <Text style={styles.heading}>{preview.preview.title}</Text>
              <Text style={styles.detail}>{displayAgenda(preview.preview)}</Text>
              {!deleting && preview.preview.reminderAt !== undefined && (
                <Text style={styles.detail}>
                  Reminder · {displayAgenda({
                    title: '', instant: preview.preview.reminderAt, timezone: editor.fields.timezone,
                  })}
                </Text>
              )}
              <View style={styles.btnSpace}>
                {deleting ? <Action label="Confirm deletion" onPress={save} />
                  : <DaybookAction label="Save event" primary onPress={save} />}
              </View>
            </View>
          )}
          {!!message && <Text accessibilityLiveRegion="polite" style={styles.error}>{message}</Text>}
          {!request && !editing && <Action label="Back to agenda" onPress={leaveEditor} />}
        </>
      ) : (
        <>
          <View style={styles.segmented}>
            {(['today', 'upcoming', 'calculator', 'checklists'] as const).map(tab => {
              const label = tab[0].toUpperCase() + tab.slice(1);
              const selected = panel === tab;
              return (
                <Pressable
                  key={tab}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => { triggerTactileSelection(); setPanel(tab); }}
                  style={({ pressed }) => [styles.segment, selected && styles.segmentActive, pressed && styles.pressed]}>
                  <Text style={[styles.segmentText, selected && styles.segmentTextActive]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>

          {panel === 'calculator' ? (
            <View style={styles.calcWrap}>
              <Field label="Calculation or conversion" value={expression} onChangeText={setExpression} />
              <DaybookAction label="Calculate" primary onPress={runCalculation} />
              {calculation !== undefined && (
                <View style={styles.previewCard}>
                  <Text style={styles.eyebrow}>Result</Text>
                  <Text accessibilityLiveRegion="polite" style={styles.calcResult}>{calculation}</Text>
                </View>
              )}
            </View>
          ) : panel === 'checklists' ? <Checklists commands={commands} /> : (
            <>
              <DaybookAction label="Add event  +" accessibilityLabel="Add event" onPress={() => openEditor()} />
              <View style={styles.hairlineList}>
                {entries?.status === 'result' && entries.value.map(item => (
                  <View key={item.id} style={styles.card}>
                    <Text style={styles.heading}>{item.title}</Text>
                    <Text style={styles.detail}>{displayAgenda(item)}</Text>
                    {item.reminderAt !== undefined && <Text style={styles.reminderMeta}>Reminder enabled</Text>}
                    <View style={styles.actions}>
                      <Action label="Edit event" onPress={() => openEditor(item)} />
                      <Action label="Delete event" onPress={() => openEditor(item, true)} />
                    </View>
                  </View>
                ))}
              </View>
              {entries?.status === 'result' && !entries.value.length && <Text style={styles.detail}>No events</Text>}
              {entries?.status === 'error' && <Text style={styles.error}>{entries.message}</Text>}

              <Text style={styles.sectionTitle}>Reminders</Text>
              {status?.allowed === false && (
                <View style={styles.noticeCard}>
                  <Text style={styles.detail}>Notifications are unavailable. Your events are saved.</Text>
                  <Action label="Allow notifications" onPress={() => { reminders.requestPermission().then(setStatus); }} />
                </View>
              )}
              {!!status?.failed && <Text style={styles.error}>Some reminders could not be scheduled. Verdant will retry.</Text>}
              <Text style={styles.detail}>Inactivity reminder</Text>
              <View style={styles.actions}>
                {([0, 24, 48] as const).map(hours => (
                  <Action key={hours} label={hours ? `${hours} hours` : 'Off'} selected={nudge === hours} onPress={() => selectNudge(hours)} />
                ))}
              </View>
            </>
          )}
        </>
      )}
    </ModelSheet>
  );
}

function Checklists({ commands }: { commands: CommandRegistry }) {
  const { styles } = useThemedStyles(makeStyles);
  const read = () => {
    const result = commands.execute({ command: 'checklist.list' }, manual);
    return result.status === 'result' ? result.value : [];
  };
  const [lists, setLists] = useState(read);
  const [active, setActive] = useState<string>();
  const [title, setTitle] = useState('');
  const [nextItem, setNextItem] = useState('');
  const [error, setError] = useState('');
  const list = lists.find(item => item.id === active);

  const apply = (result: CommandResult<null>) => {
    if (result.status === 'result') {
      setLists(read());
      setError('');
      return true;
    }
    setError(result.status === 'needs confirmation' ? 'Review your checklist change.' : result.message);
    return false;
  };
  const select = (selected?: Checklist) => {
    setActive(selected?.id);
    setTitle(selected?.title ?? '');
    setNextItem('');
    setError('');
  };

  return (
    <View>
      {list ? (
        <>
          <Action label="‹ All checklists" onPress={() => select()} />
          <Field label="Checklist title" value={title} onChangeText={setTitle} />
          <Action label="Save title" onPress={() => apply(commands.execute({ command: 'checklist.save', id: list.id, title }, manual))} />
          {list.items.map(item => (
            <EditableCheckItem
              key={item.id}
              item={item}
              onSave={(text, done) => apply(commands.execute({
                command: 'checklist.item.save', checklistId: list.id, id: item.id, text, done,
              }, manual))}
              onRemove={() => apply(commands.execute({ command: 'checklist.item.delete', checklistId: list.id, id: item.id }, manual))}
            />
          ))}
          <Field label="New checklist item" value={nextItem} onChangeText={setNextItem} />
          <Action label="Add item" onPress={() => {
            if (apply(commands.execute({
              command: 'checklist.item.save', checklistId: list.id, text: nextItem, done: false,
            }, manual))) setNextItem('');
          }} />
          <Action label="Delete checklist" onPress={() => Alert.alert('Delete checklist?', list.title, [
            { text: 'Keep', style: 'cancel' },
            {
              text: 'Delete', style: 'destructive', onPress: () => {
                if (apply(commands.execute({ command: 'checklist.delete', id: list.id }, manual))) select();
              },
            },
          ])} />
        </>
      ) : (
        <>
          {lists.map(item => <Action key={item.id} label={item.title} onPress={() => select(item)} />)}
          <Field label="New checklist title" value={title} onChangeText={setTitle} />
          <DaybookAction label="Create checklist" primary onPress={() => {
            if (apply(commands.execute({ command: 'checklist.save', title }, manual))) setTitle('');
          }} />
        </>
      )}
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    </View>
  );
}

function EditableCheckItem({ item, onSave, onRemove }: {
  item: Checklist['items'][number];
  onSave: (text: string, done: boolean) => void;
  onRemove: () => void;
}) {
  const { styles } = useThemedStyles(makeStyles);
  const [text, setText] = useState(item.text);
  return (
    <View style={styles.card}>
      <Field label="Checklist item" value={text} onChangeText={setText} />
      <View style={styles.actions}>
        <Action label={item.done ? 'Done' : 'Mark done'} selected={item.done} onPress={() => onSave(text, !item.done)} />
        {text !== item.text && <Action label="Save item" onPress={() => onSave(text, item.done)} />}
        <Action label="Remove item" onPress={onRemove} />
      </View>
    </View>
  );
}

function Field({ label, value, onChangeText }: { label: string; value: string; onChangeText: (value: string) => void }) {
  const { palette, styles } = useThemedStyles(makeStyles);
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={palette.faint}
        style={styles.input}
        value={value}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={160}
        onChangeText={onChangeText}
      />
    </View>
  );
}

function Action({ label, selected, onPress }: { label: string; selected?: boolean; onPress: () => void }) {
  const { styles } = useThemedStyles(makeStyles);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={({ pressed }) => [styles.button, selected && styles.selected, pressed && styles.pressed]}
      onPress={onPress}>
      <Text style={[styles.buttonText, selected && styles.buttonTextSelected]}>{label}</Text>
    </Pressable>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  segmented: {
    flexDirection: 'row',
    backgroundColor: palette.paperDeep,
    borderRadius: radius.md,
    padding: 4,
    marginBottom: 14,
  },
  segment: {
    flex: 1,
    minHeight: 38,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  segmentActive: {
    backgroundColor: palette.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
  },
  segmentText: { color: palette.muted, fontSize: 12.5, fontWeight: '500' },
  segmentTextActive: { color: palette.ink, fontWeight: '600' },

  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 4, marginTop: 6 },
  button: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 6,
    paddingVertical: 8,
    borderBottomWidth: 2,
    borderColor: 'transparent',
    justifyContent: 'center',
  },
  selected: { borderColor: palette.pine },
  pressed: { backgroundColor: palette.cardTint },
  buttonText: { color: palette.pine, fontSize: 14.5, fontWeight: '600' },
  buttonTextSelected: { color: palette.ink },

  eyebrow: { ...typeScale.eyebrow, color: palette.muted, marginBottom: 4 },
  sectionTitle: { ...typeScale.eyebrow, color: palette.muted, marginTop: 22, marginBottom: 6 },
  heading: { color: palette.ink, fontSize: 17, fontWeight: '600' },
  detail: { color: palette.muted, fontFamily: fontMono, fontSize: 13, marginTop: 4, fontVariant: ['tabular-nums'] },
  reminderMeta: { color: palette.pine, fontSize: 12.5, fontWeight: '600', marginTop: 4 },
  error: { color: palette.danger, fontSize: 14, marginVertical: 8 },

  hairlineList: { marginTop: 6 },
  card: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: palette.lineSoft, paddingVertical: 12 },
  previewCard: {
    backgroundColor: palette.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    padding: 16,
    marginTop: 14,
  },
  noticeCard: {
    backgroundColor: palette.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
    padding: 12,
    marginVertical: 8,
  },
  calcWrap: { gap: 10 },
  calcResult: { color: palette.ink, fontFamily: fontMono, fontSize: 22, fontWeight: '600', marginTop: 4 },
  btnSpace: { marginTop: 12 },

  field: { marginBottom: 10 },
  fieldLabel: { color: palette.muted, fontSize: 12.5, fontWeight: '500', marginBottom: 4 },
  input: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: palette.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    borderRadius: radius.sm,
    color: palette.ink,
    fontSize: 16,
  },
});

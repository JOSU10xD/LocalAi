import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import type { MemoryStore } from '../services/memoryStore';
import { radius, typeScale, useThemedStyles, type Palette } from '../theme';
import { DaybookAction } from './Daybook';
import { ModelSheet } from './ModelSheet';

export function MemorySheet({ memory, onChange, onClose }: {
  memory: MemoryStore; onChange: () => void; onClose: () => void;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const [entries, setEntries] = useState(() => memory.list());
  const [edit, setEdit] = useState<{ id?: string; text: string }>();
  const [error, setError] = useState('');

  const action = (label: string, press: () => void, destructive = false) => (
    <Pressable accessibilityRole="button" style={({ pressed }) => [styles.target, pressed && styles.pressed]} onPress={press}>
      <Text style={[styles.action, destructive && styles.destructive]}>{label}</Text>
    </Pressable>
  );

  const write = (operation: () => void) => {
    try {
      operation();
      onChange();
      setEntries(memory.list());
      setEdit(undefined);
      setError('');
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update memory.');
    }
  };

  return (
    <ModelSheet open avoidKeyboard title="Memory" description="Facts saved locally on this device to personalize replies." onClose={onClose}>
      {edit ? (
        <View style={styles.editor}>
          <TextInput
            accessibilityLabel="Memory text"
            placeholder="What should Verdant remember?"
            placeholderTextColor={palette.faint}
            multiline
            maxLength={4000}
            value={edit.text}
            onChangeText={text => setEdit({ ...edit, text })}
            style={styles.input}
          />
          <DaybookAction label="Save memory" primary onPress={() => write(() => { memory.save(edit.text, edit.id); })} />
          {action('Cancel edit', () => { setEdit(undefined); setError(''); })}
        </View>
      ) : (
        <>
          <DaybookAction label="+ Add note" accessibilityLabel="Add note" onPress={() => setEdit({ text: '' })} />
          {!entries.length && (
            <View style={styles.empty}>
              <Text style={styles.eyebrow}>Empty</Text>
              <Text style={styles.source}>Saved notes and remembered messages appear here.</Text>
            </View>
          )}
          {entries.map(entry => (
            <View key={entry.id} style={styles.entry}>
              <Text selectable style={styles.text}>{entry.text}</Text>
              {entry.source && <Text style={styles.source}>From {entry.source}</Text>}
              <View style={styles.actions}>
                {action('Edit', () => setEdit(entry))}
                {action('Delete', () => Alert.alert('Delete this memory?', undefined, [
                  { text: 'Keep', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => write(() => memory.remove(entry.id)) },
                ]), true)}
              </View>
            </View>
          ))}
        </>
      )}
      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    </ModelSheet>
  );
}

const makeStyles = (color: Palette) => StyleSheet.create({
  editor: { gap: 10 },
  input: {
    color: color.ink,
    backgroundColor: color.card,
    borderColor: color.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    padding: 14,
    minHeight: 108,
    fontSize: 16,
    lineHeight: 23,
    textAlignVertical: 'top',
  },
  eyebrow: { ...typeScale.eyebrow, color: color.muted, marginBottom: 4 },
  empty: { paddingVertical: 16, borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.lineSoft },
  entry: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: color.lineSoft, paddingVertical: 14 },
  text: { color: color.ink, fontSize: 16, lineHeight: 23 },
  source: { color: color.muted, fontSize: 13.5, marginTop: 6 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, marginTop: 4 },
  target: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 2 },
  pressed: { opacity: 0.72 },
  action: { color: color.pine, fontSize: 14.5, fontWeight: '600' },
  destructive: { color: color.danger },
  error: { color: color.danger, fontSize: 14, marginTop: 8 },
});

import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import type { SessionAccess } from '../services/storage';
import { fontMono, radius, typeScale, useThemedStyles, type Palette } from '../theme';
import { ModelSheet } from './ModelSheet';

type SessionPage = ReturnType<SessionAccess['page']>;

export function SessionSheet({ sessions, active, workspace, crossChat, busy, onRecall, onSelect, onTemporary,
  onWorkspace, onCreateWorkspace, onClear, onDelete, onClose }: {
  sessions: SessionAccess;
  active?: string;
  workspace: string | null;
  crossChat: boolean;
  busy: boolean;
  onRecall: (enabled: boolean) => void;
  onSelect: (id?: string) => void;
  onTemporary: () => void;
  onWorkspace: (id: string | null) => void;
  onCreateWorkspace: (title: string) => void;
  onClear: () => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const getPage = (cursor: SessionPage['next']): SessionPage => {
    try {
      return sessions.page(cursor, workspace);
    } catch {
      Alert.alert('Could not read saved chats');
      return { items: [], next: null };
    }
  };
  const [page, setPage] = useState(() => getPage(null));
  const [workspaceName, setWorkspaceName] = useState<string>();
  const [workspaceError, setWorkspaceError] = useState('');
  const [showWorkspaces, setShowWorkspaces] = useState(false);
  const [workspaces] = useState(() => sessions.workspaces());

  return (
    <ModelSheet open avoidKeyboard title="History" onClose={onClose}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: showWorkspaces }}
        style={({ pressed }) => [styles.workspacePill, pressed && styles.pressed]}
        onPress={() => setShowWorkspaces(!showWorkspaces)}>
        <Text style={styles.eyebrow}>Workspace</Text>
        <Text style={styles.workspace}>
          {workspaces.find(entry => entry.id === workspace)?.title ?? 'Personal'}  {showWorkspaces ? '⌃' : '⌄'}
        </Text>
      </Pressable>

      {showWorkspaces && (
        <View style={styles.workspaceDrawer}>
          {workspaces.map(entry => (
            <Pressable
              key={entry.id ?? 'personal'}
              accessibilityRole="button"
              accessibilityState={{ selected: entry.id === workspace }}
              disabled={busy}
              style={({ pressed }) => [styles.drawerRow, entry.id === workspace && styles.selected, pressed && styles.pressed]}
              onPress={() => onWorkspace(entry.id)}>
              <Text style={[styles.label, entry.id === workspace && styles.labelActive]}>{entry.title}</Text>
              {entry.id === workspace && <Text style={styles.check}>✓</Text>}
            </Pressable>
          ))}
          {workspaceName !== undefined && (
            <TextInput
              value={workspaceName}
              onChangeText={setWorkspaceName}
              maxLength={80}
              accessibilityLabel="Workspace name"
              placeholder="Workspace name"
              placeholderTextColor={palette.faint}
              style={styles.field}
            />
          )}
          <Pressable
            accessibilityRole="button"
            style={styles.action}
            disabled={busy}
            onPress={() => {
              if (workspaceName === undefined) setWorkspaceName('');
              else {
                try { onCreateWorkspace(workspaceName); }
                catch (error) { setWorkspaceError(error instanceof Error ? error.message : 'Could not create the workspace.'); }
              }
            }}>
            <Text style={styles.actionText}>{workspaceName === undefined ? '+ New workspace' : 'Create workspace'}</Text>
          </Pressable>
          {!!workspaceError && <Text accessibilityLiveRegion="polite" style={styles.error}>{workspaceError}</Text>}
        </View>
      )}

      <View style={styles.actions}>
        <Pressable
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Start a new chat"
          style={({ pressed }) => [styles.primaryBtn, busy && styles.disabled, pressed && styles.pressed]}
          onPress={() => onSelect()}>
          <Text style={styles.newChatText}>New chat</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          style={({ pressed }) => [styles.secondaryBtn, busy && styles.disabled, pressed && styles.pressed]}
          onPress={onTemporary}>
          <Text style={styles.actionText}>Temporary chat</Text>
        </Pressable>
      </View>

      {!active && (
        <Pressable accessibilityRole="button" disabled={busy} style={styles.action} onPress={onClear}>
          <Text style={styles.actionText}>Clear temporary chat</Text>
        </Pressable>
      )}

      <Text accessibilityRole="header" style={styles.heading}>Recent conversations</Text>
      {!page.items.length && <Text style={styles.meta}>Conversations you save appear here.</Text>}

      {page.items.map(({ id, title, updatedAt }) => (
        <View key={id} style={[styles.row, id === active && styles.selected]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: id === active }}
            style={styles.chat}
            disabled={busy && id !== active}
            onPress={() => onSelect(id)}>
            <Text style={[styles.label, id === active && styles.labelActive]} numberOfLines={1}>{title}</Text>
            <Text style={styles.meta}>
              {new Date(updatedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Delete ${title}`}
            style={({ pressed }) => [styles.delete, pressed && styles.pressed]}
            onPress={() => {
              Alert.alert('Delete chat?', title, [
                { text: 'Keep', style: 'cancel' },
                {
                  text: 'Delete', style: 'destructive', onPress: () => {
                    onDelete(id);
                    setPage(getPage(null));
                  },
                },
              ]);
            }}>
            <Text style={styles.deleteText}>Delete</Text>
          </Pressable>
        </View>
      ))}

      {!!page.next && (
        <Pressable
          accessibilityRole="button"
          style={styles.action}
          onPress={() => {
            const next = getPage(page.next);
            const seen = new Set(page.items.map(item => item.id));
            setPage({ items: [...page.items, ...next.items.filter(item => !seen.has(item.id))], next: next.next });
          }}>
          <Text style={styles.actionText}>More chats</Text>
        </Pressable>
      )}

      <Text accessibilityRole="header" style={styles.heading}>Recall</Text>
      <Pressable
        accessibilityRole="switch"
        accessibilityLabel="Recall across chats"
        accessibilityState={{ checked: crossChat }}
        style={styles.setting}
        onPress={() => onRecall(!crossChat)}>
        <Text style={styles.label}>Recall across chats</Text>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Switch value={crossChat} trackColor={{ true: palette.pine }} />
        </View>
      </Pressable>
    </ModelSheet>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  workspacePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: palette.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  workspaceDrawer: {
    marginTop: 8,
    backgroundColor: palette.card,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  drawerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
    paddingHorizontal: 4,
  },
  check: { color: palette.pine, fontSize: 16, fontWeight: '700' },
  eyebrow: { ...typeScale.eyebrow, color: palette.muted },
  workspace: { color: palette.pine, fontSize: 15.5, fontWeight: '600' },
  setting: {
    minHeight: 54,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: palette.lineSoft,
  },
  label: { color: palette.ink, fontSize: 15.5, flexShrink: 1 },
  labelActive: { color: palette.pine, fontWeight: '600' },
  action: { minHeight: 44, justifyContent: 'center' },
  actionText: { color: palette.pine, fontSize: 15, fontWeight: '600' },
  heading: { ...typeScale.eyebrow, color: palette.muted, marginTop: 22, marginBottom: 10 },
  meta: { color: palette.muted, fontFamily: fontMono, fontSize: 12, marginTop: 3, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', gap: 10, marginTop: 14 },
  primaryBtn: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    backgroundColor: palette.pine,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtn: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 16,
    borderRadius: radius.md,
    backgroundColor: palette.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newChatText: { color: palette.onAccent, fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.78 },
  field: {
    color: palette.ink,
    backgroundColor: palette.paper,
    borderColor: palette.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 44,
    marginTop: 8,
  },
  error: { color: palette.danger, fontSize: 13.5, marginBottom: 6 },
  disabled: { opacity: 0.45 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopColor: palette.lineSoft,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  selected: { backgroundColor: palette.mintSoft },
  chat: { flex: 1, minHeight: 54, paddingHorizontal: 6, paddingVertical: 10, justifyContent: 'center' },
  delete: { minHeight: 44, minWidth: 52, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'flex-end' },
  deleteText: { color: palette.danger, fontSize: 13.5, fontWeight: '500' },
});

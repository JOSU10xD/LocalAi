import React, { useMemo, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { DocumentLibrary, IMD_BULLETIN, type Evidence } from '../services/documents';
import { fontMono, radius, typeScale, useThemedStyles, type Palette } from '../theme';
import { DaybookAction, DaybookPage } from './Daybook';
import { FolioIcon } from './FolioIcon';
import { FolioSurface } from './FolioSurface';
import { NocturneThumbnail } from './NocturneThumbnail';
import { useTactile } from './motion';
import { ModelSheet } from './ModelSheet';

export function DocumentSheet({ library, citation, inline, onMenu, onAsk, onRemove, onClose, onMemory, onSettings }: {
  library: DocumentLibrary;
  citation?: string;
  inline?: boolean;
  onMenu?: () => void;
  onAsk: (question: string) => void;
  onRemove: () => void;
  onClose: () => void;
  onMemory?: () => void;
  onSettings?: () => void;
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const tactile = useTactile();
  const [selected, setSelected] = useState<Evidence | null>(() => citation ? library.citation(citation) : null);
  const [snapshot, setSnapshot] = useState<string>();
  const [sources, setSources] = useState(() => library.list());
  const [url, setUrl] = useState('');
  const [date, setDate] = useState('');
  const [search, setSearch] = useState('');
  const [filterKind, setFilterKind] = useState<'all' | 'notes' | 'web'>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [query, setQuery] = useState('');
  const [noting, setNoting] = useState(false);
  const [noteTitle, setNoteTitle] = useState('');
  const [note, setNote] = useState('');
  const [panel, setPanel] = useState<'index' | 'add' | 'ask'>('index');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(citation && !selected ? 'This evidence was deleted.' : '');
  const source = sources.find(entry => entry.id === snapshot);

  const back = () => {
    setFeedback('');
    if (selected) setSelected(null);
    else if (snapshot) setSnapshot(undefined);
    else setPanel('index');
  };

  const run = async (task: () => Promise<string | null>) => {
    if (busy) return;
    setBusy(true);
    setFeedback('');
    try {
      const id = await task();
      if (id) {
        setSources(library.list());
        setPanel('index');
        setSnapshot(id);
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not read the document.');
    } finally { setBusy(false); }
  };

  const field = (label: string, value: string, update: (text: string) => void) => (
    <TextInput
      style={styles.field}
      accessibilityLabel={label}
      placeholder={label}
      autoCapitalize={panel === 'ask' ? 'sentences' : 'none'}
      autoCorrect={panel === 'ask'}
      maxLength={2048}
      placeholderTextColor={palette.faint}
      value={value}
      onChangeText={update}
    />
  );

  const deleteSource = () => {
    if (!source) return;
    Alert.alert('Delete this snapshot?', source.title, [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Delete', style: 'destructive', onPress: () => {
          try { library.remove(source.id); onRemove(); setSources(library.list()); setSnapshot(undefined); }
          catch (error) { setFeedback(error instanceof Error ? error.message : 'Could not delete the snapshot.'); }
        },
      },
    ]);
  };

  const visibleSources = useMemo(() => {
    return sources.filter(entry => {
      if (filterKind === 'web' && !entry.url) return false;
      if (filterKind === 'notes' && entry.url) return false;
      if (!search.trim()) return true;
      return entry.title.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase());
    });
  }, [filterKind, search, sources]);

  const localNoteCount = useMemo(() => sources.filter(s => !s.url).length, [sources]);
  const webSourceCount = useMemo(() => sources.filter(s => !!s.url).length, [sources]);

  const title = selected?.title ?? source?.title ?? (panel === 'add' ? 'Add source' : panel === 'ask' ? 'Ask Library' : 'Library');
  const index = !selected && !snapshot && panel === 'index';

  const content = (
    <>
      {!index && <DaybookAction label={selected && snapshot ? '‹ Passages' : '‹ Library'} onPress={back} disabled={busy} />}
      {selected ? (
        <View style={styles.readerBlock}>
          <Text style={styles.meta}>{selected.locator}{selected.effective ? ` · ${selected.effective}` : ''}</Text>
          {selected.url && <Text selectable style={styles.url}>{selected.url}</Text>}
          <Text selectable style={styles.evidence}>{selected.text}</Text>
        </View>
      ) : source ? (
        <>
          <Text style={styles.meta}>
            {source.effective ? `Source date ${source.effective} · ` : ''}Checked {new Date(source.checked).toLocaleString()}
          </Text>
          {source.url && <Text selectable style={styles.url}>{source.url}</Text>}
          <View style={styles.cardList}>
            {library.excerpts(source.id).map(part => (
              <Pressable
                key={part.id}
                accessibilityRole="button"
                onPress={() => setSelected(part)}
                style={({ pressed }) => [pressed && styles.pressedFade]}>
                <FolioSurface borderRadius={radius.md} tone="card" style={styles.materialCard}>
                  <View style={styles.passageBody}>
                    <Text style={styles.entryTitle}>{part.locator}</Text>
                    <Text style={styles.meta} numberOfLines={2}>{part.text}</Text>
                  </View>
                </FolioSurface>
              </Pressable>
            ))}
          </View>
          {source.url && <DaybookAction label="Refresh this source" onPress={() => run(() => library.refresh(source.url!))} disabled={busy} />}
          <Pressable accessibilityRole="button" style={styles.delete} disabled={busy} onPress={deleteSource}>
            <Text style={styles.danger}>Delete snapshot</Text>
          </Pressable>
        </>
      ) : panel === 'add' ? (
        <View style={styles.panelBlock}>
          {field('Source date (YYYY-MM-DD, optional)', date, setDate)}
          <DaybookAction
            label={Platform.OS === 'ios' ? 'Import file or knowledge pack' : 'Import TXT, Markdown or PDF'}
            primary
            onPress={() => run(() => library.pick(date.trim()))}
            disabled={busy}
          />
          {noting ? (
            <View style={styles.notePanel}>
              {field('Note title (optional)', noteTitle, setNoteTitle)}
              <TextInput
                style={[styles.field, styles.note]}
                accessibilityLabel="Source text"
                placeholder="Paste source text"
                placeholderTextColor={palette.faint}
                value={note}
                multiline
                maxLength={120000}
                onChangeText={setNote}
              />
              <View style={styles.actions}>
                <DaybookAction
                  label="Save to Library"
                  disabled={busy || !note.trim()}
                  onPress={() => run(async () => {
                    const id = await library.paste(note, noteTitle, date.trim());
                    setNoting(false); setNoteTitle(''); setNote('');
                    return id;
                  })}
                />
                <DaybookAction label="Cancel note" onPress={() => setNoting(false)} disabled={busy} />
              </View>
            </View>
          ) : (
            <DaybookAction label="Paste a note" onPress={() => setNoting(true)} disabled={busy} />
          )}
          <View style={styles.divider} />
          {field('Public HTTPS document URL', url, setUrl)}
          <DaybookAction label="Fetch this URL" disabled={busy || !url.trim()} onPress={() => run(() => library.refresh(url, date.trim()))} />
          <DaybookAction label="Refresh official IMD bulletin" disabled={busy} onPress={() => run(() => library.refresh(IMD_BULLETIN))} />
        </View>
      ) : panel === 'ask' ? (
        <View style={styles.panelBlock}>
          {field('Question for local documents', query, setQuery)}
          <DaybookAction label="Ask documents" primary disabled={!query.trim() || busy} onPress={() => onAsk(query.trim())} />
        </View>
      ) : (
        <>
          {/* 3-Tab Segment Pill: Materials | Memory | Settings */}
          <View style={styles.topPills}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: true }}
              onPress={() => tactile('selection')}
              style={[styles.topPill, styles.topPillActive]}>
              <FolioIcon name="layers" size={14} color={palette.onAccent} weight="semibold" />
              <Text style={[styles.topPillText, styles.topPillTextActive]}>Materials</Text>
            </Pressable>
            {onMemory && (
              <Pressable
                accessibilityRole="button"
                onPress={() => { tactile('selection'); onMemory(); }}
                style={({ pressed }) => [styles.topPill, pressed && styles.pressedFade]}>
                <FolioIcon name="memory" size={14} color={palette.inkSoft} />
                <Text style={styles.topPillText}>Memory</Text>
              </Pressable>
            )}
            {onSettings && (
              <Pressable
                accessibilityRole="button"
                onPress={() => { tactile('selection'); onSettings(); }}
                style={({ pressed }) => [styles.topPill, pressed && styles.pressedFade]}>
                <FolioIcon name="settings" size={14} color={palette.inkSoft} />
                <Text style={styles.topPillText}>Settings</Text>
              </Pressable>
            )}
          </View>

          {/* Search Materials Bar */}
          <FolioSurface borderRadius={radius.md} tone="card" style={styles.searchSurface}>
            <View style={styles.searchRow}>
              <FolioIcon name="search" size={16} color={palette.muted} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder="Search materials"
                placeholderTextColor={palette.faint}
                accessibilityLabel="Search library"
                style={styles.searchInput}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Filter materials"
                onPress={() => { tactile('selection'); setShowFilters(v => !v); }}
                style={styles.filterBtn}>
                <FolioIcon name="sliders" size={16} color={showFilters || filterKind !== 'all' ? palette.pine : palette.muted} />
              </Pressable>
            </View>
          </FolioSurface>

          {showFilters && (
            <View style={styles.filterRow}>
              {(['all', 'notes', 'web'] as const).map(kind => {
                const selectedFilter = filterKind === kind;
                const label = kind === 'all' ? 'All' : kind === 'notes' ? 'Local & Notes' : 'Web Snapshots';
                return (
                  <Pressable
                    key={kind}
                    accessibilityRole="button"
                    accessibilityState={{ selected: selectedFilter }}
                    onPress={() => { tactile('selection'); setFilterKind(kind); }}
                    style={[styles.filterChip, selectedFilter && styles.filterChipActive]}>
                    <Text style={[styles.filterChipText, selectedFilter && styles.filterChipTextActive]}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {/* Materials Cards */}
          <View style={styles.cardList}>
            {visibleSources.map(item => (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => { tactile('selection'); setSnapshot(item.id); }}
                style={({ pressed }) => [pressed && styles.pressedFade]}>
                <FolioSurface borderRadius={radius.md} tone="card" style={styles.materialCard}>
                  <NocturneThumbnail seed={item.id + item.title} size={44} />
                  <View style={styles.entryBody}>
                    <Text style={styles.entryTitle} numberOfLines={1}>{item.title}</Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {item.url ? 'WEB' : 'LOCAL'} · {item.effective ?? new Date(item.checked).toLocaleDateString()}
                    </Text>
                  </View>
                  <FolioIcon name="more" size={16} color={palette.muted} />
                </FolioSurface>
              </Pressable>
            ))}
            {!visibleSources.length && (
              <FolioSurface borderRadius={radius.md} tone="card" style={styles.emptyCard}>
                <Text style={styles.entryTitle}>{sources.length ? 'No matching materials' : 'No materials yet'}</Text>
                <Text style={styles.meta}>
                  {sources.length
                    ? 'Try clearing your search or switching filters.'
                    : 'Import a PDF, Markdown file, or paste a note to ground answers offline.'}
                </Text>
              </FolioSurface>
            )}
          </View>

          {/* Collections / Real Source Groupings */}
          <Text style={styles.collectionsHeading}>Collections</Text>
          <View style={styles.collectionRow}>
            <Pressable
              accessibilityRole="button"
              onPress={() => { tactile('selection'); setFilterKind(filterKind === 'notes' ? 'all' : 'notes'); }}
              style={({ pressed }) => [styles.collectionBtn, pressed && styles.pressedFade]}>
              <FolioSurface borderRadius={radius.md} tone="card" style={styles.collectionCard}>
                <View style={styles.collectionTop}>
                  <FolioIcon name="folder" size={18} color={palette.inkSoft} />
                  <FolioIcon name="chevron-right" size={14} color={palette.muted} />
                </View>
                <Text style={styles.collectionTitle}>Files &amp; Notes</Text>
                <Text style={styles.meta}>{localNoteCount} {localNoteCount === 1 ? 'item' : 'items'}</Text>
              </FolioSurface>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              onPress={() => { tactile('selection'); setPanel('ask'); }}
              style={({ pressed }) => [styles.collectionBtn, pressed && styles.pressedFade]}>
              <FolioSurface borderRadius={radius.md} tone="card" style={styles.collectionCard}>
                <View style={styles.collectionTop}>
                  <FolioIcon name="search" size={18} color={palette.inkSoft} />
                  <FolioIcon name="chevron-right" size={14} color={palette.muted} />
                </View>
                <Text style={styles.collectionTitle}>Ask Library</Text>
                <Text style={styles.meta}>
                  {webSourceCount > 0 ? `${webSourceCount} web · ` : ''}{sources.length} indexed
                </Text>
              </FolioSurface>
            </Pressable>
          </View>
        </>
      )}
      {!!feedback && <Text accessibilityLiveRegion="polite" style={styles.danger}>{feedback}</Text>}
      {busy && <Text accessibilityLiveRegion="polite" style={styles.meta}>Reading source…</Text>}
    </>
  );

  if (!inline) {
    return <ModelSheet open avoidKeyboard title={title} onClose={onClose}>{content}</ModelSheet>;
  }

  return (
    <View style={styles.inlineWrap}>
      <DaybookPage
        title={title}
        onMenu={onMenu}
        accessory={(
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Ask documents"
            onPress={() => { tactile('selection'); setPanel(panel === 'ask' ? 'index' : 'ask'); }}
            style={({ pressed }) => [styles.circleBtnWrap, pressed && styles.pressedFade]}>
            <FolioSurface borderRadius={19} tone="card" style={styles.circleBtn}>
              <FolioIcon name="more" size={18} color={palette.ink} />
            </FolioSurface>
          </Pressable>
        )}>
        {content}
      </DaybookPage>

      {index && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add source"
          onPress={() => { tactile('light'); setPanel('add'); }}
          style={({ pressed }) => [styles.fab, pressed && styles.pressedFade]}>
          <FolioIcon name="plus" size={16} color={palette.onAccent} weight="semibold" />
          <Text style={styles.fabText}>Add</Text>
        </Pressable>
      )}
    </View>
  );
}

const makeStyles = (color: Palette) => StyleSheet.create({
  inlineWrap: { flex: 1 },
  circleBtnWrap: { borderRadius: 19 },
  circleBtn: {
    width: 38,
    height: 38,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
  },

  topPills: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  topPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: radius.pill,
    backgroundColor: color.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  topPillActive: {
    backgroundColor: color.pine,
    borderColor: color.pine,
  },
  topPillText: { color: color.inkSoft, fontSize: 13.5, fontWeight: '600' },
  topPillTextActive: { color: color.onAccent },

  searchSurface: {
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    marginBottom: 12,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 13,
    minHeight: 44,
  },
  searchInput: { flex: 1, color: color.ink, fontSize: 15, paddingVertical: 8 },
  filterBtn: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },

  filterRow: { flexDirection: 'row', gap: 8, marginBottom: 12, flexWrap: 'wrap' },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: color.paperDeep,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.lineSoft,
  },
  filterChipActive: { backgroundColor: color.mintSoft, borderColor: color.pine },
  filterChipText: { color: color.muted, fontSize: 12.5, fontWeight: '600' },
  filterChipTextActive: { color: color.pine },

  cardList: { gap: 10 },
  materialCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  passageBody: { flex: 1 },
  emptyCard: {
    padding: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  entryBody: { flex: 1 },
  entryTitle: { color: color.ink, fontSize: 15.5, fontWeight: '600', flexShrink: 1 },
  meta: { color: color.muted, fontFamily: fontMono, fontSize: 12, marginTop: 3, fontVariant: ['tabular-nums'] },

  collectionsHeading: { ...typeScale.heading, color: color.ink, marginTop: 20, marginBottom: 10 },
  collectionRow: { flexDirection: 'row', gap: 10, paddingBottom: 56 },
  collectionBtn: { flex: 1 },
  collectionCard: {
    padding: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    minHeight: 94,
    justifyContent: 'space-between',
  },
  collectionTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  collectionTitle: { color: color.ink, fontSize: 15, fontWeight: '600', marginTop: 10 },

  fab: {
    position: 'absolute',
    right: 18,
    bottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: radius.pill,
    backgroundColor: color.pine,
    ...Platform.select({
      ios: { shadowColor: color.shadow, shadowOffset: { width: 0, height: 6 }, shadowOpacity: 0.9, shadowRadius: 14 },
      web: { boxShadow: `0 6px 18px ${color.shadow}` } as object,
      default: { elevation: 6 },
    }),
  },
  fabText: { color: color.onAccent, fontSize: 15, fontWeight: '700' },

  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 20, marginTop: 6 },
  panelBlock: { marginTop: 8, gap: 6 },
  notePanel: { marginTop: 6 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: color.lineSoft, marginVertical: 10 },
  pressedFade: { opacity: 0.78 },
  url: { color: color.pine, fontSize: 13, marginTop: 6 },
  readerBlock: { marginTop: 8 },
  evidence: { color: color.ink, marginTop: 16, fontSize: 16, lineHeight: 25 },
  danger: { color: color.danger, fontSize: 14.5, fontWeight: '600', marginTop: 8 },
  delete: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 8 },
  field: {
    color: color.ink,
    backgroundColor: color.card,
    fontSize: 15.5,
    minHeight: 46,
    borderRadius: radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    paddingHorizontal: 13,
    paddingVertical: 10,
    marginTop: 6,
    marginBottom: 8,
  },
  note: { minHeight: 112, textAlignVertical: 'top' },
});

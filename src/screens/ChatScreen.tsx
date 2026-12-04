import React, { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Alert,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  PanResponder,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { AgentOrchestrator, type StreamCallbacks, type ToolCard } from '../agent/orchestrator';
import { createDebugEngine, longDaybookChat, seedDaybook } from '../agent/debugFixture';
import { routeIntent } from '../agent/intent';
import { PERSONAS, type PersonaMode } from '../agent/personas';
import { AVAILABLE_MODELS, getModelById } from '../models';
import { llamaEngine } from '../services/llama';
import { savePersona, saveSection, type AgendaServices, type SessionAccess } from '../services/storage';
import { displayAgenda, fieldsFor, type AgendaItem } from '../services/agenda';
import { proposeAgendaFields } from '../services/chatCommands';
import { answerDocuments, type DocumentLibrary } from '../services/documents';
import { useAppearance, useThemedStyles, type Palette, type WaveOrigin } from '../theme';
import { ChatHeader } from '../components/ChatHeader';
import { ChatInput } from '../components/ChatInput';
import { ChatTranscript } from '../components/ChatTranscript';
import { ModelRow, ModelSheet } from '../components/ModelSheet';
import { PersonaChips } from '../components/PersonaChips';
import { SessionSheet } from '../components/SessionSheet';
import { AgendaSheet, type ChatAgendaRequest } from '../components/AgendaSheet';
import { DocumentSheet } from '../components/DocumentSheet';
import { AppearanceSheet } from '../components/AppearanceSheet';
import { MemorySheet } from '../components/MemorySheet';
import { ToolCardView } from '../components/ToolCard';
import { useVisionAttachment } from '../components/useVisionAttachment';
import { mediaModule, removeVisionPhoto } from '../services/nativeDocuments';
import type { MemoryStore } from '../services/memoryStore';
import { DaybookAction, DaybookTabs, TodayPage, type DaybookSection } from '../components/Daybook';
import { AtmosphericBackground } from '../components/AtmosphericBackground';
import { SidebarDrawer } from '../components/SidebarDrawer';

interface Props {
  modelId: string;
  modelPath: string;
  fixture?: boolean;
  initialSection?: DaybookSection;
  orchestrator: AgentOrchestrator;
  sessions: SessionAccess;
  agenda: AgendaServices;
  documents: DocumentLibrary;
  memory: MemoryStore;
  crossChat: boolean;
  onRecallChange: (enabled: boolean) => void;
  downloadStatus?: string;
  downloadDetails?: ReactNode;
  onSelectModel: (id: string) => Promise<'selected' | 'download' | undefined>;
  onDeleteModel: () => void;
}

export function ChatScreen({ modelId, modelPath, fixture, initialSection = 'Today', orchestrator, sessions, agenda, documents, memory, crossChat, onRecallChange,
  downloadStatus, downloadDetails, onSelectModel, onDeleteModel }: Props) {
  const { styles } = useThemedStyles(makeStyles);
  const { preference, apply } = useAppearance();
  const [persona, setPersona] = useState<PersonaMode>(() => orchestrator.getMode());
  const [engineReady, setEngineReady] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [memoryPaused, setMemoryPaused] = useState(false);
  const [contextLimit, setContextLimit] = useState<number>();
  const [memorySize, setMemorySize] = useState<number>();
  const context = Math.min(getModelById(modelId).context, contextLimit ?? Infinity,
    memorySize && memorySize < 4096 ? 2048 : Infinity);
  const [lastTps, setLastTps] = useState<number | null>(null);
  const [section, setSection] = useState<DaybookSection>(initialSection);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [suggestion, setSuggestion] = useState<{ text: string }>();
  const [settings, setSettings] = useState<'main' | 'models' | 'download' | 'appearance'>();
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [agendaOpen, setAgendaOpen] = useState(false);
  const [agendaRequest, setAgendaRequest] = useState<ChatAgendaRequest>();
  const [editingEvent, setEditingEvent] = useState<AgendaItem>();
  const [docsOpen, setDocsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [citation, setCitation] = useState<string>();
  const openCitation = useCallback((id: string) => { Keyboard.dismiss(); setCitation(id); setDocsOpen(true); }, []);
  const [activeSession, setActiveSession] = useState(() => orchestrator.sessionId);
  const [workspace, setWorkspace] = useState(() => orchestrator.sessionId ? sessions.workspaceFor(orchestrator.sessionId) : sessions.currentWorkspace());
  const projector = __DEV__ && !fixture && Platform.OS === 'ios' ? getModelById(modelId).projector : undefined;
  const vision = useVisionAttachment(projector, activeSession);
  const [temporary, setTemporary] = useState(() => !orchestrator.sessionId);
  const [temporaryKey, setTemporaryKey] = useState(0);
  // True for the whole generation (not just before the first token) so the
  // stop button stays visible until streaming actually finishes.
  const [busy, setBusy] = useState(false);
  const ios = Platform.OS === 'ios';
  const supportsKeyboardAvoidance = ios || Platform.OS === 'android';
  const { bottom } = useSafeAreaInsets();
  const [keyboardVisible, setKeyboardVisible] = useState(() => supportsKeyboardAvoidance && Keyboard.isVisible());
  const showSection = useCallback((next: DaybookSection) => {
    Keyboard.dismiss();
    setSection(next);
    saveSection(next, fixture).catch(() => {});
  }, [fixture]);
  const invalidateRecall = useCallback(() => orchestrator.invalidateRecall(), [orchestrator]);
  const openAgenda = useCallback((item?: AgendaItem) => {
    Keyboard.dismiss();
    setAgendaRequest(undefined);
    setEditingEvent(item);
    setAgendaOpen(true);
  }, []);
  const renderCard = useCallback((card: ToolCard) => (
    <ToolCardView card={card} commands={agenda.commands} onEditEvent={openAgenda} />
  ), [agenda.commands, openAgenda]);
  const remember = useCallback((messageId: string) => {
    const id = orchestrator.sessionId;
    if (!id) return;
    Alert.alert('Remember this message?', 'The message will appear in Memory.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remember', onPress: () => {
        try {
          Alert.alert(memory.remember(id, messageId) ? 'Saved to Memory' : 'Already in Memory');
        } catch {
          Alert.alert('Could not remember the message');
        }
      } },
    ]);
  }, [memory, orchestrator]);

  useEffect(() => orchestrator.subscribe((messages, streaming) => {
    if (streaming) return;
    setActiveSession(orchestrator.sessionId);
    const last = [...messages].reverse().find(m => m.role === 'assistant' && m.tokPerSec);
    setLastTps(last?.tokPerSec ?? null);
  }), [orchestrator]);

  useEffect(() => {
    let active = true;
    const inspect = async () => {
      let size = 0;
      if (ios && !fixture && modelPath) {
        try { size = await mediaModule().deviceMemoryMegabytes?.() ?? 0; }
        catch { /* The current build may not support the memory hint. */ }
      }
      if (active) setMemorySize(size);
    };
    inspect();
    return () => { active = false; };
  }, [fixture, ios, modelPath]);

  useEffect(() => {
    if (!supportsKeyboardAvoidance) return;
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, [ios, supportsKeyboardAvoidance]);

  useEffect(() => {
    if (__DEV__ && fixture) {
      orchestrator.attachEngine(createDebugEngine());
      setEngineReady(true);
      return;
    }
    let active = true;
    setEngineReady(false);
    setEngineError(null);
    orchestrator.detachEngine();
    if (!modelPath || memoryPaused || memorySize === undefined) return;
    llamaEngine.load({ modelPath, nCtx: context }).then(() => {
      if (!active) return;
      orchestrator.attachEngine(llamaEngine, context);
      setEngineReady(true);
    }).catch(e => {
      if (active) setEngineError(String(e?.message ?? e));
    });
    return () => { active = false; };
  }, [context, fixture, modelPath, memoryPaused, memorySize, orchestrator]);

  useEffect(() => {
    if (!ios || fixture || !modelPath) return;
    const subscription = AppState.addEventListener('memoryWarning', () => {
      setMemoryPaused(true);
      setContextLimit(previous => Math.max(2048, Math.floor((previous ?? context) / 2)));
      setEngineReady(false);
      orchestrator.stop();
      llamaEngine.release().catch(() => {});
    });
    return () => subscription.remove();
  }, [context, fixture, ios, modelPath, orchestrator]);

  const send = useCallback(
    (text: string) => {
      const intent = vision.input ? { kind: 'chat' } as const : routeIntent(text);
      if (busy || orchestrator.isGenerating) return false;
      if (!engineReady && intent.kind === 'chat') {
        Alert.alert('Model unavailable', modelPath ? 'The model must finish loading before you can ask this.'
          : 'Download a model for general chat. Local tools work without one.',
        modelPath ? undefined : [{ text: 'Cancel', style: 'cancel' }, { text: 'Choose model', onPress: () => setSettings('models') }]);
        return false;
      }
      const command = intent.kind === 'command' ? intent.request : undefined;
      const sessionId = orchestrator.sessionId;
      let localReply: StreamCallbacks['localReply'];
      if (command?.command === 'theme.accent' || command?.command === 'theme.undo') {
        const origin = sessionId ? { kind: 'chat', sessionId } as const : { kind: 'manual' } as const;
        localReply = () => {
          const result = agenda.commands.execute(command, origin);
          if (result.status === 'result') {
            apply(result.value);
            return command.command === 'theme.undo' ? 'Restored the previous appearance.' : 'Appearance updated. Say “undo accent” to revert it.';
          }
          return result.status === 'needs confirmation' ? 'Open Appearance to change this setting.' : result.message;
        };
      } else if (intent.kind === 'documents') {
        localReply = (engine, cancelled) => answerDocuments(documents, intent.question, intent.weather, engine, context, cancelled);
      } else if (command) {
        const origin = sessionId ? { kind: 'chat', sessionId } as const : { kind: 'manual' } as const;
        localReply = async (engine, cancelled, operationId) => {
          if (command.command === 'agenda.create') {
            if (origin.kind === 'manual') return 'Open a saved chat or Agenda to create an event.';
            const fields = command.fields ?? (engine ? await proposeAgendaFields(text, engine, command.reminder)
              : { ...fieldsFor(), date: '', title: '', reminder: command.reminder });
            if (!cancelled()) {
                setAgendaRequest({ origin, fields });
              setEditingEvent(undefined);
              setAgendaOpen(true);
            }
            return 'Review the agenda entry to confirm it.';
          }
          if (command.command === 'checklist.show') {
            const result = agenda.commands.execute({ command: 'checklist.list' }, origin);
            if (result.status !== 'result') return 'Could not open your checklists.';
            const matches = result.value.filter(item => item.title.toLowerCase() === command.title.toLowerCase());
            if (matches.length !== 1) return matches.length ? 'Multiple checklists share that title. Choose one in Agenda.'
              : 'No checklist has that title. Open Agenda to see your checklists.';
            return { text: 'Checklist', card: { kind: 'checklist', id: matches[0].id } };
          }
          if (command.command === 'note.create' || command.command === 'checklist.create' || command.command === 'chart.create') {
            const result = agenda.commands.execute({ ...command, operationId }, origin);
            if (result.status !== 'result') {
              return result.status === 'needs confirmation' ? 'Review this action before saving.' : result.message;
            }
            if (command.command === 'note.create') return 'Note saved to Memory.';
            return { text: command.command === 'chart.create' ? 'Chart' : 'Checklist created.',
              card: { kind: command.command === 'chart.create' ? 'chart' : 'checklist', id: result.value } };
          }
          if (command.command === 'agenda.list') {
            const result = agenda.commands.execute(command, origin);
            if (result.status === 'result') {
              return result.value.length ? result.value.map(item => `• ${item.title} · ${displayAgenda(item)}`).join('\n')
                : command.range === 'today' ? 'Your agenda is clear today.' : 'You have no upcoming events.';
            }
            return result.status === 'needs confirmation' ? 'Open Agenda to review this request.' : result.message;
          }
          const result = agenda.commands.execute(command, origin);
          if (result.status !== 'result') {
            return result.status === 'needs confirmation' ? 'Enter a calculation.' : result.message;
          }
          return command.command === 'convert' ? `${result.value} ${command.to}` : String(result.value);
        };
      }
      setBusy(true);
      const photo = vision.input ? vision.take() : undefined;
      orchestrator
        .send(text, {
          localReply,
          ...(photo ? {
            inputTokenReserve: 640,
            complete: (params, onText) => llamaEngine.completeVision(params, photo, onText),
          } : {}),
          onStats: (tokensPerSec, tokens, firstVisibleMs) => {
            if (__DEV__) console.info('Verdant inference', { firstVisibleMs, tokensPerSec, tokens });
          },
        })
        .catch(() => Alert.alert('Could not save the message', 'Try again after reopening Verdant.'))
        .finally(() => {
          if (photo) removeVisionPhoto(photo.imagePath);
          setBusy(false);
        });
      return true;
    },
    [agenda, apply, documents, engineReady, busy, context, modelPath, orchestrator, vision],
  );

  const stop = useCallback(() => {
    orchestrator.stop();
  }, [orchestrator]);

  const doClear = useCallback(() => {
    Alert.alert('Clear conversation?', 'This erases the on-device history.', [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: () => {
          try {
            orchestrator.clear();
            if (temporary) setTemporaryKey(key => key + 1);
          } catch {
            Alert.alert('Could not clear the conversation', 'Try again after reopening Verdant.');
          }
        },
      },
    ]);
  }, [orchestrator, temporary]);

  const pickPersona = useCallback(
    (m: PersonaMode) => {
      setPersona(m);
      orchestrator.setMode(m);
      savePersona(m, fixture).catch(() => Alert.alert('Could not save the persona', 'This choice applies until you close Verdant.'));
    },
    [fixture, orchestrator],
  );

  const selectSession = (id?: string) => {
    if (temporary || id !== activeSession) {
      if (orchestrator.isGenerating) return;
      try {
        const session = sessions.activate(id, workspace);
        setSuggestion(undefined);
        orchestrator.restore(session.messages, session.persistence, session.hasEarlier);
        setTemporary(false);
      } catch {
        Alert.alert('Could not open this chat');
        return;
      }
    }
    setSessionsOpen(false);
  };

  const chooseWorkspace = (next: string | null) => {
    if (orchestrator.isGenerating) return;
    try {
      const session = sessions.openWorkspace(next);
      setSuggestion(undefined);
      orchestrator.restore(session.messages, session.persistence, session.hasEarlier);
      setWorkspace(next);
      setTemporary(false);
      setSessionsOpen(false);
    } catch { Alert.alert('Could not open the workspace'); }
  };

  const createWorkspace = (name: string) => {
    if (orchestrator.isGenerating) return;
    const created = sessions.createWorkspace(name);
    setSuggestion(undefined);
    orchestrator.restore(created.session.messages, created.session.persistence, created.session.hasEarlier);
    setWorkspace(created.workspace);
    setTemporary(false);
    setSessionsOpen(false);
  };

  const startTemporary = () => {
    if (orchestrator.isGenerating) return;
    setSuggestion(undefined);
    orchestrator.restore([]);
    setTemporary(true);
    setTemporaryKey(key => key + 1);
    setSessionsOpen(false);
  };

  const deleteSavedSession = (id: string) => {
    try {
      if (id === activeSession) orchestrator.clear();
      else {
        sessions.delete(id);
        if (crossChat) orchestrator.invalidateRecall();
      }
    } catch {
      Alert.alert('Could not delete this chat');
    }
  };

  const removeModel = useCallback(() => {
    const info = getModelById(modelId);
    Alert.alert(
      'Delete model file?',
      `This removes the ${info.sizeLabel} model${info.projector ? ' and its vision add-on' : ''} from this phone.`,
      [
        { text: 'Keep', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: onDeleteModel,
        },
      ],
    );
  }, [modelId, onDeleteModel]);

  const edgeSwipe = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_evt, gesture) =>
        gesture.dx > 14 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.5,
      onPanResponderRelease: (_evt, gesture) => {
        if (gesture.dx > 36 || gesture.vx > 0.35) {
          Keyboard.dismiss();
          setSidebarOpen(true);
        }
      },
    }),
  ).current;

  const setAppearanceMode = useCallback((nextMode: 'dark' | 'light', origin?: WaveOrigin) => {
    const result = agenda.commands.execute({
      command: 'theme.set',
      value: { ...preference, mode: nextMode },
    }, { kind: 'manual' });
    if (result.status === 'result') apply(result.value, origin);
  }, [agenda.commands, apply, preference]);

  const resolveCitation = useCallback((id: string) => {
    const excerpt = documents.citation(id);
    return excerpt ? { title: excerpt.title, locator: excerpt.locator } : undefined;
  }, [documents]);

  const chatKey = temporary ? `temporary-${temporaryKey}` : (activeSession ?? 'default');
  const activeModelLabel = fixture ? 'MiniCPM 1B' : modelPath ? getModelById(modelId).shortLabel : 'No model';
  const docCount = documents.list().length;
  const memCount = memory.list().length;
  const todayAgendaCount = useMemo(() => {
    const list = agenda.commands.execute({ command: 'agenda.list', range: 'today' }, { kind: 'manual' });
    return list.status === 'result' ? list.value.length : 0;
  }, [agenda.commands]);

  return (
    <KeyboardAvoidingView style={styles.safe} behavior={supportsKeyboardAvoidance ? 'padding' : undefined}>
      <AtmosphericBackground />
      <SafeAreaView style={styles.flex} edges={['top', 'left', 'right']}>
        {downloadStatus && (
          <Pressable accessibilityRole="button" accessibilityHint="Open model download"
            style={styles.downloadStatus} onPress={() => { Keyboard.dismiss(); setSettings('download'); }}>
            <Text style={styles.downloadStatusText}>{downloadStatus}</Text>
          </Pressable>
        )}
        {section === 'Today' && (
          <TodayPage
            commands={agenda.commands}
            documentCount={docCount}
            memoryCount={memCount}
            onMenu={() => { Keyboard.dismiss(); setSidebarOpen(true); }}
            onAgenda={() => openAgenda()}
            onEdit={openAgenda}
            onLibrary={() => showSection('Library')}
            onMemory={() => { Keyboard.dismiss(); setMemoryOpen(true); }}
            onPlan={prompt => { setSuggestion({ text: prompt }); showSection('Chat'); }}
          />
        )}
        {section === 'Library' && <DocumentSheet inline library={documents}
          onMenu={() => { Keyboard.dismiss(); setSidebarOpen(true); }}
          onClose={() => showSection('Chat')}
          onMemory={() => { Keyboard.dismiss(); setMemoryOpen(true); }}
          onSettings={() => { Keyboard.dismiss(); setSettings('main'); }}
          onRemove={() => {
            if (orchestrator.isGenerating) orchestrator.stop();
            orchestrator.invalidateRecall();
          }}
          onAsk={question => { showSection('Chat'); send(`Ask documents: ${question}`); }} />}

        <View style={[styles.flex, section !== 'Chat' && styles.hidden]}>
          <ChatHeader
            temporary={temporary}
            modelLabel={activeModelLabel}
            modeLabel={PERSONAS[persona].label}
            onMenu={() => { Keyboard.dismiss(); setSidebarOpen(true); }}
            onNewChat={() => { Keyboard.dismiss(); selectSession(); }}
            onModelPress={() => { Keyboard.dismiss(); setSettings('models'); }}
            onSettings={() => { Keyboard.dismiss(); setSettings('main'); }}
          />
          {(engineError || memoryPaused) && (
          <View style={styles.errWrap}>
            <Text style={styles.errTitle}>{memoryPaused ? 'Model paused to free memory' : 'Could not load the model'}</Text>
            {!!engineError && <Text style={styles.errBody}>{engineError}</Text>}
            <Pressable accessibilityRole="button" style={styles.errBtn}
              onPress={memoryPaused ? () => setMemoryPaused(false) : () => setSettings('models')}>
              <Text style={styles.errBtnText}>{memoryPaused ? 'Reload model' : 'Open Models'}</Text>
            </Pressable>
          </View>
          )}
          <ChatTranscript key={`transcript-${chatKey}`} orchestrator={orchestrator} ready
            onCitation={openCitation} resolveCitation={resolveCitation}
            onRemember={temporary ? undefined : remember} renderCard={renderCard} />

          <View style={[styles.composerDock, !keyboardVisible && { paddingBottom: Math.max(0, bottom - 4) }]}>
            <ChatInput
              ready
              generating={busy}
              draft={drafts[chatKey] ?? ''}
              onDraftChange={text => setDrafts(prev => ({ ...prev, [chatKey]: text }))}
              onSend={send}
              onStop={stop}
              suggestion={suggestion}
              onOpenTools={() => openAgenda()}
              onOpenLibrary={() => showSection('Library')}
              attachment={projector && engineReady ? {
                label: vision.input ? 'Remove test photo' : vision.progress === undefined
                  ? 'Attach test photo' : `Cancel vision add-on download, ${Math.round(vision.progress * 100)} percent`,
                active: !!vision.input,
                progress: vision.progress,
                onPress: vision.input ? vision.remove : vision.progress === undefined ? vision.select : vision.cancel,
              } : undefined}
            />
          </View>
        </View>
        {!keyboardVisible && section !== 'Chat' && (
          <View style={{ paddingBottom: bottom }}>
            <DaybookTabs current={section} onSelect={showSection} onTools={() => openAgenda()} />
          </View>
        )}
        {!sidebarOpen && <View {...edgeSwipe.panHandlers} style={styles.edgeZone} />}
      </SafeAreaView>

      <SidebarDrawer
        open={sidebarOpen}
        section={section}
        agendaCount={todayAgendaCount}
        modelLabel={activeModelLabel}
        sessions={sessions}
        activeSession={activeSession}
        temporary={temporary}
        workspace={workspace}
        busy={busy}
        onClose={() => setSidebarOpen(false)}
        onSelectSection={next => { setSidebarOpen(false); showSection(next); }}
        onNewChat={() => { setSidebarOpen(false); selectSession(); showSection('Chat'); }}
        onTemporary={() => { setSidebarOpen(false); startTemporary(); showSection('Chat'); }}
        onSelectSession={id => { setSidebarOpen(false); selectSession(id); showSection('Chat'); }}
        onDeleteSession={deleteSavedSession}
        onSelectWorkspace={id => { chooseWorkspace(id); }}
        onCreateWorkspace={name => { createWorkspace(name); }}
        onOpenTools={() => { setSidebarOpen(false); openAgenda(); }}
        onOpenModels={() => { setSidebarOpen(false); setSettings('models'); }}
        onOpenSettings={() => { setSidebarOpen(false); setSettings('main'); }}
        onSetAppearanceMode={setAppearanceMode}
      />

      {docsOpen && (
        <DocumentSheet library={documents} citation={citation}
          onClose={() => setDocsOpen(false)}
          onRemove={() => {
            if (orchestrator.isGenerating) orchestrator.stop();
            orchestrator.invalidateRecall();
          }}
          onAsk={question => { setDocsOpen(false); send(`Ask documents: ${question}`); }} />
      )}
      {memoryOpen && <MemorySheet memory={memory} onChange={invalidateRecall} onClose={() => setMemoryOpen(false)} />}

      {sessionsOpen && (
        <SessionSheet
          sessions={sessions}
          active={activeSession}
          workspace={workspace}
          busy={busy}
          crossChat={crossChat}
          onClose={() => setSessionsOpen(false)}
          onSelect={selectSession}
          onTemporary={startTemporary}
          onWorkspace={chooseWorkspace}
          onCreateWorkspace={createWorkspace}
          onClear={doClear}
          onDelete={deleteSavedSession}
          onRecall={enabled => {
            try {
              if (!enabled) {
                orchestrator.setCrossChatRecall(false);
                onRecallChange(false);
              }
              sessions.saveRecall(enabled);
              if (enabled) {
                orchestrator.setCrossChatRecall(true);
                onRecallChange(true);
              }
            } catch {
              Alert.alert('Could not save the recall preference');
            }
          }}
        />
      )}

      {agendaOpen && (
        <AgendaSheet
          services={agenda}
          request={agendaRequest}
          editing={editingEvent}
          onClose={() => { setAgendaOpen(false); setAgendaRequest(undefined); setEditingEvent(undefined); }}
          onSaved={(item, origin) => {
            if (origin.kind !== 'chat' || origin.sessionId !== orchestrator.sessionId) return;
            try {
              orchestrator.addLocalNote('Agenda entry saved.', { kind: 'agenda', id: item.id });
            } catch {
              Alert.alert('Event saved', 'The receipt is available in your agenda.');
            }
          }}
        />
      )}

      <ModelSheet
        open={!!settings}
        onClose={() => setSettings(undefined)}
        title={settings === 'models' ? 'Models' : settings === 'download' ? 'Model download' : settings === 'appearance' ? 'Appearance' : 'Settings'}>
        {settings === 'download' && <>
          <DaybookAction label="‹ Models" onPress={() => setSettings('models')} />
          {downloadDetails}
        </>}
        {(settings === 'models' || settings === 'appearance') &&
          <DaybookAction label="‹ Settings" onPress={() => setSettings('main')} />}
        {settings === 'main' && <>
          <DaybookAction label={`Models · ${fixture ? 'MiniCPM 1B' : modelPath ? getModelById(modelId).shortLabel : 'Choose a model'}`}
            onPress={() => setSettings('models')} />
          {__DEV__ && lastTps !== null && <Text style={styles.preferenceMeta}>{lastTps} tokens/sec</Text>}
          <DaybookAction label="Appearance" onPress={() => setSettings('appearance')} />
          <DaybookAction label="History & Workspaces" onPress={() => { setSettings(undefined); setSessionsOpen(true); }} />
          <Text accessibilityRole="header" style={styles.preferenceTitle}>Conversation mode</Text>
          <PersonaChips active={persona} onPick={pickPersona} />
          {__DEV__ && fixture && <>
            <Text accessibilityRole="header" style={styles.preferenceTitle}>Preview fixtures</Text>
            <DaybookAction label="Load sample day" onPress={() => {
              setSettings(undefined);
              seedDaybook(agenda.commands, documents).catch(error => Alert.alert('Sample day', String(error)));
              showSection('Today');
            }} />
            <DaybookAction label="Open long conversation" disabled={busy} onPress={() => {
              startTemporary();
              orchestrator.restore(longDaybookChat());
              setSettings(undefined);
            }} />
          </>}
        </>}
        {settings === 'appearance' && <AppearanceSheet inline commands={agenda.commands} onClose={() => setSettings('main')} />}
        {settings === 'models' && <>
        {!!downloadStatus && <DaybookAction label={downloadStatus} onPress={() => setSettings('download')} />}
        {AVAILABLE_MODELS.map(m => (
          <ModelRow
            key={m.id}
            name={m.label}
            meta={m.quant + ' · ' + m.sizeLabel}
            active={m.id === modelId && (!!modelPath || !!fixture)}
            onPress={async () => {
              if (fixture) return;
              const result = await onSelectModel(m.id);
              if (result) setSettings(current => current === 'models' ? (result === 'download' ? 'download' : undefined) : current);
            }}
          />
        ))}
        {!fixture && !!modelPath && <Pressable accessibilityRole="button" style={styles.dangerBtn} onPress={() => { setSettings(undefined); removeModel(); }}>
          <Text style={styles.dangerText}>Delete current model file</Text>
        </Pressable>}</>}
      </ModelSheet>
    </KeyboardAvoidingView>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: palette.paper },
  flex: { flex: 1 },
  downloadStatus: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, paddingVertical: 8, backgroundColor: palette.cardTint },
  downloadStatusText: { color: palette.pine, fontSize: 13, fontWeight: '600', fontVariant: ['tabular-nums'] },
  hidden: { display: 'none' },
  composerDock: { paddingBottom: 0 },
  edgeZone: { position: 'absolute', left: 0, top: 64, bottom: 72, width: 20, zIndex: 10 },
  errWrap: {
    marginHorizontal: 20,
    marginTop: 12,
    padding: 16,
    borderRadius: 16,
    backgroundColor: palette.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
  },
  errTitle: { fontSize: 17, color: palette.ink, fontWeight: '600' },
  errBody: { marginTop: 6, fontSize: 14, color: palette.danger, lineHeight: 20 },
  errBtn: { marginTop: 14, backgroundColor: palette.pine, borderRadius: 14, minHeight: 44, paddingHorizontal: 16, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  errBtnText: { color: palette.onAccent, fontWeight: '600', fontSize: 15 },
  dangerBtn: { marginTop: 16, minHeight: 46, justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: palette.danger, borderRadius: 14, padding: 13, alignItems: 'center' },
  dangerText: { color: palette.danger, fontWeight: '600', fontSize: 15 },
  preferenceTitle: { color: palette.muted, marginTop: 22, fontSize: 11, fontWeight: '600', letterSpacing: 1.4, textTransform: 'uppercase' },
  preferenceMeta: { color: palette.muted, fontSize: 13, marginTop: 2, fontVariant: ['tabular-nums'] },
});

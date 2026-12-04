/**
 * Verdant — 100% offline AI chat.
 * Root: restore the workspace and manage model downloads.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Button,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AgentOrchestrator } from './agent/orchestrator';
import { ALL_KNOWN_MODELS, DEFAULT_MODEL, getModelById, hasSharedProjector, type ModelInfo } from './models';
import { llamaEngine } from './services/llama';
import {
  cancelDownload,
  deleteModel,
  downloadModel,
  modelExists,
  partialDownloadBytes,
  pauseDownload,
  type DownloadProgress,
} from './services/downloader';
import { restoreStorage, saveModelDownloadId, saveModelId, type AgendaServices, type SessionAccess } from './services/storage';
import { backgroundDownloadStatus } from './services/backgroundDownloads';
import { AppearanceProvider, fontDisplay, useAppearance, useThemedStyles, type Palette } from './theme';
import { SetupScreen } from './screens/SetupScreen';
import { ChatScreen } from './screens/ChatScreen';
import type { DocumentLibrary } from './services/documents';
import type { MemoryStore } from './services/memoryStore';
import { AtmosphericBackground } from './components/AtmosphericBackground';
import { VerdantMark } from './components/VerdantMark';

type Boot = 'checking' | 'chat' | 'storageError';
type DownloadState = {
  model: ModelInfo;
  phase: 'idle' | 'downloading' | 'paused' | 'verifying' | 'ready' | 'error';
  progress: DownloadProgress;
  speed: number;
  error?: string;
};

function downloadProgress(model: ModelInfo, bytes = 0): DownloadProgress {
  return { fraction: bytes / model.sizeBytes, bytesWritten: bytes, contentLength: model.sizeBytes };
}

async function inspectDownload(model: ModelInfo) {
  const transfer = await backgroundDownloadStatus(model).catch(() => undefined);
  const bytes = transfer?.bytes ?? await partialDownloadBytes(model).catch(() => 0);
  const failed = transfer?.phase === 'failed' || transfer?.phase === 'interrupted';
  const running = transfer?.phase === 'running';
  const state: DownloadState = {
    model,
    phase: running ? 'downloading' : failed ? 'error' : bytes || transfer?.phase === 'paused' ? 'paused' : 'idle',
    progress: downloadProgress(model, bytes),
    speed: 0,
    error: failed ? transfer.message ?? 'The download was interrupted. Tap Retry.' : undefined,
  };
  return { state, running };
}

export default function App({ debugFixture }: { debugFixture?: boolean }) {
  return <AppearanceProvider><AppBody fixture={__DEV__ && debugFixture === true} /></AppearanceProvider>;
}

function AppBody({ fixture }: { fixture: boolean }) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const { apply, dark } = useAppearance();
  const orchestrator = useMemo(() => new AgentOrchestrator(), []);
  const [boot, setBoot] = useState<Boot>('checking');
  const [bootAttempt, setBootAttempt] = useState(0);
  const [modelId, setModelId] = useState<string>(DEFAULT_MODEL.id);
  const [modelPath, setModelPath] = useState<string>('');
  const [sessions, setSessions] = useState<SessionAccess>();
  const [agenda, setAgenda] = useState<AgendaServices>();
  const [documents, setDocuments] = useState<DocumentLibrary>();
  const [memory, setMemory] = useState<MemoryStore>();
  const [crossChat, setCrossChat] = useState(false);
  const [initialSection, setInitialSection] = useState<'Today' | 'Chat' | 'Library'>('Today');
  const [download, setDownload] = useState<DownloadState>();
  const downloadOperation = useRef(false);
  const modelOperation = useRef(false);
  const activePath = useRef('');

  const showModel = useCallback((id: string, path: string) => {
    activePath.current = path;
    setModelId(id);
    setModelPath(path);
  }, []);

  const startDownload = useCallback(async (initial: DownloadState, attach = false) => {
    if (downloadOperation.current || modelOperation.current) return;
    downloadOperation.current = true;
    const { model } = initial;
    let state: DownloadState = { ...initial, phase: 'downloading', speed: 0, error: undefined };
    setDownload(state);
    const remembered = saveModelDownloadId(model.id).catch(() => {});
    let lastTick = { time: Date.now(), bytes: initial.progress.bytesWritten };
    try {
      const path = await downloadModel(model, progress => {
        const time = Date.now();
        const elapsed = (time - lastTick.time) / 1000;
        if (elapsed >= 0.5) {
          state = { ...state, speed: Math.max(0, Math.round((progress.bytesWritten - lastTick.bytes) / elapsed)) };
          lastTick = { time, bytes: progress.bytesWritten };
        }
        state = { ...state, progress };
        setDownload(state);
      }, () => {
        state = { ...state, phase: 'verifying' };
        setDownload(state);
      }, attach);
      if (!activePath.current && !modelOperation.current) {
        modelOperation.current = true;
        try {
          await saveModelId(model.id);
          showModel(model.id, path);
        } finally {
          modelOperation.current = false;
        }
      }
      await remembered;
      await saveModelDownloadId('').catch(() => {});
      setDownload({ model, phase: 'ready', speed: 0, progress: downloadProgress(model, model.sizeBytes) });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (/^Download paused/i.test(message)) {
        const bytes = await partialDownloadBytes(model).catch(() => 0);
        setDownload({ model, phase: 'paused', progress: downloadProgress(model, bytes), speed: 0 });
      } else if (/^Download cancel/i.test(message)) {
        await remembered;
        await saveModelDownloadId('').catch(() => {});
        setDownload({ model, phase: 'idle', progress: downloadProgress(model), speed: 0 });
      } else {
        setDownload({ ...state, phase: 'error', speed: 0, error: message.slice(0, 220) });
      }
    } finally {
      downloadOperation.current = false;
    }
  }, [showModel]);

  useEffect(() => {
    let active = true;
    async function restore() {
      const saved = await restoreStorage(fixture);
      if (!active) return;
      orchestrator.restore(saved.session.messages, saved.session.persistence, saved.session.hasEarlier);
      orchestrator.setMode(saved.persona);
      orchestrator.setCrossChatRecall(saved.crossChatRecall);
      setCrossChat(saved.crossChatRecall);
      setSessions(saved.sessions);
      setAgenda({ commands: saved.commands, reminders: saved.reminders });
      setDocuments(saved.documents);
      setMemory(saved.memory);
      setInitialSection(saved.lastSection);
      apply(saved.appearance);
      if (saved.migrationNeedsAttention) {
        Alert.alert('Chat import needs attention', 'Legacy data is still on this device. Verdant will try the import again on restart.');
      }
      if (!fixture) {
        let id = saved.modelId ?? DEFAULT_MODEL.id;
        if (id === 'qwen35-08b' && !(await modelExists(getModelById(id))).exists
          && (await modelExists(getModelById('qwen35-08b-q4-0'))).exists) {
          id = 'qwen35-08b-q4-0';
          await saveModelId(id);
        }
        const model = getModelById(id);
        const stored = await modelExists(model);
        if (!active) return;
        showModel(model.id, stored.exists ? stored.path : '');
      }
      setBoot('chat');
      if (fixture) return;
      const pending = ALL_KNOWN_MODELS.find(model => model.id === saved.modelDownloadId);
      const legacy = activePath.current ? undefined : getModelById(saved.modelId ?? DEFAULT_MODEL.id);
      const model = pending ?? legacy;
      if (!model) return;
      const { state, running } = await inspectDownload(model);
      if (!active || downloadOperation.current || modelOperation.current) return;
      if (running || pending && (await modelExists(model)).exists) {
        if (active) startDownload(state, running);
      } else if (state.phase !== 'idle' && active && !downloadOperation.current && !modelOperation.current) {
        setDownload(current => current ?? state);
      }
    }
    restore().catch(() => {
      if (active) setBoot('storageError');
    });
    return () => {
      active = false;
    };
  }, [apply, bootAttempt, fixture, orchestrator, showModel, startDownload]);

  useEffect(() => {
    if (!agenda) return;
    let previous = AppState.currentState;
    const saveUse = () => {
      try {
        agenda.reminders.recordForegroundUse().catch(() => {});
      } catch {
        // Agenda remains usable if the reminder service cannot record this visit.
      }
    };
    if (previous === 'active' || previous === null) saveUse();
    const subscription = AppState.addEventListener('change', next => {
      if (next !== previous && (next === 'active' || previous === 'active')) saveUse();
      previous = next;
    });
    return () => subscription.remove();
  }, [agenda]);

  const cancel = useCallback(async (state: DownloadState) => {
    if (downloadOperation.current) {
      if (state.phase === 'downloading') await cancelDownload(state.model);
      return;
    }
    downloadOperation.current = true;
    try {
      await cancelDownload(state.model);
      await saveModelDownloadId('').catch(() => {});
      setDownload({ model: state.model, phase: 'idle', progress: downloadProgress(state.model), speed: 0 });
    } catch {
      setDownload({ ...state, phase: 'error', error: 'Could not remove the partial download.' });
    } finally {
      downloadOperation.current = false;
    }
  }, []);

  const selectModel = useCallback(async (id: string) => {
    if (modelOperation.current) return;
    modelOperation.current = true;
    const model = getModelById(id);
    try {
      const stored = await modelExists(model);
      if (stored.exists) {
        if (stored.path !== activePath.current) {
          await orchestrator.stop();
          await llamaEngine.release();
          await saveModelId(model.id);
          showModel(model.id, stored.path);
        }
        return 'selected';
      }
      if (downloadOperation.current) return 'download';
      const { state, running } = await inspectDownload(model);
      if (running) {
        modelOperation.current = false;
        startDownload(state, true);
      } else {
        setDownload(state);
      }
      return 'download';
    } catch (error) {
      Alert.alert('Could not open model', String(error));
    } finally {
      modelOperation.current = false;
    }
  }, [orchestrator, showModel, startDownload]);

  const removeModel = useCallback(async () => {
    if (modelOperation.current || !activePath.current) return;
    modelOperation.current = true;
    try {
      await orchestrator.stop();
      await llamaEngine.release();
      const selected = getModelById(modelId);
      await deleteModel(selected.fileName);
      showModel(modelId, '');
      setDownload(current => current?.model.id === modelId && current.phase === 'ready' ? undefined : current);
      if (selected.projector && !hasSharedProjector(selected)) await deleteModel(selected.projector.fileName);
    } catch (error) {
      Alert.alert('Could not delete the model', String(error));
    } finally {
      modelOperation.current = false;
    }
  }, [modelId, orchestrator, showModel]);

  const downloadStatus = download && {
    idle: undefined,
    downloading: `Downloading ${download.model.shortLabel} · ${Math.min(100, Math.round(download.progress.fraction * 100))}%`,
    paused: `${download.model.shortLabel} download paused`,
    verifying: `Verifying ${download.model.shortLabel}`,
    ready: modelPath && modelId === download.model.id ? undefined : `${download.model.shortLabel} is ready`,
    error: `${download.model.shortLabel} download needs attention`,
  }[download.phase];

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} backgroundColor={palette.paper} />
      <View style={styles.root}>
        {boot !== 'chat' && <AtmosphericBackground />}
        {boot === 'checking' && (
          <View style={styles.checking}>
            <VerdantMark size={40} badge />
            <Text style={styles.checkingTitle}>verdant.</Text>
            <ActivityIndicator color={palette.pine} style={styles.checkingSpinner} />
            <Text style={styles.checkingSub}>Opening workspace…</Text>
          </View>
        )}

        {boot === 'storageError' && (
          <SafeAreaView style={styles.checking}>
            <Text style={styles.checkingTitle}>Could not open local storage</Text>
            <Button title="Retry" onPress={() => {
              setBoot('checking');
              setBootAttempt(attempt => attempt + 1);
            }} />
          </SafeAreaView>
        )}

        {boot === 'chat' && sessions && agenda && documents && memory && (
          <ChatScreen
            modelId={modelId}
            modelPath={modelPath}
            fixture={fixture}
            initialSection={initialSection}
            orchestrator={orchestrator}
            sessions={sessions}
            agenda={agenda}
            documents={documents}
            memory={memory}
            crossChat={crossChat}
            onRecallChange={setCrossChat}
            downloadStatus={downloadStatus}
            downloadFraction={downloadStatus ? Math.max(0, Math.min(1, download?.progress.fraction ?? 0)) : undefined}
            onSelectModel={selectModel}
            onDeleteModel={removeModel}
            downloadDetails={download && (
              <SetupScreen
                model={download.model}
                phase={download.phase}
                progress={download.progress}
                speed={download.speed}
                error={download.error}
                selected={!!modelPath && modelId === download.model.id}
                onUse={() => { selectModel(download.model.id); }}
                onDownload={() => { startDownload(download); }}
                onCancel={() => { cancel(download); }}
                onPause={() => pauseDownload(download.model)}
              />
            )}
          />
        )}
      </View>
    </SafeAreaProvider>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.paper },
  checking: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 },
  checkingTitle: { fontSize: 30, fontFamily: fontDisplay, letterSpacing: -0.6, color: palette.ink, textAlign: 'center', marginTop: 6 },
  checkingSpinner: { marginTop: 6 },
  checkingSub: { marginTop: 2, fontSize: 13.5, color: palette.muted },
});

/**
 * Verdant — 100% offline AI chat.
 * Root: first-launch model check → setup (download) → chat (llama.cpp).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Button,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AgentOrchestrator } from './agent/orchestrator';
import { ALL_KNOWN_MODELS, DEFAULT_MODEL, getModelById, hasSharedProjector } from './models';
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
import { restoreStorage, saveModelId, type AgendaServices, type SessionAccess } from './services/storage';
import { backgroundDownloadStatus } from './services/backgroundDownloads';
import { AppearanceProvider, fontDisplay, useAppearance, useThemedStyles, type Palette } from './theme';
import { SetupScreen } from './screens/SetupScreen';
import { ChatScreen } from './screens/ChatScreen';
import type { DocumentLibrary } from './services/documents';
import type { MemoryStore } from './services/memoryStore';
import { ModelCatalogPicker, ModelSheet } from './components/ModelSheet';
import { AtmosphericBackground } from './components/AtmosphericBackground';
import { VerdantMark } from './components/VerdantMark';

type Boot = 'checking' | 'setup' | 'chat' | 'storageError';
type Phase = 'idle' | 'downloading' | 'paused' | 'verifying' | 'loading' | 'error';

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
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState<DownloadProgress>({ fraction: 0, bytesWritten: 0, contentLength: 0 });
  const [speed, setSpeed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [installedIds, setInstalledIds] = useState<Set<string>>(() => new Set());
  const [reattachDownload, setReattachDownload] = useState(false);
  const modelOperation = useRef(false);
  const lastTick = useRef({ t: 0, bytes: 0 });

  const showModel = useCallback(async (id: string, showSetup = true) => {
    const info = getModelById(id);
    const stored = await modelExists(info);
    const transfer = stored.exists ? undefined : await backgroundDownloadStatus(info).catch(() => undefined);
    let bytes = 0;
    if (!stored.exists) {
      bytes = transfer && transfer.phase !== 'installed' ? transfer.bytes : await partialDownloadBytes(info).catch(() => 0);
    }
    setModelId(info.id);
    setModelPath(stored.exists ? stored.path : '');
    setProgress({ fraction: bytes / info.sizeBytes, bytesWritten: bytes, contentLength: info.sizeBytes });
    setSpeed(0);
    const running = transfer?.phase === 'running';
    const failed = transfer?.phase === 'failed' || transfer?.phase === 'interrupted';
    setPhase(running ? 'downloading' : failed ? 'error' : bytes || transfer?.phase === 'paused' ? 'paused' : 'idle');
    setError(failed ? transfer.message ?? 'The download was interrupted. Tap Retry.' : null);
    setReattachDownload(running);
    setBoot(stored.exists || (!showSetup && !running) ? 'chat' : 'setup');
  }, []);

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
      if (fixture) setBoot('chat');
      else {
        let id = saved.modelId ?? DEFAULT_MODEL.id;
        if (id === 'qwen35-08b' && !(await modelExists(getModelById(id))).exists
          && (await modelExists(getModelById('qwen35-08b-q4-0'))).exists) {
          id = 'qwen35-08b-q4-0';
          await saveModelId(id);
        }
        if (active) await showModel(id, false);
      }
    }
    restore().catch(() => {
      if (active) setBoot('storageError');
    });
    return () => {
      active = false;
    };
  }, [apply, bootAttempt, fixture, orchestrator, showModel]);

  useEffect(() => {
    if (!pickerOpen) return;
    let active = true;
    Promise.all(ALL_KNOWN_MODELS.map(async info => {
      const { exists } = await modelExists(info).catch(() => ({ exists: false }));
      return exists ? info.id : '';
    })).then(ids => { if (active) setInstalledIds(new Set(ids.filter(Boolean))); });
    return () => { active = false; };
  }, [pickerOpen, modelPath]);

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

  const startDownload = useCallback(async (attach = false) => {
    if (modelOperation.current) return;
    modelOperation.current = true;
    const info = getModelById(modelId);
    setError(null);
    setPhase('downloading');
    setSpeed(0);
    if (!attach) setProgress({ fraction: 0, bytesWritten: 0, contentLength: info.sizeBytes });
    lastTick.current = { t: Date.now(), bytes: 0 };
    try {
      const dest = await downloadModel(info, p => {
        setProgress(p);
        const now = Date.now();
        const dt = (now - lastTick.current.t) / 1000;
        if (dt >= 0.5) {
          setSpeed(Math.max(0, Math.round((p.bytesWritten - lastTick.current.bytes) / dt)));
          lastTick.current = { t: now, bytes: p.bytesWritten };
        }
      }, () => setPhase('verifying'), attach);
      setPhase('loading');
      await saveModelId(info.id);
      setModelPath(dest);
      setPhase('idle');
      setBoot('chat');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (/^Download paused/i.test(message)) {
        const bytes = await partialDownloadBytes(info).catch(() => 0);
        setProgress({ fraction: bytes / info.sizeBytes, bytesWritten: bytes, contentLength: info.sizeBytes });
        setPhase('paused');
        setSpeed(0);
      } else if (/cancel/i.test(message)) {
        setPhase('idle');
        setProgress({ fraction: 0, bytesWritten: 0, contentLength: info.sizeBytes });
        setSpeed(0);
      } else {
        setPhase('error');
        setError(message.slice(0, 220));
      }
    } finally {
      modelOperation.current = false;
    }
  }, [modelId]);

  useEffect(() => {
    if (boot !== 'setup' || !reattachDownload) return;
    setReattachDownload(false);
    startDownload(true);
  }, [boot, reattachDownload, startDownload]);

  const cancel = useCallback(async () => {
    if (modelOperation.current) {
      await cancelDownload();
      return;
    }
    modelOperation.current = true;
    try {
      const info = getModelById(modelId);
      await cancelDownload(info);
      setProgress({ fraction: 0, bytesWritten: 0, contentLength: info.sizeBytes });
      setPhase('idle');
      setError(null);
    } catch {
      setPhase('error');
      setError('Could not remove the partial download.');
    } finally { modelOperation.current = false; }
  }, [modelId]);

  const needModel = useCallback(() => {
    setPhase('idle');
    setError(null);
    setBoot('setup');
  }, []);

  const switchModel = useCallback(async (id: string) => {
    if (id === modelId || modelOperation.current) return;
    modelOperation.current = true;
    setBoot('checking');
    try {
      await orchestrator.stop();
      await llamaEngine.release();
      await showModel(id);
      await saveModelId(id);
    } catch (e) {
      await showModel(modelId);
      Alert.alert('Could not switch models', String(e));
    } finally {
      modelOperation.current = false;
    }
  }, [modelId, orchestrator, showModel]);

  const removeModel = useCallback(async () => {
    if (modelOperation.current) return;
    modelOperation.current = true;
    setBoot('checking');
    try {
      await orchestrator.stop();
      await llamaEngine.release();
      const selected = getModelById(modelId);
      await deleteModel(selected.fileName);
      if (selected.projector && !hasSharedProjector(selected)) await deleteModel(selected.projector.fileName);
      await showModel(modelId);
    } catch (e) {
      await showModel(modelId);
      Alert.alert('Could not delete the model', String(e));
    } finally {
      modelOperation.current = false;
    }
  }, [modelId, orchestrator, showModel]);

  const model = getModelById(modelId);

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

        {boot === 'setup' && (
          <SafeAreaView style={styles.flex} edges={['top', 'bottom', 'left', 'right']}>
            <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
              <SetupScreen
                model={model}
                phase={phase}
                progress={progress}
                speed={speed}
                error={error}
                onDownload={() => { startDownload(); }}
                onCancel={cancel}
                onPause={pauseDownload}
                onRetry={() => { startDownload(); }}
                onPickModel={() => setPickerOpen(true)}
                onLocalTools={() => setBoot('chat')}
              />
            </ScrollView>
          </SafeAreaView>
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
            onNeedModel={needModel}
            onSwitchModel={switchModel}
            onDeleteModel={removeModel}
          />
        )}

        <ModelSheet
          open={pickerOpen}
          onClose={() => setPickerOpen(false)}
          title="On-device models"
          description="MiniCPM is the compatibility default. Qwen3.5 0.8B is the lightweight option.">
          <ModelCatalogPicker
            selectedId={modelId}
            installedIds={new Set([...installedIds, ...(modelPath ? [modelId] : [])])}
            downloadingId={phase === 'downloading' ? modelId : undefined}
            downloadProgress={phase === 'downloading' ? progress.fraction : undefined}
            onSelect={id => {
              setPickerOpen(false);
              if (id === modelId) startDownload();
              else switchModel(id);
            }}
          />
        </ModelSheet>
      </View>
    </SafeAreaProvider>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  root: { flex: 1, backgroundColor: palette.paper },
  flex: { flex: 1 },
  scroll: { flexGrow: 1, paddingBottom: 24 },
  checking: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 },
  checkingTitle: { fontSize: 30, fontFamily: fontDisplay, letterSpacing: -0.6, color: palette.ink, textAlign: 'center', marginTop: 6 },
  checkingSpinner: { marginTop: 6 },
  checkingSub: { marginTop: 2, fontSize: 13.5, color: palette.muted },
});

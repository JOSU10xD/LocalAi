import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fontDisplay, fontMono, radius, typeScale, useThemedStyles, type Palette } from '../theme';
import { formatBytes, type DownloadProgress } from '../services/downloader';
import type { ModelInfo } from '../models';
import { DaybookAction } from '../components/Daybook';
import { VerdantMark } from '../components/VerdantMark';

interface Props {
  model: ModelInfo;
  phase: 'idle' | 'downloading' | 'paused' | 'verifying' | 'loading' | 'error';
  progress: DownloadProgress;
  speed: number;
  error: string | null;
  onDownload: () => void;
  onCancel: () => void;
  onPause: () => void;
  onRetry: () => void;
  onPickModel: () => void;
  onLocalTools: () => void;
}

export function SetupScreen({
  model, phase, progress, speed, error, onDownload, onCancel, onPause, onRetry, onPickModel, onLocalTools,
}: Props) {
  const { styles } = useThemedStyles(makeStyles);
  const pct = Math.max(0, Math.min(100, Math.round((progress.fraction || 0) * 100)));
  const minutes = speed > 0 ? Math.ceil((model.sizeBytes - progress.bytesWritten) / speed / 60) : 0;
  const busy = phase === 'downloading' || phase === 'verifying' || phase === 'loading';
  const retry = phase === 'paused' || phase === 'error';
  const status = {
    idle: '',
    downloading: `${pct}% · ${formatBytes(progress.bytesWritten)} of ${formatBytes(progress.contentLength || model.sizeBytes)}`,
    paused: `Paused · ${formatBytes(progress.bytesWritten)} saved`,
    verifying: 'Checking file integrity…',
    loading: 'Loading model…',
    error: 'Download interrupted.',
  }[phase];

  return (
    <View style={styles.page}>
      <DaybookAction label="‹ Today" onPress={onLocalTools} disabled={busy} />
      <View style={styles.brandHeader}>
        <VerdantMark size={30} badge />
      </View>
      <Text style={styles.eyebrow}>Offline Setup</Text>
      <Text accessibilityRole="header" style={styles.title}>On-device model</Text>
      <Text style={styles.sub}>Download a model to run chat offline. Agenda and Library are ready now.</Text>

      <View style={styles.resource}>
        <View style={styles.row}>
          <View style={styles.model}>
            <Text style={styles.modelName}>{model.label}</Text>
            <Text style={styles.meta}>{model.quant} · {model.sizeLabel}</Text>
          </View>
          <DaybookAction label="Change" onPress={onPickModel} disabled={busy} />
        </View>
        <Text style={styles.description}>{model.description}</Text>
      </View>

      {phase !== 'idle' && (
        <View style={styles.progressWrap}>
          <View
            accessibilityRole="progressbar"
            accessibilityLabel="Model download"
            accessibilityValue={{ min: 0, max: 100, now: pct }}
            style={styles.track}>
            <View style={[styles.fill, { width: `${pct}%` }]} />
          </View>
          <Text style={styles.meta}>{status}</Text>
          {phase === 'downloading' && speed > 0 && (
            <Text style={styles.meta}>
              {formatBytes(speed)}/s{minutes > 0 ? ` · About ${minutes} min left` : ''}
            </Text>
          )}
        </View>
      )}

      {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}

      <View style={styles.controls}>
        {!busy && (
          <DaybookAction
            label={retry ? (phase === 'paused' ? 'Resume download' : 'Retry download') : 'Download model'}
            primary
            onPress={retry ? onRetry : onDownload}
          />
        )}
        {(retry || phase === 'downloading') && (
          <View style={styles.actions}>
            {phase === 'downloading' && <DaybookAction label="Pause" onPress={onPause} />}
            <DaybookAction label="Cancel download" onPress={onCancel} />
          </View>
        )}
        <Text style={styles.footnote}>Downloads are provided by Hugging Face.</Text>
      </View>
    </View>
  );
}

const makeStyles = (color: Palette) => StyleSheet.create({
  page: { flex: 1, paddingHorizontal: 22, paddingTop: 10, backgroundColor: color.paper },
  brandHeader: { marginTop: 18, alignSelf: 'flex-start' },
  eyebrow: { ...typeScale.eyebrow, color: color.muted, marginTop: 14 },
  title: { fontFamily: fontDisplay, fontSize: 31, lineHeight: 37, letterSpacing: -0.65, color: color.ink, marginTop: 6 },
  sub: { fontSize: 15, lineHeight: 22, color: color.muted, marginTop: 8 },
  resource: {
    backgroundColor: color.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.lineSoft,
    marginTop: 22,
    padding: 18,
  },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  model: { flex: 1 },
  modelName: { fontSize: 18, color: color.ink, fontWeight: '600' },
  meta: { color: color.muted, fontFamily: fontMono, fontSize: 12.5, marginTop: 5, fontVariant: ['tabular-nums'] },
  description: { fontSize: 14.5, lineHeight: 21, color: color.muted, marginTop: 10 },
  progressWrap: { marginTop: 18 },
  track: { height: 5, borderRadius: 3, backgroundColor: color.paperDeep, overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3, backgroundColor: color.pine },
  controls: { marginTop: 22 },
  actions: { flexDirection: 'row', gap: 20, flexWrap: 'wrap', marginTop: 6 },
  footnote: { color: color.faint, fontSize: 12.5, marginTop: 14 },
  error: { color: color.danger, fontSize: 14, marginTop: 10 },
});

import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fontMono, radius, useThemedStyles, type Palette } from '../theme';
import { formatBytes, type DownloadProgress } from '../services/downloader';
import type { ModelInfo } from '../models';
import { DaybookAction } from '../components/Daybook';

interface Props {
  model: ModelInfo;
  phase: 'idle' | 'downloading' | 'paused' | 'verifying' | 'ready' | 'error';
  progress: DownloadProgress;
  speed: number;
  error?: string;
  selected: boolean;
  onUse: () => void;
  onDownload: () => void;
  onCancel: () => void;
  onPause: () => void;
}

export function SetupScreen({
  model, phase, progress, speed, error, selected, onUse, onDownload, onCancel, onPause,
}: Props) {
  const { styles } = useThemedStyles(makeStyles);
  const pct = Math.max(0, Math.min(100, Math.round((progress.fraction || 0) * 100)));
  const minutes = speed > 0 ? Math.ceil((model.sizeBytes - progress.bytesWritten) / speed / 60) : 0;
  const busy = phase === 'downloading' || phase === 'verifying';
  const retry = phase === 'paused' || phase === 'error';
  const status = {
    idle: '',
    downloading: `${pct}% · ${formatBytes(progress.bytesWritten)} of ${formatBytes(progress.contentLength || model.sizeBytes)}`,
    paused: `Paused · ${formatBytes(progress.bytesWritten)} saved`,
    verifying: 'Checking file integrity…',
    ready: selected ? 'Selected for Chat.' : 'Download complete.',
    error: 'Download interrupted.',
  }[phase];

  return (
    <View>
      <View style={styles.resource}>
        <Text accessibilityRole="header" style={styles.modelName}>{model.label}</Text>
        <Text style={styles.meta}>{model.quant} · {model.sizeLabel}</Text>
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
        {!busy && phase !== 'ready' && (
          <DaybookAction
            label={retry ? (phase === 'paused' ? 'Resume download' : 'Retry download') : 'Download model'}
            primary
            onPress={onDownload}
          />
        )}
        {(retry || phase === 'downloading') && (
          <View style={styles.actions}>
            {phase === 'downloading' && <DaybookAction label="Pause" onPress={onPause} />}
            <DaybookAction label="Cancel download" onPress={onCancel} />
          </View>
        )}
        {phase === 'ready' && !selected && <DaybookAction label="Use model" primary onPress={onUse} />}
        {busy && <Text style={styles.footnote}>Tap Done to keep using the app while the download finishes.</Text>}
      </View>
    </View>
  );
}

const makeStyles = (color: Palette) => StyleSheet.create({
  resource: {
    backgroundColor: color.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.lineSoft,
    marginTop: 10,
    padding: 18,
  },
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

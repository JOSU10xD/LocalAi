import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import type { ModelInfo } from '../models';
import type { LocalVisionInput } from '../services/llama';
import { cancelDownload, downloadModel, modelExists } from '../services/downloader';
import { mediaModule, removeVisionPhoto } from '../services/nativeDocuments';

export function useVisionAttachment(projector: ModelInfo['projector'], sessionId?: string) {
  const [input, setInput] = useState<LocalVisionInput>();
  const [progress, setProgress] = useState<number>();
  const epoch = useRef(0);
  const busy = useRef(false);
  const photo = useRef<string | undefined>(undefined);

  useEffect(() => {
    epoch.current += 1;
    setInput(undefined);
    setProgress(undefined);
    return () => {
      epoch.current += 1;
      if (photo.current) {
        removeVisionPhoto(photo.current);
        photo.current = undefined;
      }
    };
  }, [projector, sessionId]);

  const remove = () => {
    if (photo.current) removeVisionPhoto(photo.current);
    photo.current = undefined;
    setInput(undefined);
  };

  const take = () => {
    const selected = input;
    photo.current = undefined;
    setInput(undefined);
    return selected;
  };

  const select = async () => {
    if (!projector || busy.current) return;
    busy.current = true;
    const selectedEpoch = epoch.current;
    try {
      const local = await modelExists(projector);
      let projectorPath = local.path;
      if (!local.exists) {
        const approved = await new Promise<boolean>(resolve => Alert.alert(
          'Download vision add-on?', 'The model needs a separate vision file, about 111 MB.', [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Download', onPress: () => resolve(true) },
          ], { cancelable: true, onDismiss: () => resolve(false) },
        ));
        if (!approved || selectedEpoch !== epoch.current) return;
        setProgress(0);
        projectorPath = await downloadModel(projector, update => {
          if (selectedEpoch === epoch.current) setProgress(update.fraction);
        }, () => {});
      }
      if (selectedEpoch !== epoch.current) return;
      const path = await mediaModule().pickVisionPhoto?.();
      if (!path) return;
      if (selectedEpoch !== epoch.current) {
        await removeVisionPhoto(path);
        return;
      }
      remove();
      photo.current = path;
      setInput({ imagePath: path, projectorPath });
    } catch (error) {
      if (selectedEpoch === epoch.current && !/cancel/i.test(String(error))) {
        Alert.alert('Could not attach a photo', error instanceof Error ? error.message : undefined);
      }
    } finally {
      if (selectedEpoch === epoch.current) setProgress(undefined);
      busy.current = false;
    }
  };
  return { input, progress, remove, take, select, cancel: () => { if (projector) return cancelDownload(projector); } };
}

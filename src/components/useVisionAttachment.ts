import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import type { ModelInfo } from '../models';
import { cancelDownload, downloadModel, modelExists } from '../services/downloader';
import { mediaModule, removeVisionPhoto } from '../services/nativeDocuments';

export function useVisionAttachment(projector: ModelInfo['projector'], chatKey: string) {
  const [input, setInput] = useState<{ imagePath: string; title: string }>();
  const [progress, setProgress] = useState<number>();
  const epoch = useRef(0);
  const picking = useRef(false);
  const downloading = useRef(false);
  const preparing = useRef(false);
  const photo = useRef<typeof input>(undefined);

  useEffect(() => {
    epoch.current += 1;
    setInput(undefined);
    setProgress(undefined);
    return () => {
      epoch.current += 1;
      if (downloading.current) cancelDownload(projector).catch(() => {});
      if (photo.current) removeVisionPhoto(photo.current.imagePath);
      photo.current = undefined;
    };
  }, [projector, chatKey]);

  const remove = () => {
    if (photo.current) removeVisionPhoto(photo.current.imagePath);
    photo.current = undefined;
    setInput(undefined);
  };

  const take = () => {
    const selected = photo.current;
    photo.current = undefined;
    setInput(undefined);
    return selected;
  };

  const owns = (item: typeof input) => !!item && photo.current === item;

  const select = async (camera = false) => {
    if (picking.current || preparing.current) return false;
    picking.current = true;
    const selectedEpoch = epoch.current;
    try {
      const media = mediaModule();
      const pick = camera ? media.captureVisionPhoto : media.pickVisionPhoto;
      if (!pick) throw new Error('This build does not provide this picker.');
      const imagePath = await pick();
      if (!imagePath) return false;
      if (selectedEpoch !== epoch.current) {
        await removeVisionPhoto(imagePath);
        return false;
      }
      remove();
      const selection = { imagePath, title: camera ? 'Camera photo' : 'Attached photo' };
      photo.current = selection;
      setInput(selection);
      return true;
    } catch (error) {
      if (selectedEpoch === epoch.current) {
        Alert.alert('Could not attach a photo', error instanceof Error ? error.message : undefined);
      }
      return false;
    } finally {
      picking.current = false;
    }
  };

  const prepare = async (item: NonNullable<typeof input>) => {
    if (!projector || preparing.current || picking.current || !owns(item)) return;
    preparing.current = true;
    try {
      const local = await modelExists(projector);
      if (!owns(item)) return;
      if (local.exists) return local.path;
      const approved = await new Promise<boolean>(resolve => Alert.alert(
        'Download vision add-on?', `This model needs a separate vision file (${projector.sizeLabel ?? 'additional storage'}).`, [
          { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
          { text: 'Download', onPress: () => resolve(true) },
        ], { cancelable: true, onDismiss: () => resolve(false) },
      ));
      if (!approved || !owns(item)) return;
      downloading.current = true;
      setProgress(0);
      return await downloadModel(projector, update => {
        if (owns(item)) setProgress(update.fraction);
      }, () => {});
    } catch (error) {
      if (owns(item) && !/cancel/i.test(String(error))) {
        Alert.alert('Vision add-on unavailable', error instanceof Error ? error.message : undefined);
      }
    } finally {
      downloading.current = false;
      preparing.current = false;
      setProgress(undefined);
    }
  };

  return { input, progress, remove, take, select, prepare, owns, cancel: () => cancelDownload(projector) };
}

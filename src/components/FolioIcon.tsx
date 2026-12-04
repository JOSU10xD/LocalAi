import React, { createElement } from 'react';
import { Platform, StyleSheet, UIManager, View, requireNativeComponent, type ViewProps } from 'react-native';
import { useThemedStyles, type Palette } from '../theme';

export type FolioIconName =
  | 'sidebar'
  | 'compose'
  | 'today'
  | 'chat'
  | 'library'
  | 'tools'
  | 'models'
  | 'settings'
  | 'appearance'
  | 'sun'
  | 'moon'
  | 'paperclip'
  | 'arrow-up'
  | 'arrow-right'
  | 'stop'
  | 'search'
  | 'plus'
  | 'close'
  | 'chevron-right'
  | 'chevron-left'
  | 'chevron-down'
  | 'check'
  | 'trash'
  | 'eye-slash'
  | 'doc'
  | 'bookmark'
  | 'bell'
  | 'checklist'
  | 'calculator'
  | 'external'
  | 'layers'
  | 'sliders'
  | 'memory'
  | 'folder'
  | 'grid'
  | 'more'
  | 'photo'
  | 'camera'
  | 'mic'
  | 'speaker';

const SF_SYMBOLS: Record<FolioIconName, string> = {
  sidebar: 'line.3.horizontal',
  compose: 'square.and.pencil',
  today: 'house',
  chat: 'bubble.left',
  library: 'square.stack.3d.up',
  tools: 'square.grid.2x2',
  models: 'cpu',
  settings: 'gearshape',
  appearance: 'paintpalette',
  sun: 'sun.max',
  moon: 'moon',
  paperclip: 'paperclip',
  'arrow-up': 'arrow.up',
  'arrow-right': 'arrow.right',
  stop: 'stop.fill',
  search: 'magnifyingglass',
  plus: 'plus',
  close: 'xmark',
  'chevron-right': 'chevron.right',
  'chevron-left': 'chevron.left',
  'chevron-down': 'chevron.down',
  check: 'checkmark',
  trash: 'trash',
  'eye-slash': 'eye.slash',
  doc: 'doc.text',
  bookmark: 'bookmark',
  bell: 'bell',
  checklist: 'checklist',
  calculator: 'plus.forwardslash.minus',
  external: 'arrow.up.right.square',
  layers: 'square.stack.3d.up',
  sliders: 'slider.horizontal.3',
  memory: 'brain.head.profile',
  folder: 'folder',
  grid: 'square.grid.2x2',
  more: 'ellipsis',
  photo: 'photo',
  camera: 'camera',
  mic: 'mic',
  speaker: 'speaker.wave.2',
};

const SVG_PATHS: Record<FolioIconName, string[]> = {
  sidebar: ['M4 7h16', 'M4 12h16', 'M4 17h16'],
  compose: ['M12 5H6a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-6', 'M18.5 3.5a2.1 2.1 0 0 1 3 3L12 16l-4 1 1-4 9.5-9.5z'],
  today: ['M4 10.5L12 4l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5.5h-5V20H5a1 1 0 0 1-1-1z'],
  chat: ['M5 5h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-4 3v-3H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z'],
  library: ['M12 4L4 8l8 4 8-4-8-4z', 'M4 12l8 4 8-4', 'M4 16l8 4 8-4'],
  tools: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
  models: ['M8 8h8v8H8z', 'M4 10h2', 'M4 14h2', 'M18 10h2', 'M18 14h2', 'M10 4v2', 'M14 4v2', 'M10 18v2', 'M14 18v2'],
  settings: ['M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', 'M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.6 1.6 0 0 0-1-1.5 1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.6 1.6 0 0 0 1.5-1 1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1z'],
  appearance: ['M12 4a8 8 0 1 0 0 16c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.2 0-.9.7-1.5 1.6-1.5H16a4 4 0 0 0 4-4c0-3.3-3.6-6-8-6z'],
  sun: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M12 3v2', 'M12 19v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M3 12h2', 'M19 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4'],
  moon: ['M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z'],
  paperclip: ['M16.5 7.5l-7.2 7.2a2.5 2.5 0 0 1-3.5-3.5l7.9-7.9a4 4 0 0 1 5.6 5.6l-7.9 7.9a5.5 5.5 0 0 1-7.8-7.8L11 4.8'],
  'arrow-up': ['M12 19V5', 'M6 11l6-6 6 6'],
  'arrow-right': ['M5 12h14', 'M13 6l6 6-6 6'],
  stop: ['M7 7h10v10H7z'],
  search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M20 20l-4.2-4.2'],
  plus: ['M12 5v14', 'M5 12h14'],
  close: ['M6 6l12 12', 'M18 6l-12 12'],
  'chevron-right': ['M9 6l6 6-6 6'],
  'chevron-left': ['M15 6l-6 6 6 6'],
  'chevron-down': ['M6 9l6 6 6-6'],
  check: ['M5 13l4 4L19 7'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'],
  'eye-slash': ['M3 12s3.6-6 9-6 9 6 9 6-3.6 6-9 6-9-6-9-6z', 'M4 4l16 16'],
  doc: ['M6 4h8l4 4v12H6z', 'M14 4v4h4', 'M9 13h6', 'M9 17h4'],
  bookmark: ['M6 4h12v16l-6-4-6 4V4z'],
  bell: ['M6 15V10a6 6 0 1 1 12 0v5l2 2H4l2-2z', 'M10 20a2 2 0 0 0 4 0'],
  checklist: ['M10 7h10', 'M10 12h10', 'M10 17h10', 'M4 7l1.5 1.5L8 6', 'M4 12l1.5 1.5L8 11', 'M4 17l1.5 1.5L8 16'],
  calculator: ['M5 6h14v12H5z', 'M8 10h3', 'M9.5 8.5v3', 'M13 14h3'],
  external: ['M14 5h5v5', 'M10 14L19 5', 'M19 13v5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5'],
  layers: ['M12 4L4 8l8 4 8-4-8-4z', 'M4 12l8 4 8-4', 'M4 16l8 4 8-4'],
  sliders: ['M4 7h16', 'M4 12h16', 'M4 17h16', 'M9 5v4', 'M15 10v4', 'M11 15v4'],
  memory: ['M9.5 5a3.5 3.5 0 0 0-3.4 4.3A3.5 3.5 0 0 0 5.5 15a3.5 3.5 0 0 0 4 3.9V5z', 'M14.5 5a3.5 3.5 0 0 1 3.4 4.3A3.5 3.5 0 0 1 18.5 15a3.5 3.5 0 0 1-4 3.9V5z'],
  folder: ['M4 6h6l2 2h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1z'],
  grid: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h6v6h-6z'],
  more: ['M6 12h.01', 'M12 12h.01', 'M18 12h.01'],
  photo: ['M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6z', 'M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z', 'M4 16l4.5-4.5 3.5 3.5 3-3 5 5'],
  camera: ['M4 8a2 2 0 0 1 2-2h2l1.5-2h5L16 6h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8z', 'M12 16a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z'],
  mic: ['M12 3a3 3 0 0 1 3 3v5a3 3 0 1 1-6 0V6a3 3 0 0 1 3-3z', 'M19 10v1a7 7 0 0 1-14 0v-1', 'M12 18v3', 'M8 21h8'],
  speaker: ['M11 5L6 9H3v6h3l5 4V5z', 'M15.5 8.5a5 5 0 0 1 0 7', 'M18.5 6a8.5 8.5 0 0 1 0 12'],
};

interface NativeSymbolProps extends ViewProps {
  symbolName: string;
  symbolPaths?: string;
  symbolColor: string;
  pointSize: number;
  weight: 'regular' | 'medium' | 'semibold';
}

const hasNativeSymbol =
  (Platform.OS === 'ios' || Platform.OS === 'android') &&
  !!UIManager.getViewManagerConfig?.('VerdantSymbolView');
const NativeSymbol = hasNativeSymbol ? requireNativeComponent<NativeSymbolProps>('VerdantSymbolView') : null;

export function FolioIcon({ name, size = 18, color, weight = 'regular' }: {
  name: FolioIconName;
  size?: number;
  color?: string;
  weight?: 'regular' | 'medium' | 'semibold';
}) {
  const { palette, styles } = useThemedStyles(makeStyles);
  const tint = color ?? palette.ink;
  const strokeWidth = weight === 'semibold' ? 2.1 : weight === 'medium' ? 1.85 : 1.65;

  if (Platform.OS === 'web') {
    const paths = SVG_PATHS[name];
    return createElement(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: name === 'stop' ? tint : 'none',
        stroke: tint,
        strokeWidth,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': true,
        style: { display: 'block', flexShrink: 0 },
      },
      ...paths.map((d, index) => createElement('path', { key: index, d })),
    );
  }

  if (NativeSymbol) {
    return (
      <NativeSymbol
        accessible={false}
        style={{ width: size, height: size }}
        symbolName={SF_SYMBOLS[name]}
        symbolPaths={Platform.OS === 'android' ? SVG_PATHS[name].join('|') : undefined}
        symbolColor={tint}
        pointSize={size}
        weight={weight}
      />
    );
  }

  return (
    <View style={[styles.fallbackBox, { width: size, height: size, borderColor: tint }]} accessible={false}>
      <View style={[styles.fallbackDot, { backgroundColor: tint }]} />
    </View>
  );
}

const makeStyles = (_palette: Palette) => StyleSheet.create({
  fallbackBox: {
    borderWidth: 1.5,
    borderRadius: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fallbackDot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
});

import React, { memo, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fontDisplay, fontMono, radius, useThemedStyles, type Palette } from '../theme';

type Block = { kind: 'body' | 'heading' | 'code'; text: string };

function scan(input: string, start: number, finished: boolean) {
  const blocks: Block[] = [];
  let cursor = start;
  while (cursor < input.length) {
    const rest = input.slice(cursor);
    const fence = /^```[^\n]*\n/.exec(rest);
    if (fence) {
      const end = /\n```[ \t]*(?:\n|$)/.exec(rest.slice(fence[0].length));
      if (end) {
        const length = fence[0].length + end.index;
        if (!finished && length + end[0].length === rest.length && !end[0].endsWith('\n')) break;
        blocks.push({ kind: 'code', text: rest.slice(fence[0].length, length) });
        cursor += length + end[0].length;
        continue;
      }
      break;
    }
    const next = input.indexOf('\n', cursor);
    if (next < 0 && !finished) break;
    const line = input.slice(cursor, next < 0 ? input.length : next);
    const heading = /^#{1,6}\s+(.+)/.exec(line);
    blocks.push(heading ? { kind: 'heading', text: heading[1] }
      : { kind: 'body', text: line.replace(/^\s*[-*+]\s+/, '• ') });
    cursor = next < 0 ? input.length : next + 1;
  }
  return { cursor, blocks };
}

const MarkdownBlock = memo(function MarkdownBlock({ block }: { block: Block }) {
  const { styles } = useThemedStyles(makeStyles);
  if (block.kind === 'code') {
    return (
      <View style={styles.codeWrap}>
        <Text selectable style={styles.code}>{block.text}</Text>
      </View>
    );
  }
  if (!block.text) return <View style={styles.space} />;
  const spans = block.text.split(/(`[^`]+?`|\*\*.+?\*\*)/g);
  return (
    <Text
      selectable
      accessibilityRole={block.kind === 'heading' ? 'header' : undefined}
      style={[styles.text, block.kind === 'heading' && styles.heading]}>
      {spans.map((part, index) => index % 2 === 0 ? part : (
        <Text key={index} style={part.startsWith('`') ? styles.mono : styles.bold}>
          {part.startsWith('`') ? part.slice(1, -1) : part.slice(2, -2)}
        </Text>
      ))}
    </Text>
  );
});

export function MarkdownText({ text, streaming }: { text: string; streaming: boolean }) {
  const { styles } = useThemedStyles(makeStyles);
  const cache = useRef({ text: '', cursor: 0, blocks: [] as Block[] });
  const previous = cache.current;
  const valid = text.startsWith(previous.text.slice(0, previous.cursor));
  const next = scan(text, valid ? previous.cursor : 0, !streaming);
  const blocks = valid ? [...previous.blocks, ...next.blocks] : next.blocks;
  cache.current = { text, cursor: next.cursor, blocks };
  const tail = text.slice(next.cursor);
  return (
    <View>
      {blocks.map((block, index) => <MarkdownBlock key={index} block={block} />)}
      {!!tail && <Text selectable style={styles.text}>{tail}</Text>}
    </View>
  );
}

const makeStyles = (palette: Palette) => StyleSheet.create({
  text: { color: palette.ink, fontSize: 16, lineHeight: 25 },
  heading: { color: palette.ink, fontFamily: fontDisplay, fontSize: 21, lineHeight: 28, letterSpacing: -0.3, marginTop: 8, marginBottom: 4 },
  bold: { fontWeight: '700' },
  mono: { fontFamily: fontMono, fontSize: 14, backgroundColor: palette.paperDeep, color: palette.inkSoft },
  codeWrap: {
    backgroundColor: palette.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: palette.line,
    borderRadius: radius.sm,
    paddingHorizontal: 13,
    paddingVertical: 11,
    marginVertical: 8,
  },
  code: { fontFamily: fontMono, fontSize: 13.5, lineHeight: 20, color: palette.ink },
  space: { height: 8 },
});

const OPEN = '<think>';
const CLOSE = '</think>';

/** Hide reasoning control tags while leaving quoted tags and Markdown examples intact. */
export function visibleReply(text: string, streaming = false, legacy = false): string {
  // Process syntax in source order so an escaped, quoted, or fenced tag stays literal.
  const syntax = /^ {0,3}(?:~{3,}|>[^\r\n]*)|\x60+|\\[<\x60"'\\]|"[^"\r\n]*(?:"|(?=\r?$))|(?<!\w)'[^'\r\n]*(?:'|(?=\r?$))|“[^”\r\n]*(?:”|(?=\r?$))|‘[^’\r\n]*(?:’|(?=\r?$))|<\/?think>|<\/?[a-z]*(?![\s\S])/gim;
  let cursor = 0;
  let visible = '';
  let reasoning = false;
  let seenOpening = false;

  let match: RegExpExecArray | null;
  while ((match = syntax.exec(text))) {
    const token = match[0];
    const start = match.index;
    if (!reasoning) visible += text.slice(cursor, start);
    cursor = start + token.length;

    const delimiter = /^(?:\x60+| {0,3}~{3,})$/.test(token) ? token.trimStart() : '';
    if (delimiter) {
      const runs = delimiter[0] === '~' ? /^ {0,3}~{3,}(?=[ \t]*(?:\r?$))/gm : /\x60+/g;
      runs.lastIndex = cursor;
      let end = runs.exec(text);
      while (end && end[0].trimStart() !== delimiter) end = runs.exec(text);
      cursor = end ? runs.lastIndex : text.length;
      syntax.lastIndex = cursor;
      if (!reasoning) visible += text.slice(start, cursor);
      continue;
    } else {
      const lower = token.toLowerCase();
      if (lower === OPEN) {
        reasoning = true;
        seenOpening = true;
        continue;
      }
      if (lower === CLOSE) {
        // Older replies could start inside a block opened by the model template.
        if (legacy && !seenOpening && /(?:^|\n)[ \t]*$/.test(text.slice(0, start)) &&
            /^[ \t]*(?:\r?\n|$)/.test(text.slice(cursor))) {
          visible = '';
        }
        reasoning = false;
        continue;
      }
      if (cursor === text.length && (OPEN.startsWith(lower) || CLOSE.startsWith(lower))) {
        // An unfinished control tag may be the last bytes received before Stop.
        if (streaming || lower.startsWith('</t') || lower.startsWith('<t')) continue;
      }
    }
    if (!reasoning) visible += token;
  }
  return reasoning ? visible : visible + text.slice(cursor);
}

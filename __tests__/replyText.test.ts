import { visibleReply } from '../src/services/replyText';

it('holds split reasoning tags and hidden text at each stream boundary', () => {
  let raw = '';
  const visible = ['<t', 'hink>private', ' detail</th', 'ink>\n', '42', '</thi']
    .map(chunk => {
      raw += chunk;
      return visibleReply(raw, true);
    });
  expect(visible).toEqual(['', '', '', '\n', '\n42', '\n42']);
  expect(visibleReply(raw)).toBe('\n42');
});

it('preserves quoted tags, escaped tags, blockquotes and literal code', () => {
  const literal = [
    'The sample is "<think>quoted</think>".',
    '> <think>quoted on its own line</think>',
    'Inline: \x60</think>\x60.',
    '\x60\x60\x60xml',
    '<think>markup</think>',
    '\x60\x60\x60',
    '~~~',
    '<think>more markup</think>',
    '~~~',
    'Escaped: \\<think>.',
  ].join('\n');
  expect(visibleReply(literal, false, true)).toBe(literal);
});

it('cleans legacy template-prefilled reasoning and drops an unfinished block', () => {
  expect(visibleReply('Old reasoning\n</think>\n\nThe answer.', false, true).trim()).toBe('The answer.');
  expect(visibleReply('Answer. <think>unfinished secret')).toBe('Answer. ');
});

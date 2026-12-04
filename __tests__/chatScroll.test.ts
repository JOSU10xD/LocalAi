import React from 'react';
import { AccessibilityInfo, TextInput } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { ChatInput } from '../src/components/ChatInput';
import { DaybookAction, TodayPage } from '../src/components/Daybook';
import type { CommandRegistry } from '../src/services/commands';
import { shouldFollowReply } from '../src/components/ChatTranscript';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

it('opens Agenda without treating the Daybook button press as an event to edit', async () => {
  const onAgenda = jest.fn();
  let view!: ReactTestRenderer;
  await act(async () => {
    view = create(React.createElement(DaybookAction, { label: 'Agenda', onPress: onAgenda }));
  });
  const agenda = view.root.find(node => node.props.accessibilityLabel === 'Agenda' && typeof node.props.onPress === 'function');
  await act(async () => { agenda.props.onPress({ nativeEvent: { pageX: 130 } }); });
  expect(onAgenda).toHaveBeenCalledTimes(1);
  expect(onAgenda).toHaveBeenCalledWith();
  await act(async () => { view.unmount(); });
});

it('keeps the current draft when a planning suggestion arrives', async () => {
  const send = jest.fn();
  const stop = jest.fn();
  const input = (suggestion?: { text: string }) => React.createElement(ChatInput, {
    ready: true, generating: false, onSend: send, onStop: stop, suggestion,
  });
  let view!: ReactTestRenderer;
  await act(async () => { view = create(input()); });
  const field = () => view.root.findByType(TextInput);
  await act(async () => { field().props.onChangeText('My unfinished thought'); });
  await act(async () => { view.update(input({ text: 'Help me plan my day.' })); });
  expect(field().props.value).toBe('My unfinished thought');
  await act(async () => { field().props.onChangeText(''); });
  await act(async () => { view.update(input({ text: 'Help me plan my day.' })); });
  expect(field().props.value).toBe('Help me plan my day.');
  await act(async () => { view.unmount(); });
});

it('opens the intended timeline event and includes it in the planning suggestion', async () => {
  const reduceMotion = jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  const event = { id: 'agenda-1', title: 'Review the draft', localDate: '2026-12-03' };
  const commands = {
    execute: jest.fn(() => ({ status: 'result', value: [event] })),
    getVersion: () => 0,
    subscribe: () => () => {},
  } as unknown as CommandRegistry;
  const onEdit = jest.fn();
  const onPlan = jest.fn();
  let view!: ReactTestRenderer;
  try {
    await act(async () => { view = create(React.createElement(TodayPage, { commands, onAgenda: jest.fn(), onEdit, onPlan })); });
    const button = (label: string) => view.root.find(node => node.props.accessibilityLabel?.startsWith(label) && typeof node.props.onPress === 'function');
    await act(async () => { button('Edit Review the draft').props.onPress(); });
    expect(onEdit).toHaveBeenCalledWith(event);
    await act(async () => { button('Plan with Verdant').props.onPress(); });
    expect(onPlan).toHaveBeenCalledWith(expect.stringContaining('Review the draft'));
  } finally {
    if (view) await act(async () => { view.unmount(); });
    reduceMotion.mockRestore();
  }
});

it('keeps following a growing reply until the reader scrolls away', () => {
  expect(shouldFollowReply(true, 140, false)).toBe(true);
  expect(shouldFollowReply(true, 140, true)).toBe(false);
  expect(shouldFollowReply(false, 140, false)).toBe(false);
  expect(shouldFollowReply(false, 30, false)).toBe(true);
});

it('keeps a draft editable while a reply is active and sends it after the reply settles', async () => {
  const send = jest.fn();
  const stop = jest.fn();
  const input = (generating: boolean) =>
    React.createElement(ChatInput, { ready: true, generating, onSend: send, onStop: stop });
  let view!: ReactTestRenderer;
  await act(async () => { view = create(input(true)); });
  const field = view.root.findByType(TextInput);
  expect(field.props.editable).not.toBe(false);
  await act(async () => { field.props.onChangeText('draft across replies'); });
  const button = (label: string) => view.root.find(node =>
    node.props.accessibilityLabel === label && typeof node.props.onPress === 'function');
  const stopButton = button('Stop generating');
  await act(async () => { stopButton.props.onPress(); });
  expect(stop).toHaveBeenCalledTimes(1);
  expect(send).not.toHaveBeenCalled();
  await act(async () => { view.update(input(false)); });
  expect(view.root.findByType(TextInput).props.value).toBe('draft across replies');
  await act(async () => { button('Send message').props.onPress(); });
  expect(send).toHaveBeenCalledWith('draft across replies');
  await act(async () => { view.unmount(); });
});

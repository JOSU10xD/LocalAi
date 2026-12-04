import notifee, { AndroidVisibility, AuthorizationStatus, TriggerType } from '@notifee/react-native';
import { Platform } from 'react-native';
import type { NotificationAdapter } from './reminders';

const channelId = 'verdant-agenda';

export const nativeNotificationAdapter: NotificationAdapter = {
  async allowed() {
    const settings = await notifee.getNotificationSettings();
    if (settings.authorizationStatus < AuthorizationStatus.AUTHORIZED) return false;
    return Platform.OS !== 'android' || !(await notifee.getChannel(channelId))?.blocked;
  },
  async request() {
    const settings = await notifee.requestPermission();
    return settings.authorizationStatus >= AuthorizationStatus.AUTHORIZED;
  },
  async pending() {
    const items = await notifee.getTriggerNotifications();
    return items.flatMap(({ notification, trigger }) => (
      notification.id && trigger.type === TriggerType.TIMESTAMP
        ? [{ id: notification.id, at: trigger.timestamp, title: notification.title ?? '', body: notification.body ?? '' }]
        : []
    ));
  },
  async schedule(item) {
    if (Platform.OS === 'android') {
      await notifee.createChannel({ id: channelId, name: 'Verdant reminders', visibility: AndroidVisibility.PRIVATE });
    }
    await notifee.createTriggerNotification({
      id: item.id, title: item.title, body: item.body,
      android: { channelId, pressAction: { id: 'default' } },
    }, { type: TriggerType.TIMESTAMP, timestamp: item.at });
  },
  async cancel(id) {
    await notifee.cancelTriggerNotification(id);
  },
};

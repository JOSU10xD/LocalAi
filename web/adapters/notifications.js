let allowed = false;
const pending = new Map();
export const nativeNotificationAdapter = {
  allowed: async () => allowed,
  request: async () => { allowed = true; return allowed; },
  pending: async () => [...pending.values()],
  schedule: async reminder => pending.set(reminder.id, reminder),
  cancel: async id => pending.delete(id),
};

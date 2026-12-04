import { getPreference, setPreference } from './chatStore';
import type { Database } from './database';

const nudgeId = 'verdant-inactivity';
const eventPrefix = 'agenda-';

export type NudgeHours = 0 | 24 | 48;
export interface ReminderTrigger {
  id: string;
  at: number;
  title: string;
  body: string;
}

export interface NotificationAdapter {
  allowed(): Promise<boolean>;
  request(): Promise<boolean>;
  pending(): Promise<ReminderTrigger[]>;
  schedule(trigger: ReminderTrigger): Promise<void>;
  cancel(id: string): Promise<void>;
}

export type ReminderStatus = { allowed: boolean; failed: number };

export class ReminderService {
  private tail: Promise<ReminderStatus> = Promise.resolve({ allowed: false, failed: 0 });
  constructor(private db: Database, private adapter: NotificationAdapter, private now = Date.now) {}

  get nudgeHours(): NudgeHours {
    const value = getPreference(this.db, 'nudgeHours');
    return value === '24' ? 24 : value === '48' ? 48 : 0;
  }

  setNudgeHours(value: NudgeHours) {
    setPreference(this.db, 'nudgeHours', String(value));
    return this.recordForegroundUse();
  }

  recordForegroundUse() {
    setPreference(this.db, 'lastForeground', String(this.now()));
    return this.reconcile();
  }

  async requestPermission() {
    try {
      await this.adapter.request();
    } catch {
      return { allowed: false, failed: 1 };
    }
    return this.reconcile();
  }

  reconcile() {
    this.tail = this.tail.catch(() => ({ allowed: false, failed: 1 })).then(() => this.sync());
    return this.tail;
  }

  private async sync(): Promise<ReminderStatus> {
    let allowed = false;
    try {
      allowed = await this.adapter.allowed();
      const existing = await this.adapter.pending();
      const desired = allowed ? this.desired() : new Map<string, ReminderTrigger>();
      let failed = 0;

      for (const item of existing) {
        if (!item.id.startsWith(eventPrefix) && item.id !== nudgeId) continue;
        const expected = desired.get(item.id);
        if (expected) {
          if (expected.at === item.at && expected.title === item.title && expected.body === item.body) desired.delete(item.id);
        } else {
          try {
            await this.adapter.cancel(item.id);
          } catch {
            failed += 1;
          }
        }
      }
      for (const item of desired.values()) {
        try {
          await this.adapter.schedule(item);
        } catch {
          failed += 1;
        }
      }
      return { allowed, failed };
    } catch {
      return { allowed, failed: 1 };
    }
  }

  private desired() {
    const now = this.now();
    const rows = this.db.execute(`SELECT a.id AS event_id, r.due_at, a.title
      FROM reminders r JOIN agenda a ON a.id = r.event_id
      WHERE r.enabled = 1 AND r.due_at > ? ORDER BY r.due_at`, [now]);
    const triggers = new Map<string, ReminderTrigger>();
    for (const row of rows) {
      const id = `${eventPrefix}${row.event_id}`;
      triggers.set(id, { id, at: Number(row.due_at), title: String(row.title), body: 'Verdant agenda reminder' });
    }
    const hours = this.nudgeHours;
    const lastUse = Number(getPreference(this.db, 'lastForeground'));
    const due = lastUse + hours * 3600000;
    if (hours && lastUse > 0 && due > now) {
      triggers.set(nudgeId, { id: nudgeId, at: due, title: 'Verdant', body: 'Pick up where you left off.' });
    }
    return triggers;
  }
}

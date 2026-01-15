import type { BusySlot, CalendarConfig, CalendarWindow } from "../calendar/types.js";

export type UserSettings = {
  userId: number;
  calendars: CalendarConfig[];
  reminderMinutes?: number;
  finalizeHours?: number;
};

export type ScheduleSession = {
  id: string;
  chatId: number;
  organizerId: number;
  createdAt: Date;
  window: CalendarWindow;
  title: string;
  description?: string;
  acceptedUserIds: Set<number>;
  declinedUserIds: Set<number>;
  respondedUserIds: Set<number>;
  notes: Map<number, string>;
  busyByUser: Map<number, BusySlot[]>;
  reminderTimeoutId?: NodeJS.Timeout;
  finalizeTimeoutId?: NodeJS.Timeout;
  finalized: boolean;
};

export class MemoryStore {
  private userSettings = new Map<number, UserSettings>();
  private sessions = new Map<number, ScheduleSession>();

  getUserSettings(userId: number): UserSettings | undefined {
    return this.userSettings.get(userId);
  }

  updateUserSettings(userId: number, calendars: CalendarConfig[]): UserSettings {
    const existing = this.userSettings.get(userId);
    const settings: UserSettings = {
      userId,
      calendars,
      reminderMinutes: existing?.reminderMinutes,
      finalizeHours: existing?.finalizeHours
    };
    this.userSettings.set(userId, settings);
    return settings;
  }

  updateUserPreferences(
    userId: number,
    preferences: { reminderMinutes?: number; finalizeHours?: number }
  ): UserSettings {
    const existing = this.userSettings.get(userId);
    const settings: UserSettings = {
      userId,
      calendars: existing?.calendars ?? [],
      reminderMinutes: preferences.reminderMinutes ?? existing?.reminderMinutes,
      finalizeHours: preferences.finalizeHours ?? existing?.finalizeHours
    };
    this.userSettings.set(userId, settings);
    return settings;
  }

  clearUserSettings(userId: number): void {
    this.userSettings.delete(userId);
  }

  getSession(chatId: number): ScheduleSession | undefined {
    return this.sessions.get(chatId);
  }

  createSession(
    chatId: number,
    organizerId: number,
    window: CalendarWindow,
    details: { title: string; description?: string }
  ): ScheduleSession {
    const session: ScheduleSession = {
      id: `${chatId}-${Date.now()}`,
      chatId,
      organizerId,
      createdAt: new Date(),
      window,
      title: details.title,
      description: details.description,
      acceptedUserIds: new Set(),
      declinedUserIds: new Set(),
      respondedUserIds: new Set(),
      notes: new Map(),
      busyByUser: new Map(),
      finalized: false
    };

    this.sessions.set(chatId, session);
    return session;
  }

  clearSession(chatId: number): void {
    const session = this.sessions.get(chatId);
    if (session?.reminderTimeoutId) {
      clearTimeout(session.reminderTimeoutId);
    }
    if (session?.finalizeTimeoutId) {
      clearTimeout(session.finalizeTimeoutId);
    }
    this.sessions.delete(chatId);
  }

  addAcceptance(chatId: number, userId: number, note: string | undefined, busy: BusySlot[]): void {
    const session = this.sessions.get(chatId);
    if (!session) {
      return;
    }

    session.acceptedUserIds.add(userId);
    session.respondedUserIds.add(userId);
    session.busyByUser.set(userId, busy);
    if (note) {
      session.notes.set(userId, note);
    }
  }

  addDecline(chatId: number, userId: number, note: string | undefined): void {
    const session = this.sessions.get(chatId);
    if (!session) {
      return;
    }

    session.declinedUserIds.add(userId);
    session.respondedUserIds.add(userId);
    if (note) {
      session.notes.set(userId, note);
    }
  }

}

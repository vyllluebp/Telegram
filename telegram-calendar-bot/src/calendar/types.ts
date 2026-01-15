export type CalendarWindow = {
  start: Date;
  end: Date;
};

export type BusySlot = {
  start: Date;
  end: Date;
  source: string;
  title?: string;
};

export type CalendarConfig =
  | {
      provider: "macos";
      calendars?: string[];
    }
  | {
      provider: "google";
      refreshToken: string;
      calendarId?: string;
    }
  | {
      provider: "outlook";
      accessToken: string;
      calendarId?: string;
    }
  | {
      provider: "ics";
      url: string;
    };

export type CalendarResult = {
  provider: CalendarConfig["provider"];
  busy: BusySlot[];
};

export type CalendarEventDetails = {
  start: Date;
  end: Date;
  summary: string;
  description?: string;
};

export type CalendarEventResult = {
  provider: CalendarConfig["provider"];
  success: boolean;
  message?: string;
};

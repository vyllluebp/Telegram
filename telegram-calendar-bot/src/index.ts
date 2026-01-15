import dotenv from "dotenv";
import { Telegraf } from "telegraf";
import { collectBusySlots, createCalendarEvents, flattenBusy } from "./calendar/index.js";
import type { CalendarConfig, CalendarEventDetails, CalendarEventResult, CalendarWindow } from "./calendar/types.js";
import { findCommonSlots } from "./scheduling/meetingPlanner.js";
import { MemoryStore } from "./store/memoryStore.js";

dotenv.config();

const token = process.env.BOT_TOKEN;
if (!token) {
  throw new Error("BOT_TOKEN is required");
}

const bot = new Telegraf(token);
const store = new MemoryStore();
const DEFAULT_WINDOW_DAYS = 14;
const REMINDER_MINUTES = 60;
const FINALIZE_HOURS = 3;
const DEFAULT_SLOT_OPTIONS = {
  slotMinutes: 60,
  stepMinutes: 30,
  workStartHour: 9,
  workEndHour: 17
};

bot.start(ctx => {
  ctx.reply(getHelpText());
});

bot.help(ctx => {
  ctx.reply(getHelpText());
});

bot.command("schedule_settings", async ctx => {
  const text = getText(ctx);
  const args = getCommandArgs(text);
  const userId = ctx.from?.id;

  if (!userId) {
    return;
  }

  if (args.length === 0) {
    const settings = store.getUserSettings(userId);
    if (!settings || settings.calendars.length === 0) {
      ctx.reply(
        "No calendars configured. Use /schedule_settings macos|google|outlook|ics or /schedule_settings reminder|finalize."
      );
      return;
    }

    const reminderMinutes = settings.reminderMinutes ?? REMINDER_MINUTES;
    const finalizeHours = settings.finalizeHours ?? FINALIZE_HOURS;
    ctx.reply(
      [
        `Current calendars: ${formatCalendars(settings.calendars)}`,
        `Reminder: ${reminderMinutes} minutes`,
        `Auto-finalize: ${finalizeHours} hours`
      ].join("\n")
    );
    return;
  }

  const subcommand = args[0]?.toLowerCase();
  const existing = store.getUserSettings(userId)?.calendars ?? [];

  if (subcommand === "clear") {
    store.clearUserSettings(userId);
    ctx.reply("Cleared your calendar settings.");
    return;
  }

  if (subcommand === "reminder") {
    const minutes = Number(args[1]);
    if (!minutes || minutes < 1) {
      ctx.reply("Usage: /schedule_settings reminder <minutes>");
      return;
    }

    store.updateUserPreferences(userId, { reminderMinutes: minutes });
    ctx.reply(`Reminder delay set to ${minutes} minutes.`);
    return;
  }

  if (subcommand === "finalize") {
    const hours = Number(args[1]);
    if (!hours || hours < 1) {
      ctx.reply("Usage: /schedule_settings finalize <hours>");
      return;
    }

    store.updateUserPreferences(userId, { finalizeHours: hours });
    ctx.reply(`Auto-finalize delay set to ${hours} hours.`);
    return;
  }

  if (subcommand === "macos") {
    const names = args
      .slice(1)
      .join(" ")
      .split(",")
      .map(name => name.trim())
      .filter(Boolean);
    const updated = upsertCalendar(existing, { provider: "macos", calendars: names });
    store.updateUserSettings(userId, updated);
    ctx.reply(`Saved macOS calendars: ${names.length ? names.join(", ") : "all"}`);
    return;
  }

  if (subcommand === "google") {
    const refreshToken = args[1];
    const calendarId = args[2];
    if (!refreshToken) {
      ctx.reply("Usage: /schedule_settings google <refreshToken> [calendarId]");
      return;
    }

    const updated = upsertCalendar(existing, {
      provider: "google",
      refreshToken,
      calendarId
    });
    store.updateUserSettings(userId, updated);
    ctx.reply("Saved Google Calendar settings.");
    return;
  }

  if (subcommand === "outlook") {
    const accessToken = args[1];
    const calendarId = args[2];
    if (!accessToken) {
      ctx.reply("Usage: /schedule_settings outlook <accessToken> [calendarId]");
      return;
    }

    const updated = upsertCalendar(existing, {
      provider: "outlook",
      accessToken,
      calendarId
    });
    store.updateUserSettings(userId, updated);
    ctx.reply("Saved Outlook settings.");
    return;
  }

  if (subcommand === "ics") {
    const url = args[1];
    if (!url) {
      ctx.reply("Usage: /schedule_settings ics <url-or-path>");
      return;
    }

    const updated = upsertCalendar(existing, { provider: "ics", url }, true);
    store.updateUserSettings(userId, updated);
    ctx.reply("Saved ICS calendar.");
    return;
  }

  ctx.reply(
    "Unknown /schedule_settings option. Try macos, google, outlook, ics, reminder, finalize, or clear."
  );
});

bot.command("schedule", ctx => {
  const chatId = ctx.chat?.id;
  const userId = ctx.from?.id;
  if (!chatId || !userId) {
    return;
  }

  store.clearSession(chatId);
  const window = getDefaultWindow();
  const { title, description } = parseScheduleDetails(getText(ctx));
  const session = store.createSession(chatId, userId, window, { title, description });
  const organizerSettings = store.getUserSettings(userId);
  const reminderMinutes = organizerSettings?.reminderMinutes ?? REMINDER_MINUTES;
  const finalizeHours = organizerSettings?.finalizeHours ?? FINALIZE_HOURS;

  session.reminderTimeoutId = setTimeout(() => {
    sendReminder(chatId);
  }, reminderMinutes * 60 * 1000);

  session.finalizeTimeoutId = setTimeout(() => {
    finalizeSession(chatId, "time");
  }, finalizeHours * 60 * 60 * 1000);

  ctx.reply(
    [
      `Scheduling "${title}" started for the next 14 days.`,
      "Participants: configure calendars with /schedule_settings.",
      "Then send /accept with an optional preference note.",
      "If you cannot join, send /decline.",
      "Example: /accept prefer mornings or /accept after 3pm",
      `Reminder will be sent in ${reminderMinutes} minutes. Auto-finalize in ${finalizeHours}h.`
    ].join("\n")
  );
});

bot.command("accept", async ctx => {
  const chatId = ctx.chat?.id;
  const userId = ctx.from?.id;
  if (!chatId || !userId) {
    return;
  }

  const session = store.getSession(chatId);
  if (!session) {
    ctx.reply("No active schedule in this chat. Start with /schedule.");
    return;
  }

  if (session.finalized) {
    ctx.reply("This scheduling session is already finalized.");
    return;
  }

  const settings = store.getUserSettings(userId);
  if (!settings || settings.calendars.length === 0) {
    ctx.reply("Please configure calendars with /schedule_settings before /accept.");
    return;
  }

  const note = getCommandArgs(getText(ctx)).join(" ").trim();
  let results;
  try {
    results = await collectBusySlots(settings.calendars, session.window);
  } catch (error) {
    ctx.reply(`Could not read your calendars: ${String(error)}`);
    return;
  }

  const busySlots = flattenBusy(results);
  store.addAcceptance(chatId, userId, note, busySlots);

  const accepted = Array.from(session.busyByUser.values());
  const proposals = findCommonSlots(accepted, session.window, DEFAULT_SLOT_OPTIONS).slice(0, 5);


  if (proposals.length === 0) {
    ctx.reply("No common free slots found with current participants.");
    return;
  }

  ctx.reply(formatProposalMessage(proposals, session.window, session));
});

bot.command("decline", ctx => {
  const chatId = ctx.chat?.id;
  const userId = ctx.from?.id;
  if (!chatId || !userId) {
    return;
  }

  const session = store.getSession(chatId);
  if (!session) {
    ctx.reply("No active schedule in this chat.");
    return;
  }

  if (session.finalized) {
    ctx.reply("This scheduling session is already finalized.");
    return;
  }

  const note = getCommandArgs(getText(ctx)).join(" ").trim();
  store.addDecline(chatId, userId, note || undefined);

  ctx.reply("Thanks! You have been marked as unavailable.");
});

bot.command("finalize", ctx => {
  const chatId = ctx.chat?.id;
  if (!chatId) {
    return;
  }

  finalizeSession(chatId, "manual");
});

bot.command("finalize_ics", ctx => {
  const chatId = ctx.chat?.id;
  if (!chatId) {
    return;
  }

  const option = Number(getCommandArgs(getText(ctx))[0]);
  if (!option || option < 1) {
    ctx.reply("Usage: /finalize_ics <option-number>");
    return;
  }

  finalizeSession(chatId, "manual", option);
});

bot.command("cancel", ctx => {
  const chatId = ctx.chat?.id;
  if (!chatId) {
    return;
  }

  store.clearSession(chatId);
  ctx.reply("Scheduling session cleared.");
});

bot.launch();

function sendReminder(chatId: number): void {
  const session = store.getSession(chatId);
  if (!session || session.finalized) {
    return;
  }

  bot.telegram.sendMessage(
    chatId,
    "Reminder: please respond with /accept (and an optional note) or /decline."
  );
}

function clearSessionTimers(session: { reminderTimeoutId?: NodeJS.Timeout; finalizeTimeoutId?: NodeJS.Timeout }): void {
  if (session.reminderTimeoutId) {
    clearTimeout(session.reminderTimeoutId);
    session.reminderTimeoutId = undefined;
  }
  if (session.finalizeTimeoutId) {
    clearTimeout(session.finalizeTimeoutId);
    session.finalizeTimeoutId = undefined;
  }
}

async function finalizeSession(chatId: number, reason: "manual" | "time", option?: number): Promise<void> {
  const session = store.getSession(chatId);
  if (!session) {
    if (reason === "manual") {
      bot.telegram.sendMessage(chatId, "No active schedule in this chat.");
    }
    return;
  }

  if (session.finalized) {
    return;
  }

  const accepted = Array.from(session.busyByUser.values());
  if (accepted.length === 0) {
    session.finalized = true;
    clearSessionTimers(session);
    bot.telegram.sendMessage(chatId, "No availability received, so I could not propose a slot.");
    return;
  }

  const proposals = findCommonSlots(accepted, session.window, DEFAULT_SLOT_OPTIONS);
  if (proposals.length === 0) {
    session.finalized = true;
    clearSessionTimers(session);
    bot.telegram.sendMessage(chatId, "No common free slots found with current participants.");
    return;
  }

  const index = option ? option - 1 : 0;
  if (index < 0 || index >= proposals.length) {
    bot.telegram.sendMessage(chatId, `Option ${option} is not available. Choose 1-${proposals.length}.`);
    return;
  }

  session.finalized = true;
  clearSessionTimers(session);

  const chosen = proposals[index];
  const message = formatFinalizedMessage(chosen, session.window, reason, session);
  await bot.telegram.sendMessage(chatId, message);

  const eventDetails = buildEventDetails(chosen, session);
  const writeback = await createEventsForParticipants(session, eventDetails);
  if (writeback.failureMessages.length > 0) {
    await bot.telegram.sendMessage(
      chatId,
      `Calendar writeback had some issues:\n${writeback.failureMessages.join("\n")}`
    );
  } else if (writeback.successCount > 0) {
    await bot.telegram.sendMessage(chatId, "Calendar events created for participants.");
  }

  await sendIcsToChat(chatId, chosen, session);
}

async function sendIcsToChat(
  chatId: number,
  slot: { start: Date; end: Date },
  session: { title: string; description?: string }
): Promise<void> {
  const ics = buildIcs(
    slot,
    session.title || "Meeting",
    session.description ?? "Scheduled by Telegram bot"
  );
  await bot.telegram.sendDocument(chatId, {
    source: Buffer.from(ics, "utf8"),
    filename: "meeting.ics"
  });
}

async function createEventsForParticipants(
  session: { acceptedUserIds: Set<number> },
  details: CalendarEventDetails
): Promise<{ successCount: number; failureMessages: string[] }> {
  const failureMessages: string[] = [];
  let successCount = 0;

  const userIds = Array.from(session.acceptedUserIds);
  for (const userId of userIds) {
    const settings = store.getUserSettings(userId);
    if (!settings || settings.calendars.length === 0) {
      continue;
    }

    const results = await createCalendarEvents(settings.calendars, details);
    const { failures, successes } = summarizeEventResults(userId, results);
    successCount += successes;
    failureMessages.push(...failures);
  }

  return { successCount, failureMessages };
}

function summarizeEventResults(
  userId: number,
  results: CalendarEventResult[]
): { failures: string[]; successes: number } {
  const failures: string[] = [];
  let successes = 0;

  for (const result of results) {
    if (result.success) {
      successes += 1;
    } else {
      failures.push(`User ${userId} (${result.provider}): ${result.message ?? "unknown error"}`);
    }
  }

  return { failures, successes };
}

function buildEventDetails(
  slot: { start: Date; end: Date },
  session: { title: string; description?: string }
): CalendarEventDetails {
  return {
    start: slot.start,
    end: slot.end,
    summary: session.title || "Meeting",
    description: session.description ?? "Scheduled by Telegram bot"
  };
}

function buildIcs(slot: { start: Date; end: Date }, summary: string, description: string): string {
  const uid = `${Date.now()}-${Math.random().toString(16).slice(2)}@telegram`;
  const dtstamp = formatIcsDate(new Date());
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Telegram Calendar Bot//EN",
    "CALSCALE:GREGORIAN",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${formatIcsDate(slot.start)}`,
    `DTEND:${formatIcsDate(slot.end)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    "END:VEVENT",
    "END:VCALENDAR"
  ].join("\r\n");
}

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\n/g, "\\n");
}

function formatIcsDate(date: Date): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function formatFinalizedMessage(
  slot: { start: Date; end: Date },
  window: CalendarWindow,
  reason: "manual" | "time",
  session: { title: string }
): string {
  const formatter = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });
  const prefix = reason === "time" ? "Auto-finalized" : "Finalized";
  return `${prefix} "${session.title}" (${window.start.toDateString()} → ${window.end.toDateString()}): ${formatter.format(
    slot.start
  )} - ${formatter.format(slot.end)}. Attached is an .ics file.`;
}

function getDefaultWindow(): CalendarWindow {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  const end = new Date(start);
  end.setDate(end.getDate() + DEFAULT_WINDOW_DAYS);
  return { start, end };
}

function getHelpText(): string {
  return [
    "Commands:",
    "/schedule [Title | Description] - start a scheduling session",
    "/schedule_settings - configure calendars",
    "/schedule_settings reminder <minutes> - set reminder delay",
    "/schedule_settings finalize <hours> - set auto-finalize delay",
    "/accept [note] - share availability + preference note",
    "/decline [note] - opt out of this session",
    "/finalize - finalize with the top slot",
    "/finalize_ics <option> - finalize with specific slot",
    "/cancel - clear session"
  ].join("\n");
}


function getText(ctx: { message?: { text?: string } }): string {
  return ctx.message?.text ?? "";
}

function getCommandArgs(text: string): string[] {
  const parts = text.split(" ").filter(Boolean);
  return parts.slice(1);
}

function formatCalendars(configs: CalendarConfig[]): string {
  return configs
    .map(config => {
      switch (config.provider) {
        case "macos":
          return `macos(${config.calendars?.join(", ") || "all"})`;
        case "google":
          return `google(${config.calendarId ?? "primary"})`;
        case "outlook":
          return `outlook(${config.calendarId ?? "primary"})`;
        case "ics":
          return `ics(${config.url})`;
        default:
          return config.provider;
      }
    })
    .join(", ");
}

function parseScheduleDetails(text: string): { title: string; description?: string } {
  const args = getCommandArgs(text).join(" ").trim();
  if (!args) {
    return { title: "Meeting" };
  }

  const [titlePart, ...rest] = args.split("|");
  const title = titlePart?.trim() || "Meeting";
  const description = rest.join("|").trim();
  return description ? { title, description } : { title };
}

function upsertCalendar(
  configs: CalendarConfig[],
  newConfig: CalendarConfig,
  allowMultiple = false
): CalendarConfig[] {
  if (allowMultiple && newConfig.provider === "ics") {
    const filtered = configs.filter(
      config => !(config.provider === "ics" && config.url === newConfig.url)
    );
    return [...filtered, newConfig];
  }

  const filtered = configs.filter(config => config.provider !== newConfig.provider);
  return [...filtered, newConfig];
}

function formatProposalMessage(
  proposals: { start: Date; end: Date }[],
  window: CalendarWindow,
  session?: { title: string }
): string {
  const formatter = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
  });

  const formatted = proposals.map(
    (slot, index) => `${index + 1}. ${formatter.format(slot.start)} - ${formatter.format(slot.end)}`
  );

  const title = session?.title ? ` "${session.title}"` : "";
  return [
    `Proposed slots${title} (${window.start.toDateString()} → ${window.end.toDateString()}):`,
    ...formatted,
    "Use /finalize_ics <option> to generate an invite, or wait for auto-finalize."
  ].join("\n");
}

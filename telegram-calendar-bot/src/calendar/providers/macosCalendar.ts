import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { BusySlot, CalendarEventDetails, CalendarWindow } from "../types.js";

const execFileAsync = promisify(execFile);

export async function getMacOsBusySlots(
  window: CalendarWindow,
  calendars: string[] | undefined
): Promise<BusySlot[]> {
  const calendarNames = calendars ?? [];
  const script = `const Calendar = Application('Calendar');
const startDate = new Date(${JSON.stringify(window.start.toISOString())});
const endDate = new Date(${JSON.stringify(window.end.toISOString())});
const selected = ${JSON.stringify(calendarNames)};
const results = [];
Calendar.calendars().forEach(cal => {
  const name = cal.name();
  if (selected.length > 0 && !selected.includes(name)) return;
  const events = cal.events();
  events.forEach(ev => {
    const start = ev.startDate();
    const end = ev.endDate();
    if (!start || !end) return;
    if (start >= endDate || end <= startDate) return;
    results.push({
      start: start.toISOString(),
      end: end.toISOString(),
      title: ev.summary(),
      source: name
    });
  });
});
JSON.stringify(results);`;

  try {
    const { stdout } = await execFileAsync("osascript", ["-l", "JavaScript", "-e", script]);
    const parsed = JSON.parse(stdout.trim()) as Array<{
      start: string;
      end: string;
      title?: string;
      source: string;
    }>;
    return parsed.map(item => ({
      start: new Date(item.start),
      end: new Date(item.end),
      title: item.title,
      source: `macos:${item.source}`
    }));
  } catch (error) {
    throw new Error(
      `macOS calendar access failed. Ensure Calendar access is granted. ${String(error)}`
    );
  }
}

export async function createMacOsEvent(
  details: CalendarEventDetails,
  calendars: string[] | undefined
): Promise<void> {
  const calendarNames = calendars ?? [];
  const script = `const Calendar = Application('Calendar');
const summary = ${JSON.stringify(details.summary)};
const description = ${JSON.stringify(details.description ?? "")};
const startDate = new Date(${JSON.stringify(details.start.toISOString())});
const endDate = new Date(${JSON.stringify(details.end.toISOString())});
const selected = ${JSON.stringify(calendarNames)};
let target = Calendar.defaultCalendar();
if (selected.length > 0) {
  const found = Calendar.calendars().find(cal => selected.includes(cal.name()));
  if (found) target = found;
}
target.events.push({
  summary,
  description,
  startDate,
  endDate
});`;

  try {
    await execFileAsync("osascript", ["-l", "JavaScript", "-e", script]);
  } catch (error) {
    throw new Error(`macOS calendar event creation failed. ${String(error)}`);
  }
}

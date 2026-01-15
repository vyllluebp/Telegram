import ical from "node-ical";
import type { BusySlot, CalendarWindow } from "../types.js";

const urlRegex = /^https?:/i;

export async function getIcsBusySlots(
  window: CalendarWindow,
  url: string
): Promise<BusySlot[]> {
  const data = urlRegex.test(url)
    ? await ical.async.fromURL(url)
    : await ical.async.parseFile(url);

  return Object.values(data)
    .filter(item => item.type === "VEVENT")
    .map(event => event as ical.VEvent)
    .filter(event => event.start && event.end)
    .filter(event => event.start < window.end && event.end > window.start)
    .map(event => ({
      start: new Date(event.start),
      end: new Date(event.end),
      title: event.summary,
      source: `ics:${url}`
    }));
}

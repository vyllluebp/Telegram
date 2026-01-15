import type {
  BusySlot,
  CalendarConfig,
  CalendarEventDetails,
  CalendarEventResult,
  CalendarResult,
  CalendarWindow
} from "./types.js";
import { createGoogleEvent, getGoogleBusySlots } from "./providers/googleCalendar.js";
import { createMacOsEvent, getMacOsBusySlots } from "./providers/macosCalendar.js";
import { createOutlookEvent, getOutlookBusySlots } from "./providers/outlookCalendar.js";
import { getIcsBusySlots } from "./providers/icsCalendar.js";

export async function collectBusySlots(
  configs: CalendarConfig[],
  window: CalendarWindow
): Promise<CalendarResult[]> {
  const results = await Promise.all(
    configs.map(async config => {
      const busy = await getBusySlotsForConfig(config, window);
      return { provider: config.provider, busy };
    })
  );

  return results;
}

export function flattenBusy(results: CalendarResult[]): BusySlot[] {
  return results.flatMap(result => result.busy);
}

export async function createCalendarEvents(
  configs: CalendarConfig[],
  details: CalendarEventDetails
): Promise<CalendarEventResult[]> {
  const results = await Promise.all(
    configs.map(async config => {
      try {
        await createEventForConfig(config, details);
        return { provider: config.provider, success: true } satisfies CalendarEventResult;
      } catch (error) {
        return {
          provider: config.provider,
          success: false,
          message: String(error)
        } satisfies CalendarEventResult;
      }
    })
  );

  return results;
}

async function getBusySlotsForConfig(
  config: CalendarConfig,
  window: CalendarWindow
): Promise<BusySlot[]> {
  switch (config.provider) {
    case "macos":
      return getMacOsBusySlots(window, config.calendars);
    case "google":
      return getGoogleBusySlots(window, config.refreshToken, config.calendarId);
    case "outlook":
      return getOutlookBusySlots(window, config.accessToken, config.calendarId);
    case "ics":
      return getIcsBusySlots(window, config.url);
    default:
      return [];
  }
}

async function createEventForConfig(
  config: CalendarConfig,
  details: CalendarEventDetails
): Promise<void> {
  switch (config.provider) {
    case "macos":
      await createMacOsEvent(details, config.calendars);
      return;
    case "google":
      await createGoogleEvent(details, config.refreshToken, config.calendarId);
      return;
    case "outlook":
      await createOutlookEvent(details, config.accessToken, config.calendarId);
      return;
    case "ics":
      throw new Error("ICS calendars do not support event creation.");
    default:
      return;
  }
}

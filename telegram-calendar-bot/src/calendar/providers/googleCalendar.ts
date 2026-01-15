import { google } from "googleapis";
import type { BusySlot, CalendarEventDetails, CalendarWindow } from "../types.js";

export async function getGoogleBusySlots(
  window: CalendarWindow,
  refreshToken: string,
  calendarId = "primary"
): Promise<BusySlot[]> {
  const auth = getGoogleAuth(refreshToken);
  const calendar = google.calendar({ version: "v3", auth });
  const response = await calendar.freebusy.query({
    requestBody: {
      timeMin: window.start.toISOString(),
      timeMax: window.end.toISOString(),
      items: [{ id: calendarId }]
    }
  });

  const busy = response.data.calendars?.[calendarId]?.busy ?? [];
  return busy.map(slot => ({
    start: new Date(slot.start ?? ""),
    end: new Date(slot.end ?? ""),
    source: `google:${calendarId}`
  }));
}

export async function createGoogleEvent(
  details: CalendarEventDetails,
  refreshToken: string,
  calendarId = "primary"
): Promise<void> {
  const auth = getGoogleAuth(refreshToken);
  const calendar = google.calendar({ version: "v3", auth });
  await calendar.events.insert({
    calendarId,
    requestBody: {
      summary: details.summary,
      description: details.description,
      start: { dateTime: details.start.toISOString() },
      end: { dateTime: details.end.toISOString() }
    }
  });
}

function getGoogleAuth(refreshToken: string): InstanceType<typeof google.auth.OAuth2> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error("Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET in env.");
  }

  const auth = new google.auth.OAuth2({
    clientId,
    clientSecret
  });
  auth.setCredentials({ refresh_token: refreshToken });
  return auth;
}

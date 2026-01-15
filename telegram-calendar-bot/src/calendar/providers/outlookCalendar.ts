import type { BusySlot, CalendarEventDetails, CalendarWindow } from "../types.js";

export async function getOutlookBusySlots(
  window: CalendarWindow,
  accessToken: string,
  calendarId?: string
): Promise<BusySlot[]> {
  const base = calendarId
    ? `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(
        calendarId
      )}/calendarView`
    : "https://graph.microsoft.com/v1.0/me/calendarView";

  const url = new URL(base);
  url.searchParams.set("startDateTime", window.start.toISOString());
  url.searchParams.set("endDateTime", window.end.toISOString());
  url.searchParams.set("$select", "subject,start,end");
  url.searchParams.set("$top", "200");

  const response = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`
    }
  });

  if (!response.ok) {
    throw new Error(`Outlook API error ${response.status}`);
  }

  const data = (await response.json()) as {
    value?: Array<{ subject?: string; start?: { dateTime: string }; end?: { dateTime: string } }>;
  };

  const events = data.value ?? [];
  return events
    .filter(event => event.start?.dateTime && event.end?.dateTime)
    .map(event => ({
      start: new Date(event.start!.dateTime),
      end: new Date(event.end!.dateTime),
      title: event.subject,
      source: calendarId ? `outlook:${calendarId}` : "outlook:primary"
    }));
}

export async function createOutlookEvent(
  details: CalendarEventDetails,
  accessToken: string,
  calendarId?: string
): Promise<void> {
  const base = calendarId
    ? `https://graph.microsoft.com/v1.0/me/calendars/${encodeURIComponent(calendarId)}/events`
    : "https://graph.microsoft.com/v1.0/me/events";

  const response = await fetch(base, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      subject: details.summary,
      body: {
        contentType: "text",
        content: details.description ?? ""
      },
      start: {
        dateTime: details.start.toISOString(),
        timeZone: "UTC"
      },
      end: {
        dateTime: details.end.toISOString(),
        timeZone: "UTC"
      }
    })
  });

  if (!response.ok) {
    throw new Error(`Outlook API error ${response.status}`);
  }
}

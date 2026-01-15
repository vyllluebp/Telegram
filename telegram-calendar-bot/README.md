# Telegram Calendar Scheduling Bot

This bot collects availability from multiple calendars and suggests common meeting slots inside a Telegram group.

## Prerequisites

- Node.js 18+
- A Telegram bot token from BotFather
- Optional: Google Calendar OAuth app + refresh tokens
- Optional: Microsoft Graph access tokens

## Setup

1. Install dependencies:

```bash
npm install
```

2. Copy environment variables:

```bash
cp .env.example .env
```

3. Add your Telegram bot token to `.env`:

```env
BOT_TOKEN=your_token_here
```

4. Run the bot in dev mode:

```bash
npm run dev
```

## Commands

- `/schedule [Title | Description]` — start a scheduling session for the next 14 days
- `/schedule_settings` — show your configured calendars
- `/schedule_settings macos [Calendar 1, Calendar 2]` — share macOS calendars (empty list = all)
- `/schedule_settings google <refreshToken> [calendarId]` — share Google Calendar
- `/schedule_settings outlook <accessToken> [calendarId]` — share Outlook calendar
- `/schedule_settings ics <url-or-path>` — share an ICS file or URL
- `/schedule_settings reminder <minutes>` — set reminder delay
- `/schedule_settings finalize <hours>` — set auto-finalize delay
- `/schedule_settings clear` — clear calendar settings
- `/accept [note]` — share availability and optional preference note
- `/decline [note]` — opt out of this session
- `/finalize` — finalize with the top slot
- `/finalize_ics <option>` — finalize with a specific proposed slot
- `/cancel` — clear the session

## Scheduling Behavior

- Sends a reminder to the group after 60 minutes if the session is still open.
- Auto-finalizes after 3 hours using the top available slot, posts an `.ics` file, and creates calendar events for participants with write-enabled providers.

## Calendar Notes

### macOS Calendar
The bot uses `osascript` (JavaScript for Automation). Make sure the process running the bot has Calendar access in **System Settings → Privacy & Security → Calendars**.

### Google Calendar
1. Create an OAuth client in Google Cloud Console.
2. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`.
3. Obtain a user refresh token with calendar read/write scope and pass it to `/schedule_settings google <refreshToken>`.

### Outlook Calendar
Provide a Microsoft Graph access token with `Calendars.Read` (availability) or `Calendars.ReadWrite` (event creation) scope:

```
/schedule_settings outlook <accessToken>
```

You can swap tokens as needed per user.

## Event Creation

- Google and Outlook tokens must include write permissions (`calendar.events` for Google, `Calendars.ReadWrite` for Microsoft Graph).
- macOS events are created in the first matching calendar name (or default calendar if none is specified).
- ICS calendars remain read-only; they only contribute availability.

## Next Steps

This starter stores settings in memory. For production, swap `MemoryStore` with a persistent database and implement a proper OAuth flow for Google and Microsoft.

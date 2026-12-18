import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const getCalendarEventsToolDefinition = {
  type: 'function',
  function: {
    name: 'get_calendar_events',
    description:
      'Read upcoming events from macOS Calendar within a given number of days (read-only).',
    parameters: {
      type: 'object',
      properties: {
        days: {
          type: 'number',
          description: 'Number of days ahead from today to inspect (default 7, range 1-30).',
        },
      },
    },
  },
};

export const getRemindersToolDefinition = {
  type: 'function',
  function: {
    name: 'get_reminders',
    description:
      'Read incomplete reminders from macOS Reminders (read-only).',
    parameters: {
      type: 'object',
      properties: {
        listName: {
          type: 'string',
          description: 'Optional Reminders list name to filter by.',
        },
      },
    },
  },
};

function formatMacOsPermissionError(err, appLabel) {
  const raw = [
    err?.stderr ? String(err.stderr) : '',
    err?.message ? String(err.message) : String(err),
  ]
    .filter(Boolean)
    .join(' ');

  const lower = raw.toLowerCase();
  if (
    lower.includes('-1743') ||
    lower.includes('not authorized') ||
    lower.includes('not permitted') ||
    lower.includes('permission') ||
    lower.includes('denied')
  ) {
    return `macOS denied access to ${appLabel}. Please grant permission in System Settings -> Privacy & Security (Automation and Calendars/Reminders) for Kora, then try again.`;
  }
  return `Unable to read ${appLabel}: ${raw.trim()}`;
}

export async function executeGetCalendarEvents(args = {}) {
  if (process.platform !== 'darwin') {
    return JSON.stringify({ error: 'macOS Calendar integration is only available on macOS.' });
  }

  const days = Math.min(30, Math.max(1, Math.round(Number(args.days) || 7)));
  const jxaScript = `
    const days = ${days};
    const app = Application('Calendar');
    const now = new Date();
    const end = new Date(now.getTime() + days * 86400000);
    const out = [];
    const calendars = app.calendars();
    for (let i = 0; i < calendars.length; i++) {
      const cal = calendars[i];
      const calName = cal.name();
      let events = [];
      try {
        events = cal.events.whose({
          _and: [
            { startDate: { _greaterThan: now } },
            { startDate: { _lessThan: end } }
          ]
        })();
      } catch (e) {
        continue;
      }
      for (let j = 0; j < events.length; j++) {
        const ev = events[j];
        let summary = '';
        let start = null;
        let finish = null;
        let location = '';
        let allday = false;
        try { summary = ev.summary() || '(Untitled)'; } catch (e) {}
        try { start = ev.startDate(); } catch (e) {}
        try { finish = ev.endDate(); } catch (e) {}
        try { location = ev.location() || ''; } catch (e) {}
        try { allday = Boolean(ev.alldayEvent()); } catch (e) {}
        out.push({
          calendar: calName,
          summary: summary,
          start: start ? start.toISOString() : null,
          end: finish ? finish.toISOString() : null,
          location: location || undefined,
          allDay: allday
        });
        if (out.length >= 60) break;
      }
      if (out.length >= 60) break;
    }
    out.sort((a, b) => (a.start || '').localeCompare(b.start || ''));
    JSON.stringify({ days: days, events: out });
  `;

  try {
    const { stdout } = await execFileAsync(
      'osascript',
      ['-l', 'JavaScript', '-e', jxaScript],
      { timeout: 14000, maxBuffer: 2 * 1024 * 1024 }
    );
    return stdout.trim() || JSON.stringify({ days, events: [] });
  } catch (err) {
    return JSON.stringify({
      error: formatMacOsPermissionError(err, 'Calendar'),
    });
  }
}

export async function executeGetReminders(args = {}) {
  if (process.platform !== 'darwin') {
    return JSON.stringify({ error: 'macOS Reminders integration is only available on macOS.' });
  }

  const filterListName = typeof args.listName === 'string' ? args.listName.trim() : '';
  const jxaScript = `
    const filterName = ${JSON.stringify(filterListName)}.toLowerCase();
    const app = Application('Reminders');
    const out = [];
    const lists = app.lists();
    for (let i = 0; i < lists.length; i++) {
      const list = lists[i];
      const lName = list.name();
      if (filterName && lName.toLowerCase() !== filterName) continue;
      let items = [];
      try {
        items = list.reminders.whose({ completed: false })();
      } catch (e) {
        continue;
      }
      for (let j = 0; j < items.length; j++) {
        const item = items[j];
        let name = '';
        let due = null;
        let priority = 0;
        let notes = '';
        try { name = item.name() || '(Untitled)'; } catch (e) {}
        try { due = item.dueDate(); } catch (e) {}
        try { priority = item.priority() || 0; } catch (e) {}
        try { notes = item.body() || ''; } catch (e) {}
        out.push({
          list: lName,
          title: name,
          dueDate: due ? due.toISOString() : null,
          priority: priority,
          notes: notes ? notes.slice(0, 240) : undefined
        });
        if (out.length >= 60) break;
      }
      if (out.length >= 60) break;
    }
    JSON.stringify({ reminders: out });
  `;

  try {
    const { stdout } = await execFileAsync(
      'osascript',
      ['-l', 'JavaScript', '-e', jxaScript],
      { timeout: 14000, maxBuffer: 2 * 1024 * 1024 }
    );
    return stdout.trim() || JSON.stringify({ reminders: [] });
  } catch (err) {
    return JSON.stringify({
      error: formatMacOsPermissionError(err, 'Reminders'),
    });
  }
}

export async function testMacOsPermissions() {
  if (process.platform !== 'darwin') {
    return {
      ok: false,
      calendar: { ok: false, message: 'macOS only' },
      reminders: { ok: false, message: 'macOS only' },
    };
  }

  let calendarStatus;
  try {
    const { stdout } = await execFileAsync(
      'osascript',
      ['-l', 'JavaScript', '-e', 'JSON.stringify({ count: Application("Calendar").calendars().length })'],
      { timeout: 10000 }
    );
    const parsed = JSON.parse(stdout.trim() || '{}');
    calendarStatus = { ok: true, message: `Granted (${parsed.count ?? 0} calendar(s))` };
  } catch (err) {
    calendarStatus = { ok: false, message: formatMacOsPermissionError(err, 'Calendar') };
  }

  let remindersStatus;
  try {
    const { stdout } = await execFileAsync(
      'osascript',
      ['-l', 'JavaScript', '-e', 'JSON.stringify({ count: Application("Reminders").lists().length })'],
      { timeout: 10000 }
    );
    const parsed = JSON.parse(stdout.trim() || '{}');
    remindersStatus = { ok: true, message: `Granted (${parsed.count ?? 0} list(s))` };
  } catch (err) {
    remindersStatus = { ok: false, message: formatMacOsPermissionError(err, 'Reminders') };
  }

  return {
    ok: calendarStatus.ok && remindersStatus.ok,
    calendar: calendarStatus,
    reminders: remindersStatus,
  };
}

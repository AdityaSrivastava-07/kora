export const getCurrentDatetimeToolDefinition = {
  type: 'function',
  function: {
    name: 'get_current_datetime',
    description:
      'Get the current local date, time, day of the week, ISO timestamp, and timezone of the user device so relative dates ("today", "tomorrow", "next week") can be resolved accurately.',
    parameters: {
      type: 'object',
      properties: {},
    },
  },
};

export async function executeGetCurrentDatetime() {
  const now = new Date();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Local';
  const dayOfWeek = new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(now);
  const localDate = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  const localTime = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(now);

  return JSON.stringify({
    localDate,
    localTime,
    dayOfWeek,
    timezone: timeZone,
    isoTimestamp: now.toISOString(),
  });
}

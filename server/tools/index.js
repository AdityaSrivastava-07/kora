import { calculateToolDefinition, executeCalculate } from './mathTool.js';
import {
  executeGetCurrentDatetime,
  getCurrentDatetimeToolDefinition,
} from './datetimeTool.js';
import {
  countIndexableNotes,
  executeReadNote,
  executeSearchNotes,
  readNoteToolDefinition,
  searchNotesToolDefinition,
} from './notesTool.js';
import {
  executeGetCalendarEvents,
  executeGetReminders,
  getCalendarEventsToolDefinition,
  getRemindersToolDefinition,
} from './macOsTool.js';
import { executeWebSearch, webSearchToolDefinition } from './webSearchTool.js';

const TOOL_TIMEOUT_MS = 15000;
const MAX_OUTPUT_CHARS = 8000;

function truncateOutput(text) {
  const str = typeof text === 'string' ? text : JSON.stringify(text);
  if (str.length <= MAX_OUTPUT_CHARS) return str;
  const suffix = `\n...[truncated to ${MAX_OUTPUT_CHARS} characters]`;
  return str.slice(0, MAX_OUTPUT_CHARS - suffix.length) + suffix;
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Tool "${label}" timed out after ${Math.round(ms / 1000)}s.`));
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

export function getActiveBuiltinToolDefinitions(settings = {}) {
  const defs = [];
  const calcOn = settings.toolsCalculatorEnabled !== false;
  const dtOn = settings.toolsDatetimeEnabled !== false;

  if (calcOn) defs.push(calculateToolDefinition);
  if (dtOn) defs.push(getCurrentDatetimeToolDefinition);

  const notesFolderPath =
    typeof settings.notesFolderPath === 'string' ? settings.notesFolderPath.trim() : '';
  if (settings.toolsNotesEnabled === true && notesFolderPath.length > 0) {
    defs.push(searchNotesToolDefinition);
    defs.push(readNoteToolDefinition);
  }

  if (settings.toolsCalendarEnabled === true) {
    defs.push(getCalendarEventsToolDefinition);
    defs.push(getRemindersToolDefinition);
  }

  // Hard offline guard: never expose web_search unless explicitly enabled
  if (settings.toolsWebSearchEnabled === true) {
    defs.push(webSearchToolDefinition);
  }

  return defs;
}

export function buildAllActiveTools({ settings = {}, mcpManager }) {
  const builtin = getActiveBuiltinToolDefinitions(settings);
  const mcp = mcpManager ? mcpManager.getActiveToolDefinitions() : [];
  return [...builtin, ...mcp];
}

export function hasAnyToolsEnabled({ settings = {}, mcpManager }) {
  return buildAllActiveTools({ settings, mcpManager }).length > 0;
}

export function isBuiltinToolEnabled(toolName, settings = {}) {
  const active = getActiveBuiltinToolDefinitions(settings);
  return active.some((t) => t.function.name === toolName);
}

export async function executeToolCall({
  toolName,
  args = {},
  settings = {},
  mcpManager,
}) {
  const cleanArgs = args && typeof args === 'object' ? args : {};

  // 1. MCP namespaced tool
  if (toolName.startsWith('mcp__')) {
    if (!mcpManager) {
      throw new Error('MCP Manager is not initialized.');
    }
    const rawResult = await withTimeout(
      mcpManager.callNamespacedTool(toolName, cleanArgs),
      TOOL_TIMEOUT_MS,
      toolName
    );
    return truncateOutput(rawResult);
  }

  // 2. Built-in tools (allowlist enforced against settings)
  if (!isBuiltinToolEnabled(toolName, settings)) {
    throw new Error(`Tool "${toolName}" is disabled or not allowed.`);
  }

  let rawOutput;
  switch (toolName) {
    case 'calculate':
      rawOutput = await withTimeout(executeCalculate(cleanArgs), TOOL_TIMEOUT_MS, toolName);
      break;
    case 'get_current_datetime':
      rawOutput = await withTimeout(
        executeGetCurrentDatetime(),
        TOOL_TIMEOUT_MS,
        toolName
      );
      break;
    case 'search_notes':
      rawOutput = await withTimeout(
        executeSearchNotes(cleanArgs, { notesFolderPath: settings.notesFolderPath }),
        TOOL_TIMEOUT_MS,
        toolName
      );
      break;
    case 'read_note':
      rawOutput = await withTimeout(
        executeReadNote(cleanArgs, { notesFolderPath: settings.notesFolderPath }),
        TOOL_TIMEOUT_MS,
        toolName
      );
      break;
    case 'get_calendar_events':
      rawOutput = await withTimeout(
        executeGetCalendarEvents(cleanArgs),
        TOOL_TIMEOUT_MS,
        toolName
      );
      break;
    case 'get_reminders':
      rawOutput = await withTimeout(
        executeGetReminders(cleanArgs),
        TOOL_TIMEOUT_MS,
        toolName
      );
      break;
    case 'web_search':
      rawOutput = await withTimeout(
        executeWebSearch(cleanArgs, {
          webSearchEnabled: settings.toolsWebSearchEnabled === true,
          searxngUrl: settings.searxngUrl || 'http://localhost:8080',
        }),
        TOOL_TIMEOUT_MS,
        toolName
      );
      break;
    default:
      throw new Error(`Unknown tool "${toolName}".`);
  }

  return truncateOutput(rawOutput);
}

export { countIndexableNotes };

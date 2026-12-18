export const webSearchToolDefinition = {
  type: 'function',
  function: {
    name: 'web_search',
    description:
      'Search the web through the user-configured local SearXNG instance and return the top 5 results (title, URL, snippet).',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query string.',
        },
      },
      required: ['query'],
    },
  },
};

function normalizeSearxngUrl(rawUrl) {
  const trimmed = typeof rawUrl === 'string' && rawUrl.trim() ? rawUrl.trim() : 'http://localhost:8080';
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('SearXNG URL must start with http:// or https://');
  }
  return parsed.toString().replace(/\/+$/, '');
}

async function querySearxng(baseUrl, query, timeoutMs = 12000) {
  const endpoint = `${normalizeSearxngUrl(baseUrl)}/search?q=${encodeURIComponent(query)}&format=json`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (res.status === 403) {
      throw new Error(
        'SearXNG returned HTTP 403 Forbidden. Enable "json" under search.formats in SearXNG settings.yml.'
      );
    }

    if (!res.ok) {
      throw new Error(`SearXNG returned HTTP ${res.status}.`);
    }

    const data = await res.json();
    const rawResults = Array.isArray(data?.results) ? data.results : [];
    return rawResults.slice(0, 5).map((r) => ({
      title: String(r.title || '').trim(),
      url: String(r.url || '').trim(),
      snippet: String(r.content || r.snippet || '').trim(),
    }));
  } finally {
    clearTimeout(timer);
  }
}

export async function executeWebSearch(args = {}, context = {}) {
  // Hard offline guard
  if (!context.webSearchEnabled) {
    throw new Error('Web Search is disabled (offline mode). No HTTP request was made.');
  }

  const query = typeof args.query === 'string' ? args.query.trim() : '';
  if (!query) {
    return JSON.stringify({ error: 'Missing required "query" argument.' });
  }

  try {
    const results = await querySearxng(context.searxngUrl, query);
    return JSON.stringify({
      query,
      results,
    });
  } catch (err) {
    return JSON.stringify({
      query,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function testSearxngConnection(searxngUrl) {
  try {
    const normalized = normalizeSearxngUrl(searxngUrl);
    const results = await querySearxng(normalized, 'test', 8000);
    return {
      ok: true,
      url: normalized,
      resultCount: results.length,
      message: `Connected to SearXNG (${results.length} JSON result(s) returned).`,
    };
  } catch (err) {
    return {
      ok: false,
      url: searxngUrl || 'http://localhost:8080',
      resultCount: 0,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

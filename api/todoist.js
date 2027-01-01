const crypto = require('node:crypto');

const API = 'https://api.todoist.com/api/v1/';
const hash = value => crypto.createHash('sha256').update(value).digest();

// GAIN writes quantities before the item name; Todoist may place them after a dash.
const amount = '\\d+(?:[.,]\\d+)?';
const unit = '(?:liter|ml|kg|g|stk\\.?|stück|packungen?|dosen?|gläser|glas|scheiben|zehen?)';
const leading = new RegExp('^' + amount + '(?:\\s*[×x]\\s*' + amount + ')?(?:\\s*' + unit + ')?\\s+', 'iu');
const trailing = new RegExp('\\s*[–—-]\\s*' + amount + '(?:\\s*[×x]\\s*' + amount + ')?(?:\\s*' + unit + ')?(?:\\s*\\(.*\\))?$', 'iu');
function normalize(item) {
  return item.normalize('NFKC').trim().toLowerCase()
    .replace(trailing, '').replace(leading, '').trim()
    .replace(/\s+/gu, ' ')
    .replace(/^bananen$/u, 'banane')
    .replace(/^avocados$/u, 'avocado')
    .replace(/^zwiebeln$/u, 'zwiebel')
    .replace(/^tomaten$/u, 'tomate');
}

class TodoistError extends Error {
  constructor(stage, status) {
    super(stage);
    this.stage = stage;
    this.status = status;
  }
}

async function request(path, headers, stage, options = {}) {
  const response = await fetch(new URL(path, API), {
    ...options,
    headers,
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new TodoistError(stage, response.status);
  return response;
}

function publicError(error, added, skipped) {
  let message = 'Verbindung zu Todoist fehlgeschlagen. Bitte erneut versuchen.';
  if (error instanceof TodoistError) {
    if (error.status === 401) {
      message = 'Todoist lehnt den API-Token ab (HTTP 401). Bitte TODOIST_TOKEN in Vercel prüfen, danach neu deployen.';
    } else if (error.status === 403 || error.status === 404) {
      message = 'Auf die Todoist-Einkaufsliste kann nicht zugegriffen werden (HTTP ' + error.status + '). Bitte Projekt-ID und Berechtigung prüfen.';
    } else if (error.status === 429) {
      message = 'Todoist hat zu viele Anfragen erhalten. Bitte kurz warten und erneut versuchen.';
    } else {
      message = 'Todoist ' + error.stage + ': HTTP ' + error.status + '.';
    }
  }
  return { error: message + ' ' + added + ' Produkte hinzugefügt.', added, skipped };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({error: 'POST required'});
  }

  const code = process.env.GAIN_ACCESS_CODE;
  const token = (process.env.TODOIST_TOKEN || '').trim().replace(/^Bearer\s+/i, '').trim();
  const project = (process.env.TODOIST_PROJECT_ID || '').trim();

  if (!code || code.length < 24 || !token || !project) {
    return res.status(503).json({error: 'Todoist noch nicht eingerichtet. Vercel-Umgebungsvariablen prüfen.'});
  }
  const authorization = typeof req.headers?.authorization === 'string' ? req.headers.authorization : '';
  if (!crypto.timingSafeEqual(hash(authorization), hash('Bearer ' + code))) {
    return res.status(401).json({error: 'Zugangscode falsch.'});
  }
  if (/\s/u.test(token)) {
    return res.status(503).json({error: 'TODOIST_TOKEN enthält Leerzeichen. Bitte den reinen API-Token in Vercel speichern.'});
  }

  const body = req.body;
  const test = body?.action === 'test';
  const items = body?.items;
  if (!test && (!Array.isArray(items) || items.length > 100 ||
      items.some(item => typeof item !== 'string' || !item.trim() || item.length > 150))) {
    return res.status(400).json({error: 'Ungültige Liste.'});
  }
  if (!test && body?.action !== undefined && body.action !== 'sync') {
    return res.status(400).json({error: 'Ungültige Aktion.'});
  }

  const headers = {
    Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json',
    Accept: 'application/json'
  };
  let added = 0;
  let skipped = 0;

  try {
    // A project lookup distinguishes rejected credentials from a wrong/inaccessible list.
    const projectResponse = await request('projects/' + encodeURIComponent(project), headers, 'Projektprüfung');
    const projectInfo = await projectResponse.json();
    if (String(projectInfo?.id) !== project || projectInfo.is_archived || projectInfo.is_deleted) {
      throw new TodoistError('Projektprüfung', 404);
    }

    const existing = new Set();
    const seenCursors = new Set();
    let cursor = null;
    do {
      const url = new URL('tasks', API);
      url.searchParams.set('project_id', project);
      url.searchParams.set('limit', '100');
      if (cursor) url.searchParams.set('cursor', cursor);
      const response = await request(url, headers, 'Liste lesen');
      const page = await response.json();
      if (!Array.isArray(page?.results)) throw new Error('Invalid Todoist response');
      for (const task of page.results) {
        if (typeof task.content === 'string') existing.add(normalize(task.content));
      }
      cursor = page.next_cursor ?? null;
      if (cursor && (typeof cursor !== 'string' || seenCursors.has(cursor))) {
        throw new Error('Invalid pagination');
      }
      if (cursor) seenCursors.add(cursor);
      if (test) return res.json({connected: true, project: projectInfo.name || 'Einkaufsliste'});
    } while (cursor);

    for (const raw of items) {
      const item = raw.trim();
      const key = normalize(item);
      if (!key || existing.has(key)) {
        skipped++;
        continue;
      }
      await request('tasks', headers, 'Produkt hinzufügen', {
        method: 'POST',
        body: JSON.stringify({content: item, project_id: project})
      });
      existing.add(key);
      added++;
    }
    return res.json({added, skipped});
  } catch (error) {
    // Do not leak credentials, request headers, or the upstream response body.
    return res.status(502).json(publicError(error, added, skipped));
  }
};

const crypto = require('node:crypto');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST')
    return res.status(405).json({error: 'POST required'});

  const {
    GAIN_ACCESS_CODE: code,
    TODOIST_TOKEN: token,
    TODOIST_PROJECT_ID: project
  } = process.env;

  if (!code || !token || !project || code.length < 24)
    return res.status(503).json({
      error: 'Todoist noch nicht eingerichtet.'
    });

  const hash = s =>
    crypto.createHash('sha256').update(s).digest();

  if (!crypto.timingSafeEqual(
    hash(req.headers.authorization || ''),
    hash('Bearer ' + code)
  ))
    return res.status(401).json({
      error: 'Zugangscode falsch.'
    });

  const items = req.body?.items;

  if (!Array.isArray(items) || items.length > 100 ||
      items.some(x => typeof x !== 'string' ||
      !x.trim() || x.length > 150))
    return res.status(400).json({
      error: 'Ungültige Liste.'
    });

  const headers = {
    Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json'
  };

  const norm = s => s.toLowerCase().trim()
    .replace(/^\d+(?:[.,]\d+)?\s*(?:liter|ml|kg|g|packungen?|dosen?|gläser|scheiben|zehen?)?\s*/, '')
    .replace(/\s+/g, ' ')
    .replace(/bananen$/, 'banane')
    .replace(/avocados$/, 'avocado');

  let existing = new Set();
  let added = 0;
  let skipped = 0;

  try {
    let cursor;

    do {
      let url = new URL(
        'https://api.todoist.com/api/v1/tasks'
      );
      url.searchParams.set('project_id', project);

      if (cursor)
        url.searchParams.set('cursor', cursor);

      let r = await fetch(url, {headers});
      if (!r.ok) throw new Error(
  'Todoist GET: HTTP ' + r.status
);

      let a = await r.json();

      for (let t of a.results)
        existing.add(norm(t.content));

      cursor = a.next_cursor;
    } while (cursor);

    for (let item of items) {
      let k = norm(item);

      if (existing.has(k)) {
        skipped++;
        continue;
      }

      let r = await fetch(
        'https://api.todoist.com/api/v1/tasks',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            content: item,
            project_id: project
          })
        }
      );

      if (!r.ok) throw new Error(
  'Todoist POST: HTTP ' + r.status
);

      existing.add(k);
      added++;
    }

    return res.json({added, skipped});

  
  } catch (err) {
    return res.status(502).json({
      error: `${err.message}. ${added} Produkte hinzugefügt.`
    });
  }
};
  

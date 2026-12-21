const crypto = require('node:crypto');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST')
    return res.status(405).json({
      error: 'POST required'
    });

  const code = process.env.GAIN_ACCESS_CODE;
  const rawToken = process.env.TODOIST_TOKEN || '';
  const token = rawToken.trim();
  const project = (
    process.env.TODOIST_PROJECT_ID || ''
  ).trim();

  if (!code || !token || !project)
    return res.status(503).json({
      error: 'Umgebungsvariablen fehlen.'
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

  const headers = {
    Authorization: 'Bearer ' + token,
    Accept: 'application/json'
  };

  try {
    const projects = await fetch(
      'https://api.todoist.com/api/v1/projects',
      { headers }
    );

    const tasksUrl = new URL(
      'https://api.todoist.com/api/v1/tasks'
    );

    tasksUrl.searchParams.set(
      'project_id', project
    );

    const tasks = await fetch(
      tasksUrl, { headers }
    );

    return res.status(502).json({
      error:
        'DIAGNOSE | Token-Laenge: ' +
        token.length +
        ' | Leerzeichen entfernt: ' +
        (rawToken !== token ? 'Ja' : 'Nein') +
        ' | Bearer doppelt: ' +
        (/^Bearer\s/i.test(token) ? 'Ja' : 'Nein') +
        ' | Projekte: HTTP ' +
        projects.status +
        ' | Einkaufsliste: HTTP ' +
        tasks.status
    });

  } catch {
    return res.status(502).json({
      error: 'DIAGNOSE: Verbindungsfehler'
    });
  }
};

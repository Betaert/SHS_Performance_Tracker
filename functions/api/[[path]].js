const SUBJECTS = new Set([
  'English', 'Mathematics', 'Social Studies', 'Computing', 'Chemistry',
  'Biology', 'Physics', 'Additional Mathematics', 'PEH'
]);
const SESSION_DAYS = 30;
const PASSWORD_ITERATIONS = 310000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    }
  });
}
function fail(message, status = 400) { return json({ error: message }, status); }
function cleanName(value, max) {
  return String(value ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
}
function normalize(value) { return value.toLocaleLowerCase('en'); }
function toBase64(bytes) {
  let binary = '';
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function fromBase64(value) {
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
}
async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
}
async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2', hash: 'SHA-256', salt, iterations: PASSWORD_ITERATIONS
  }, key, 256);
  return new Uint8Array(bits);
}
function equalBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
async function newSession(db, studentId) {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const token = toBase64(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  const tokenHash = toBase64(await sha256(new TextEncoder().encode(token)));
  const expiresAt = Date.now() + SESSION_DAYS * 86400000;
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(Date.now()).run();
  await db.prepare('INSERT INTO sessions (token_hash, student_id, expires_at) VALUES (?, ?, ?)')
    .bind(tokenHash, studentId, expiresAt).run();
  return token;
}
async function authenticatedStudent(request, db) {
  const authorization = request.headers.get('authorization') || '';
  const match = authorization.match(/^Bearer\s+([A-Za-z0-9_-]{30,})$/);
  if (!match) return null;
  const tokenHash = toBase64(await sha256(new TextEncoder().encode(match[1])));
  const row = await db.prepare(`SELECT s.id, s.full_name, s.class_name
    FROM sessions x JOIN students s ON s.id = x.student_id
    WHERE x.token_hash = ? AND x.expires_at > ?`).bind(tokenHash, Date.now()).first();
  return row || null;
}
async function recordsFor(db, studentId) {
  const { results } = await db.prepare(`SELECT year, semester, subject, mark
    FROM marks WHERE student_id = ? ORDER BY year, semester, subject`).bind(studentId).all();
  const records = {};
  for (const row of results) {
    records[row.year] ??= {};
    records[row.year][row.semester] ??= {};
    records[row.year][row.semester][row.subject] = row.mark;
  }
  return records;
}
async function handle(request, env) {
  if (!env.DB) return fail('Database binding DB is not configured.', 503);
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/$/, '');
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204 });
  if (path === '/api/health' && method === 'GET') return json({ status: 'ok' });

  if (path === '/api/auth/register' && method === 'POST') {
    const body = await request.json().catch(() => null);
    if (!body) return fail('Invalid request body.');
    const fullName = cleanName(body.fullName, 100);
    const className = cleanName(body.className, 50);
    const password = String(body.password ?? '');
    if (!fullName || !className || password.length < 8 || password.length > 128)
      return fail('Enter your full name, class and a password of 8–128 characters.');
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const passwordHash = await hashPassword(password, salt);
    const id = crypto.randomUUID();
    try {
      await env.DB.prepare(`INSERT INTO students
        (id, full_name, class_name, identity_key, password_salt, password_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, fullName, className, normalize(fullName) + '|' + normalize(className),
          toBase64(salt), toBase64(passwordHash), Date.now()).run();
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) return fail('An account with this full name and class already exists.', 409);
      throw error;
    }
    const token = await newSession(env.DB, id);
    return json({ token, user: { id, fullName, className } }, 201);
  }

  if (path === '/api/auth/login' && method === 'POST') {
    const body = await request.json().catch(() => null);
    if (!body) return fail('Invalid request body.');
    const fullName = cleanName(body.fullName, 100);
    const className = cleanName(body.className, 50);
    const password = String(body.password ?? '');
    const clientIp = request.headers.get('cf-connecting-ip') || 'unknown';
    const attemptKey = toBase64(await sha256(new TextEncoder().encode(clientIp + '|' + normalize(fullName) + '|' + normalize(className))));
    const windowStart = Date.now() - 15 * 60 * 1000;
    const attempts = await env.DB.prepare('SELECT COUNT(*) AS total FROM auth_attempts WHERE attempt_key = ? AND attempted_at > ?')
      .bind(attemptKey, windowStart).first();
    if ((attempts?.total || 0) >= 10) return fail('Too many sign-in attempts. Please wait 15 minutes before trying again.', 429);
    await env.DB.prepare('INSERT INTO auth_attempts (attempt_key, attempted_at) VALUES (?, ?)')
      .bind(attemptKey, Date.now()).run();
    await env.DB.prepare('DELETE FROM auth_attempts WHERE attempted_at < ?').bind(Date.now() - 86400000).run();
    const student = await env.DB.prepare(`SELECT id, full_name, class_name, password_salt, password_hash
      FROM students WHERE identity_key = ?`).bind(normalize(fullName) + '|' + normalize(className)).first();
    if (!student || password.length > 128) return fail('The student details or password are incorrect.', 401);
    const candidate = await hashPassword(password, fromBase64(student.password_salt));
    if (!equalBytes(candidate, fromBase64(student.password_hash))) return fail('The student details or password are incorrect.', 401);
    const token = await newSession(env.DB, student.id);
    return json({ token, user: { id: student.id, fullName: student.full_name, className: student.class_name } });
  }

  if (path === '/api/auth/me' && method === 'GET') {
    const student = await authenticatedStudent(request, env.DB);
    if (!student) return fail('Your session has ended. Please sign in again.', 401);
    return json({ user: { id: student.id, fullName: student.full_name, className: student.class_name } });
  }

  if (path === '/api/auth/logout' && method === 'POST') {
    const authorization = request.headers.get('authorization') || '';
    const match = authorization.match(/^Bearer\s+([A-Za-z0-9_-]{30,})$/);
    if (match) {
      const tokenHash = toBase64(await sha256(new TextEncoder().encode(match[1])));
      await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(tokenHash).run();
    }
    return json({ success: true });
  }

  const student = await authenticatedStudent(request, env.DB);
  if (!student) return fail('Please sign in to continue.', 401);

  if (path === '/api/records' && method === 'GET') {
    return json({ records: await recordsFor(env.DB, student.id) });
  }

  const match = path.match(/^\/api\/records\/([1-3])\/([1-2])$/);
  if (match && method === 'POST') {
    const year = Number(match[1]);
    const semester = Number(match[2]);
    const body = await request.json().catch(() => null);
    if (!body || !Array.isArray(body.marks) || body.marks.length < 1 || body.marks.length > SUBJECTS.size)
      return fail('Submit at least one valid subject mark.');
    const seen = new Set();
    const inserts = [];
    for (const item of body.marks) {
      const subject = String(item?.subject ?? '');
      const raw = String(item?.value ?? '').trim();
      const value = Number(raw);
      if (!SUBJECTS.has(subject) || seen.has(subject) || raw === '' || !Number.isFinite(value) || value < 0 || value > 100)
        return fail('One or more marks are invalid. Marks must be between 0 and 100.');
      seen.add(subject);
      inserts.push(env.DB.prepare(`INSERT INTO marks (student_id, year, semester, subject, mark, created_at)
        VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(student.id, year, semester, subject, raw, Date.now()));
    }
    try {
      await env.DB.batch(inserts);
    } catch (error) {
      if (String(error.message).includes('UNIQUE')) return fail('At least one submitted mark has already been saved and is locked.', 409);
      throw error;
    }
    return json({ success: true, records: await recordsFor(env.DB, student.id) });
  }
  return fail('Not found.', 404);
}

export async function onRequest(context) {
  try { return await handle(context.request, context.env); }
  catch (error) {
    console.error('Academic Records API error:', error);
    return fail('The request could not be completed. Please try again.', 500);
  }
}

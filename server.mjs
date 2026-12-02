import http from 'node:http';
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, existsSync } from 'node:fs';
import { dirname, join, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const data = resolve(process.env.LI_DATA_DIR || join(root, 'data'));
const files = join(data, 'uploads');
const database = join(data, 'records.json');
const port = Number(process.env.PORT || 3080);
const demo = process.env.LI_DEMO !== '0';
const maxFile = 10 * 1024 * 1024;
const allowedFiles = { '.pdf': '%PDF-', '.docx': 'PK\x03\x04' };
const assets = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
};
const hashToken = (value) => createHash('sha256').update(value).digest('hex');
const now = () => new Date().toISOString();
const id = () => randomUUID();

function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

function passwordMatches(password, hash) {
  const expected = Buffer.from(hash);
  const actual = Buffer.from(passwordHash(password, hash.split(':')[0]));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function student(name, matric, programme, firm, supervisor, start, end, weeks, password) {
  return {
    id: id(), role: 'student', name, username: matric.toLowerCase(), matric,
    programme, firm, supervisor, start, end, weeks, password: passwordHash(password),
    logs: {}, docs: {},
  };
}

function writeState(state) {
  const temporary = database + '.tmp';
  writeFileSync(temporary, JSON.stringify(state, null, 2), { mode: 0o600 });
  renameSync(temporary, database);
}

function initialState() {
  const password = demo ? 'pmu-demo-2026' : process.env.LI_ADMIN_PASSWORD;
  if (!password || password.length < 12) {
    throw new Error('Set LI_ADMIN_PASSWORD to at least 12 characters for the initial lecturer account.');
  }
  const lecturer = {
    id: id(), role: 'lecturer', name: demo ? 'Penyelaras LI' : 'Penyelaras Latihan Industri',
    username: (demo ? 'lecturer' : process.env.LI_ADMIN_USERNAME || 'lecturer').trim().toLowerCase(),
    password: passwordHash(password),
  };
  if (!demo) return { demo, users: [lecturer] };
  const roster = [
    student('Aina Maisarah', 'DEMO001', 'Diploma Teknologi Maklumat', 'Borneo Digital Solutions', 'Nur Aisyah', '2026-09-07', '2027-01-24', 20, password),
    student('Daniel Anak Jelian', 'DEMO002', 'Diploma Kejuruteraan Elektrik', 'Rimba Electrical Services', 'Jonathan Liew', '2026-09-07', '2027-01-24', 20, password),
    student('Siti Nur Iman', 'DEMO003', 'Diploma Teknologi Maklumat', 'Mukah Creative Studio', 'Amira Hassan', '2026-10-05', '2027-02-21', 20, password),
  ];
  const entries = [
    ['Attended induction and learned how the support team routes service requests.', 'Reviewed workplace procedures with my supervisor.'],
    ['Recorded equipment in the inventory and updated asset labels.', 'Learned how to check records against the physical inventory.'],
    ['Helped prepare workstations for new staff and documented the setup steps.', 'Practised checking the setup against the team checklist.'],
    ['Assisted with service desk requests and updated the troubleshooting guide.', 'Will review recurring requests with my supervisor next week.'],
  ];
  roster[0].logs = Object.fromEntries(entries.map(([activity, reflection], index) => [index + 1, { activity, reflection, updatedAt: new Date(Date.UTC(2026, 8, 11 + index * 7)).toISOString() }]));
  roster[1].logs = { 1: { activity: 'Attended site induction and shadowed the maintenance team.', reflection: '', updatedAt: '2026-09-11T08:00:00.000Z' } };
  return { demo, users: [lecturer, ...roster] };
}

mkdirSync(files, { recursive: true, mode: 0o700 });
if (!existsSync(database)) writeState(initialState());
let state = JSON.parse(readFileSync(database, 'utf8'));
if (state.demo !== demo) throw new Error('This data folder belongs to a different mode. Set LI_DATA_DIR to a separate folder.');

const sessions = new Map();
const attempts = new Map();
const sessionAge = 8 * 60 * 60 * 1000;
const cleanup = setInterval(() => {
  for (const [key, value] of sessions) if (value.expires < Date.now()) sessions.delete(key);
  for (const [key, value] of attempts) if (value.until < Date.now()) attempts.delete(key);
}, 60_000);
cleanup.unref();

function commit(user) {
  const users = state.users.some((item) => item.id === user.id)
    ? state.users.map((item) => item.id === user.id ? user : item)
    : [...state.users, user];
  const next = { ...state, users };
  writeState(next);
  state = next;
}

function publicUser(user) {
  const { password, docs, ...visible } = user;
  if (docs) {
    visible.docs = Object.fromEntries(Object.entries(docs).map(([key, { storage, ...doc }]) => [key, doc]));
  }
  return visible;
}

function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

function json(res, data, status = 200, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', ...headers });
  res.end(JSON.stringify(data));
}

async function body(req, limit) {
  if (Number(req.headers['content-length']) > limit) {
    req.resume();
    fail(413, 'The upload exceeds the size limit.');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      fail(413, 'The upload exceeds the size limit.');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function fields(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) fail(415, 'Expected JSON.');
  const raw = await body(req, 16_384);
  let value;
  try { value = JSON.parse(raw.toString('utf8')); } catch { fail(400, 'Invalid form data.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Invalid form data.');
  return value;
}

function field(value, label, max, required = true) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) {
    fail(400, label + ' must contain ' + (required ? '1 to ' : 'at most ') + max + ' characters.');
  }
  return value.trim();
}

function dateField(value, label) {
  const date = field(value, label, 10);
  const parsed = new Date(date + 'T00:00:00.000Z');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== date) {
    fail(400, label + ' must be a valid date.');
  }
  return date;
}

function current(id, role) {
  const user = state.users.find((entry) => entry.id === id && (!role || entry.role === role));
  if (!user) fail(404, 'Record not found.');
  return user;
}

function sessionKey(req) {
  const token = /(?:^|;\s*)li_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  return token && hashToken(token);
}

function removeFile(storage) {
  if (!storage) return;
  try { unlinkSync(join(files, storage)); } catch (error) {
    if (error.code !== 'ENOENT') console.error('Unable to remove superseded upload:', error.code);
  }
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
  try {
    if (!['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host)) fail(400, 'Invalid host.');
    const url = new URL(req.url, 'http://' + req.headers.host);
    const path = url.pathname;
    const method = req.method;
    if (method === 'GET' && Object.hasOwn(assets, path)) {
      const [file, type] = assets[path];
      res.writeHead(200, { 'Content-Type': type });
      return res.end(readFileSync(join(root, 'public', file)));
    }
    if (method !== 'GET' && (req.headers['x-li-request'] !== '1' ||
      (req.headers.origin && req.headers.origin !== url.origin))) fail(403, 'Invalid request origin.');

    const key = sessionKey(req);
    const session = sessions.get(key);
    const user = session?.expires > Date.now() ? current(session.id) : null;
    if (method === 'GET' && path === '/api/session') return json(res, { user: user ? publicUser(user) : null, demo });
    if (method === 'POST' && path === '/api/login') {
      const credentials = await fields(req);
      const username = field(credentials.username, 'Username', 100).toLowerCase();
      const password = typeof credentials.password === 'string' ? credentials.password : '';
      const address = req.socket.remoteAddress;
      let attempt = attempts.get(address);
      if (!attempt || attempt.until < Date.now()) {
        attempt = { total: 0, until: Date.now() + 60_000 };
        attempts.set(address, attempt);
      }
      if (attempt.total >= 12) fail(429, 'Too many attempts. Try again in one minute.');
      const account = state.users.find((entry) => entry.username === username);
      if (password.length > 200 || !passwordMatches(password, (account || state.users[0]).password) || !account) {
        attempt.total++;
        fail(401, 'Check your username and password.');
      }
      attempts.delete(address);
      sessions.delete(key);
      const token = randomBytes(32).toString('hex');
      sessions.set(hashToken(token), { id: account.id, expires: Date.now() + sessionAge });
      return json(res, { user: publicUser(account), demo }, 200, {
        'Set-Cookie': 'li_session=' + token + '; Max-Age=28800; Path=/; HttpOnly; SameSite=Strict',
      });
    }
    if (!user) fail(401, 'Sign in to continue.');
    if (method === 'POST' && path === '/api/logout') {
      sessions.delete(key);
      return json(res, {}, 200, { 'Set-Cookie': 'li_session=; Max-Age=0; Path=/; HttpOnly; SameSite=Strict' });
    }
    if (path === '/api/students' && user.role === 'lecturer') {
      if (method === 'GET') return json(res, state.users.filter((entry) => entry.role === 'student').map(publicUser));
      if (method === 'POST') {
        const form = await fields(req);
        const matric = field(form.matric, 'Matric number', 40).toUpperCase();
        if (!/^[A-Z0-9-]+$/.test(matric)) fail(400, 'Use letters, numbers or hyphens in the matric number.');
        if (state.users.some((entry) => entry.username === matric.toLowerCase())) fail(409, 'That matric number is already registered.');
        const weeks = Number(form.weeks);
        if (!Number.isInteger(weeks) || weeks < 1 || weeks > 52) fail(400, 'Training must be between 1 and 52 weeks.');
        const start = dateField(form.start, 'Start date');
        const end = dateField(form.end, 'End date');
        if (end < start) fail(400, 'End date must be on or after the start date.');
        const password = typeof form.password === 'string' ? form.password : '';
        if (password.length < 12 || password.length > 128) fail(400, 'Use a password with 12 to 128 characters.');
        const record = student(field(form.name, 'Full name', 100), matric, field(form.programme, 'Programme', 140),
          field(form.firm, 'Firm', 140), field(form.supervisor, 'Firm supervisor', 100, false), start, end, weeks, password);
        commit(record);
        return json(res, publicUser(record), 201);
      }
    }
    const log = /^\/api\/logs\/(\d{1,2})$/.exec(path);
    if (method === 'PUT' && log && user.role === 'student') {
      const week = Number(log[1]);
      if (week < 1 || week > user.weeks) fail(404, 'Week not found.');
      const form = await fields(req);
      const activity = field(form.activity, 'Activities', 2000);
      const reflection = field(form.reflection, 'Reflection', 2000, false);
      const latest = current(user.id);
      const updated = { ...latest, logs: { ...latest.logs, [week]: { activity, reflection, updatedAt: now() } } };
      commit(updated);
      return json(res, publicUser(updated));
    }
    const docPath = /^\/api\/students\/([a-f0-9-]{36})\/documents\/(reportIn|finalReport|appendix)(\/review)?$/.exec(path);
    if (docPath) {
      const [, studentId, docType, review] = docPath;
      if (user.role !== 'lecturer' && user.id !== studentId) fail(403, 'You can only access your own documents.');
      const record = current(studentId, 'student');
      const doc = record.docs[docType];
      if (method === 'GET' && !review) {
        if (!doc) fail(404, 'No document has been uploaded.');
        const bytes = readFileSync(join(files, doc.storage));
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="document' + extname(doc.name) + '"; filename*=UTF-8\'\'' +
            encodeURIComponent(doc.name).replace(/['()*]/g, (char) => '%' + char.charCodeAt(0).toString(16)),
        });
        return res.end(bytes);
      }
      if (method === 'PUT' && !review && user.role === 'student') {
        const name = url.searchParams.get('name') || '';
        const ext = extname(name).toLowerCase();
        if (!Object.hasOwn(allowedFiles, ext) || name.length > 180 || /[\x00-\x1f\x7f/\\]/.test(name)) {
          fail(400, 'Choose a PDF or DOCX file with a valid filename.');
        }
        const content = await body(req, maxFile);
        if (!content.subarray(0, 5).toString('latin1').startsWith(allowedFiles[ext])) {
          fail(400, 'The file contents do not match the file extension.');
        }
        const latest = current(studentId, 'student');
        const previous = latest.docs[docType];
        if (previous?.status === 'approved') fail(409, 'This document has already been approved.');
        const storage = id();
        writeFileSync(join(files, storage), content, { mode: 0o600, flag: 'wx' });
        const updated = { ...latest, docs: { ...latest.docs, [docType]: {
          id: id(), name, size: content.length, storage, status: 'submitted', note: '', uploadedAt: now(),
        } } };
        try { commit(updated); } catch (error) { removeFile(storage); throw error; }
        removeFile(previous?.storage);
        return json(res, publicUser(updated), 201);
      }
      if (method === 'PUT' && review && user.role === 'lecturer') {
        const form = await fields(req);
        const latest = current(studentId, 'student');
        const submitted = latest.docs[docType];
        if (!submitted || submitted.id !== form.documentId || submitted.status !== 'submitted') {
          fail(409, 'The submission changed. Reload the record before reviewing it.');
        }
        if (!['approved', 'revision'].includes(form.status)) fail(400, 'Choose Approve or Request changes.');
        const note = field(form.note, 'Feedback', 600, form.status === 'revision');
        const updated = { ...latest, docs: { ...latest.docs, [docType]: {
          ...submitted, status: form.status, note, reviewedAt: now(), reviewedBy: user.name,
        } } };
        commit(updated);
        return json(res, publicUser(updated));
      }
    }
    fail(404, 'Page or action not found.');
  } catch (error) {
    if (!error.status) console.error(error);
    if (!res.headersSent) json(res, { error: error.status ? error.message : 'The request could not be saved. Please try again.' }, error.status || 500);
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log('PMU Industrial Training (' + (demo ? 'demo' : 'standard') + ') running at http://127.0.0.1:' + port);
});

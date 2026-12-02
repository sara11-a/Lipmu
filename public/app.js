const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const toast = document.querySelector('#toast');
const preview = globalThis.liBrowserPreview;
const requirements = {
  reportIn: { title: 'Borang Pengesahan Lapor Diri', phase: 'Start of training', help: 'Upload the reporting form confirmed by your firm.' },
  finalReport: { title: 'Laporan LI', phase: 'End of training', help: 'Upload your final industrial training report.' },
  appendix: { title: 'Appendix 1', phase: 'End of training', help: 'Upload the Rubrik Pemarkahan Firma completed by your firm supervisor.' },
};
const statusNames = { missing: 'Not uploaded', submitted: 'Awaiting review', approved: 'Approved', revision: 'Changes requested' };
const paths = {
  case: '<rect x="3" y="7" width="18" height="14" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18m-11 0v2h4v-2"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-13 5 3 3 5-5"/>',
  chart: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  doc: '<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10z M13 3v7h7M8 14h8m-8 3h6"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',
  people: '<circle cx="9" cy="7" r="3"/><path d="M3 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2m2-16a3 3 0 0 1 0 6m4 10v-2a5 5 0 0 0-3-4.5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  logout: '<path d="M10 4H4v16h6m5-13 5 5-5 5m5-5H9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  arrow: '<path d="M19 12H5m7-7-7 7 7 7"/>',
};
const icon = (name) => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
const escape = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const brand = '<div class="brand"><span class="mark">' + icon('case') + '</span><div>PMU Industrial Training<small>Politeknik Mukah</small></div></div>';
const date = (value) => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kuala_Lumpur' }).format(new Date(value));
const docUrl = (user, type) => '/api/students/' + user.id + '/documents/' + type;
const countLogs = (user) => Object.keys(user.logs).length;
const countDocs = (user, status) => Object.values(user.docs).filter((doc) => !status || doc.status === status).length;
const percent = (user) => Math.round(100 * (countLogs(user) + countDocs(user, 'approved')) / (user.weeks + 3));
let user;
let demo;
let roster = [];
let selectedId = '';
let week = 1;
let view = 'timeline';
let query = '';
let filter = 'all';
let toastTimer;

async function api(path, method = 'GET', payload) {
  if (preview) return preview(path, method, payload);
  const headers = { 'X-LI-Request': '1' };
  let body;
  if (payload instanceof File) {
    body = payload;
    headers['Content-Type'] = 'application/octet-stream';
  } else if (payload !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(payload);
  }
  const response = await fetch(path, { method, headers, body });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Unable to complete the request.');
  return data;
}

function notify(message) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toastTimer = setTimeout(() => { toast.textContent = ''; }, 3500);
}

function navigate(target, redraw = render) {
  redraw();
  const heading = document.querySelector(target);
  heading?.focus();
  window.scrollTo(0, 0);
}

const action = (label, name, symbol, primary = false) =>
  '<button class="button' + (primary ? ' primary' : '') + '" type="button" data-action="' + name + '">' +
  (symbol ? icon(symbol) : '') + escape(label) + '</button>';
const pill = (status) => '<span class="pill ' + status + '">' + statusNames[status] + '</span>';
const meter = (label, amount) => '<progress max="100" value="' + amount + '" aria-label="' + escape(label) + '"></progress>';
const stat = (label, value, symbol) => '<div class="stat"><span class="icon-box">' + icon(symbol) +
  '</span><div><strong>' + value + '</strong><span class="small muted">' + label + '</span></div></div>';

function loginView() {
  app.innerHTML = '<div class="login"><section class="login-brand">' + brand +
    '<h1>Industrial<br>Training Portal</h1><p>Record your weekly work at the firm, submit your required documents and follow lecturer feedback.</p></section>' +
    '<main class="login-pane"><div class="login-card"><h2>Sign in</h2><p class="muted">Use your matric number or lecturer username.</p>' +
    '<form class="form" id="login"><label>Username<input name="username" autocomplete="username" required maxlength="100"></label>' +
    '<label>Password<input name="password" type="password" autocomplete="current-password" required maxlength="200"></label>' +
    '<p class="error" role="alert"></p><button class="button primary" type="submit">Sign in</button></form>' +
    (demo ? '<div class="demo-buttons"><span class="demo">Demo data</span>' + action('Try as student', 'demo-student') +
      action('Try as lecturer', 'demo-lecturer') + '</div>' : '') +
    (preview ? '<p class="muted small">Use sample records and test files. Preview changes stay in this browser.</p>' : '') + '</div></main></div>';
}

function render(scroll) {
  if (!user) return loginView();
  const student = user.role === 'student';
  const initials = user.name.split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
  const navButton = (label, target, symbol, active) => '<button type="button" class="nav-button" data-action="' + target +
    '"' + (active ? ' aria-current="page"' : '') + '>' + icon(symbol) + escape(label) + '</button>';
  const title = student ? (view === 'documents' ? 'Document submissions' : 'My training') : (selectedId ? 'Student record' : 'Lecturer dashboard');
  app.innerHTML = '<div class="shell"><aside class="sidebar">' + brand + '<nav aria-label="Main navigation">' +
    (student ? navButton('My timeline', 'timeline', 'calendar', view === 'timeline') +
      navButton('My documents', 'documents', 'doc', view === 'documents') :
      navButton('Overview', 'overview', 'chart', !selectedId) +
      navButton('Add student', 'add-student', 'plus', false)) +
    '</nav><div class="sidebar-foot"><div class="identity"><span class="avatar" aria-hidden="true">' + escape(initials) +
    '</span><div><strong>' + escape(user.name) + '</strong><small>' + (student ? escape(user.matric) : 'Lecturer / Admin') +
    '</small></div></div>' + navButton('Sign out', 'logout', 'logout', false) +
    '</div></aside><main><div class="top"><span class="eyebrow">' + title + '</span>' +
    (demo ? '<span class="demo" title="Use fictional records in this workspace">' +
      (preview ? 'Browser demo · test data only' : 'Demo workspace') + '</span>' : '') +
    '</div>' + (student ? studentView() : selectedId ? detailView() : dashboard()) + '</main></div>';
  const timeline = document.querySelector('.timeline');
  if (timeline) {
    if (Number.isFinite(scroll)) timeline.scrollLeft = scroll;
    else timeline.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}

function studentView() {
  return '<header class="hero"><h1 id="page-title" tabindex="-1">' + escape(user.name) + '</h1><p>' + escape(user.firm) +
    ' · ' + date(user.start) + ' – ' + date(user.end) + '</p></header>' +
    '<div class="summary">' + stat('Overall progress', percent(user) + '%', 'chart') +
    stat('Weekly logs saved', countLogs(user) + ' / ' + user.weeks, 'calendar') +
    stat('Documents approved', countDocs(user, 'approved') + ' / 3', 'doc') + '</div>' +
    (view === 'documents' ? docsView(user, false) :
      timelineView(user, false) + docsView(user, false));
}

function timelineView(record, readOnly) {
  const marker = (name, label, completed) => '<li class="' + (completed ? 'done' : '') +
    '"><button type="button" class="week-step" data-milestone="' + name + '" aria-pressed="' + (week === name) +
    '"><span class="step-dot">' + icon(completed ? 'check' : 'doc') + '</span>' + label + '</button></li>';
  const steps = Array.from({ length: record.weeks }, (_, index) => {
    const number = index + 1;
    const saved = !!record.logs[number];
    return '<li class="' + (saved ? 'done' : '') + '"><button type="button" class="week-step" data-week="' +
      number + '" aria-pressed="' + (week === number) + '" aria-label="Week ' + number + (saved ? ', log saved' : ', no log') +
      '"><span class="step-dot">' + (saved ? icon('check') : number) + '</span>Week ' + number + '</button></li>';
  }).join('');
  return '<section class="panel"><div class="section-head"><div><h2>Weekly timeline</h2><p class="muted small">Select a week to ' +
    (readOnly ? 'read the student’s log.' : 'record or review your work at the firm.') +
    '</p></div><span class="small muted">' + countLogs(record) + ' of ' + record.weeks + ' weeks logged</span></div>' +
    '<div class="progress-group">' + meter('Overall training progress', percent(record)) +
    '</div><ol class="timeline" aria-label="Training milestones and weeks">' +
    marker('reporting', 'Lapor diri', record.docs.reportIn?.status === 'approved') + steps +
    marker('submission', 'Final submissions', record.docs.finalReport?.status === 'approved' && record.docs.appendix?.status === 'approved') +
    '</ol><div id="week-content">' + weekDetail(record, readOnly) + '</div></section>';
}

function weekDetail(record, readOnly) {
  if (typeof week === 'string') {
    const reporting = week === 'reporting';
    const items = reporting ? ['reportIn'] : ['finalReport', 'appendix'];
    return '<div class="week-detail"><strong>' + (reporting ? 'Start of training' : 'End of training') +
      '</strong><div class="milestone-links">' + items.map((type) => '<div><a href="#doc-' + type + '">' +
        requirements[type].title + '</a>' + pill(record.docs[type]?.status || 'missing') + '</div>').join('') +
      '</div></div>';
  }
  const log = record.logs[week];
  return '<div class="week-detail"><div class="detail-header"><strong>Week ' + week + '</strong>' +
    (readOnly ? '' : action(log ? 'Edit log' : 'Add weekly log', 'edit-log', log ? null : 'plus', true)) +
    '</div>' + (log ? '<p class="small muted">Updated ' + date(log.updatedAt) + '</p><h3>Activities at the firm</h3><p>' +
      escape(log.activity) + '</p>' + (log.reflection ? '<h3>Reflection</h3><p>' + escape(log.reflection) + '</p>' : '') :
      '<p class="muted small">No log saved for this week.</p>') + '</div>';
}

function docsView(record, readOnly) {
  const cards = Object.entries(requirements).map(([type, info]) => {
    const doc = record.docs[type];
    const status = doc?.status || 'missing';
    const commands = [];
    if (doc) commands.push(preview
      ? action('Download', 'download-' + type)
      : '<a class="button" href="' + docUrl(record, type) + '">Download</a>');
    if (!readOnly && status !== 'approved') commands.push(action(doc ? 'Replace file' : 'Upload file', 'upload-' + type, 'upload', !doc));
    if (readOnly && status === 'submitted') commands.push(action('Review', 'review-' + type, null, true));
    return '<article class="doc" id="doc-' + type + '" tabindex="-1"><div class="doc-head"><div class="doc-title">' + icon('doc') + '<div><h3>' +
      info.title + '</h3><span class="muted small">' + info.phase + '</span></div></div>' + pill(status) + '</div><p class="muted small">' +
      info.help + '</p>' + (doc ? '<p class="small"><strong>' + escape(doc.name) + '</strong> · Uploaded ' + date(doc.uploadedAt) +
      '</p>' : '') + (doc?.note ? '<p class="small"><strong>Lecturer feedback</strong><br>' + escape(doc.note) + '</p>' : '') +
      (commands.length ? '<div class="actions">' + commands.join('') + '</div>' : '') + '</article>';
  }).join('');
  return '<section class="panel" id="documents"><div class="section-head"><div><h2>Required documents</h2><p class="muted small">' +
    (readOnly ? 'Download submissions and record your review.' : 'Upload PDF or DOCX files up to 10 MB each.') +
    '</p></div><span class="small muted">' + countDocs(record, 'approved') + ' of 3 approved</span></div><div class="docs">' + cards + '</div></section>';
}

function dashboard() {
  const options = { all: 'All students', review: 'Awaiting review', missing: 'Missing documents', revision: 'Changes requested', complete: 'Complete' };
  return '<header class="hero"><h1 id="page-title" tabindex="-1">Industrial training overview</h1>' +
    '<p>Track weekly activity and review document submissions across firms.</p></header>' +
    '<div class="summary">' + stat('Students', roster.length, 'people') +
    stat('Documents awaiting review', roster.reduce((total, record) => total + countDocs(record, 'submitted'), 0), 'doc') +
    stat('Students complete', roster.filter((record) => percent(record) === 100).length, 'check') + '</div>' +
    '<section class="panel"><div class="section-head"><h2>Student placements</h2>' + action('Add student', 'add-student', 'plus', true) +
    '</div><div class="toolbar"><input id="search" type="search" aria-label="Search students" placeholder="Search name, matric no. or firm" value="' +
    escape(query) + '"><select id="filter" aria-label="Placement status">' + Object.entries(options).map(([value, label]) =>
      '<option value="' + value + '"' + (filter === value ? ' selected' : '') + '>' + label + '</option>').join('') +
    '</select></div><div id="results">' + table() + '</div></section>';
}

function table() {
  const filters = {
    all: () => true,
    review: (record) => countDocs(record, 'submitted') > 0,
    missing: (record) => countDocs(record) < 3,
    revision: (record) => countDocs(record, 'revision') > 0,
    complete: (record) => percent(record) === 100,
  };
  const matches = roster.filter((record) => filters[filter](record) && [record.name, record.matric, record.firm].some(
    (value) => value.toLowerCase().includes(query.trim().toLowerCase())));
  if (!matches.length) return '<p class="empty">' + (roster.length ? 'No students match your search.' : 'Add a student to start tracking a placement.') + '</p>';
  return '<div class="table-wrap"><table><thead><tr><th scope="col">Student</th><th scope="col">Firm</th><th scope="col">Weekly logs</th>' +
    '<th scope="col">Documents</th><th scope="col">Progress</th><th scope="col">Record</th></tr></thead><tbody>' +
    matches.map((record) => '<tr><td><span class="record-name">' + escape(record.name) + '</span><small>' + escape(record.matric) +
      '</small></td><td>' + escape(record.firm) + '</td><td>' + countLogs(record) + ' / ' + record.weeks + '</td><td>' +
      countDocs(record, 'approved') + ' / 3 approved' + (countDocs(record, 'submitted') ?
        '<small>' + countDocs(record, 'submitted') + ' awaiting review</small>' : '') + '</td><td>' +
      percent(record) + '%' + meter(record.name + ' progress', percent(record)) + '</td><td>' +
      action('Open', 'open-' + record.id) + '</td></tr>').join('') + '</tbody></table></div>';
}

function detailView() {
  const record = roster.find((entry) => entry.id === selectedId);
  return '<div class="back">' + action('Back to student placements', 'overview', 'arrow') + '</div><header class="hero">' +
    '<h1 id="page-title" tabindex="-1">' + escape(record.name) + '</h1><p>' + escape(record.matric) + ' · ' + escape(record.programme) +
    '</p></header><section class="panel"><dl class="profile-info"><div><dt>Firm</dt><dd>' + escape(record.firm) +
    '</dd></div><div><dt>Firm supervisor</dt><dd>' + escape(record.supervisor || '—') + '</dd></div><div><dt>Training dates</dt><dd>' +
    date(record.start) + ' – ' + date(record.end) + '</dd></div></dl></section>' + timelineView(record, true) + docsView(record, true);
}

function modal(title, content, submitLabel, submit) {
  dialog.innerHTML = '<div class="section-head"><h2 id="dialog-title">' + escape(title) + '</h2>' +
    '<button type="button" class="button" id="close">Close</button></div><form class="form">' + content +
    '<p class="error" role="alert"></p><button class="button primary" type="submit">' + escape(submitLabel) + '</button></form>';
  dialog.querySelector('#close').onclick = () => dialog.close();
  dialog.querySelector('form').onsubmit = (event) => formAction(event, async (form) => {
    const message = await submit(form);
    dialog.close();
    const scroll = document.querySelector('.timeline')?.scrollLeft;
    render(scroll);
    notify(message);
  });
  dialog.showModal();
}

async function formAction(event, submit) {
  event.preventDefault();
  const element = event.currentTarget;
  const button = element.querySelector('[type="submit"]');
  const error = element.querySelector('.error');
  if (button.disabled) return;
  button.disabled = true;
  error.textContent = '';
  try { await submit(Object.fromEntries(new FormData(element))); }
  catch (problem) { error.textContent = problem.message; }
  finally { button.disabled = false; }
}

async function signIn(credentials) {
  const response = await api('/api/login', 'POST', credentials);
  await openSession(response);
}

async function openSession(response) {
  const records = response.user?.role === 'lecturer' ? await api('/api/students') : [];
  user = response.user;
  demo = response.demo;
  roster = records;
  view = 'timeline';
  week = 1;
  selectedId = '';
  query = '';
  filter = 'all';
  navigate('#page-title');
}

function logDialog() {
  const entry = user.logs[week];
  modal('Week ' + week + ' log', '<label>Activities at the firm<textarea name="activity" maxlength="2000" required>' +
    escape(entry?.activity) + '</textarea></label><label>Reflection (optional)<textarea name="reflection" maxlength="2000">' +
    escape(entry?.reflection) + '</textarea></label>', 'Save weekly log', async (form) => {
    user = await api('/api/logs/' + week, 'PUT', form);
    return 'Week ' + week + ' log saved.';
  });
}

function uploadDialog(type) {
  modal(requirements[type].title, '<p class="small muted">' + requirements[type].help +
    '</p><label>PDF or DOCX, up to 10 MB<input type="file" name="file" accept=".pdf,.docx" required></label>', 'Submit document', async ({ file }) => {
    if (file.size > 10 * 1024 * 1024) throw new Error('The file must be 10 MB or smaller.');
    user = await api(docUrl(user, type) + '?name=' + encodeURIComponent(file.name), 'PUT', file);
    return 'Document submitted for review.';
  });
}

function reviewDialog(type) {
  const record = roster.find((entry) => entry.id === selectedId);
  const doc = record.docs[type];
  modal('Review ' + requirements[type].title, '<label>Decision<select name="status" required><option value="">Choose a decision</option>' +
    '<option value="approved">Approve</option><option value="revision">Request changes</option></select></label>' +
    '<label>Feedback (required when requesting changes)<textarea name="note" maxlength="600"></textarea></label>',
    'Save review', async (form) => {
      const updated = await api(docUrl(record, type) + '/review', 'PUT', { ...form, documentId: doc.id });
      roster = roster.map((entry) => entry.id === updated.id ? updated : entry);
      return 'Review saved.';
    });
}

async function downloadPreview(type) {
  const record = user.role === 'student' ? user : roster.find((entry) => entry.id === selectedId);
  const file = await api(docUrl(record, type));
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function addDialog() {
  modal('Add student placement',
    '<label>Student full name<input name="name" maxlength="100" required></label>' +
    '<div class="form-grid"><label>Matric number<input name="matric" maxlength="40" required></label>' +
    '<label>Programme<input name="programme" maxlength="140" required></label></div>' +
    '<label>Firm<input name="firm" maxlength="140" required></label>' +
    '<label>Firm supervisor (optional)<input name="supervisor" maxlength="100"></label>' +
    '<div class="form-grid"><label>Start date<input name="start" type="date" required></label>' +
    '<label>End date<input name="end" type="date" required></label></div>' +
    '<div class="form-grid"><label>Training weeks<input name="weeks" type="number" min="1" max="52" value="20" required></label>' +
    '<label>Student password<input name="password" type="password" minlength="12" maxlength="128" autocomplete="new-password" required></label></div>' +
    '<p class="small muted">The student signs in with their matric number and the password you set. Use at least 12 characters.</p>',
    'Create student', async (form) => {
      roster.push(await api('/api/students', 'POST', form));
      return 'Student placement created.';
    });
}

app.addEventListener('submit', (event) => {
  if (event.target.id === 'login') formAction(event, signIn);
});

app.addEventListener('input', (event) => {
  if (event.target.id === 'search') {
    query = event.target.value;
    document.querySelector('#results').innerHTML = table();
  }
});

app.addEventListener('change', (event) => {
  if (event.target.id === 'filter') {
    filter = event.target.value;
    document.querySelector('#results').innerHTML = table();
  }
});

app.addEventListener('click', async (event) => {
  const button = event.target.closest('button');
  if (!button) return;
  const target = button.dataset.action;
  try {
    if (button.dataset.week || button.dataset.milestone) {
      week = button.dataset.milestone || Number(button.dataset.week);
      for (const step of app.querySelectorAll('.week-step')) step.setAttribute('aria-pressed', String(button === step));
      const readOnly = user.role === 'lecturer';
      const record = readOnly ? roster.find((entry) => entry.id === selectedId) : user;
      document.querySelector('#week-content').innerHTML = weekDetail(record, readOnly);
    } else if (target === 'timeline' || target === 'documents') {
      view = target;
      navigate('#page-title');
      if (view === 'documents') document.querySelector('#documents').scrollIntoView({ block: 'nearest' });
    } else if (target === 'overview' || target?.startsWith('open-')) {
      roster = await api('/api/students');
      selectedId = target === 'overview' ? '' : target.slice(5);
      week = 1;
      navigate('#page-title');
    } else if (target === 'edit-log') logDialog();
    else if (target === 'add-student') addDialog();
    else if (target?.startsWith('upload-')) uploadDialog(target.slice(7));
    else if (target?.startsWith('review-')) reviewDialog(target.slice(7));
    else if (target?.startsWith('download-') && preview) await downloadPreview(target.slice(9));
    else if (target?.startsWith('demo-')) {
      button.disabled = true;
      await signIn({ username: target === 'demo-student' ? 'demo001' : 'lecturer', password: 'pmu-demo-2026' });
    } else if (target === 'logout') {
      await api('/api/logout', 'POST');
      await openSession({ user: null, demo });
    }
  } catch (error) {
    button.disabled = false;
    notify(error.message);
  }
});

api('/api/session').then(openSession).catch((error) => {
  app.innerHTML = '<p class="loading error" role="alert">' + escape(error.message) + ' Refresh the page to retry.</p>';
});

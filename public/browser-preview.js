(() => {
  const sessionKey = 'pmu-li-preview-session';
  const demoPassword = 'pmu-demo-2026';
  let connection;

  function samplePdf() {
    const page = 'BT /F1 18 Tf 60 765 Td (Sample reporting form for preview) Tj ET';
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      '<< /Length ' + page.length + ' >>\nstream\n' + page + '\nendstream',
    ];
    let bytes = '%PDF-1.4\n';
    const offsets = objects.map((object, index) => {
      const offset = bytes.length;
      bytes += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
      return String(offset).padStart(10, '0') + ' 00000 n \n';
    });
    bytes += 'xref\n0 6\n0000000000 65535 f \n' + offsets.join('') +
      'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + bytes.length + '\n%%EOF\n';
    return new File([bytes], 'Sample-Lapor-Diri.pdf', { type: 'application/pdf' });
  }

  function seed(tx) {
    const student = (name, matric, programme, firm, supervisor) => ({
      id: crypto.randomUUID(), role: 'student', name, matric, username: matric.toLowerCase(),
      programme, firm, supervisor, start: '2026-09-07', end: '2027-01-24', weeks: 20, logs: {}, docs: {},
    });
    const lecturer = { id: crypto.randomUUID(), role: 'lecturer', name: 'Penyelaras LI', username: 'lecturer' };
    const first = student('Aina Maisarah', 'DEMO001', 'Diploma Teknologi Maklumat', 'Borneo Digital Solutions', 'Nur Aisyah');
    const second = student('Daniel Anak Jelian', 'DEMO002', 'Diploma Kejuruteraan Elektrik', 'Rimba Electrical Services', 'Jonathan Liew');
    const third = student('Siti Nur Iman', 'DEMO003', 'Diploma Teknologi Maklumat', 'Mukah Creative Studio', 'Amira Hassan');
    first.logs = Object.fromEntries([
      'Attended induction and learned how the support team routes service requests.',
      'Recorded equipment in the inventory and updated asset labels.',
      'Helped prepare workstations for new staff and documented the setup steps.',
      'Assisted with service desk requests and updated the troubleshooting guide.',
    ].map((activity, index) => [index + 1, {
      activity, reflection: '', updatedAt: new Date(Date.UTC(2026, 8, 11 + index * 7)).toISOString(),
    }]));
    const file = samplePdf();
    const id = crypto.randomUUID();
    first.docs.reportIn = { id, name: file.name, size: file.size, status: 'submitted', note: '', uploadedAt: '2026-09-09T02:00:00.000Z' };
    tx.objectStore('files').put(file, id);
    tx.objectStore('records').put([lecturer, first, second, third], 'roster');
  }

  function openDatabase() {
    connection ??= new Promise((resolve, reject) => {
      const request = indexedDB.open('pmu-industrial-training-demo', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('records');
        request.result.createObjectStore('files');
        seed(request.transaction);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(new Error('Browser storage is unavailable. Open the preview in a regular browser tab.'));
    });
    return connection;
  }

  async function withRoster(writable, apply) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = database.transaction(['records', 'files'], writable ? 'readwrite' : 'readonly');
      const records = tx.objectStore('records');
      const files = tx.objectStore('files');
      const request = records.get('roster');
      let result;
      let error;
      request.onsuccess = () => {
        try {
          const roster = request.result;
          result = apply(roster, files);
          if (writable) records.put(roster, 'roster');
        } catch (problem) {
          error = problem;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result instanceof IDBRequest ? result.result : result);
      tx.onabort = () => reject(error || new Error('This browser could not save the change.'));
    });
  }

  const publicRecord = (record) => {
    if (!record) return null;
    const { passwordHash, ...visible } = record;
    return visible;
  };

  async function passwordHash(username, password) {
    const bytes = new TextEncoder().encode(username + '\0' + password);
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), (value) => value.toString(16).padStart(2, '0')).join('');
  }

  async function validateUpload(file) {
    const extension = /\.(pdf|docx)$/i.exec(file.name)?.[1].toLowerCase();
    if (!extension || file.name.length > 180 || file.size > 10 * 1024 * 1024) {
      throw new Error('Choose a PDF or DOCX file up to 10 MB.');
    }
    const bytes = new Uint8Array(await file.slice(0, 5).arrayBuffer());
    const signature = extension === 'pdf' ? [37, 80, 68, 70, 45] : [80, 75, 3, 4];
    if (!signature.every((byte, index) => bytes[index] === byte)) {
      throw new Error('The file contents do not match the file extension.');
    }
  }

  globalThis.liBrowserPreview = async (path, method, payload) => {
    const url = new URL(path, 'https://preview.invalid');
    const route = url.pathname;
    const session = sessionStorage.getItem(sessionKey);
    const fileUpload = method === 'PUT' && payload instanceof File;
    if (fileUpload) await validateUpload(payload);
    let digest;
    if (route === '/api/login') digest = await passwordHash(payload.username.trim().toLowerCase(), payload.password);
    if (route === '/api/students' && method === 'POST') digest = await passwordHash(payload.matric.trim().toLowerCase(), payload.password);
    const writable = method === 'PUT' || (route === '/api/students' && method === 'POST');
    const result = await withRoster(writable, (roster, files) => {
      const user = roster.find((item) => item.id === session);
      if (route === '/api/session') return { user: publicRecord(user), demo: true };
      if (route === '/api/login') {
        const record = roster.find((item) => item.username === payload.username.trim().toLowerCase());
        const valid = record && (record.passwordHash ? digest === record.passwordHash : payload.password === demoPassword);
        if (!valid) throw new Error('Check your username and password.');
        return { user: publicRecord(record), demo: true };
      }
      if (route === '/api/logout') return {};
      if (!user) throw new Error('Sign in to continue.');
      if (route === '/api/students' && user.role === 'lecturer') {
        if (method === 'GET') return roster.filter((item) => item.role === 'student').map(publicRecord);
        const { name, matric, programme, firm, supervisor, start, end, weeks, password } = payload;
        const username = matric.trim().toLowerCase();
        const duration = Number(weeks);
        if (!/^[a-z0-9-]{1,40}$/.test(username)) throw new Error('Use letters, numbers or hyphens in the matric number.');
        if (roster.some((item) => item.username === username)) throw new Error('That matric number is already registered.');
        if (!name.trim() || !programme.trim() || !firm.trim()) throw new Error('Enter the name, programme and firm.');
        if (!start || !end || end < start) throw new Error('Enter an end date on or after the start date.');
        if (!Number.isInteger(duration) || duration < 1 || duration > 52) throw new Error('Training must be between 1 and 52 weeks.');
        if (password.length < 12 || password.length > 128) throw new Error('Use a password with 12 to 128 characters.');
        const record = {
          id: crypto.randomUUID(), role: 'student', username, matric: username.toUpperCase(), name: name.trim(),
          programme: programme.trim(), firm: firm.trim(), supervisor: supervisor.trim(),
          start, end, weeks: duration, passwordHash: digest, logs: {}, docs: {},
        };
        roster.push(record);
        return publicRecord(record);
      }
      const log = /^\/api\/logs\/(\d{1,2})$/.exec(route);
      if (log && method === 'PUT' && user.role === 'student') {
        const week = Number(log[1]);
        const activity = payload.activity.trim();
        if (week < 1 || week > user.weeks) throw new Error('Week not found.');
        if (!activity) throw new Error('Enter your activities at the firm.');
        user.logs[week] = { activity, reflection: payload.reflection.trim(), updatedAt: new Date().toISOString() };
        return publicRecord(user);
      }
      const docRoute = /^\/api\/students\/([a-f0-9-]{36})\/documents\/(reportIn|finalReport|appendix)(\/review)?$/.exec(route);
      if (docRoute) {
        const [, studentId, type, review] = docRoute;
        const record = roster.find((item) => item.id === studentId && item.role === 'student');
        if (!record || (user.role !== 'lecturer' && user.id !== studentId)) throw new Error('The document is unavailable.');
        const doc = record.docs[type];
        if (!review && method === 'GET' && doc) return files.get(doc.id);
        if (!review && fileUpload && user.role === 'student') {
          if (doc?.status === 'approved') throw new Error('This document has already been approved.');
          if (doc) files.delete(doc.id);
          const id = crypto.randomUUID();
          files.put(payload, id);
          record.docs[type] = { id, name: payload.name, size: payload.size, status: 'submitted', note: '', uploadedAt: new Date().toISOString() };
          return publicRecord(record);
        }
        if (review && method === 'PUT' && user.role === 'lecturer') {
          if (!doc || doc.id !== payload.documentId || doc.status !== 'submitted') {
            throw new Error('The submission changed. Reload the record before reviewing it.');
          }
          const { status } = payload;
          const note = payload.note.trim();
          if (!['approved', 'revision'].includes(status)) throw new Error('Choose Approve or Request changes.');
          if (status === 'revision' && !note) throw new Error('Enter feedback when requesting changes.');
          record.docs[type] = { ...doc, status, note, reviewedBy: user.name, reviewedAt: new Date().toISOString() };
          return publicRecord(record);
        }
      }
      throw new Error('This action is unavailable in the preview.');
    });
    if (route === '/api/login') sessionStorage.setItem(sessionKey, result.user.id);
    if (route === '/api/logout') sessionStorage.removeItem(sessionKey);
    return result;
  };
})();

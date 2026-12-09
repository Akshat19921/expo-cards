/**
 * In-memory stand-ins for Sheets, Drive, People API, Gemini, cache and locks.
 * Used by the unit tests and by the local mock server (dev/mock-server.js).
 */
const crypto = require('node:crypto');
const EC = require('../src/Logic.js');

function memTable(headers) {
  const rows = [];
  return {
    rows,
    all() {
      return rows.map((r, i) => Object.assign({ _row: i + 2 }, r));
    },
    append(obj) {
      const r = {};
      headers.forEach((h) => { r[h] = obj[h] === undefined || obj[h] === null ? '' : obj[h]; });
      rows.push(r);
      return rows.length + 1;
    },
    update(rowNum, obj) {
      const r = rows[rowNum - 2];
      Object.keys(obj).forEach((k) => { if (headers.includes(k)) r[k] = obj[k]; });
    }
  };
}

function createFakes(opts = {}) {
  const tables = {};
  Object.keys(EC.HEADERS).forEach((name) => { tables[name] = memTable(EC.HEADERS[name]); });
  const props = Object.assign({ ADMIN_NAME: 'Akshat', ADMIN_PIN: '1234', HMAC_SECRET: 'test-secret' }, opts.props || {});
  const cache = new Map();
  let clock = opts.now ? new Date(opts.now) : new Date('2026-12-02T06:30:00Z');
  const calls = { readCard: 0, contactsCreate: 0, images: [], labels: [], notes: [] };
  let contactSeq = 0;
  const state = {
    readCardImpl: opts.readCard || (() => ({
      full_name: 'Rahul Shah', first_name: 'Rahul', last_name: 'Shah', designation: 'Purchase Head',
      company: 'ABC Foods Pvt Ltd', mobile: '98765 43210', alt_phone: '020-26123456', email: 'Rahul@ABCfoods.in',
      website: 'WWW.ABCFOODS.IN', address: '12 MG Road, Camp, Pune 411001', city: 'Pune', state: 'Maharashtra',
      pincode: '411001', gstin: '27abcde1234f1z5', products_or_services: 'Spices and dry fruits'
    })),
    contactsFail: false,
    driveFail: false
  };

  // Seed settings/templates/team like setup() does.
  EC.DEFAULT_SETTINGS.forEach(([k, v]) => tables.Settings.append({ Key: k, Value: k === 'My Display Name' ? 'Akshat' : v }));
  EC.CATEGORIES.forEach((c) => tables.Templates.append({ Category: c.label, 'WhatsApp Message': EC.defaultTemplate(c.key) }));
  tables.Team.append({ Name: 'Akshat', PIN: '', Role: 'Admin', Active: 'Yes' });
  tables.Team.append({ Name: 'Ravi', PIN: '4321', Role: 'Staff', Active: 'Yes' });
  tables.Team.append({ Name: 'Old Staff', PIN: '1111', Role: 'Staff', Active: 'No' });

  const deps = {
    db: { table: (name) => { if (!tables[name]) throw EC.err('not_setup', 'missing ' + name); return tables[name]; } },
    drive: {
      ensureExpoFolder: (name) => 'https://drive.google.com/drive/folders/FAKE_' + Buffer.from(name).toString('hex').slice(0, 30),
      saveImage: (folderUrl, sub, fileName, b64) => {
        if (state.driveFail) throw new Error('Drive down');
        calls.images.push({ folderUrl, sub, fileName, size: b64.length });
        return 'https://drive.google.com/file/d/IMG' + calls.images.length + '/view';
      }
    },
    contacts: {
      create: (person) => {
        calls.contactsCreate++;
        if (state.contactsFail) throw new Error('People API quota');
        calls.lastPerson = person;
        return 'people/c' + (++contactSeq);
      },
      addToLabels: (id, names) => { calls.labels.push({ id, names }); },
      appendNote: (id, text) => { calls.notes.push({ id, text }); }
    },
    readCard: (images) => { calls.readCard++; return state.readCardImpl(images); },
    hmac: (s) => crypto.createHmac('sha256', props.HMAC_SECRET).update(s).digest('base64url'),
    b64e: (s) => Buffer.from(s, 'utf8').toString('base64url'),
    b64d: (s) => Buffer.from(s, 'base64url').toString('utf8'),
    props: { get: (k) => props[k] || null, set: (k, v) => { props[k] = v; } },
    cache: {
      get: (k) => (cache.has(k) ? cache.get(k) : null),
      put: (k, v) => cache.set(k, v),
      remove: (k) => cache.delete(k)
    },
    withLock: (fn) => fn(),
    now: () => clock,
    uuid: () => crypto.randomUUID(),
    log: () => {}
  };

  return {
    deps, tables, calls, state, cache,
    setNow: (d) => { clock = new Date(d); },
    api: EC.createApi(deps)
  };
}

module.exports = { createFakes };

import assert from 'node:assert/strict';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { rmSync, writeFileSync } from 'node:fs';

const fakeServiceRoleKey = 'public-checkin-test-service-role-key';
const emptyConfigPath = join(tmpdir(), `fitmetrics-checkin-${randomUUID()}`);
writeFileSync(emptyConfigPath, '');
process.env.DOTENV_CONFIG_PATH = emptyConfigPath;
process.env.SUPABASE_URL = 'https://public-checkin-test.invalid';
process.env.SUPABASE_SERVICE_ROLE_KEY = fakeServiceRoleKey;
process.env.SUPABASE_ANON_KEY = 'public-checkin-test-anon-key';
delete process.env.CHECKIN_CONFIRM_SECRET;

let supabaseAdmin;
let router;
let clearSettingsCache;
let createSendCodeHandler;
try {
  ({ supabaseAdmin } = await import('../src/config/supabase.js'));
  ({ default: router } = await import('../src/routes/publicCheckin.js'));
  ({ createSendCodeHandler } = await import('../src/routes/publicCheckin.js'));
  ({ clearSettingsCache } = await import('../src/services/maintenance.js'));
} finally {
  rmSync(emptyConfigPath, { force: true });
}

const tables = new Map();
const responses = [];
const phones = new Set();
const emails = new Set();
const codes = new Set(['246810', '111111']);
let deliveredCode = null;
const testHash = (value) => createHash('sha256').update(`fitmetrics:${value}`).digest('hex');
const codeHash = (value) => createHmac('sha256', fakeServiceRoleKey).update(String(value)).digest('hex');
const phoneFor = (index) => `0917${String(index).padStart(7, '0')}`;

const rowsFor = (table) => {
  if (!tables.has(table)) tables.set(table, []);
  return tables.get(table);
};

const makeQuery = (table) => {
  let operation = 'select';
  let payload;
  let head = false;
  let countRequested = false;
  let returning = false;
  let maximum = Infinity;
  let ordering = null;
  const filters = [];

  const selectRows = () => {
    let rows = rowsFor(table).filter((row) => filters.every((filter) => filter(row)));
    if (ordering) {
      const { column, ascending } = ordering;
      rows = [...rows].sort((left, right) => {
        const comparison = String(left[column] ?? '').localeCompare(String(right[column] ?? ''));
        return ascending ? comparison : -comparison;
      });
    }
    return rows.slice(0, maximum);
  };
  const execute = () => {
    if (operation === 'select') {
      const rows = selectRows();
      return {
        data: head ? null : structuredClone(rows),
        count: countRequested ? rows.length : null,
        error: null,
      };
    }
    if (operation === 'insert') {
      const inserted = (Array.isArray(payload) ? payload : [payload]).map((row) => {
        const value = { id: randomUUID(), created_at: new Date().toISOString(), ...structuredClone(row) };
        if (table === 'attendance') Object.assign(value, { status: 'open', check_in_at: new Date().toISOString(), check_out_at: null });
        if (table === 'member_check_in_codes') Object.assign(value, { attempts: 0, used_at: null });
        rowsFor(table).push(value);
        return value;
      });
      return { data: returning ? structuredClone(inserted) : null, error: null };
    }
    if (operation === 'update') {
      const rows = selectRows();
      rows.forEach((row) => Object.assign(row, structuredClone(payload)));
      return { data: returning ? structuredClone(rows) : null, error: null };
    }
    throw new Error(`Unsupported fake Supabase operation: ${operation}`);
  };

  const query = {
    select(_columns, options = {}) {
      head = Boolean(options.head);
      countRequested = options.count === 'exact';
      if (operation !== 'select') returning = true;
      return query;
    },
    insert(value) {
      operation = 'insert';
      payload = value;
      return query;
    },
    update(value) {
      operation = 'update';
      payload = value;
      return query;
    },
    eq(column, value) {
      filters.push((row) => row[column] === value);
      return query;
    },
    neq(column, value) {
      filters.push((row) => row[column] !== value);
      return query;
    },
    is(column, value) {
      filters.push((row) => row[column] === value);
      return query;
    },
    not(column, operator, value) {
      filters.push((row) => !(operator === 'is' && row[column] === value));
      return query;
    },
    in(column, values) {
      filters.push((row) => values.includes(row[column]));
      return query;
    },
    gt(column, value) {
      filters.push((row) => row[column] > value);
      return query;
    },
    gte(column, value) {
      filters.push((row) => row[column] >= value);
      return query;
    },
    lt(column, value) {
      filters.push((row) => row[column] < value);
      return query;
    },
    lte(column, value) {
      filters.push((row) => row[column] <= value);
      return query;
    },
    order(column, options = {}) {
      ordering = { column, ascending: options.ascending !== false };
      return query;
    },
    limit(value) {
      maximum = value;
      return query;
    },
    maybeSingle() {
      const result = execute();
      return Promise.resolve({ ...result, data: result.data?.[0] || null });
    },
    single() {
      const result = execute();
      return Promise.resolve({ ...result, data: result.data?.[0] || null });
    },
    then(resolve, reject) {
      return Promise.resolve().then(execute).then(resolve, reject);
    },
  };
  return query;
};

const originalFrom = supabaseAdmin.from;
supabaseAdmin.from = (table) => makeQuery(table);
const sendCodeLayer = router.stack.find((item) => item.route?.path === '/public/checkin/send-code');
sendCodeLayer.route.stack[0].handle = createSendCodeHandler(async ({ payload }) => {
  deliveredCode = payload.code;
  codes.add(deliveredCode);
  return { provider: 'test', messageId: 'test-message' };
});

const reset = (securityMode = 'email') => {
  tables.clear();
  deliveredCode = null;
  clearSettingsCache();
  rowsFor('gym_settings').push({
    id: true,
    gym_name: 'Test Gym',
    checkin_phone_enabled: true,
    checkin_security_mode: securityMode,
  });
  rowsFor('checkin_qr_codes').push({
    id: 'qr-main',
    token: 'test-qr-token',
    token_hash: testHash('test-qr-token'),
    revoked_at: null,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
    scan_count: 0,
  });
};

const addMember = (index, { email = `member${index}@example.test`, status = 'active' } = {}) => {
  const id = `member-${index}`;
  const phone = phoneFor(index);
  phones.add(phone);
  if (email) emails.add(email);
  rowsFor('profiles').push({
    id,
    full_name: `Member ${index}`,
    status,
    role: 'member',
    email,
    phone_normalized: phone,
  });
  rowsFor('memberships').push({
    id: `membership-${index}`,
    member_id: id,
    status: 'active',
    start_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()),
    end_date: '2099-12-31',
    membership_plans: { name: 'Test plan' },
  });
  return { id, phone, email };
};

const call = async (method, path, { body = {}, query = {}, ip = '192.0.2.10' } = {}) => {
  const layer = router.stack.find((item) => item.route?.path === path && item.route.methods[method.toLowerCase()]);
  assert.ok(layer, `Missing ${method} ${path} route`);
  const request = {
    body,
    query,
    ip,
    get: (name) => name.toLowerCase() === 'user-agent' ? 'Test Browser' : undefined,
  };
  const response = {
    statusCode: 200,
    headers: {},
    status(value) { this.statusCode = value; return this; },
    set(name, value) { this.headers[name] = value; return this; },
    json(value) { this.body = value; return this; },
  };
  let routeError;
  await layer.route.stack[0].handle(request, response, (error) => { routeError = error; });
  if (routeError) throw routeError;
  responses.push(response.body);
  return response;
};

const lookup = (member, options = {}) => call('post', '/public/checkin/lookup', {
  ip: options.ip || '192.0.2.10',
  body: {
    t: options.token || 'test-qr-token',
    phone: member.phone,
    device_id: options.deviceId || `device-${member.id}`,
    device_secret: options.deviceSecret,
  },
});

const confirmToken = (payload) => {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', fakeServiceRoleKey).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
};

const checkin = async (member, ip) => {
  const found = await lookup(member, { ip });
  assert.ok(['ready', 'already_in'].includes(found.body.status), JSON.stringify(found.body));
  const result = await call('post', '/public/checkin/confirm', {
    ip,
    body: { confirm_token: found.body.confirm_token, device_id: `device-${member.id}` },
  });
  return result;
};

const cases = [];
const test = (name, action) => cases.push({ name, action });

test('unknown QR is rejected', async () => {
  reset();
  const member = addMember(1);
  const result = await lookup(member, { token: 'unknown-qr' });
  assert.equal(result.statusCode, 400);
});

test('revoked QR is rejected', async () => {
  reset();
  const member = addMember(2);
  rowsFor('checkin_qr_codes')[0].revoked_at = new Date().toISOString();
  const result = await lookup(member);
  assert.equal(result.statusCode, 400);
});

test('expired QR is rejected', async () => {
  reset();
  const member = addMember(3);
  rowsFor('checkin_qr_codes')[0].expires_at = new Date(Date.now() - 1000).toISOString();
  const result = await lookup(member);
  assert.equal(result.statusCode, 400);
});

test('untrusted device requires verification and cannot confirm directly', async () => {
  reset();
  const member = addMember(4);
  const found = await lookup(member);
  assert.equal(found.body.needs_verification, true);
  const result = await call('post', '/public/checkin/confirm', {
    body: { confirm_token: found.body.confirm_token, device_id: `device-${member.id}` },
  });
  assert.equal(result.statusCode, 403);
});

test('trusted device checks in', async () => {
  reset();
  const member = addMember(5);
  const deviceId = `device-${member.id}`;
  const deviceSecret = 'trusted-device-secret';
  rowsFor('member_check_in_devices').push({
    id: 'trusted-device',
    member_id: member.id,
    device_hash: testHash(`device:${deviceId}:${deviceSecret}`),
    revoked_at: null,
    expires_at: new Date(Date.now() + 86400000).toISOString(),
  });
  const found = await lookup(member, { deviceId, deviceSecret });
  assert.equal(found.body.needs_verification, undefined);
  const result = await call('post', '/public/checkin/confirm', {
    body: { confirm_token: found.body.confirm_token, device_id: deviceId },
  });
  assert.equal(result.statusCode, 201);
  assert.equal(result.body.status, 'checked_in');
});

test('phone_only mode checks in without email', async () => {
  reset('phone_only');
  const member = addMember(6, { email: null });
  const result = await checkin(member);
  assert.equal(result.statusCode, 201);
  assert.equal(result.body.status, 'checked_in');
});

test('fifth wrong code invalidates the code', async () => {
  reset();
  const member = addMember(7);
  const found = await lookup(member);
  const codeRecord = {
    id: 'test-code',
    member_id: member.id,
    code_hash: codeHash('246810'),
    attempts: 0,
    used_at: null,
    expires_at: new Date(Date.now() + 600000).toISOString(),
  };
  rowsFor('member_check_in_codes').push(codeRecord);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const result = await call('post', '/public/checkin/verify-code', {
      body: {
        t: 'test-qr-token',
        phone: member.phone,
        code: '111111',
        device_id: `device-${member.id}`,
        confirm_token: found.body.confirm_token,
      },
    });
    assert.equal(result.statusCode, 400);
  }
  assert.equal(codeRecord.attempts, 5);
  assert.ok(codeRecord.used_at);
  const afterInvalidation = await call('post', '/public/checkin/verify-code', {
    body: {
      t: 'test-qr-token',
      phone: member.phone,
      code: '246810',
      device_id: `device-${member.id}`,
      confirm_token: found.body.confirm_token,
    },
  });
  assert.equal(afterInvalidation.statusCode, 400);
});

test('member without email receives needs_clerk', async () => {
  reset();
  const member = addMember(8, { email: null });
  const found = await lookup(member);
  assert.equal(found.body.status, 'needs_clerk');
  assert.match(found.body.message, /front desk/i);

  const sendCode = await call('post', '/public/checkin/send-code', {
    body: {
      t: 'test-qr-token',
      phone: member.phone,
      confirm_token: confirmToken({
        member_id: member.id,
        qr_id: 'qr-main',
        action: 'check_in',
        exp: Date.now() + 120000,
      }),
    },
  });
  assert.equal(sendCode.body.status, 'needs_clerk');
  assert.match(sendCode.body.message, /front desk/i);
});

test('successful code delivery response keeps code, email, and phone private', async () => {
  reset();
  const member = addMember(9);
  const found = await lookup(member);
  assert.equal(found.body.needs_verification, true);
  const result = await call('post', '/public/checkin/send-code', {
    body: {
      t: 'test-qr-token',
      phone: member.phone,
      confirm_token: found.body.confirm_token,
    },
  });
  assert.equal(result.body.status, 'sent');
  assert.match(deliveredCode, /^\d{6}$/);
});

test('ten members check in from one IP and the sixth failed phone lookup gets 429', async () => {
  reset('phone_only');
  for (let index = 10; index < 20; index += 1) {
    const member = addMember(index, { email: null });
    const result = await checkin(member, '198.51.100.10');
    assert.equal(result.statusCode, 201);
  }

  reset();
  phones.add(phoneFor(30));
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const result = await call('post', '/public/checkin/lookup', {
      ip: '203.0.113.10',
      body: { t: 'test-qr-token', phone: phoneFor(30), device_id: 'unknown-device' },
    });
    assert.equal(result.statusCode, attempt === 5 ? 429 : 200);
  }
});

test('public responses do not contain full email, phone number, or verification code', async () => {
  for (const body of responses) {
    const serialized = JSON.stringify(body);
    for (const phone of phones) assert.ok(!serialized.includes(phone), `Response leaked phone ${phone}`);
    for (const email of emails) assert.ok(!serialized.includes(email), `Response leaked email ${email}`);
    for (const code of codes) assert.ok(!serialized.includes(code), `Response leaked code ${code}`);
  }
});

let failures = 0;
for (const { name, action } of cases) {
  try {
    await action();
    console.log(`PASS ${name}`);
  } catch (error) {
    failures += 1;
    console.error(`FAIL ${name}: ${error.stack || error.message}`);
  }
}

supabaseAdmin.from = originalFrom;
if (failures) process.exitCode = 1;

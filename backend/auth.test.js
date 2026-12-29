// Runs the real server with a stubbed database: no MySQL and no patient data needed.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { hashPassword } = require('./auth');

const PORT = 3977;
const base = `http://127.0.0.1:${PORT}`;
let server;

before(async () => {
    const stub = `
        const p = require.resolve(${JSON.stringify(path.join(__dirname, 'database.js'))});
        const ok = async () => [];
        require.cache[p] = { id: p, filename: p, loaded: true, exports: new Proxy({}, { get: () => ok }) };
        require(${JSON.stringify(path.join(__dirname, 'index.js'))});`;
    server = spawn(process.execPath, ['-e', stub], {
        env: { ...process.env, SERVER_PORT: PORT, STAFF_USERNAME: 'nurse', STAFF_PASSWORD_HASH: hashPassword('correct horse battery'), SESSION_SECRET: 'x'.repeat(40) },
        stdio: 'ignore',
    });
    for (let i = 0; i < 50; i++) {
        try { await fetch(`${base}/login`); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    throw new Error('server did not start');
});
after(() => server.kill());

const post = (url, body, cookie) => fetch(base + url, {
    method: 'POST', redirect: 'manual', body: new URLSearchParams(body), headers: cookie ? { cookie } : {},
});
const signIn = async () => (await post('/login', { username: 'nurse', password: 'correct horse battery' })).headers.get('set-cookie').split(';')[0];

test('patient data is refused without a session', async () => {
    assert.equal((await fetch(`${base}/api/patient_listing`)).status, 401);
    for (const r of ['patients_registration', 'vitals/', 'general_assessment', 'overweight_assessment']) {
        assert.equal((await post(`/api/${r}`, {})).status, 401, r);
    }
    assert.equal((await fetch(`${base}/api/patients/1`)).status, 401);
    for (const p of ['', 'index.html', 'patients_listing.html', 'vitals_form.html', 'general_assessment_form.html', 'overweight_assessment_form.html']) {
        const page = await fetch(`${base}/${p}`, { redirect: 'manual' });
        assert.equal(page.headers.get('location'), '/login', p);
    }
});
test('forged and wrong credentials fail', async () => {
    const forged = await fetch(`${base}/api/patient_listing`, { headers: { cookie: 'laclinica_session=9999999999999.abc' } });
    assert.equal(forged.status, 401);
    assert.equal((await post('/login', { username: 'nurse', password: 'nope' })).headers.get('location'), '/login?failed=1');
});
test('staff can read the list and move through the forms', async () => {
    const cookie = await signIn();
    const on = { patient_number: 1, visit_date: '2026-01-05' };
    const next = async (url, body) => {
        const response = await post(url, body, cookie);
        return [response.status, response.headers.get('location')];
    };
    assert.equal((await fetch(`${base}/api/patient_listing`, { headers: { cookie } })).status, 200);
    assert.deepEqual(await next('/api/patients_registration', {
        patient_number: 1, first_name: 'Test', last_name: 'Patient', gender: 'Male', date_of_birth: '1990-01-01', registration_date: '2026-01-05',
    }), [303, '/vitals_form.html?patient=1']);
    assert.deepEqual(await next('/api/vitals', { ...on, height: 180, weight: 60 }), [303, '/general_assessment_form.html?patient=1&visit=2026-01-05']);
    assert.deepEqual(await next('/api/vitals', { ...on, height: 160, weight: 90 }), [303, '/overweight_assessment_form.html?patient=1&visit=2026-01-05']);
    assert.deepEqual(await next('/api/general_assessment', { ...on, gen_health: 'Good', on_drugs: 'No', comments: 'Well' }), [303, '/patients_listing.html?saved=1']);
});
test('pages send JSON and get JSON back, with a reason for every refusal', async () => {
    const cookie = await signIn();
    const send = (body) => fetch(`${base}/api/vitals`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body });
    const good = await send(JSON.stringify({ patient_number: 1, visit_date: '2026-01-05', height: 180, weight: 60 }));
    assert.equal(good.status, 201);
    assert.equal((await good.json()).next, '/general_assessment_form.html?patient=1&visit=2026-01-05');
    const bad = await send(JSON.stringify({ patient_number: 1, visit_date: '2026-01-05', height: 0, weight: 60 }));
    assert.equal(bad.status, 400);
    assert.deepEqual(Object.keys((await bad.json()).errors), ['height']);
    assert.equal((await send('{broken')).status, 400);
    assert.equal((await fetch(`${base}/api/patient_listing?date=2026-02-30`, { headers: { cookie } })).status, 400);
});
test('source files are never served', async () => {
    const cookie = await signIn();
    for (const f of ['/backend/index.js', '/backend/.env', '/.env', '/README.md', '/../backend/database.js', '/backend/schema.sql', '/backend/.env.example', '/%2e%2e/backend/.env', '/backend%2f.env']) {
        assert.equal((await fetch(base + f, { headers: { cookie } })).status, 404, f);
    }
});
test('signing out clears the session cookie', async () => {
    const response = await post('/logout', {}, await signIn());
    assert.equal(response.headers.get('location'), '/login');
    assert.match(response.headers.get('set-cookie'), /^laclinica_session=;.*Expires=Thu, 01 Jan 1970/);
});
test('sign-in is rate limited', async () => {
    let last;
    for (let i = 0; i < 6; i++) last = await post('/login', { username: 'x', password: 'y' });
    assert.equal(last.status, 429);
});

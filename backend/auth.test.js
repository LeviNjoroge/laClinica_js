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
    const page = await fetch(`${base}/patients_listing.html`, { redirect: 'manual' });
    assert.equal(page.headers.get('location'), '/login');
});
test('forged and wrong credentials fail', async () => {
    const forged = await fetch(`${base}/api/patient_listing`, { headers: { cookie: 'laclinica_session=9999999999999.abc' } });
    assert.equal(forged.status, 401);
    assert.equal((await post('/login', { username: 'nurse', password: 'nope' })).headers.get('location'), '/login?failed=1');
});
test('staff can read the list and move through the forms', async () => {
    const cookie = await signIn();
    assert.equal((await fetch(`${base}/api/patient_listing`, { headers: { cookie } })).status, 200);
    assert.equal((await post('/api/patients_registration', { patient_number: 1 }, cookie)).headers.get('location'), '/vitals_form.html');
    assert.equal((await post('/api/vitals', { height: 180, weight: 60 }, cookie)).headers.get('location'), '/general_assessment_form.html');
    assert.equal((await post('/api/vitals', { height: 160, weight: 90 }, cookie)).headers.get('location'), '/overweight_assessment_form.html');
});
test('source files are never served', async () => {
    const cookie = await signIn();
    for (const f of ['/backend/index.js', '/backend/.env', '/.env', '/README.md', '/../backend/database.js']) {
        assert.equal((await fetch(base + f, { headers: { cookie } })).status, 404, f);
    }
});
test('sign-in is rate limited', async () => {
    let last;
    for (let i = 0; i < 6; i++) last = await post('/login', { username: 'x', password: 'y' });
    assert.equal(last.status, 429);
});

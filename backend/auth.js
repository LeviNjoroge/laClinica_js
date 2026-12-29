// Staff sign-in. Every page and API route that touches patient data sits behind requireStaff.
// Configuration comes from backend/.env; there are no default credentials.

const crypto = require('crypto');
const { messagePage } = require('./message-page');

const COOKIE = 'laclinica_session';
const SESSION_HOURS = 8;
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;

const { STAFF_USERNAME, STAFF_PASSWORD_HASH, SESSION_SECRET } = process.env;

function assertConfigured() {
    const missing = ['STAFF_USERNAME', 'STAFF_PASSWORD_HASH', 'SESSION_SECRET'].filter((k) => !process.env[k]);
    if (missing.length) throw new Error(`Refusing to start without ${missing.join(', ')}. See README.md, "Staff sign-in".`);
    if (SESSION_SECRET.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters.');
}

// stored format: <salt hex>:<scrypt hash hex>
function hashPassword(password) {
    const salt = crypto.randomBytes(16);
    return `${salt.toString('hex')}:${crypto.scryptSync(password, salt, 64).toString('hex')}`;
}

function safeEqual(a, b) {
    const x = crypto.createHash('sha256').update(String(a)).digest();
    const y = crypto.createHash('sha256').update(String(b)).digest();
    return crypto.timingSafeEqual(x, y);
}

function checkCredentials(username, password) {
    const [salt, hash] = STAFF_PASSWORD_HASH.split(':');
    const given = crypto.scryptSync(String(password ?? ''), Buffer.from(salt, 'hex'), 64).toString('hex');
    // evaluate both, so timing does not reveal which part was wrong
    const passwordOk = safeEqual(given, hash);
    const usernameOk = safeEqual(username ?? '', STAFF_USERNAME);
    return passwordOk && usernameOk;
}

const sign = (value) => crypto.createHmac('sha256', SESSION_SECRET).update(value).digest('base64url');

function createSession() {
    const payload = String(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
    return `${payload}.${sign(payload)}`;
}

function isValidSession(token) {
    const [expires, signature] = String(token ?? '').split('.');
    return !!signature && safeEqual(signature, sign(expires)) && Number(expires) > Date.now();
}

function readCookie(req, name) {
    for (const part of (req.headers.cookie ?? '').split(';')) {
        const i = part.indexOf('=');
        if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
    }
}

const cookieOptions = {
    httpOnly: true,
    // Strict also stops other sites from submitting forms with a staff member's session
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
};

function requireStaff(req, res, next) {
    if (isValidSession(readCookie(req, COOKIE))) return next();
    if (req.path.startsWith('/api/')) return res.status(401).send({ message: 'Sign in required' });
    res.redirect(303, '/login');
}

const attempts = new Map();
function login(req, res) {
    const now = Date.now();
    const recent = (attempts.get(req.ip) ?? []).filter((t) => now - t < WINDOW_MS);
    if (recent.length >= MAX_ATTEMPTS) return res.status(429).send(messagePage('Too many attempts', ['Wait 15 minutes, then try signing in again.']));
    if (!checkCredentials(req.body?.username, req.body?.password)) {
        attempts.set(req.ip, [...recent, now]);
        return res.redirect(303, '/login?failed=1');
    }
    attempts.delete(req.ip);
    res.cookie(COOKIE, createSession(), { ...cookieOptions, maxAge: SESSION_HOURS * 60 * 60 * 1000 });
    res.redirect(303, '/');
}

function logout(req, res) {
    res.clearCookie(COOKIE, cookieOptions);
    res.redirect(303, '/login');
}

module.exports = { assertConfigured, hashPassword, requireStaff, login, logout };

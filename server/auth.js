const {
    createHash,
    randomBytes,
    scrypt: deriveKey,
    timingSafeEqual
} = require('node:crypto');
const { promisify } = require('node:util');
const { db } = require('../storage/database');

const scrypt = promisify(deriveKey);
const HASH_BYTES = 64;

class AuthenticationError extends Error {}

function hashToken(token) {
    return createHash('sha256').update(token).digest('hex');
}

function readCredentials(payload) {
    if (!payload || typeof payload !== 'object') {
        throw new AuthenticationError('Provide a username and password');
    }

    const name = typeof payload.name === 'string'
        ? payload.name.trim().toLowerCase()
        : '';
    const password = payload.password;

    if (!/^[a-z0-9_]{2,24}$/.test(name)) {
        throw new AuthenticationError(
            'Username must be 2-24 letters, numbers, or underscores'
        );
    }

    if (
        typeof password !== 'string' ||
        password.length < 6 ||
        password.length > 128
    ) {
        throw new AuthenticationError('Password must be 6-128 characters');
    }

    return { name, password };
}

async function authenticate(type, payload) {
    const { name, password } = readCredentials(payload);

    if (type === 'register') {
        const salt = randomBytes(16);
        const hash = await scrypt(password, salt, HASH_BYTES);

        try {
            db.prepare(`
                INSERT INTO users (name, salt, hash)
                VALUES (?, ?, ?)
            `).run(name, salt.toString('hex'), hash.toString('hex'));
        } catch (error) {
            if (
                error.code === 'ERR_SQLITE_ERROR' &&
                error.message === 'UNIQUE constraint failed: users.name'
            ) {
                throw new AuthenticationError('Username already exists');
            }

            throw error;
        }
    } else if (type === 'login') {
        const user = db.prepare(
            'SELECT salt, hash FROM users WHERE name = ?'
        ).get(name);

        if (!user) {
            throw new AuthenticationError('Wrong username or password');
        }

        const suppliedHash = await scrypt(
            password,
            Buffer.from(user.salt, 'hex'),
            HASH_BYTES
        );
        const storedHash = Buffer.from(user.hash, 'hex');

        if (
            storedHash.length !== suppliedHash.length ||
            !timingSafeEqual(suppliedHash, storedHash)
        ) {
            throw new AuthenticationError('Wrong username or password');
        }
    } else {
        throw new AuthenticationError('Unknown authentication operation');
    }

    const token = randomBytes(32).toString('hex');
    db.prepare(
        'INSERT INTO sessions (token, name) VALUES (?, ?)'
    ).run(hashToken(token), name);

    return { name, token };
}

function resume(token) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) {
        throw new AuthenticationError('Invalid session');
    }

    const session = db.prepare(
        'SELECT name FROM sessions WHERE token = ?'
    ).get(hashToken(token));

    if (!session) {
        throw new AuthenticationError('Invalid session');
    }

    return session.name;
}

module.exports = { authenticate, resume, AuthenticationError };

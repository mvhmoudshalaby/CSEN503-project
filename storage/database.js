const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');

const databasePath = process.env.DB_PATH ||
    path.join(__dirname, '..', 'data', 'chat.sqlite');

fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const db = new DatabaseSync(databasePath);

db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
        name TEXT PRIMARY KEY,
        salt TEXT NOT NULL,
        hash TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        name TEXT NOT NULL REFERENCES users(name)
    );

    CREATE TABLE IF NOT EXISTS groups (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS members (
        gid TEXT NOT NULL REFERENCES groups(id),
        name TEXT NOT NULL REFERENCES users(name),
        PRIMARY KEY (gid, name)
    );

    CREATE TABLE IF NOT EXISTS messages (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT NOT NULL,
        sender TEXT NOT NULL REFERENCES users(name),
        recipient TEXT REFERENCES users(name),
        gid TEXT REFERENCES groups(id),
        body TEXT NOT NULL,
        ts INTEGER NOT NULL,
        UNIQUE (sender, id),
        CHECK ((recipient IS NULL) != (gid IS NULL))
    );

    CREATE INDEX IF NOT EXISTS messages_recipient_seq
        ON messages (recipient, seq);
    CREATE INDEX IF NOT EXISTS messages_group_seq
        ON messages (gid, seq);
`);

function transaction(callback) {
    db.exec('BEGIN IMMEDIATE');

    try {
        const result = callback();
        db.exec('COMMIT');
        return result;
    } catch (error) {
        db.exec('ROLLBACK');
        throw error;
    }
}

function history(name) {
    return db.prepare(`
        SELECT *
        FROM messages
        WHERE sender = ?
            OR recipient = ?
            OR gid IN (
                SELECT gid
                FROM members
                WHERE name = ?
            )
        ORDER BY seq
    `).all(name, name, name);
}

function groupsForUser(name) {
    return db.prepare(`
        SELECT id, name
        FROM groups
        WHERE id IN (
            SELECT gid
            FROM members
            WHERE name = ?
        )
        ORDER BY name
    `).all(name).map(group => ({
        ...group,
        members: db.prepare(
            'SELECT name FROM members WHERE gid = ? ORDER BY name'
        ).all(group.id).map(member => member.name)
    }));
}

module.exports = { db, transaction, history, groupsForUser };

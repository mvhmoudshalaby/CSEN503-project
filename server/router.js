const { authenticate, resume, AuthenticationError } = require('./auth');
const {
    db,
    history,
    groupsForUser,
    transaction
} = require('../storage/database');
const { frame } = require('../protocols/codec');
const { randomUUID } = require('node:crypto');
const metrics = require('../metrics/metrics');

class RequestError extends Error {}

function messageFromRow(row) {
    return frame('message', row.body, {
        id: row.id,
        seq: row.seq,
        sender: row.sender,
        recipient: row.recipient || '',
        groupId: row.gid || '',
        timestamp: row.ts
    });
}

function sendDirectory(sockets, send) {
    const users = db.prepare(
        'SELECT name FROM users ORDER BY name'
    ).all().map(row => row.name);

    for (const socket of sockets) {
        if (socket.user && !socket.isMonitor) {
            send(socket, frame('directory', {
                users: users,
                groups: groupsForUser(socket.user)
            }));
        }
    }
}

async function route(socket, message, context) {
    if (!message || typeof message.type !== 'string') {
        throw new RequestError('Invalid message envelope');
    }

    if (socket.isMonitor && !socket.user && message.type !== 'resume') {
        throw new RequestError(
            'Monitoring connections must resume an existing session'
        );
    }

    if (['register', 'login', 'resume'].includes(message.type)) {
        if (socket.user || socket.authenticating) {
            throw new RequestError('This connection is already signed in');
        }

        socket.authenticating = true;

        try {
            const result = message.type === 'resume'
                ? {
                    name: resume(
                        message.payload && message.payload.token
                    ),
                    token: message.payload.token
                }
                : await authenticate(message.type, message.payload);

            if (socket.readyState !== 1) {
                return;
            }

            socket.user = result.name;
            if (socket.isMonitor) {
                context.send(socket, frame('ready', {
                    name: result.name
                }));
                context.onAuthenticated();
                return;
            }

            context.send(socket, frame('ready', result));
            context.send(socket, frame(
                'history',
                history(socket.user).map(messageFromRow)
            ));
            sendDirectory(context.sockets, context.send);
            context.onAuthenticated();
        } finally {
            socket.authenticating = false;
        }

        return;
    }

    if (socket.isMonitor) {
        throw new RequestError(
            'Monitoring connections cannot send messaging operations'
        );
    }

    if (!socket.user) {
        throw new RequestError('Sign in before sending messages');
    }

    if (message.type === 'group_create') {
        const payload = message.payload;

        if (
            !payload ||
            typeof payload.name !== 'string' ||
            !payload.name.trim() ||
            payload.name.trim().length > 60 ||
            !Array.isArray(payload.members)
        ) {
            throw new RequestError('Invalid group details');
        }

        const members = new Set([socket.user]);

        for (const member of payload.members) {
            if (typeof member !== 'string') {
                throw new RequestError('Invalid group member');
            }

            const name = member.trim().toLowerCase();
            if (!/^[a-z0-9_]{2,24}$/.test(name)) {
                throw new RequestError('Invalid group member');
            }
            members.add(name);
        }

        if (members.size < 3) {
            throw new RequestError(
                'A group needs you and at least two other members'
            );
        }

        const knownUsers = new Set(db.prepare(
            'SELECT name FROM users'
        ).all().map(row => row.name));

        for (const name of members) {
            if (!knownUsers.has(name)) {
                throw new RequestError('Group member does not exist');
            }
        }

        const groupId = randomUUID();
        transaction(() => {
            db.prepare(
                'INSERT INTO groups (id, name) VALUES (?, ?)'
            ).run(groupId, payload.name.trim());

            const addMember = db.prepare(
                'INSERT INTO members (gid, name) VALUES (?, ?)'
            );
            for (const name of members) {
                addMember.run(groupId, name);
            }
        });

        sendDirectory(context.sockets, context.send);
        context.send(socket, frame('group_created', { id: groupId }));
        return;
    }

    if (message.type !== 'send') {
        throw new RequestError('Unknown operation');
    }

    if (
        typeof message.id !== 'string' ||
        !/^[a-zA-Z0-9-]{8,100}$/.test(message.id) ||
        typeof message.payload !== 'string' ||
        !message.payload.trim() ||
        Buffer.byteLength(message.payload) > 16000
    ) {
        throw new RequestError('Invalid message');
    }

    const recipientName = message.recipient || '';
    const groupId = message.groupId || '';

    if (Boolean(recipientName) === Boolean(groupId)) {
        throw new RequestError('Choose one recipient or group');
    }

    let recipient = null;
    let gid = null;
    let targetNames;

    if (groupId) {
        if (typeof groupId !== 'string') {
            throw new RequestError('Choose a valid group');
        }

        targetNames = db.prepare(
            'SELECT name FROM members WHERE gid = ?'
        ).all(groupId).map(row => row.name);

        if (!targetNames.includes(socket.user)) {
            throw new RequestError('You are not a member of this group');
        }

        gid = groupId;
    } else {
        if (
            typeof recipientName !== 'string' ||
            !/^[a-z0-9_]{2,24}$/.test(recipientName)
        ) {
            throw new RequestError('Choose a valid recipient');
        }

        const recipientExists = db.prepare(
            'SELECT 1 FROM users WHERE name = ?'
        ).get(recipientName);

        if (!recipientExists) {
            throw new RequestError('Recipient does not exist');
        }

        recipient = recipientName;
        targetNames = [socket.user, recipient];
    }

    const insertResult = db.prepare(`
        INSERT INTO messages (id, sender, recipient, gid, body, ts)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (sender, id) DO NOTHING
    `).run(
        message.id,
        socket.user,
        recipient,
        gid,
        message.payload,
        Date.now()
    );

    const row = db.prepare(
        'SELECT * FROM messages WHERE sender = ? AND id = ?'
    ).get(socket.user, message.id);

    if (
        row.body !== message.payload ||
        row.recipient !== recipient ||
        row.gid !== gid
    ) {
        throw new RequestError(
            'Message ID is already used for a different message'
        );
    }

    const acceptedMessage = messageFromRow(row);

    if (insertResult.changes > 0) {
        metrics.record(Buffer.byteLength(message.payload));

        for (const client of context.sockets) {
            if (!client.isMonitor && targetNames.includes(client.user)) {
                context.send(client, acceptedMessage);
            }
        }
    }

    context.send(socket, frame('ack', {}, {
        id: message.id,
        seq: row.seq
    }));
}

function handle(socket, message, context) {
    route(socket, message, context).catch(error => {
        if (
            !(error instanceof RequestError) &&
            !(error instanceof AuthenticationError)
        ) {
            console.error('WebSocket request failed:', error);
        }

        const messageText =
            error instanceof RequestError ||
            error instanceof AuthenticationError
                ? error.message
                : 'Request failed';

        context.send(socket, frame('error', { message: messageText }));
    });
}

module.exports = { handle };

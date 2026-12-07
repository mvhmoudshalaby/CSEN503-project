const { authenticate, resume, AuthenticationError } = require('./auth');
const { db, history } = require('../storage/database');
const { frame } = require('../protocols/codec');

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
        if (socket.user) {
            send(socket, frame('directory', { users: users }));
        }
    }
}

async function route(socket, message, context) {
    if (!message || typeof message.type !== 'string') {
        throw new RequestError('Invalid message envelope');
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
            context.send(socket, frame('ready', result));
            context.send(socket, frame(
                'history',
                history(socket.user).map(messageFromRow)
            ));
            sendDirectory(context.sockets, context.send);
        } finally {
            socket.authenticating = false;
        }

        return;
    }

    if (!socket.user) {
        throw new RequestError('Sign in before sending messages');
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

    const recipient = message.recipient;

    if (
        typeof recipient !== 'string' ||
        !/^[a-z0-9_]{2,24}$/.test(recipient)
    ) {
        throw new RequestError('Choose a valid recipient');
    }

    const recipientExists = db.prepare(
        'SELECT 1 FROM users WHERE name = ?'
    ).get(recipient);

    if (!recipientExists) {
        throw new RequestError('Recipient does not exist');
    }

    const insertResult = db.prepare(`
        INSERT INTO messages (id, sender, recipient, gid, body, ts)
        VALUES (?, ?, ?, NULL, ?, ?)
        ON CONFLICT (sender, id) DO NOTHING
    `).run(
        message.id,
        socket.user,
        recipient,
        message.payload,
        Date.now()
    );

    const row = db.prepare(
        'SELECT * FROM messages WHERE sender = ? AND id = ?'
    ).get(socket.user, message.id);

    if (
        row.body !== message.payload ||
        row.recipient !== recipient ||
        row.gid !== null
    ) {
        throw new RequestError(
            'Message ID is already used for a different message'
        );
    }

    const acceptedMessage = messageFromRow(row);

    if (insertResult.changes > 0) {
        for (const client of context.sockets) {
            if (
                client.user === socket.user ||
                client.user === recipient
            ) {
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

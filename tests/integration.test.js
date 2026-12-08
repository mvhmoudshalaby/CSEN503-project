const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { createPeer } = require('./peer');

const root = path.join(__dirname, '..');

async function availablePort() {
    const server = net.createServer();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    await new Promise(resolve => server.close(resolve));
    return port;
}

async function startServer(port, databasePath) {
    const processHandle = spawn(
        process.execPath,
        ['server/index.js'],
        {
            cwd: root,
            env: {
                ...process.env,
                PORT: String(port),
                DB_PATH: databasePath
            },
            stdio: ['ignore', 'pipe', 'pipe']
        }
    );

    let output = '';

    await new Promise((resolve, reject) => {
        const timer = setTimeout(
            () => reject(new Error(`Server startup timed out: ${output}`)),
            10000
        );

        function onOutput(chunk) {
            output += chunk.toString();
            if (output.includes('PulseChat server is running!')) {
                clearTimeout(timer);
                resolve();
            }
        }

        processHandle.stdout.on('data', onOutput);
        processHandle.stderr.on('data', onOutput);
        processHandle.once('error', error => {
            clearTimeout(timer);
            reject(error);
        });
        processHandle.once('exit', code => {
            clearTimeout(timer);
            reject(new Error(`Server exited (${code}): ${output}`));
        });
    });

    return processHandle;
}

async function stopServer(processHandle) {
    if (!processHandle || processHandle.exitCode !== null) {
        return;
    }

    await new Promise(resolve => {
        processHandle.once('exit', resolve);
        processHandle.kill();
    });
}

test('authentication, private/group routing, retries, and restart sync', {
    timeout: 45000
}, async () => {
    const directory = fs.mkdtempSync(
        path.join(os.tmpdir(), 'pulsechat-integration-')
    );
    const databasePath = path.join(directory, 'test.sqlite');
    const peers = [];
    const port = await availablePort();
    const url = `ws://127.0.0.1:${port}`;
    let server;

    async function open(protocol, pathname = '/') {
        const peer = await createPeer(url, protocol, pathname);
        peers.push(peer);
        return peer;
    }

    async function register(name, protocol) {
        const peer = await open(protocol);
        peer.send('register', {
            name: name,
            password: 'secret123'
        });
        const ready = await peer.waitFor('ready');
        await peer.waitFor('history');
        await peer.waitFor('directory');
        return { peer: peer, token: ready.payload.token };
    }

    try {
        server = await startServer(port, databasePath);

        for (const [route, contentType] of [
            ['/dashboard', 'text/html'],
            ['/metrics.js', 'text/javascript'],
            ['/styles.css', 'text/css']
        ]) {
            const response = await fetch(`http://127.0.0.1:${port}${route}`);
            assert.equal(response.status, 200);
            assert.match(
                response.headers.get('content-type'),
                new RegExp(contentType)
            );
        }

        const joinResponse = await fetch(`http://127.0.0.1:${port}/join`);
        assert.equal(joinResponse.status, 200);
        const joinPage = await joinResponse.text();
        assert.match(joinPage, /Join PulseChat/);
        if (
            Object.values(os.networkInterfaces())
                .flatMap(interfaces => interfaces || [])
                .some(network =>
                    network.family === 'IPv4' && !network.internal
                )
        ) {
            assert.match(joinPage, /data:image\/png;base64,/);
        }

        const alice = await register('alice', 'json');
        const bob = await register('bob', 'pipe');
        const carol = await register('carol', 'json');
        const dave = await register('dave', 'pipe');

        await dave.peer.close();
        const dashboard = await open('json', '/metrics');
        dashboard.send('resume', { token: alice.token });
        const dashboardReady = await dashboard.waitFor('ready');
        assert.equal(dashboardReady.payload.name, 'alice');
        assert.equal(dashboardReady.payload.token, undefined);
        assert.equal(
            dashboard.inbox.some(message =>
                ['history', 'directory'].includes(message.type)
            ),
            false
        );

        const activeMetrics = await dashboard.waitFor(
            'metrics',
            message =>
                message.payload.activeMessagingConnections === 3 &&
                message.payload.monitoringConnections === 1
        );
        assert.equal(activeMetrics.payload.totalMessages, 0);

        const laptop = await open('json');
        laptop.send('resume', { token: dave.token });
        await laptop.waitFor('ready');
        await laptop.waitFor('history');
        await laptop.waitFor('directory');
        dave.peer = laptop;
        const laptopMetrics = await dashboard.waitFor(
            'metrics',
            message => message.payload.activeMessagingConnections === 4
        );
        assert.equal(laptopMetrics.payload.monitoringConnections, 1);

        dashboard.send('send', 'monitor message must be rejected', {
            id: 'monitor-message-0001',
            recipient: 'bob'
        });
        assert.match(
            (await dashboard.waitFor('error')).payload.message,
            /cannot send messaging operations/
        );

        const unauthenticatedMonitor = await open('json', '/metrics');
        unauthenticatedMonitor.send('login', {
            name: 'alice',
            password: 'secret123'
        });
        assert.match(
            (await unauthenticatedMonitor.waitFor('error')).payload.message,
            /must resume an existing session/
        );
        await unauthenticatedMonitor.close();

        const unresponsivePeer = await open('json');
        unresponsivePeer.socket._autoPong = false;
        const heartbeatStartedAt = Date.now();
        await new Promise((resolve, reject) => {
            const timer = setTimeout(
                () => reject(new Error('Heartbeat did not close the peer')),
                10000
            );
            unresponsivePeer.socket.once('close', () => {
                clearTimeout(timer);
                resolve();
            });
        });
        assert.ok(Date.now() - heartbeatStartedAt <= 10000);

        const wrongPassword = await open('json');
        wrongPassword.send('login', {
            name: 'alice',
            password: 'incorrect'
        });
        assert.match(
            (await wrongPassword.waitFor('error')).payload.message,
            /Wrong username or password/
        );

        const directId = 'private-message-001';
        const directText = 'private Arabic عربي | payload\n';
        alice.peer.send('send', directText, {
            id: directId,
            recipient: 'bob'
        });

        const [aliceCopy, bobCopy, firstAck] = await Promise.all([
            alice.peer.waitFor('message', message => message.id === directId),
            bob.peer.waitFor('message', message => message.id === directId),
            alice.peer.waitFor('ack', message => message.id === directId)
        ]);
        assert.equal(aliceCopy.payload, directText);
        assert.equal(bobCopy.sender, 'alice');
        await assert.rejects(
            dashboard.waitFor(
                'message',
                message => message.id === directId,
                100
            ),
            /Timed out waiting for message/
        );
        const trafficMetrics = await dashboard.waitFor(
            'metrics',
            message => message.payload.totalMessages === 1
        );
        assert.ok(trafficMetrics.payload.payloadBytesPerSecond > 0);

        alice.peer.send('send', directText, {
            id: directId,
            recipient: 'bob'
        });
        const retryAck = await alice.peer.waitFor(
            'ack',
            message => message.id === directId
        );
        assert.equal(retryAck.seq, firstAck.seq);
        await new Promise(resolve => setTimeout(resolve, 100));
        assert.equal(
            bob.peer.inbox.some(message =>
                message.type === 'message' && message.id === directId
            ),
            false
        );

        alice.peer.send('send', 'changed payload', {
            id: directId,
            recipient: 'bob'
        });
        assert.match(
            (await alice.peer.waitFor('error')).payload.message,
            /different message/
        );

        alice.peer.send('group_create', {
            name: 'Study group',
            members: ['bob', 'carol']
        });
        const created = await alice.peer.waitFor('group_created');
        const groupId = created.payload.id;
        await Promise.all([
            alice.peer.waitFor(
                'directory',
                message => message.payload.groups.some(g => g.id === groupId)
            ),
            bob.peer.waitFor(
                'directory',
                message => message.payload.groups.some(g => g.id === groupId)
            ),
            carol.peer.waitFor(
                'directory',
                message => message.payload.groups.some(g => g.id === groupId)
            )
        ]);
        const daveDirectory = await dave.peer.waitFor('directory');
        assert.equal(
            daveDirectory.payload.groups.some(g => g.id === groupId),
            false
        );

        await carol.peer.close();
        const groupIdMessage = 'group-message-001';
        alice.peer.send('send', 'offline group delivery', {
            id: groupIdMessage,
            groupId: groupId
        });
        await Promise.all([
            alice.peer.waitFor(
                'message',
                message => message.id === groupIdMessage
            ),
            bob.peer.waitFor(
                'message',
                message => message.id === groupIdMessage
            ),
            alice.peer.waitFor(
                'ack',
                message => message.id === groupIdMessage
            )
        ]);

        dave.peer.send('send', 'not a member', {
            id: 'group-message-002',
            groupId: groupId
        });
        assert.match(
            (await dave.peer.waitFor('error')).payload.message,
            /not a member/
        );

        const carolAgain = await open('json');
        carolAgain.send('resume', { token: carol.token });
        await carolAgain.waitFor('ready');
        const carolHistory = (await carolAgain.waitFor('history')).payload;
        assert.equal(
            carolHistory.filter(message =>
                message.id === groupIdMessage &&
                message.groupId === groupId
            ).length,
            1
        );

        for (const peer of peers) {
            await peer.close();
        }
        await stopServer(server);
        server = await startServer(port, databasePath);

        const bobAgain = await open('pipe');
        bobAgain.send('resume', { token: bob.token });
        await bobAgain.waitFor('ready');
        const persistedHistory = (await bobAgain.waitFor('history')).payload;
        assert.equal(
            persistedHistory.filter(message => message.id === directId).length,
            1
        );
        assert.equal(
            persistedHistory.filter(
                message => message.id === groupIdMessage
            ).length,
            1
        );
    } finally {
        for (const peer of peers) {
            await peer.close();
        }
        await stopServer(server);
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

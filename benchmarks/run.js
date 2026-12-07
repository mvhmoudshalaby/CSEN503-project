const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createPeer } = require('../tests/peer');
const { encode, frame } = require('../protocols/codec');

const sampleCount = 25;
const clientCount = 4;
const payload = 'x'.repeat(256);
const url = (process.argv[2] || 'ws://127.0.0.1:3000')
    .replace(/\/+$/, '');
const condition = process.argv[3] || 'loopback';
const peers = [];

function average(values) {
    return values.reduce((total, value) => total + value, 0) /
        values.length;
}

function percentile(values, percentileValue) {
    const ordered = [...values].sort((left, right) => left - right);
    const index = Math.ceil(percentileValue * ordered.length) - 1;
    return ordered[index];
}

async function createClients(protocol) {
    const clients = [];
    const names = [];

    for (let index = 0; index < clientCount; index += 1) {
        const peer = await createPeer(url, protocol);
        peers.push(peer);
        clients.push(peer);

        const name = `bench_${randomUUID().replace(/-/g, '').slice(0, 10)}`;
        names.push(name);
        peer.send('register', {
            name: name,
            password: 'benchmark123'
        });
        await peer.waitFor('ready');
        await peer.waitFor('history');
    }

    clients[0].send('group_create', {
        name: 'Benchmark group',
        members: names.slice(1)
    });

    const created = await clients[0].waitFor('group_created');
    return { clients: clients, names: names, groupId: created.payload.id };
}

async function runMode(protocol, mode, clients, names, groupId) {
    const latencies = [];
    const frameSizes = [];
    const recipients = mode === 'direct'
        ? clients.slice(1, 2)
        : clients.slice(1);

    for (let sample = 0; sample < sampleCount; sample += 1) {
        const id = randomUUID();
        const metadata = mode === 'direct'
            ? { id: id, recipient: names[1] }
            : { id: id, groupId: groupId };
        const encodedFrame = encode(frame('send', payload, metadata), protocol);

        frameSizes.push(Buffer.byteLength(encodedFrame));
        const startedAt = performance.now();
        clients[0].send('send', payload, metadata);
        await Promise.all(recipients.map(peer =>
            peer.waitFor('message', message => message.id === id)
        ));
        latencies.push(performance.now() - startedAt);
    }

    return {
        protocol: protocol,
        mode: mode,
        clients: clientCount,
        samples: sampleCount,
        payloadBytes: Buffer.byteLength(payload),
        condition: condition,
        meanMs: Number(average(latencies).toFixed(3)),
        p95Ms: Number(percentile(latencies, 0.95).toFixed(3)),
        meanFrameBytes: Number(average(frameSizes).toFixed(2))
    };
}

async function main() {
    const results = [];

    try {
        for (const protocol of ['json', 'pipe']) {
            const setup = await createClients(protocol);

            for (const mode of ['direct', 'group']) {
                results.push(await runMode(
                    protocol,
                    mode,
                    setup.clients,
                    setup.names,
                    setup.groupId
                ));
            }

            for (const peer of setup.clients) {
                await peer.close();
            }
        }
    } finally {
        for (const peer of peers) {
            await peer.close();
        }
    }

    const resultsPath = path.join(__dirname, 'results.json');
    fs.writeFileSync(resultsPath, `${JSON.stringify(results, null, 2)}\n`);
    console.table(results);
    console.log(`Results written to ${resultsPath}`);
}

main().catch(error => {
    console.error('Benchmark failed:', error);
    process.exitCode = 1;
});

const { test } = require('node:test');
const assert = require('node:assert/strict');
const metrics = require('../metrics/metrics');

test('metrics snapshots count accepted payload bytes and reset interval rates', () => {
    const before = metrics.snapshot(2);
    metrics.record(12);
    const after = metrics.snapshot(3);

    assert.equal(after.activeConnections, 3);
    assert.equal(after.totalMessages, before.totalMessages + 1);
    assert.ok(after.messagesPerSecond > 0);
    assert.ok(after.payloadBytesPerSecond > 0);

    const next = metrics.snapshot(0);
    assert.equal(next.totalMessages, after.totalMessages);
    assert.equal(next.messagesPerSecond, 0);
    assert.equal(next.payloadBytesPerSecond, 0);
});

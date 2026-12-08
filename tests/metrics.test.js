const { test } = require('node:test');
const assert = require('node:assert/strict');
const metrics = require('../metrics/metrics');

test('metrics snapshot messaging and monitoring counts separately', () => {
    const before = metrics.snapshot(2, 1);
    metrics.record(12);
    const after = metrics.snapshot(3, 2);

    assert.equal(after.activeMessagingConnections, 3);
    assert.equal(after.monitoringConnections, 2);
    assert.equal(after.totalMessages, before.totalMessages + 1);
    assert.ok(after.messagesPerSecond > 0);
    assert.ok(after.payloadBytesPerSecond > 0);

    const next = metrics.snapshot(0, 0);
    assert.equal(next.totalMessages, after.totalMessages);
    assert.equal(next.messagesPerSecond, 0);
    assert.equal(next.payloadBytesPerSecond, 0);
});

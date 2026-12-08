const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isSupportedNode } = require('../server/runtime');

test('runtime check accepts Node.js 22.5 and newer versions', () => {
    assert.equal(isSupportedNode('22.5.0'), true);
    assert.equal(isSupportedNode('22.21.0'), true);
    assert.equal(isSupportedNode('23.0.0'), true);
});

test('runtime check rejects versions without node:sqlite', () => {
    assert.equal(isSupportedNode('22.4.1'), false);
    assert.equal(isSupportedNode('21.7.3'), false);
});

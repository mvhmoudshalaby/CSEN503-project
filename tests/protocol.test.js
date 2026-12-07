const { test } = require('node:test');
const assert = require('node:assert/strict');
const { decode, encode, frame } = require('../protocols/codec');

for (const protocol of ['json', 'pipe']) {
    test(`${protocol} preserves the shared envelope`, () => {
        const original = frame(
            'send',
            'Arabic عربي | separators, quotes " and newline\n',
            {
                id: 'message-001',
                sender: 'user|name'
            }
        );

        assert.deepEqual(
            decode(encode(original, protocol), protocol),
            original
        );
    });
}

test('length-prefixed messages reject malformed byte counts and headers', () => {
    assert.throws(() => decode('3:عربي', 'pipe'), /length/i);
    assert.throws(() => decode('x:body', 'pipe'), /length/i);
    assert.throws(() => decode('2:ab', 'pipe'), /header/i);
});

test('unknown wire protocols are rejected', () => {
    assert.throws(() => encode(frame('ping', {}), 'unknown'));
    assert.throws(() => decode('{}', 'unknown'));
});

(function (root) {
    function encode(message) {
        return JSON.stringify(message);
    }

    function decode(data) {
        const text = typeof data === 'string' ? data : data.toString();
        const message = JSON.parse(text);

        if (
            !message ||
            typeof message !== 'object' ||
            Array.isArray(message) ||
            typeof message.type !== 'string'
        ) {
            throw new Error('Invalid message envelope');
        }

        return message;
    }

    function frame(type, payload, metadata) {
        return {
            type: type,
            id: '',
            seq: 0,
            sender: '',
            recipient: '',
            groupId: '',
            timestamp: Date.now(),
            payload: payload,
            ...(metadata || {})
        };
    }

    const codec = { encode, decode, frame };

    if (typeof module !== 'undefined' && module.exports) {
        module.exports = codec;
    } else {
        root.Codec = codec;
    }
}(globalThis));

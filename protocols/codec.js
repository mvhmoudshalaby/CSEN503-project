(function (root) {
    const headerFields = [
        'type',
        'id',
        'seq',
        'sender',
        'recipient',
        'groupId',
        'timestamp'
    ];
    const encoder = new TextEncoder();

    function encode(message, protocol) {
        if (!protocol || protocol === 'json') {
            return JSON.stringify(message);
        }

        if (protocol !== 'pipe') {
            throw new Error('Unsupported protocol');
        }

        const header = headerFields
            .map(field => encodeURIComponent(String(message[field] ?? '')))
            .join('|');
        const body = `${header}|${JSON.stringify(message.payload ?? null)}`;

        return `${encoder.encode(body).byteLength}:${body}`;
    }

    function decode(data, protocol) {
        let text = typeof data === 'string' ? data : data.toString();

        if (protocol === 'pipe') {
            const separator = text.indexOf(':');
            const lengthText = text.slice(0, separator);
            let body = text.slice(separator + 1);
            const byteLength = Number(lengthText);

            if (
                separator < 1 ||
                !/^\d+$/.test(lengthText) ||
                !Number.isSafeInteger(byteLength) ||
                encoder.encode(body).byteLength !== byteLength
            ) {
                throw new Error('Invalid length-prefixed message');
            }

            const values = [];

            for (let index = 0; index < headerFields.length; index += 1) {
                const delimiter = body.indexOf('|');
                if (delimiter < 0) {
                    throw new Error('Invalid message header');
                }

                values.push(decodeURIComponent(body.slice(0, delimiter)));
                body = body.slice(delimiter + 1);
            }

            const message = {};
            headerFields.forEach((field, index) => {
                message[field] = values[index];
            });
            message.seq = Number(message.seq);
            message.timestamp = Number(message.timestamp);
            message.payload = JSON.parse(body);

            return validate(message);
        }

        if (protocol && protocol !== 'json') {
            throw new Error('Unsupported protocol');
        }

        return validate(JSON.parse(text));
    }

    function validate(message) {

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

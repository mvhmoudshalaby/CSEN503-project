const WebSocket = require('ws');
const { decode, encode, frame } = require('../protocols/codec');

async function createPeer(url, protocol, pathname = '/') {
    const socket = new WebSocket(`${url}${pathname}?protocol=${protocol}`);
    const inbox = [];
    const waiters = [];

    socket.on('message', raw => {
        const message = decode(raw, protocol);
        const index = waiters.findIndex(waiter =>
            waiter.type === message.type && waiter.predicate(message)
        );

        if (index < 0) {
            inbox.push(message);
            return;
        }

        const [waiter] = waiters.splice(index, 1);
        clearTimeout(waiter.timer);
        waiter.resolve(message);
    });

    socket.on('error', () => {});

    await new Promise((resolve, reject) => {
        socket.once('open', resolve);
        socket.once('error', reject);
    });

    function waitFor(type, predicate = () => true, timeoutMs = 5000) {
        const index = inbox.findIndex(message =>
            message.type === type && predicate(message)
        );

        if (index >= 0) {
            return Promise.resolve(inbox.splice(index, 1)[0]);
        }

        return new Promise((resolve, reject) => {
            const waiter = {
                type: type,
                predicate: predicate,
                resolve: resolve,
                reject: reject,
                timer: setTimeout(() => {
                    const waiterIndex = waiters.indexOf(waiter);
                    if (waiterIndex >= 0) {
                        waiters.splice(waiterIndex, 1);
                    }
                    reject(new Error(`Timed out waiting for ${type}`));
                }, timeoutMs)
            };
            waiters.push(waiter);
        });
    }

    function send(type, payload, metadata) {
        if (socket.readyState !== WebSocket.OPEN) {
            throw new Error('Cannot send on a closed peer');
        }
        socket.send(encode(frame(type, payload, metadata), protocol));
    }

    function close() {
        if (
            socket.readyState === WebSocket.CLOSED ||
            socket.readyState === WebSocket.CLOSING
        ) {
            return Promise.resolve();
        }

        return new Promise(resolve => {
            socket.once('close', resolve);
            socket.close();
        });
    }

    return { socket, inbox, protocol, waitFor, send, close };
}

module.exports = { createPeer };

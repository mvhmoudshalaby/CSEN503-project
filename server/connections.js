
const { WebSocketServer, WebSocket } = require('ws');
const { randomUUID } = require('crypto');
const { encode, decode, frame } = require('../protocols/codec');
const { handle } = require('./router');
const metrics = require('../metrics/metrics');

function setupWebSockets(server) {

    // Attach WebSocket support to the HTTP server
    const wss = new WebSocketServer({
        server,
        maxPayload: 65536
    });

    function send(socket, message) {
        if (socket.readyState === WebSocket.OPEN) {
            socket.send(encode(message, socket.protocolName));
        }
    }

    // Encode separately because each client may use a different protocol.
    function broadcast(message) {
        for (const client of wss.clients) {
            send(client, message);
        }
    }

    // Update the active connection count
    function updateConnections() {
        const count = [...wss.clients].filter(
            client => client.readyState === WebSocket.OPEN
        ).length;

        console.log(`Active connections: ${count}`);

        broadcast(frame('connections', { count: count }));
    }

    // Handle new clients
    wss.on('connection', (socket, request) => {

        const requestedProtocol = new URL(
            request.url,
            'http://localhost'
        ).searchParams.get('protocol') || 'json';

        if (!['json', 'pipe'].includes(requestedProtocol)) {
            socket.close(1008, 'Unsupported protocol');
            return;
        }

        socket.id = randomUUID();
        socket.isAlive = true;
        socket.protocolName = requestedProtocol;

        console.log(`Client connected: ${socket.id}`);

        // Handle heartbeat responses
        socket.on('pong', () => {
            socket.isAlive = true;
        });

        // Receive messages from a client
        socket.on('message', (data) => {
            try {
                const message = decode(data, socket.protocolName);
                handle(socket, message, {
                    sockets: wss.clients,
                    send: send
                });

            } catch (error) {
                console.error('Invalid WebSocket frame:', error.message);
                send(socket, frame('error', {
                    message: 'Invalid message envelope'
                }));
            }
        });

        // Handle client disconnection
        socket.on('close', () => {
            console.log(`Client disconnected: ${socket.id}`);
            updateConnections();
        });

        // Handle socket errors without crashing the server
        socket.on('error', (error) => {
            console.log('Socket error:', error.message);
        });

        // Inform the client of its temporary identity
        send(socket, frame('welcome', { id: socket.id }));

        updateConnections();
    });

    // Detect abruptly disconnected clients
    const heartbeat = setInterval(() => {

        for (const socket of wss.clients) {

            if (socket.isAlive === false) {
                socket.terminate();
                continue;
            }

            socket.isAlive = false;
            socket.ping();
        }

    }, 4000);

    const metricsTimer = setInterval(() => {
        const activeConnections = [...wss.clients].filter(
            socket => socket.readyState === WebSocket.OPEN && socket.user
        ).length;
        const snapshot = frame(
            'metrics',
            metrics.snapshot(activeConnections)
        );

        for (const client of wss.clients) {
            if (client.user) {
                send(client, snapshot);
            }
        }
    }, 1000);

    wss.on('close', () => {
        clearInterval(heartbeat);
        clearInterval(metricsTimer);
    });

    return wss;
}

module.exports = setupWebSockets;

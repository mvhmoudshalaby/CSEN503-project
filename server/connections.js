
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

    // Keep messaging-client counts separate from dashboard connections.
    function updateConnections() {
        const count = [...wss.clients].filter(
            client =>
                client.readyState === WebSocket.OPEN &&
                client.user &&
                !client.isMonitor
        ).length;
        const monitoringCount = [...wss.clients].filter(
            client =>
                client.readyState === WebSocket.OPEN &&
                client.user &&
                client.isMonitor
        ).length;

        console.log(
            `Active messaging clients: ${count}; ` +
            `monitoring connections: ${monitoringCount}`
        );

        const message = frame('connections', { count: count });
        for (const client of wss.clients) {
            if (!client.isMonitor) {
                send(client, message);
            }
        }
    }

    // Handle new clients
    wss.on('connection', (socket, request) => {
        const connectionUrl = new URL(request.url, 'http://localhost');
        const isMonitor = connectionUrl.pathname === '/metrics';

        if (!isMonitor && connectionUrl.pathname !== '/') {
            socket.close(1008, 'Unsupported WebSocket path');
            return;
        }

        const requestedProtocol =
            connectionUrl.searchParams.get('protocol') || 'json';

        if (!['json', 'pipe'].includes(requestedProtocol)) {
            socket.close(1008, 'Unsupported protocol');
            return;
        }

        socket.id = randomUUID();
        socket.isAlive = true;
        socket.protocolName = requestedProtocol;
        socket.isMonitor = isMonitor;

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
                    send: send,
                    onAuthenticated: updateConnections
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

        if (!socket.isMonitor) {
            send(socket, frame('welcome', { id: socket.id }));
        }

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
        const activeMessagingConnections = [...wss.clients].filter(
            socket =>
                socket.readyState === WebSocket.OPEN &&
                socket.user &&
                !socket.isMonitor
        ).length;
        const monitoringConnections = [...wss.clients].filter(
            socket =>
                socket.readyState === WebSocket.OPEN &&
                socket.user &&
                socket.isMonitor
        ).length;
        const snapshot = frame(
            'metrics',
            metrics.snapshot(
                activeMessagingConnections,
                monitoringConnections
            )
        );

        for (const client of wss.clients) {
            if (client.user && client.isMonitor) {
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

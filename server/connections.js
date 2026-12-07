
const { WebSocketServer, WebSocket } = require('ws');
const { randomUUID } = require('crypto');

function setupWebSockets(server) {

    // Attach WebSocket support to the HTTP server
    const wss = new WebSocketServer({
        server,
        maxPayload: 65536
    });

    // Send data to every connected client
    function broadcast(data) {
        const message = JSON.stringify(data);

        for (const client of wss.clients) {
            if (client.readyState === WebSocket.OPEN) {
                client.send(message);
            }
        }
    }

    // Update the active connection count
    function updateConnections() {
        const count = [...wss.clients].filter(
            client => client.readyState === WebSocket.OPEN
        ).length;

        console.log(`Active connections: ${count}`);

        broadcast({
            type: 'connections',
            count: count
        });
    }

    // Handle new clients
    wss.on('connection', (socket) => {

        socket.id = randomUUID();
        socket.isAlive = true;

        console.log(`Client connected: ${socket.id}`);

        // Handle heartbeat responses
        socket.on('pong', () => {
            socket.isAlive = true;
        });

        // Receive messages from a client
        socket.on('message', (data) => {
            try {
                const message = JSON.parse(data.toString());

                if (
                    message.type !== 'message' ||
                    typeof message.payload !== 'string' ||
                    !message.payload.trim() ||
                    message.payload.length > 4000
                ) {
                    return;
                }

                console.log(`Message from ${socket.id}`);

                // Temporary broadcast for networking tests
                broadcast({
                    type: 'message',
                    id: randomUUID(),
                    sender: socket.id,
                    payload: message.payload,
                    timestamp: Date.now()
                });

            } catch (error) {
                console.log('Invalid message received');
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
        socket.send(JSON.stringify({
            type: 'welcome',
            id: socket.id
        }));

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

    wss.on('close', () => {
        clearInterval(heartbeat);
    });

    return wss;
}

module.exports = setupWebSockets;

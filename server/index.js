
// Import Node.js networking modules
const http = require('http');
const os = require('os');

const PORT = 3000;
const HOST = '0.0.0.0';

// Create the HTTP server
const server = http.createServer((req, res) => {
    res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8'
    });

    res.end(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
            <meta charset="UTF-8">
            <meta name="viewport"
                  content="width=device-width, initial-scale=1.0">
            <title>PulseChat</title>
        </head>
        <body>
            <h1>PulseChat</h1>
            <h2>Server is running successfully!</h2>
            <p>CSEN 503 - Computer Networks</p>
            <p>Your device is connected to the server.</p>
        </body>
        </html>
    `);
});

// Start listening for incoming connections
server.listen(PORT, HOST, () => {
    console.log('PulseChat server is running!');
    console.log(`Local URL: http://localhost:${PORT}`);

    // Find available LAN IP addresses
    const interfaces = os.networkInterfaces();

    for (const name of Object.keys(interfaces)) {
        for (const network of interfaces[name]) {
            if (network.family === 'IPv4' &&
                !network.internal) {
                console.log(
                    `LAN URL: http://${network.address}:${PORT}`
                );
            }
        }
    }
});

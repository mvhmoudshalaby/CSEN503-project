
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');

const setupWebSockets = require('./connections');
const { encode } = require('../protocols/codec');

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const clientFiles = {
    '/styles.css': '../client/styles.css',
    '/app.js': '../client/app.js',
    '/connection.js': '../client/connection.js',
    '/metrics.js': '../metrics/dashboard.js',
    '/dashboard': '../metrics/dashboard.html'
};

// Create the HTTP server
const server = http.createServer((req, res) => {

    const clientFile = clientFiles[req.url];
    if (clientFile && req.method === 'GET') {
        const filePath = path.join(__dirname, clientFile);

        fs.readFile(filePath, (error, data) => {
            if (error) {
                res.writeHead(500, {
                    'Content-Type': 'text/plain'
                });
                res.end('Client asset is not available.');
                return;
            }

            const extension = path.extname(clientFile);
            const contentType = extension === '.css'
                ? 'text/css; charset=utf-8'
                : extension === '.html'
                    ? 'text/html; charset=utf-8'
                    : 'text/javascript; charset=utf-8';
            res.writeHead(200, {
                'Content-Type': contentType
            });
            res.end(data);
        });

        return;
    }

    if (req.url === '/codec.js' && req.method === 'GET') {
        const filePath = path.join(__dirname, '../protocols/codec.js');

        fs.readFile(filePath, (error, data) => {
            if (error) {
                res.writeHead(500, {
                    'Content-Type': 'text/plain'
                });
                res.end('Protocol codec is not available.');
                return;
            }

            res.writeHead(200, {
                'Content-Type': 'text/javascript; charset=utf-8'
            });
            res.end(data);
        });

        return;
    }

    if (req.url === '/' && req.method === 'GET') {

        const filePath = path.join(
            __dirname,
            '../client/index.html'
        );

        fs.readFile(filePath, (error, data) => {

            if (error) {
                res.writeHead(500, {
                    'Content-Type': 'text/plain'
                });

                res.end('Client page is not available yet.');
                return;
            }

            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8'
            });

            res.end(data);
        });

    } else {
        res.writeHead(404);
        res.end('Not found');
    }
});

// Enable WebSocket communication
setupWebSockets(server);

// Start listening for incoming connections
server.listen(PORT, HOST, () => {

    console.log('PulseChat server is running!');
    console.log('WebSocket communication enabled.');
    console.log(`Local URL: http://localhost:${PORT}`);

    const interfaces = os.networkInterfaces();

    for (const name of Object.keys(interfaces)) {
        for (const network of interfaces[name]) {

            if (
                network.family === 'IPv4' &&
                !network.internal
            ) {
                console.log(
                    `LAN URL: http://${network.address}:${PORT}`
                );
            }
        }
    }
});

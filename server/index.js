
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');

const { isSupportedNode } = require('./runtime');

if (!isSupportedNode()) {
    console.error(
        `PulseChat requires Node.js 22.5 or newer for node:sqlite. ` +
        `Installed version: ${process.version}.`
    );
    process.exit(1);
}

const setupWebSockets = require('./connections');

const PORT = Number(process.env.PORT || 3000);
const HOST = '0.0.0.0';
const clientFiles = {
    '/styles.css': '../client/styles.css',
    '/app.js': '../client/app.js',
    '/connection.js': '../client/connection.js',
    '/metrics.js': '../metrics/dashboard.js',
    '/dashboard': '../metrics/dashboard.html'
};

function lanUrls() {
    return Object.values(os.networkInterfaces())
        .flatMap(interfaces => interfaces || [])
        .filter(network =>
            network.family === 'IPv4' && !network.internal
        )
        .map(network => `http://${network.address}:${PORT}`);
}

function escapeHtml(value) {
    return value.replace(/[&<>"']/g, character => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[character]);
}

async function createJoinPage() {
    const addresses = lanUrls();
    const cards = await Promise.all(addresses.map(async address => {
        const qrCode = await QRCode.toDataURL(address, {
            errorCorrectionLevel: 'M',
            margin: 1,
            width: 220
        });
        const safeAddress = escapeHtml(address);

        return `
            <article class="join-card">
                <h2>Connect using this address</h2>
                <img src="${qrCode}" alt="QR code for ${safeAddress}">
                <a href="${safeAddress}">${safeAddress}</a>
            </article>
        `;
    }));
    const content = cards.length
        ? cards.join('')
        : '<p>No non-loopback IPv4 addresses are available.</p>';

    return `<!doctype html>
        <html lang="en">
        <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Join PulseChat</title>
            <link rel="stylesheet" href="/styles.css">
        </head>
        <body>
            <header class="topbar">
                <a class="brand" href="/">Join PulseChat</a>
                <a class="dashboard-link" href="/">Back to chat</a>
            </header>
            <main class="app-shell join-shell">
                <h1>Connect on the same local network</h1>
                <p>Scan a QR code with a phone connected to this LAN or hotspot.</p>
                <section class="join-grid">${content}</section>
                <p class="network-note">
                    If a phone cannot connect, check the private-network
                    firewall and Wi-Fi client isolation settings.
                </p>
            </main>
        </body>
        </html>`;
}

// Create the HTTP server
const server = http.createServer((req, res) => {

    if (req.url === '/join' && req.method === 'GET') {
        createJoinPage().then(html => {
            res.writeHead(200, {
                'Content-Type': 'text/html; charset=utf-8'
            });
            res.end(html);
        }).catch(error => {
            console.error('Could not generate the LAN join page:', error);
            res.writeHead(500, {
                'Content-Type': 'text/plain; charset=utf-8'
            });
            res.end('Could not generate LAN QR codes.');
        });
        return;
    }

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

    for (const url of lanUrls()) {
        console.log(`LAN URL: ${url}`);
    }
});

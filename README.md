
# PulseChat

CSEN 503 - Computer Networks, Winter 2026

PulseChat is a browser-based messaging system for clients on a shared LAN. A
Node.js server accepts WebSocket connections, routes private and group
messages, and stores accounts and messages in SQLite.

## Requirements

- Node.js 22.5 or newer (required for the built-in `node:sqlite` module)
- npm

Node.js 22 LTS is recommended; the project was verified with Node.js
v22.23.5. Check the installed version with `node -v`.

SQLite uses Node's built-in `node:sqlite` API. No native SQLite compiler or
third-party database service is required.

## Install and run

```powershell
npm install
npm test
npm start
```

Open `http://localhost:3000` on the server computer. The server binds to
`0.0.0.0` and prints available LAN URLs when it starts.

On a phone connected to the same Wi-Fi or hotspot, open `http://SERVER_IP:3000`
or visit `http://SERVER_IP:3000/join` on the laptop and scan a QR code. Allow
port 3000 through the private-network firewall and disable Wi-Fi client
isolation if devices cannot communicate.

Useful routes:

- `/` - messaging client
- `/dashboard` - live server metrics; sign in in the same browser first
- `/join` - locally generated QR codes for non-loopback IPv4 addresses

The port and database path can be changed with `PORT` and `DB_PATH`. For
example:

```powershell
$env:PORT = '3001'
$env:DB_PATH = 'C:\temp\pulsechat.sqlite'
npm start
```

By default, the database is `data/chat.sqlite`. Database files and benchmark
output are ignored by Git.

## Features

- JSON and UTF-8 length-prefixed WebSocket envelope protocols; clients using
  either protocol can message one another.
- Salted scrypt password hashes and resumable sessions whose tokens are stored
  as SHA-256 digests.
- Private and group conversations with SQLite persistence, application
  acknowledgements, retry deduplication, and offline history synchronization.
- Browser outbox storage, automatic reconnect, and responsive mobile layouts.
- Authenticated live metrics distinguish messaging clients from dashboard
  monitors and report newly accepted message traffic.
- LAN address discovery and QR-code generation performed locally by the
  server.

See [docs/DESIGN.md](docs/DESIGN.md) for the architecture,
[docs/DEFENSE.md](docs/DEFENSE.md) for oral-defense notes, and
[docs/DEMO.md](docs/DEMO.md) for a demonstration checklist.

## Tests

`npm test` runs the protocol tests, metrics tests, and an isolated end-to-end
server test. The integration test uses a temporary SQLite database and covers
registration, private and group routing, retries, reconnection, and restart
persistence.

## Benchmark runner

Start the server with a separate test database, then run:

```powershell
npm run benchmark -- ws://127.0.0.1:3000 "loopback, same computer"
```

For a real LAN run, substitute the server's LAN address and describe the
actual conditions, for example:

```powershell
npm run benchmark -- ws://192.168.1.20:3000 "Wi-Fi, 2 m from access point"
```

The runner uses four clients, 25 messages per protocol/mode, 256-byte payloads,
and reports direct/group delivery latency plus encoded frame size. It creates
test accounts and messages in the connected server's database, so use an
isolated database. Output is written to the ignored file
`benchmarks/results.json`. The benchmark is a measurement tool, not a result:
record only measurements collected on the actual device and network.

## Security and verification limits

This is a classroom LAN demonstration, not an internet deployment. HTTP and
WebSocket traffic are unencrypted; session tokens do not expire and are not
revoked on sign-out. Use disposable passwords on a trusted private network,
and do not expose the server to the public internet.

The QR page and benchmark runner have been exercised in software. Physical
phone scanning, real Wi-Fi reachability, and real Wi-Fi benchmark measurements
remain to be verified with the target devices and network.

## Development

PulseChat is developed for the CSEN 503 Computer Networks course. The
repository is organized into functional modules, with Git commits documenting
implementation milestones, fixes, testing, and documentation updates.

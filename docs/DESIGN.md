# PulseChat design

## Scope and runtime

PulseChat runs a single Node.js server on a laptop and serves a browser client
to devices on the same local network. HTTP serves the client, join page, and
metrics page. WebSocket connections carry bidirectional application messages.
The server binds to `0.0.0.0` on port 3000 by default; `PORT` can override it.

The persistent store uses Node 22.5+'s built-in `node:sqlite` synchronous API.
It creates `data/chat.sqlite` by default, enables foreign keys and WAL mode,
and requests full synchronous commits. `DB_PATH` selects another database.

## Connection lifecycle

1. A browser opens a WebSocket and selects either `json` or `pipe` in the
   connection URL.
2. The server associates the selected protocol with that socket. Heartbeat
   pings are sent every four seconds; a socket that missed its prior pong is
   terminated without affecting other clients.
3. The client registers, signs in, or resumes with a session token.
4. On successful authentication, the server sends the account identity,
   authorized message history, and current directory.
5. If the connection drops, the browser reconnects and resumes its session.
   The client resends locally queued message IDs; the server replays history
   after authentication.

The server trusts the authenticated socket identity, not a client-supplied
sender name. Message routing and group membership checks happen on the server.

## Envelope and wire protocols

Both protocols represent the same fields:

| Field | Purpose |
| --- | --- |
| `type` | Operation or event name |
| `id` | Client message ID; server message ID for delivered messages |
| `seq` | SQLite sequence for persisted messages, zero for control frames |
| `sender` | Authenticated sender for delivered messages |
| `recipient` | Direct-message destination, otherwise empty |
| `groupId` | Group destination, otherwise empty |
| `timestamp` | Server epoch timestamp in milliseconds |
| `payload` | Text or operation-specific data |

JSON encodes this as one object per WebSocket message. The custom `pipe`
protocol encodes seven percent-escaped header values separated by pipes,
followed by a pipe and a JSON payload. A decimal UTF-8 byte length and colon
prefix the complete body. The decoder validates the byte count before parsing.
WebSocket message boundaries remain authoritative; this custom length is part
of the application protocol and is used for comparison and validation.

## Authentication and storage

Usernames are normalized to lowercase and limited to letters, digits, and
underscores. Passwords are checked against the configured length limits and
stored as salted scrypt hashes. Session tokens are random values sent to the
browser; only SHA-256 token digests are stored in SQLite.

The database contains:

- `users`: account name, salt, and password hash.
- `sessions`: token digest and account name.
- `messages`: ordered message rows with a unique `(sender, id)` constraint.
- `groups`: group identifiers and names.
- `members`: group membership with a unique `(group, account)` pair.

Direct messages store a recipient and no group ID. Group messages store a
group ID and no direct recipient. A database check constraint enforces that
exactly one destination is set. Foreign keys prevent references to unknown
accounts or groups.

## Routing, acknowledgement, and offline sync

For a direct message, the server confirms the recipient exists. For a group
message, it confirms that the sending account is a member. The message is
persisted before the sender receives an acknowledgement. The unique sender/id
constraint makes a retry idempotent: a retry with the same body and
destination gets the original sequence acknowledgement without another
broadcast; reusing an ID for different content is rejected.

The server sends live messages to connected sessions for the sender and
authorized recipients. On login or resume it replays authorized rows in
sequence order, so offline recipients can synchronize. The browser keeps an
outbox in local storage until the server acknowledges each message and merges
history/live events by sender and message ID.

Groups include their creator and at least two other existing accounts.
Membership is fixed after creation. Messages are stored once and routed to
connected group members; offline group members receive them from history.

## Metrics

The server takes a one-second snapshot and sends it to authenticated sockets.
The dashboard at `/dashboard` resumes using the browser's existing session.
Metrics include:

- currently authenticated WebSocket connections;
- newly accepted messages per second;
- accepted UTF-8 payload bytes per second; and
- total accepted messages since this server process started.

Retries that do not insert a new row do not increase message or payload
counters. Byte rates count payload bytes, not WebSocket/TCP/IP overhead.

## LAN join page

The server enumerates non-loopback IPv4 interfaces and generates a QR code for
each `http://address:port` URL using the local `qrcode` package. No address is
sent to an external QR service. The page is available at `/join`. Virtual
adapters can also appear; use the address reachable from the phone's network.

## Benchmark method

`npm run benchmark` connects four authenticated clients using each protocol.
For direct and group modes, it sends 25 messages with 256-byte payloads. Each
sample measures from sender submission until all intended remote recipients
observe the message, using Node's monotonic `performance.now()` clock. The
report includes mean latency, p95 latency, and mean encoded envelope bytes.
Group latency ends when the last of the three remote members has observed the
message. The encoded-size metric is not a measurement of total wire bytes.

The runner writes `benchmarks/results.json`; that generated file is ignored.
No actual phone or Wi-Fi result is included in this repository. Measurements
must be collected and described on the target hardware/network.

## Limits and failure boundaries

- No TLS, password reset, rate limiting, session expiry, or server-side
  revocation on sign-out.
- SQLite operations are synchronous and history currently replays all
  authorized rows; this targets a small classroom demo.
- Browser outbox data depends on local storage and can be removed by clearing
  browser data.
- Group membership cannot currently be edited or deleted.
- LAN reachability depends on firewall and access-point client-isolation
  settings; the QR code does not test reachability.

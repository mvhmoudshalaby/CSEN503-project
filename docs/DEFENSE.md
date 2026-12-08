# Oral defense notes

## One-minute explanation

> PulseChat is a browser-based messaging system for clients on the same local
> network. HTTP serves the client, while TCP WebSockets carry concurrent,
> bidirectional messages. Each message uses a shared envelope that can be
> encoded as JSON or as a UTF-8 length-prefixed pipe format. The server
> authenticates users, checks private recipients or group membership, and
> stores each accepted message in SQLite before acknowledging it. A unique
> sender/message ID makes retries idempotent. If a client reconnects, it
> resumes its session and merges saved history with queued messages. The
> dashboard uses a separately authenticated monitoring socket, so it is
> excluded from the messaging-client count and receives no chat history or
> message payloads. The measurements in the design PDF are loopback results,
> not physical Wi-Fi benchmarks.

## Short answers to likely questions

### Why use WebSockets?

HTTP loads the pages and static files. WebSockets keep one TCP connection open
for bidirectional delivery without polling. A four-second ping/pong heartbeat
terminates an unresponsive socket without stopping the server.

### Why implement two application protocols?

JSON is self-describing and easy to inspect. The custom protocol percent-
escapes seven header values and JSON-encodes the payload after a decimal
UTF-8 byte length. It is smaller in the recorded sample but needs more
custom parsing and validation. WebSocket still supplies message boundaries.

### How are passwords and sessions handled?

Registration creates a random salt and derives a password hash with scrypt.
Wrong passwords are rejected. The browser receives a random session token;
SQLite stores only its SHA-256 digest. The server resumes an account from the
digest.

### How does retry deduplication work?

SQLite has a unique `(sender, id)` constraint. The server commits before
sending `ack`. A retry with the same body and destination receives the
original sequence number without another insert or live delivery. Reusing the
ID for different content is rejected; this does not promise exactly-once
network delivery.

### How does group delivery work?

The server validates that the sender belongs to the group, stores one row, and
sends it to connected members. Offline members receive the message from
authorized history after reconnect. Direct and group conversations are
separated by `recipient` and `groupId`.

### What do the metrics mean?

The dashboard reports authenticated messaging sockets separately from
authenticated monitoring sockets. Message and byte rates count newly
accepted messages and UTF-8 payload bytes, not retries or TCP/IP wire bytes.
The total resets when the server restarts.

## Limitations to state explicitly

- LAN traffic is unencrypted; there is no TLS, password reset, or rate limit.
- Session tokens do not expire and are not revoked by sign-out.
- SQLite is synchronous and history replay is unpaginated.
- Group membership is fixed after creation.
- Browser outbox data depends on local storage.
- Physical phone reachability and real Wi-Fi measurements still require
  verification on the demonstration devices and network.

## Implementation references

- WebSocket paths, client counts, heartbeat, and monitoring snapshots:
  [server/connections.js](../server/connections.js#L23).
- Authentication and the monitoring-only resume route:
  [server/router.js](../server/router.js#L40).
- Salted scrypt and session-token digest:
  [server/auth.js](../server/auth.js#L46).
- SQLite message uniqueness and history:
  [storage/database.js](../storage/database.js#L39).
- Client reconnect and session resume:
  [client/connection.js](../client/connection.js#L13) and
  [client/connection.js](../client/connection.js#L30).
- Accepted-message metrics:
  [metrics/metrics.js](../metrics/metrics.js#L12).
- Benchmark methodology and measured values:
  [docs/DESIGN.md](./DESIGN.md#L124) and
  [benchmarks/verified-results.json](../benchmarks/verified-results.json#L1).

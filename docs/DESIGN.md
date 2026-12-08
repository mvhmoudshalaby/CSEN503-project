# PulseChat design

## 1. IP stack and application-layer protocols

- **Link/network:** Clients and server use the same local Wi-Fi or hotspot.
  Clients address the server by LAN IPv4 address. HTTP and WebSocket traffic
  bind to `0.0.0.0`; `/join` makes local QR codes for non-loopback IPv4
  addresses.
- **Transport:** TCP carries the persistent, bidirectional WebSocket
  connections. The server handles concurrent clients independently and sends
  a ping every four seconds; a connection that misses a pong is terminated
  on the next heartbeat interval.
- **Application:** Both wire formats carry the same envelope. JSON sends one
  JSON object in each WebSocket message. The custom `pipe` format uses a
  decimal UTF-8 byte length, colon, seven header fields delimited by `|`, then
  another `|` and a JSON-encoded payload.

Implemented client operations:

- `register`, `login`, `resume`: create an account, authenticate, or restore a
  saved session.
- `send`: submit a private or group message. `group_create` creates a fixed
  group of at least three existing users.

Implemented server events:

- `welcome`, `ready`, `error`: socket identification, successful
  authentication, and rejected requests.
- `history`, `directory`: authorized stored messages and available users or
  groups; monitoring sockets do not receive either event.
- `message`, `ack`, `group_created`: delivered message, persistence
  acknowledgement, and new group identifier.
- `connections`, `metrics`: authenticated messaging-client count for chat
  clients; full traffic and connection snapshots for authenticated dashboard
  monitoring sockets only.

Envelope fields:

- `type`: operation or event name.
- `id`: client message identifier, or the server socket identifier in
  `welcome`.
- `seq`: persistent SQLite message sequence; control messages use zero.
- `sender`: authenticated message sender; the server does not trust a
  client-supplied sender.
- `recipient`: direct-message account; empty for group messages.
- `groupId`: group destination; empty for direct messages.
- `timestamp`: server epoch time in milliseconds.
- `payload`: message text or operation-specific data.

Compact JSON example:

```json
{"type":"send","id":"msg-000001","seq":0,
 "sender":"","recipient":"bob","groupId":"","timestamp":0,
 "payload":"Hi | newline\n"}
```

Equivalent `pipe` body and length prefix:

```text
42:send|msg-000001|0||bob||0|"Hi | newline\n"
```

The `pipe` encoder percent-escapes each header value (`|` becomes `%7C`) and
JSON-encodes the payload, so header delimiters, newlines, and UTF-8 message
text are preserved. The decoder validates the prefix against the complete
body's UTF-8 byte length before parsing. WebSocket message boundaries remain
the transport framing; the application prefix is an additional validation
rule, not TCP framing.

- JSON is easiest to inspect and parse but repeats object field names.
- `pipe` is smaller in the measured sample, but requires custom header
  splitting, percent decoding, numeric conversion, and byte-length checks.
- Both formats use JSON payload encoding and preserve special characters;
  benchmark frame sizes are application bytes, not total wire bytes.

<!-- PAGE BREAK -->

## 2. Additional features and reliability

### Feature A: Registration and persistent storage

- **Purpose:** Users register, sign in, and resume sessions on another
  browser/device. Authorized direct and group history is returned on
  authentication.
- **Design:** SQLite uses Node's built-in `node:sqlite`; `DB_PATH` selects the
  database. Registration creates a random 16-byte salt and a 64-byte scrypt
  password hash. Login derives and constant-time compares the supplied hash;
  wrong passwords and unknown users are rejected.
- **Sessions:** A random 32-byte token is returned to the browser. SQLite
  stores only its SHA-256 digest. The server resumes the account from that
  digest and returns all authorized stored messages in sequence order.
- **Limitations:** No TLS, password reset, rate limiting, token expiry, or
  server-side sign-out revocation. SQLite calls are synchronous, and history
  is unpaginated.

### Feature B: Group chat

- **Purpose:** A user creates a named conversation with themselves and at
  least two other existing accounts.
- **Design:** The server validates every member and stores membership in one
  SQLite transaction. Membership is fixed after creation. Before accepting a
  group message, it checks that the sender is a member.
- **Delivery:** One message row contains the `groupId` and is delivered to
  connected members. Offline members receive it from authorized history.
  Direct conversations use `recipient`; groups use `groupId`, keeping them
  separate in the client.
- **Limitations:** Membership cannot be edited and groups cannot be deleted.

### Persistence, acknowledgement, and reconnect

- A new message is committed before the sender receives `ack`. SQLite enforces
  a unique `(sender, id)` constraint.
- A retry with the same ID, body, and destination receives the original
  sequence acknowledgement without a second insert or live broadcast. Reuse
  with different content or destination is rejected.
- The browser retains unacknowledged sends in local storage. After reconnect,
  it resumes the session, retries queued IDs, and merges replayed history and
  live traffic by sender and message ID. This is idempotent acceptance, not a
  claim of network-level exactly-once delivery.

<!-- PAGE BREAK -->

## 3. Performance evaluation

### Experiment 1: End-to-end direct latency

JSON direct messaging is the baseline. Each sample starts at sender
submission and ends when the remote recipient receives the message.

### Experiment 2: JSON versus length-prefixed protocol

Compare JSON/direct with `pipe`/direct under the same payload and client
count. Encoded frame size is UTF-8 bytes of the application WebSocket message,
excluding WebSocket, TCP/IP, and link-layer overhead.

### Experiment 3: Direct versus group delivery

Compare direct delivery to one remote client with group delivery to the three
other members. Group completion is the time the last intended remote member
receives the message.

### Method and measured results

- Run timestamp: 2026-12-08 22:44 UTC. Four benchmark clients and the server
  ran on the same Windows 11 Home 10.0.26300 PC; loopback networking, no
  access point, distance not applicable.
- Hardware/software: Intel Core i7-10750H at 2.60 GHz, 12 logical CPUs,
  17,083,187,200 bytes RAM, x64, Node.js v22.23.5.
- Each row is 25 samples with a 256-byte ASCII payload. Mean and p95 are
  measured end-to-end latency in milliseconds. Mean frame is encoded
  application bytes.

| Protocol | Mode | Clients | Samples | Payload | Mean ms | P95 ms | Frame B |
| --- | --- | --- | --- | --- | --- | --- | --- |
| JSON | Direct | 4 | 25 | 256 bytes | 1.196 | 1.886 | 418 |
| JSON | Group | 4 | 25 | 256 bytes | 1.219 | 1.860 | 438 |
| pipe | Direct | 4 | 25 | 256 bytes | 1.135 | 1.483 | 339 |
| pipe | Group | 4 | 25 | 256 bytes | 1.180 | 1.716 | 359 |

- In this run, `pipe` used 79 fewer encoded application bytes than JSON for
  both modes. JSON/direct averaged 1.196 ms; `pipe`/direct averaged 1.135 ms.
- Group delivery added 20 encoded bytes versus direct in each protocol. Mean
  latency was 1.219 ms for JSON/group and 1.180 ms for `pipe`/group, with
  three remote recipients instead of one.
- These are loopback measurements from one computer, not Wi-Fi or phone
  results. The small latency differences are specific to this run and do not
  establish a general protocol performance advantage.

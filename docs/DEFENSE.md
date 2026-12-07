# Oral defense notes

## What does the application do?

PulseChat is a small client/server messaging system for a laptop and browser
clients on a shared local network. It uses WebSockets for live traffic,
SQLite for durable accounts and messages, and a browser client for private and
group conversations.

## Why use WebSockets?

HTTP is used to load the pages and static assets. After the WebSocket upgrade,
the same TCP connection can carry messages in both directions without polling.
Each client has an independent socket. Ping/pong heartbeats detect dead
connections; a missed pong closes that socket, not the whole server.

## What is the difference between the two protocols?

JSON carries a self-describing envelope. The `pipe` variant sends seven
percent-escaped header fields and a JSON payload, preceded by the body's
decimal UTF-8 byte length. It validates that length before decoding. WebSocket
already supplies message boundaries, so the custom length is an application
protocol feature, not a replacement for TCP or WebSocket framing.

## How is a message routed?

The server takes the sender identity from the authenticated socket. It checks
the direct recipient exists, or checks group membership, before it stores and
routes the message. It does not trust a sender field supplied by the browser.

## How are passwords and sessions stored?

Registration creates a random salt and derives a password hash with scrypt.
The browser receives a random session token, but SQLite stores only its
SHA-256 digest. After reconnect, the browser sends its token and the server
restores the account identity.

## How do acknowledgements prevent duplicates?

Each client message has an ID. SQLite enforces uniqueness on `(sender, id)`.
The server commits a new row before acknowledging it. If the browser retries
after a lost acknowledgement, the server checks that body and destination
match, returns the original sequence number, and does not broadcast the row
again. This is idempotent acceptance; it is not a claim that the network can
deliver exactly once.

## What happens while a recipient is offline?

The sender's browser keeps unacknowledged messages in local storage. Once a
connection is restored, the client resumes its session and resends those
message IDs. Recipients receive persisted history after login/reconnect, and
the UI deduplicates history and live events by sender and ID.

## How do groups work?

The creator and at least two other existing accounts become members in one
SQLite transaction. The server checks membership before accepting a group
message. It stores one row and fans it out to connected members; offline
members receive that row in their history. Membership is fixed in this
version.

## What do the metrics mean?

The server sends one-second snapshots to authenticated sockets. Active means
authenticated WebSocket connections. Message and byte rates count newly
accepted messages and UTF-8 payload bytes, not retries or network overhead.
The total is process-local and resets when the server restarts.

## How is performance compared?

The runner uses four clients and 25 messages per protocol/mode, each with a
256-byte payload. It measures from send submission to observation by all
remote recipients with a monotonic clock, then reports mean and p95 latency
and encoded envelope size. A group sample waits for all three other group
members. Real Wi-Fi results must be collected on the actual devices; loopback
measurements are not a substitute.

## What are the security and testing limits?

The demo has no TLS, token expiry, token revocation, or rate limiting. Traffic
on the LAN is unencrypted, so use a trusted private network and disposable
passwords. The automated tests exercise protocols, persistence, routing,
retries, groups, restart synchronization, metrics, and HTTP assets. Physical
phone connectivity and real Wi-Fi benchmark measurements remain to be
verified.

## Who developed it?

This is a single-developer project. The commit history records functional
integration milestones; it does not assign work to a fictional team.

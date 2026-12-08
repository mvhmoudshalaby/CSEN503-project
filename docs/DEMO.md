# Five-minute PulseChat demonstration

## Prepare before the timer

1. Use a laptop and three phones on the same Wi-Fi or hotspot. Allow TCP port
   3000 through the laptop's private-network firewall and disable AP client
   isolation if needed.
2. Check `node -v` (recommended: Node.js v22.23.5), then run `npm install`,
   `npm test`, and `npm start`.
3. Keep three accounts ready for users A, B, and C. Use `/join` on the laptop
   to show its LAN QR code. Sign into `/dashboard` in a separate tab and
   authenticate with an existing account.
4. Have one account with saved messages for the second-device and restart
   checks. Keep a disposable new username ready to show registration.

## Timed run sheet (maximum 5:00)

### 0:00-0:45 - Connect devices and explain the counter

- Connect three phones to the same LAN; scan the matching `/join` QR code or
  enter the server's LAN IPv4 URL.
- Show **3 authenticated messaging clients** and **1 authenticated monitoring
  connection** on the dashboard. Opening an additional laptop chat client
  should change those figures to **4** and **1**. The dashboard socket is not
  a messaging client.

### 0:45-1:40 - Accounts, wrong password, and stored history

- Register the disposable account. Attempt a wrong password for an existing
  account and show the rejection.
- Sign the saved account into a second device and show its authorized prior
  messages.
- Restart the server with the same database path, sign in again, and show that
  messages and accounts persist.

### 1:40-2:35 - Private routing and both protocols

- Demonstrate the private-message circle **A to B to C to A**. Send
  `Pipe | newline` plus Unicode text to show special-character preservation.
- Have two phones send at nearly the same time. Show both once, in server
  sequence order.
- Switch one client between JSON and length-prefixed mode; send across the
  other protocol to prove the clients interoperate.

### 2:35-3:15 - Reconnect and duplicate prevention

- Put one phone in airplane mode. Send it several numbered messages, such as
  `offline-01` through `offline-05`.
- Restore connectivity. Wait for automatic reconnect and history sync; verify
  every numbered message appears once, with no gaps or duplicate bubbles.

### 3:15-4:00 - Three-member group and offline recovery

- Create a group containing A, B, and C. Show that an unrelated account is
  not a member.
- Disconnect C, send a group message from A, then reconnect C. Show the
  stored message once in the group conversation.
- Point out that private conversations use a recipient and groups use a
  `groupId`.

### 4:00-4:35 - Metrics and measured performance

- Show active messaging clients separately from monitoring connections, plus
  accepted messages/second, UTF-8 payload bytes/second, and total accepted
  messages.
- Explain the recorded results are loopback measurements from one Windows
  laptop, not phone or Wi-Fi measurements. For the actual values and
  methodology, open [DESIGN.pdf](./DESIGN.pdf) or
  [verified-results.json](../benchmarks/verified-results.json).

### 4:35-5:00 - Limits and closing explanation

- State the limits: no TLS, password reset, rate limiting, token expiry or
  revocation; full history replay; fixed group membership; and local-storage
  outbox.
- The one-minute oral defense follows the timed demonstration; use the
  explanation in [DEFENSE.md](./DEFENSE.md).

## Manual checks

- [ ] Three physical phones connect over the actual Wi-Fi/hotspot.
- [ ] Optional laptop chat client changes the messaging count from 3 to 4;
      the authenticated dashboard remains a separate monitoring connection.
- [ ] Registration, wrong-password rejection, second-device history, and
      server-restart persistence work on the demonstration database.
- [ ] Private circle, simultaneous sends, special characters, and both
      protocols work on the phones.
- [ ] Airplane-mode recovery replays numbered messages without visible gaps or
      duplicates.
- [ ] A three-member group delivers to online members and synchronizes for an
      offline member.
- [ ] Benchmark rerun from another laptop uses an isolated server database
      and records actual Wi-Fi band, hardware, sample count, and AP distance.

## Implementation references

- LAN address discovery, QR generation, and server binding: [server/index.js](../server/index.js#L30), [server/index.js](../server/index.js#L49), and [server/index.js](../server/index.js#L200).
- Four-second heartbeat and monitoring socket path: [server/connections.js](../server/connections.js#L53) and [server/connections.js](../server/connections.js#L117).
- Messaging/monitoring counts and dashboard-only snapshots: [server/connections.js](../server/connections.js#L23) and [server/connections.js](../server/connections.js#L132).
- Monitor authentication, message routing, and group membership: [server/router.js](../server/router.js#L40) and [server/router.js](../server/router.js#L105).
- Browser reconnect, session resume, and protocol switching: [client/connection.js](../client/connection.js#L13), [client/connection.js](../client/connection.js#L30), and [client/connection.js](../client/connection.js#L65).
- Persistent messages and deduplication: [storage/database.js](../storage/database.js#L39) and [server/router.js](../server/router.js#L227).

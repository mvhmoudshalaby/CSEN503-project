# Demonstration checklist

## Start PulseChat

1. Run `npm install`, `npm test`, and `npm start`.
2. On the laptop, open `http://localhost:3000`.
3. For a phone on the same LAN, use a printed LAN URL or open `/join` on the
   laptop and scan the matching QR code.
4. If the page does not load on the phone, check the private-network firewall,
   the LAN address, and Wi-Fi client isolation.

Physical phone checks are still required; generating a QR code does not
confirm that the phone can reach the server.

## Messaging demonstration

1. Register separate accounts in independent browser profiles/devices.
2. Select a contact, send a direct message, and show that unrelated clients do
   not receive it.
3. Switch one client between JSON and length-prefixed mode to show that both
   protocols share the same routing.
4. Create a group with at least two other accounts and send a group message.
5. Disconnect a recipient, send it a message, reconnect it, and show the
   synchronized history.
6. Retry a message with the same ID to demonstrate that it receives the
   original acknowledgement without another delivery.

## Metrics and benchmark demonstration

- Sign in, then open `/dashboard` in the same browser to see live server
  snapshots.
- Run `npm run benchmark -- ws://127.0.0.1:3000 "loopback, same computer"` to
  demonstrate the runner only. It creates accounts/messages in the server
  database and writes an ignored `benchmarks/results.json`.
- For project results, run the benchmark on the actual devices and Wi-Fi,
  record the network and distance, and report only the values produced by that
  run. Do not present loopback output as a Wi-Fi measurement.

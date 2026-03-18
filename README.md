# wa-pair-send

Simple WhatsApp pairing & messaging scripts using [Baileys](https://github.com/WhiskeySockets/Baileys). Link your WhatsApp via 8-digit pairing code (no QR needed) and send messages from the command line.

## Prerequisites

- Node.js >= 18
- Baileys (`npm install @whiskeysockets/baileys`)
- pino (`npm install pino`)

## Setup

```bash
npm install @whiskeysockets/baileys pino
```

## Usage

### 1. Link WhatsApp (pairing code)

```bash
node wa-pair.mjs +62xxxxxxxxxxx
```

- Displays an 8-digit pairing code
- Open WhatsApp on your phone > Settings > Linked Devices > Link a Device > "Link with phone number instead"
- Enter the code — done!

### 2. Send a message

```bash
node wa-send.mjs +62xxxxxxxxxxx "Hello from CLI!"
```

Sends a text message directly via Baileys.

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `BAILEYS_PATH` | `~/node_modules/@whiskeysockets/baileys/package.json` | Path to Baileys package.json |
| `WA_AUTH_DIR` | `~/.wa-auth` | Directory to store WhatsApp credentials |

## Features

- **Pairing code login** — no QR scanning needed, perfect for headless/VPS
- **Gateway conflict check** — detects if port 18789 is in use
- **Credential backup** — auto-backs up existing creds before re-linking
- **Auto-reconnect** — handles 515 restart-required gracefully
- **Secure permissions** — credentials saved with 0600

## Notes

- Phone number format: `+62` followed by 8-13 digits (Indonesian numbers)
- After linking, credentials are saved to `WA_AUTH_DIR` and reused by `wa-send.mjs`
- Stop any other WhatsApp Web sessions using the same credentials before pairing

## License

MIT

#!/usr/bin/env node
// wa-send.mjs — Send WhatsApp message directly via Baileys
// Usage: node wa-send.mjs +62xxxxxxxxxxx "Hello!"

import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { homedir } from 'node:os';

const BAILEYS_PATH = process.env.BAILEYS_PATH || resolve(homedir(), 'node_modules/@whiskeysockets/baileys/package.json');
const require = createRequire(BAILEYS_PATH);
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, Browsers } = require('@whiskeysockets/baileys');
const pino = require('pino');

const AUTH_DIR = process.env.WA_AUTH_DIR || resolve(homedir(), '.wa-auth');
const target = process.argv[2];
const message = process.argv[3];

if (!target || !message) {
  console.error('Usage: node wa-send.mjs +62xxx "message"');
  process.exit(1);
}

const jid = target.replace(/^\+/, '') + '@s.whatsapp.net';
const logger = pino({ level: 'silent' });

async function main() {
  const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger),
    },
    version,
    logger,
    printQRInTerminal: false,
    browser: Browsers.ubuntu('Chrome'),
    syncFullHistory: false,
    markOnlineOnConnect: true,
    generateHighQualityLinkPreview: true,
    defaultQueryTimeoutMs: undefined,
  });

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    if (update.connection === 'open') {
      console.log('Connected. Sending message...');
      await sock.sendMessage(jid, { text: message });
      console.log(`Sent to ${target}: "${message}"`);
      setTimeout(() => process.exit(0), 2000);
    }
    if (update.connection === 'close') {
      const code = update.lastDisconnect?.error?.output?.statusCode;
      if (code === 515) {
        console.log('Reconnecting (515)...');
        main(); // reconnect
      } else {
        console.error(`Connection failed (code: ${code})`);
        process.exit(1);
      }
    }
  });
}

main().catch(err => { console.error(err.message); process.exit(1); });

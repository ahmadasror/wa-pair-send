#!/usr/bin/env node
// wa-pair.mjs — Link WhatsApp via pairing code (alternative to QR)
// Usage: node wa-pair.mjs +62xxxxxxxxxxx

import { createRequire } from 'node:module';
import { existsSync, copyFileSync, chmodSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { homedir } from 'node:os';

// Resolve Baileys — adjust path if your Baileys is installed elsewhere
const BAILEYS_PATH = process.env.BAILEYS_PATH || resolve(homedir(), 'node_modules/@whiskeysockets/baileys/package.json');
const require = createRequire(BAILEYS_PATH);
const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, makeCacheableSignalKeyStore, DisconnectReason, Browsers } = require('@whiskeysockets/baileys');
const pino = require('pino');

// --- Config ---
const AUTH_DIR = process.env.WA_AUTH_DIR || resolve(homedir(), '.wa-auth');
const CREDS_FILE = resolve(AUTH_DIR, 'creds.json');
const TIMEOUT_MS = 300_000; // 5 minutes
const MAX_RECONNECTS = 5;

// --- Validation ---
const phoneNumber = process.argv[2];
if (!phoneNumber || !/^\+62\d{8,13}$/.test(phoneNumber)) {
  console.error('Usage: node wa-pair.mjs +62xxxxxxxxxxx');
  console.error('Phone number harus format +62 diikuti 8-13 digit.');
  process.exit(1);
}

// --- Gateway conflict check ---
try {
  const portCheck = execSync('ss -tlnp 2>/dev/null | grep 18789 || true', { encoding: 'utf8' });
  if (portCheck.includes('18789')) {
    console.error('ERROR: openclaw-gateway sedang running di port 18789.');
    console.error('Stop dulu: systemctl --user stop openclaw-gateway.service');
    process.exit(1);
  }
} catch { /* ss not available, skip check */ }

try {
  const svcStatus = execSync(
    'XDG_RUNTIME_DIR="/run/user/$(id -u)" systemctl --user is-active openclaw-gateway.service 2>/dev/null || true',
    { encoding: 'utf8' }
  ).trim();
  if (svcStatus === 'active') {
    console.error('ERROR: openclaw-gateway.service masih active.');
    console.error('Stop dulu: systemctl --user stop openclaw-gateway.service');
    process.exit(1);
  }
} catch { /* systemctl not available, skip check */ }

// --- Backup existing credentials ---
if (existsSync(CREDS_FILE)) {
  const backupPath = `${CREDS_FILE}.bak.${Date.now()}`;
  copyFileSync(CREDS_FILE, backupPath);
  chmodSync(backupPath, 0o600);
  console.log(`Backup credentials: ${backupPath}`);
}

// --- Main ---
const logger = pino({ level: 'silent' });
let reconnectCount = 0;
let pairingRequested = false;
let globalTimer;

async function connectWA() {
  mkdirSync(AUTH_DIR, { recursive: true, mode: 0o700 });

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
    connectTimeoutMs: 60_000,
    defaultQueryTimeoutMs: undefined,
  });

  // Save credentials on update
  sock.ev.on('creds.update', async () => {
    await saveCreds();
    if (existsSync(CREDS_FILE)) chmodSync(CREDS_FILE, 0o600);
  });

  // Connection state handler
  sock.ev.on('connection.update', async (update) => {
    console.log('[DEBUG] connection.update:', JSON.stringify(update, null, 2));
    const { connection, lastDisconnect } = update;

    if (connection === 'open') {
      clearTimeout(globalTimer);
      console.log('\nConnected! WhatsApp berhasil di-link.');
      console.log('Sekarang start gateway: systemctl --user start openclaw-gateway.service');
      // Force exit immediately — credentials already saved
      process.exit(0);
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;

      // 515 = restartRequired — expected after pairing! Reconnect with saved creds.
      if (statusCode === DisconnectReason.restartRequired || statusCode === 515) {
        reconnectCount++;
        if (reconnectCount > MAX_RECONNECTS) {
          console.error('Max reconnect attempts reached. Coba lagi nanti.');
          process.exit(1);
        }
        console.log(`Reconnecting (${reconnectCount}/${MAX_RECONNECTS})... server minta restart, ini normal setelah pairing.`);
        await new Promise((r) => setTimeout(r, 2000));
        connectWA(); // reconnect with new credentials
        return;
      }

      if (statusCode === DisconnectReason.loggedOut || statusCode === 401) {
        console.error('Logged out / unauthorized. Coba lagi dari awal.');
        clearTimeout(globalTimer);
        process.exit(1);
      }

      // Other disconnect — try reconnect
      reconnectCount++;
      if (reconnectCount > MAX_RECONNECTS) {
        console.error(`Disconnected (code: ${statusCode}). Max reconnect reached.`);
        clearTimeout(globalTimer);
        process.exit(1);
      }
      console.log(`Disconnected (code: ${statusCode}). Reconnecting (${reconnectCount}/${MAX_RECONNECTS})...`);
      await new Promise((r) => setTimeout(r, 2000));
      connectWA();
    }
  });

  // Only request pairing code on first connection (not on reconnects)
  if (!pairingRequested && !state.creds.registered) {
    const bareNumber = phoneNumber.replace(/^\+/, '');
    console.log(`Requesting pairing code untuk ${phoneNumber}...`);

    // Wait for socket to be fully ready
    await new Promise((r) => setTimeout(r, 5000));

    const code = await sock.requestPairingCode(bareNumber);
    const formatted = code.match(/.{1,4}/g)?.join('-') ?? code;
    pairingRequested = true;

    // Split code into individual chars for big display
    const digits = formatted.replace(/-/g, ' - ');
    console.log('');
    console.log('╔══════════════════════════════════════════╗');
    console.log('║                                          ║');
    console.log(`║      PAIRING CODE:  ${formatted.padEnd(20)}║`);
    console.log('║                                          ║');
    console.log('╚══════════════════════════════════════════╝');
    console.log('');
    console.log(`  >>> ${digits} <<<`);
    console.log('');
    console.log('  Timeout: 5 menit. Santai aja input-nya.');
    console.log('');
    console.log('  Buka WhatsApp di HP:');
    console.log('  1. Settings > Linked Devices > Link a Device');
    console.log('  2. Pilih "Link with phone number instead"');
    console.log(`  3. Masukkan code: ${formatted}`);
    console.log('');
    console.log('Menunggu approval dari HP...');
  } else if (state.creds.registered) {
    console.log('Credentials sudah registered, menunggu connection open...');
  }
}

// Global timeout
globalTimer = setTimeout(() => {
  console.error('\nTimeout: tidak ada response dalam 2 menit. Coba lagi.');
  process.exit(1);
}, TIMEOUT_MS);

// Signal handlers
process.on('SIGINT', () => { clearTimeout(globalTimer); process.exit(0); });
process.on('SIGTERM', () => { clearTimeout(globalTimer); process.exit(0); });

connectWA().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});

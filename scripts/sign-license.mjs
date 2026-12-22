#!/usr/bin/env node
// Offline Ed25519 License Signer CLI for F.R.I.D.A.Y
// Private key must live OUTSIDE this repository. Never commit .pem keys!
//
// Generate your own keypair OUTSIDE the repo:
//   mkdir -p ~/.friday-keys && chmod 700 ~/.friday-keys
//   openssl genpkey -algorithm ed25519 -out ~/.friday-keys/license-private.pem
//   openssl pkey -in ~/.friday-keys/license-private.pem -pubout -outform DER | xxd -p -c 256
// Set the printed hex as VITE_FRIDAY_LICENSE_PUBLIC_KEY_SPKI_HEX in your build environment.
//
// Issue a license token:
//   FRIDAY_ED25519_PRIVATE_KEY_FILE=~/.friday-keys/license-private.pem \
//     node scripts/sign-license.mjs --sub user@example.com --tier pro_lifetime --features all_templates,multi_persona

import { createPrivateKey, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key.startsWith('--') && i + 1 < argv.length) {
      args[key.slice(2)] = argv[++i];
    }
  }
  return args;
}

function base64UrlEncode(input) {
  return Buffer.from(input, 'utf-8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

const args = parseArgs(process.argv.slice(2));
const keyPath = process.env.FRIDAY_ED25519_PRIVATE_KEY_FILE;

if (!keyPath) {
  console.error('Error: Set FRIDAY_ED25519_PRIVATE_KEY_FILE to a PEM path outside the repository.');
  process.exit(1);
}

if (!args.sub || !['pro_lifetime', 'coach_annual'].includes(args.tier || '')) {
  console.error('Usage: node scripts/sign-license.mjs --sub <email> --tier <pro_lifetime|coach_annual> [--features a,b] [--expires ISO] [--kid k1]');
  process.exit(1);
}

const privateKeyPem = readFileSync(keyPath, 'utf-8');
const privateKey = createPrivateKey(privateKeyPem);

const payload = {
  sub: args.sub,
  tier: args.tier,
  issuedAt: new Date().toISOString(),
  ...(args.expires ? { expiresAt: args.expires } : {}),
  ...(args.kid ? { keyId: args.kid } : {}),
  features: (args.features || 'all_templates,multi_persona,bulk_scorer')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean),
};

const payloadB64 = base64UrlEncode(JSON.stringify(payload));
const signature = sign(null, Buffer.from(payloadB64, 'utf-8'), privateKey).toString('hex');

console.log(`${payloadB64}.${signature}`);

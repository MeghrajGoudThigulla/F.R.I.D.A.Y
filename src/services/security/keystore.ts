// F.R.I.D.A.Y - Non-Extractable Web Crypto AES-GCM Keystore for BYOK API Keys
// Keeps a non-extractable AES-GCM-256 CryptoKey in a dedicated IndexedDB store so
// API keys stored inside db.settings are encrypted at rest (`enc:v1:<ivHex>:<ctHex>`).
import type { AISettings } from '../../types';

const KEYSTORE_DB_NAME = 'FridayKeystoreDB';
const KEYSTORE_STORE = 'keys';
const MASTER_KEY_ID = 'byok-aes-gcm-v1';
const ENCRYPTED_PREFIX = 'enc:v1:';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    throw new Error('Invalid encrypted keystore payload.');
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function openKeystoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEYSTORE_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEYSTORE_STORE)) {
        db.createObjectStore(KEYSTORE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open keystore IndexedDB.'));
  });
}

async function getOrCreateMasterKey(): Promise<CryptoKey> {
  const webCrypto = globalThis.crypto;
  if (!webCrypto?.subtle) {
    throw new Error('Web Crypto API is unavailable for API key encryption.');
  }

  const idb = await openKeystoreDb();
  try {
    const existing = await new Promise<CryptoKey | undefined>((resolve, reject) => {
      const tx = idb.transaction(KEYSTORE_STORE, 'readonly');
      const req = tx.objectStore(KEYSTORE_STORE).get(MASTER_KEY_ID);
      req.onsuccess = () => resolve(req.result as CryptoKey | undefined);
      req.onerror = () => reject(req.error ?? new Error('Failed to read keystore key.'));
    });

    if (existing) return existing;

    // Non-extractable key: JS cannot read the raw key material out of the browser keystore
    const generated = await webCrypto.subtle.generateKey(
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );

    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(KEYSTORE_STORE, 'readwrite');
      const req = tx.objectStore(KEYSTORE_STORE).put(generated, MASTER_KEY_ID);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to save keystore key.'));
    });

    return generated;
  } finally {
    idb.close();
  }
}

export function isEncryptedSecret(value?: string): boolean {
  return Boolean(value && value.startsWith(ENCRYPTED_PREFIX));
}

export async function encryptSecret(plaintext?: string): Promise<string | undefined> {
  if (!plaintext) return plaintext;
  const trimmed = plaintext.trim();
  if (!trimmed) return '';
  if (isEncryptedSecret(trimmed)) return trimmed;

  const key = await getOrCreateMasterKey();
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(trimmed);
  const ciphertext = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(encoded)
  );
  return `${ENCRYPTED_PREFIX}${bytesToHex(iv)}:${bytesToHex(new Uint8Array(ciphertext))}`;
}

export async function decryptSecret(stored?: string): Promise<string | undefined> {
  if (!stored) return stored;
  if (!isEncryptedSecret(stored)) return stored; // Backward compatible with legacy plaintext values

  const payload = stored.slice(ENCRYPTED_PREFIX.length);
  const sep = payload.indexOf(':');
  if (sep <= 0) return '';

  const iv = hexToBytes(payload.slice(0, sep));
  const ct = hexToBytes(payload.slice(sep + 1));
  const key = await getOrCreateMasterKey();
  const decrypted = await globalThis.crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    toArrayBuffer(ct)
  );
  return new TextDecoder().decode(decrypted);
}

const SECRET_KEYS = ['geminiApiKey', 'groqApiKey', 'openRouterApiKey', 'customOpenAiApiKey'] as const;

export async function encryptSettingsSecrets(settings: AISettings): Promise<AISettings> {
  const out: AISettings = { ...settings };
  for (const field of SECRET_KEYS) {
    if (out[field]) {
      out[field] = await encryptSecret(out[field]);
    }
  }
  return out;
}

export async function decryptSettingsSecrets(settings: AISettings): Promise<AISettings> {
  const out: AISettings = { ...settings };
  for (const field of SECRET_KEYS) {
    if (out[field]) {
      out[field] = await decryptSecret(out[field]);
    }
  }
  return out;
}

export async function clearKeystore(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const idb = await openKeystoreDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = idb.transaction(KEYSTORE_STORE, 'readwrite');
      const req = tx.objectStore(KEYSTORE_STORE).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error ?? new Error('Failed to clear keystore.'));
    });
  } finally {
    idb.close();
  }
}

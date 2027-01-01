import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

const KEY_VERSION = 1;
const keyCache = new Map();

function keyFor(secret) {
  if (!keyCache.has(secret)) keyCache.set(secret, Buffer.from(hkdfSync('sha256', secret, 'school-erp-salt', 'integration-secrets-v1', 32)));
  return keyCache.get(secret);
}

/**
 * Encrypts a small JSON object with AES-256-GCM. `aad` (the school id) is authenticated, so a blob copied
 * from one school's link can never be decrypted as another school's.
 */
export function encryptSecrets(secret, value, aad) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', keyFor(secret), iv);
  cipher.setAAD(Buffer.from(String(aad)));
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return { iv: iv.toString('base64'), tag: cipher.getAuthTag().toString('base64'), data: data.toString('base64'), keyVersion: KEY_VERSION };
}

export function decryptSecrets(secret, blob, aad) {
  if (!blob?.data) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', keyFor(secret), Buffer.from(blob.iv, 'base64'));
    decipher.setAAD(Buffer.from(String(aad)));
    decipher.setAuthTag(Buffer.from(blob.tag, 'base64'));
    return JSON.parse(Buffer.concat([decipher.update(Buffer.from(blob.data, 'base64')), decipher.final()]).toString('utf8'));
  } catch {
    return null;
  }
}

import crypto from 'node:crypto';

/**
 * Receipt QR tokens are signed, not stored: `<receiptId>.<signature>` where the signature is an HMAC of the id
 * with the school secret. Anyone holding the printed QR can check the receipt; nobody can guess another one.
 */
const sign = (secret, receiptId) => crypto.createHmac('sha256', secret).update(`receipt-verify:${receiptId}`).digest('base64url').slice(0, 24);

export const receiptToken = (secret, receiptId) => `${receiptId}.${sign(secret, String(receiptId))}`;

/** Returns the receipt id when the signature is valid, otherwise null. */
export function readReceiptToken(secret, token) {
  const [id, signature] = String(token ?? '').split('.');
  if (!/^[a-f0-9]{24}$/i.test(id ?? '') || !signature) return null;
  const expected = Buffer.from(sign(secret, id));
  const given = Buffer.from(signature);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected) ? id : null;
}

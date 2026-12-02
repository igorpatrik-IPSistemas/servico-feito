import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';

/**
 * Funções puras de criptografia, usadas pelo CryptoService e pelo seed.
 * - encryptValue/decryptValue: AES-256-GCM (confidencialidade + integridade).
 * - hmacValue: "índice cego" para buscar/garantir unicidade sem guardar o valor.
 * - sha256: hash de tokens opacos (refresh, redefinição de senha).
 */

const ALGORITHM = 'aes-256-gcm';
const VERSION = 'v1';

function keyFromBase64(keyBase64: string): Buffer {
  const key = Buffer.from(keyBase64, 'base64');
  if (key.length !== 32) {
    throw new Error('A chave de criptografia deve ter exatamente 32 bytes (base64).');
  }
  return key;
}

export function encryptValue(plain: string, keyBase64: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, keyFromBase64(keyBase64), iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString('base64'), tag.toString('base64'), encrypted.toString('base64')].join(':');
}

export function decryptValue(payload: string, keyBase64: string): string {
  const [version, ivB64, tagB64, dataB64] = payload.split(':');
  if (version !== VERSION || !ivB64 || !tagB64 || !dataB64) {
    throw new Error('Formato de dado criptografado inválido.');
  }
  const decipher = createDecipheriv(ALGORITHM, keyFromBase64(keyBase64), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

export function hmacValue(value: string, key: string): string {
  return createHmac('sha256', key).update(value).digest('hex');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomToken(bytes = 48): string {
  return randomBytes(bytes).toString('base64url');
}

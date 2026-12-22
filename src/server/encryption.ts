import crypto from 'crypto';

/**
 * وحدة التشفير الخاصة بأسرار أجهزة MikroTik على الخادم فقط.
 * لا يُسمح مطلقاً باستيراد هذا الملف داخل المتصفح أو إرسال كلمات المرور كنص عادي.
 */
const ALGORITHM = 'aes-256-gcm';

// في بيئة التطوير فقط (إن لم يُضبط ROUTER_ENCRYPTION_KEY بعد) نولّد مفتاحاً مؤقتاً في الذاكرة.
// في بيئة الإنتاج يجب ضبط ROUTER_ENCRYPTION_KEY عبر Secret Manager.
let ephemeralKeyWarningLogged = false;
const EPHEMERAL_DEV_KEY = crypto.randomBytes(32);

function getEncryptionKey(): { key: Buffer; isEphemeral: boolean } {
  const raw = process.env.ROUTER_ENCRYPTION_KEY?.trim();
  if (raw && raw.length >= 16) {
    // اشتقاق مفتاح ثابت الطول 32 بايت باستخدام SHA-256
    const key = crypto.createHash('sha256').update(raw, 'utf8').digest();
    return { key, isEphemeral: false };
  }
  if (!ephemeralKeyWarningLogged) {
    ephemeralKeyWarningLogged = true;
    console.warn(
      '[SMART-HOTSPOT-PRO] تحذير: ROUTER_ENCRYPTION_KEY غير مضبوط؛ يتم استخدام مفتاح ذاكرة مؤقت للعرض التجريبي فقط.'
    );
  }
  return { key: EPHEMERAL_DEV_KEY, isEphemeral: true };
}

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
  algorithm: string;
  keySource: 'env' | 'ephemeral_demo';
}

export function encryptSecret(plaintext: string): EncryptedPayload {
  const { key, isEphemeral } = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    algorithm: ALGORITHM,
    keySource: isEphemeral ? 'ephemeral_demo' : 'env',
  };
}

export function decryptSecret(payload: Pick<EncryptedPayload, 'ciphertext' | 'iv' | 'authTag'>): string {
  const { key } = getEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(payload.iv, 'base64'));
  decipher.setAuthTag(Buffer.from(payload.authTag, 'base64'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(payload.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskSecret(value: string): string {
  if (!value) return '••••••••';
  return '••••••••••';
}

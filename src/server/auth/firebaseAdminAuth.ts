import { cert, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import fs from 'fs';
import path from 'path';

/**
 * وحدة المصادقة والتحقق من الصلاحيات على الخادم باستخدام Firebase Admin SDK.
 *
 * مبادئ الأمان:
 * - لا يُوثق أبداً بـ role أو tenantId أو uid القادم من جسم الطلب (request body).
 * - يُتحقق من Firebase ID Token باستخدام Firebase Admin SDK فقط.
 * - يُتحقق من دور المستخدم وملكية المستأجر (tenantId) من قاعدة البيانات الموثوقة
 *   (Firestore) باستخدام نفس منطق firestore.rules تماماً:
 *     * email_verified === true
 *     * super_admin: البريد المعتمد أو وجود سجل في admins/{uid}
 *     * tenant_admin: ownerUid في tenants/{tenantId} أو عضو active بدور tenant_admin في tenants/{tenantId}/members/{uid}
 * - رفض افتراضي (fail-closed) عند أي خطأ أو غياب بيانات أو عدم تطابق.
 * - لا يُطبع أو يُسجّل Firebase ID Token أو أي أسرار أخرى في السجلات أبداً.
 */

const SUPER_ADMIN_EMAIL = 'alhjwrywdah86@gmail.com';
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId: string;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

export interface AuthorizedWireGuardActor {
  uid: string;
  email: string;
  role: 'super_admin' | 'tenant_admin';
  tenantId: string;
}

export type WireGuardAuthResult =
  | { ok: true; actor: AuthorizedWireGuardActor }
  | { ok: false; status: 401 | 403; error: string };

export interface AuthzLookupPort {
  isAdminDocPresent(uid: string, idToken: string): Promise<boolean>;
  getTenantOwnerUid(tenantId: string, idToken: string): Promise<string | null>;
  getTenantMember(
    tenantId: string,
    uid: string,
    idToken: string
  ): Promise<{ role: string; status: string } | null>;
}

export interface AuthorizeDeps {
  verifyToken: (idToken: string) => Promise<VerifiedFirebaseUser | null>;
  lookup: AuthzLookupPort;
}

let cachedConfig: FirebaseAppletConfig | null = null;
let cachedAdminApp: App | null = null;

function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedConfig) return cachedConfig;
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Partial<FirebaseAppletConfig>;
  if (!raw.projectId || !raw.firestoreDatabaseId) {
    throw new Error('Firebase project configuration is incomplete.');
  }
  cachedConfig = {
    projectId: raw.projectId,
    firestoreDatabaseId: raw.firestoreDatabaseId,
  };
  return cachedConfig;
}

function getFirebaseAdminApp(): App {
  if (cachedAdminApp) return cachedAdminApp;
  const existing = getApps();
  if (existing.length > 0) {
    cachedAdminApp = existing[0];
    return cachedAdminApp;
  }

  const cfg = loadFirebaseAppletConfig();
  const saJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim();
  if (saJson) {
    const parsedSa = JSON.parse(saJson);
    cachedAdminApp = initializeApp({
      credential: cert(parsedSa),
      projectId: cfg.projectId,
    });
  } else {
    // في بيئات Cloud Run / AI Studio يكفي projectId للتحقق من تواقيع Firebase ID Tokens
    // باستخدام شهادات Google العامة الموثوقة دون الحاجة لمفتاح خدمة داخل المستودع.
    cachedAdminApp = initializeApp({
      projectId: cfg.projectId,
    });
  }
  return cachedAdminApp;
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (!authorizationHeader || typeof authorizationHeader !== 'string') return null;
  const parts = authorizationHeader.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0] !== 'Bearer') return null;
  const token = parts[1].trim();
  if (token.length < 20 || token.length > 4096) return null;
  return token;
}

async function verifyIdTokenWithAdminSdk(idToken: string): Promise<VerifiedFirebaseUser | null> {
  try {
    const app = getFirebaseAdminApp();
    const decoded = await getAuth(app).verifyIdToken(idToken);
    if (!decoded || typeof decoded.uid !== 'string' || !decoded.uid) {
      return null;
    }
    return {
      uid: decoded.uid,
      email: typeof decoded.email === 'string' ? decoded.email.toLowerCase() : '',
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch {
    // لا نسجّل الرمز أو تفاصيله لمنع تسريب بيانات الجلسة
    return null;
  }
}

interface FirestoreRestDoc {
  fields?: Record<string, { stringValue?: string }>;
}

function getStringField(docData: FirestoreRestDoc | null, key: string): string | null {
  const val = docData?.fields?.[key]?.stringValue;
  return typeof val === 'string' ? val : null;
}

/**
 * قراءة وثيقة Firestore عبر REST API بتمرير رمز Firebase ID Token المُتحقق منه.
 * تفرض Cloud Firestore Security Rules نفسها الصلاحيات الحقيقية على الخادم
 * عندما لا يتوفر Service Account / ADC داخل بيئة التطوير.
 */
async function readFirestoreDocViaVerifiedBearer(
  docPath: string,
  verifiedIdToken: string
): Promise<{ exists: boolean; data: FirestoreRestDoc | null }> {
  const cfg = loadFirebaseAppletConfig();
  const safePath = docPath.replace(/^\/+/, '');
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    cfg.projectId
  )}/databases/${encodeURIComponent(cfg.firestoreDatabaseId)}/documents/${safePath}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${verifiedIdToken}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (res.status === 404 || res.status === 403) {
      return { exists: false, data: null };
    }
    if (!res.ok) {
      throw new Error(`Firestore lookup failed (${res.status})`);
    }
    const data = (await res.json()) as FirestoreRestDoc;
    return { exists: true, data };
  } finally {
    clearTimeout(timer);
  }
}

const defaultLookupPort: AuthzLookupPort = {
  async isAdminDocPresent(uid: string, idToken: string): Promise<boolean> {
    if (!SAFE_ID_REGEX.test(uid)) return false;
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() || process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
      try {
        const cfg = loadFirebaseAppletConfig();
        const adminDb = getFirestore(getFirebaseAdminApp(), cfg.firestoreDatabaseId);
        const snap = await adminDb.doc(`admins/${uid}`).get();
        return snap.exists;
      } catch {
        // Fallback إلى REST API بتمرير ID Token المُتحقق منه
      }
    }
    const result = await readFirestoreDocViaVerifiedBearer(`admins/${uid}`, idToken);
    return result.exists;
  },

  async getTenantOwnerUid(tenantId: string, idToken: string): Promise<string | null> {
    if (!SAFE_ID_REGEX.test(tenantId)) return null;
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() || process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
      try {
        const cfg = loadFirebaseAppletConfig();
        const adminDb = getFirestore(getFirebaseAdminApp(), cfg.firestoreDatabaseId);
        const snap = await adminDb.doc(`tenants/${tenantId}`).get();
        if (!snap.exists) return null;
        const ownerUid = snap.get('ownerUid');
        return typeof ownerUid === 'string' ? ownerUid : null;
      } catch {
        // Fallback إلى REST API بتمرير ID Token المُتحقق منه
      }
    }
    const result = await readFirestoreDocViaVerifiedBearer(`tenants/${tenantId}`, idToken);
    return result.exists ? getStringField(result.data, 'ownerUid') : null;
  },

  async getTenantMember(
    tenantId: string,
    uid: string,
    idToken: string
  ): Promise<{ role: string; status: string } | null> {
    if (!SAFE_ID_REGEX.test(tenantId) || !SAFE_ID_REGEX.test(uid)) return null;
    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim() || process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
      try {
        const cfg = loadFirebaseAppletConfig();
        const adminDb = getFirestore(getFirebaseAdminApp(), cfg.firestoreDatabaseId);
        const snap = await adminDb.doc(`tenants/${tenantId}/members/${uid}`).get();
        if (!snap.exists) return null;
        return {
          role: String(snap.get('role') || ''),
          status: String(snap.get('status') || ''),
        };
      } catch {
        // Fallback إلى REST API بتمرير ID Token المُتحقق منه
      }
    }
    const result = await readFirestoreDocViaVerifiedBearer(
      `tenants/${tenantId}/members/${uid}`,
      idToken
    );
    if (!result.exists) return null;
    return {
      role: getStringField(result.data, 'role') || '',
      status: getStringField(result.data, 'status') || '',
    };
  },
};

export const defaultAuthorizeDeps: AuthorizeDeps = {
  verifyToken: verifyIdTokenWithAdminSdk,
  lookup: defaultLookupPort,
};

/**
 * الخطوة 1: التحقق من صحة رمز Firebase ID Token (تُرجع 401 عند الغياب أو عدم الصلاحية).
 */
export async function authenticateFirebaseRequest(
  authorizationHeader: string | undefined,
  deps: Pick<AuthorizeDeps, 'verifyToken'> = defaultAuthorizeDeps
): Promise<
  | { ok: true; user: VerifiedFirebaseUser; idToken: string }
  | { ok: false; status: 401; error: string }
> {
  const idToken = extractBearerToken(authorizationHeader);
  if (!idToken) {
    return {
      ok: false,
      status: 401,
      error: 'يجب تسجيل الدخول وتمرير رمز مصادقة Firebase صالح في ترويسة Authorization.',
    };
  }

  const user = await deps.verifyToken(idToken);
  if (!user) {
    return {
      ok: false,
      status: 401,
      error: 'رمز مصادقة Firebase غير صالح أو منتهي الصلاحية.',
    };
  }

  return { ok: true, user, idToken };
}

/**
 * الخطوة 2: التحقق من صلاحية الدور وعزل tenantId من مصدر موثوق على الخادم (Fail-Closed).
 * يسمح فقط بـ super_admin أو tenant_admin للمستأجر نفسه.
 */
export async function authorizeWireGuardTenantAction(
  user: VerifiedFirebaseUser,
  idToken: string,
  targetTenantId: string,
  deps: Pick<AuthorizeDeps, 'lookup'> = defaultAuthorizeDeps
): Promise<WireGuardAuthResult> {
  if (!user.emailVerified) {
    return {
      ok: false,
      status: 403,
      error: 'تم الرفض: يجب توثيق البريد الإلكتروني للحساب قبل إدارة أنفاق WireGuard.',
    };
  }

  if (!SAFE_ID_REGEX.test(targetTenantId)) {
    return {
      ok: false,
      status: 403,
      error: 'تم الرفض: معرّف المستأجر (tenantId) غير صالح.',
    };
  }

  try {
    // 1. التحقق من دور Super Admin من البريد المعتمد أو مجموعة admins الموثوقة
    if (user.email.toLowerCase() === SUPER_ADMIN_EMAIL) {
      return {
        ok: true,
        actor: {
          uid: user.uid,
          email: user.email,
          role: 'super_admin',
          tenantId: targetTenantId,
        },
      };
    }

    const isAdminDoc = await deps.lookup.isAdminDocPresent(user.uid, idToken);
    if (isAdminDoc) {
      return {
        ok: true,
        actor: {
          uid: user.uid,
          email: user.email,
          role: 'super_admin',
          tenantId: targetTenantId,
        },
      };
    }

    // 2. التحقق من مالك المستأجر (Owner) أو عضو tenant_admin نشط لنفس tenantId فقط
    const ownerUid = await deps.lookup.getTenantOwnerUid(targetTenantId, idToken);
    if (ownerUid && ownerUid === user.uid) {
      return {
        ok: true,
        actor: {
          uid: user.uid,
          email: user.email,
          role: 'tenant_admin',
          tenantId: targetTenantId,
        },
      };
    }

    const member = await deps.lookup.getTenantMember(targetTenantId, user.uid, idToken);
    if (member && member.status === 'active' && member.role === 'tenant_admin') {
      return {
        ok: true,
        actor: {
          uid: user.uid,
          email: user.email,
          role: 'tenant_admin',
          tenantId: targetTenantId,
        },
      };
    }

    return {
      ok: false,
      status: 403,
      error: 'تم الرفض: لا تملك صلاحية super_admin أو tenant_admin لإدارة أنفاق هذا المستأجر.',
    };
  } catch {
    // رفض افتراضي صارم عند تعذر التحقق من الصلاحيات (Fail-Closed)
    return {
      ok: false,
      status: 403,
      error: 'تم الرفض الافتراضي: تعذّر التحقق الموثوق من صلاحيات إدارة أنفاق WireGuard.',
    };
  }
}

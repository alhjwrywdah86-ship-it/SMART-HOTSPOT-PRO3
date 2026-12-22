import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { BLUEPRINT_LIMITS } from './firestoreService';

export interface CloudPortalSettings {
  id: string;
  tenantId: string;
  networkId: string;
  displayName: string;
  welcomeTitle: string;
  subtitle: string;
  primaryColor: string;
  backgroundStyle: 'obsidian_gold' | 'carbon_matte' | 'minimal_dark';
  requirePasswordField: boolean;
  contactPhone: string;
  supportUrl: string;
  termsText: string;
  instructionsText: string;
  socialLink: string;
}

function clip(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

export async function listCloudPortalSettings(tenantId: string): Promise<CloudPortalSettings[]> {
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'portalSettings'),
      where('tenantId', '==', tenantId),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const style = data.backgroundStyle;
      return {
        id: d.id,
        tenantId: String(data.tenantId || tenantId),
        networkId: String(data.networkId || 'net_main'),
        displayName: String(data.displayName || 'SMART-HOTSPOT-PRO'),
        welcomeTitle: String(data.welcomeTitle || 'مرحباً بك في الشبكة'),
        subtitle: String(data.subtitle || ''),
        primaryColor: String(data.primaryColor || '#D4AF37'),
        backgroundStyle:
          style === 'carbon_matte' || style === 'minimal_dark' ? style : 'obsidian_gold',
        requirePasswordField: Boolean(data.requirePasswordField),
        contactPhone: String(data.contactPhone || ''),
        supportUrl: String(data.supportUrl || ''),
        termsText: String(data.termsText || ''),
        instructionsText: String(data.instructionsText || ''),
        socialLink: String(data.socialLink || ''),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/portalSettings`);
  }
}

export async function saveCloudPortalSettings(
  actor: User,
  tenantId: string,
  portalId: string | null,
  input: Omit<CloudPortalSettings, 'id' | 'tenantId'>
): Promise<CloudPortalSettings> {
  const targetId = portalId || `prt_${Date.now().toString(36)}`;
  const validHex = /^#[0-9a-fA-F]{6}$/.test(input.primaryColor) ? input.primaryColor : '#D4AF37';
  const payload = {
    displayName: clip(input.displayName || 'SMART-HOTSPOT-PRO', 120),
    welcomeTitle: clip(input.welcomeTitle || 'مرحباً بك في الشبكة', 160),
    subtitle: clip(input.subtitle || '', 240),
    primaryColor: validHex,
    backgroundStyle: input.backgroundStyle,
    requirePasswordField: Boolean(input.requirePasswordField),
    contactPhone: clip(input.contactPhone || '', 40),
    supportUrl: clip(input.supportUrl || '', 300),
    termsText: clip(input.termsText || '', 600),
    instructionsText: clip(input.instructionsText || '', 600),
    socialLink: clip(input.socialLink || '', 300),
    updatedAt: serverTimestamp(),
  };

  try {
    const ref = doc(db, 'tenants', tenantId, 'portalSettings', targetId);
    if (portalId) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        tenantId,
        networkId: input.networkId || 'net_main',
        ...payload,
      });
    }
    await setDoc(doc(db, 'tenants', tenantId, 'auditLogs', `log_prt_${Date.now().toString(36)}`), {
      tenantId,
      actorUid: actor.uid,
      actorName: clip(actor.displayName || actor.email || 'مدير العميل', BLUEPRINT_LIMITS.NAME_MAX),
      actorRole: 'tenant_admin',
      action: 'تحديث إعدادات بوابة الدخول (Captive Portal)',
      targetType: 'portalSettings',
      targetLabel: targetId,
      severity: 'info',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/portalSettings/${targetId}`);
  }

  return {
    id: targetId,
    tenantId,
    networkId: input.networkId || 'net_main',
    displayName: payload.displayName,
    welcomeTitle: payload.welcomeTitle,
    subtitle: payload.subtitle,
    primaryColor: payload.primaryColor,
    backgroundStyle: payload.backgroundStyle,
    requirePasswordField: payload.requirePasswordField,
    contactPhone: payload.contactPhone,
    supportUrl: payload.supportUrl,
    termsText: payload.termsText,
    instructionsText: payload.instructionsText,
    socialLink: payload.socialLink,
  };
}

/**
 * توليد ملف login.html آمن للتكامل مع MikroTik Hotspot External Login.
 * يمرّر معاملات RouterOS الرسمية بدون تجاوز مصادقة MikroTik.
 */
export function generateMikroTikExternalLoginHtml(params: {
  externalPortalUrl: string;
  tenantId: string;
  networkId: string;
  brandName: string;
}): string {
  const safeUrl = params.externalPortalUrl.replace(/["'<>]/g, '');
  const safeTenant = params.tenantId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeNet = params.networkId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeBrand = params.brandName.replace(/[<>]/g, '');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeBrand} — توجيه لبوابة الدخول</title>
</head>
<body style="background:#0A0A0C;color:#F4F4F5;font-family:sans-serif;text-align:center;padding:40px;">
  <h2>جاري تحويلك إلى بوابة ${safeBrand}...</h2>
  <form id="redirect" action="${safeUrl}" method="get">
    <input type="hidden" name="tenant" value="${safeTenant}" />
    <input type="hidden" name="network" value="${safeNet}" />
    <input type="hidden" name="mac" value="$(mac)" />
    <input type="hidden" name="ip" value="$(ip)" />
    <input type="hidden" name="username" value="$(username)" />
    <input type="hidden" name="link-login" value="$(link-login-only)" />
    <input type="hidden" name="link-orig" value="$(link-orig)" />
    <input type="hidden" name="error" value="$(error)" />
    <noscript>
      <button type="submit" style="padding:10px 20px;background:#D4AF37;border:0;border-radius:8px;color:#0A0A0C;font-weight:bold;">
        المتابعة إلى صفحة تسجيل الدخول
      </button>
    </noscript>
  </form>
  <script>document.getElementById('redirect').submit();</script>
</body>
</html>`;
}

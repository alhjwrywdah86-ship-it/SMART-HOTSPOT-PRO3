import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { LicenseType, TenantStatus } from '../types/domain';

/**
 * ثوابت التحقق المتزامنة مع firebase-blueprint.json و firestore.rules
 */
export const BLUEPRINT_LIMITS = {
  NAME_MAX: 120,
  BRAND_MAX: 100,
  EMAIL_MAX: 200,
  PHONE_MAX: 40,
  NOTES_MAX: 500,
  CODE_MAX: 32,
  RATE_LIMIT_PATTERN: /^[0-9]+([kKmMgG])?\/[0-9]+([kKmMgG])?$/,
  HEX_COLOR_PATTERN: /^#[0-9a-fA-F]{6}$/,
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
};

export const SUPER_ADMIN_EMAIL = 'alhjwrywdah86@gmail.com';

function clip(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function safeId(raw: string, fallback: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
  return cleaned.length >= 1 ? cleaned : fallback;
}

export interface CloudUserProfile {
  uid: string;
  tenantId: string | null;
  fullName: string;
  role: 'super_admin' | 'tenant_admin' | 'operator' | 'subscriber';
  status: 'active' | 'suspended';
}

export interface CloudTenantSummary {
  id: string;
  name: string;
  brandName: string;
  ownerUid: string;
  licenseType: LicenseType;
  planId: string;
  status: TenantStatus;
  primaryColor: string;
  subscriptionStart?: string;
  subscriptionEnd?: string;
  contactPhone?: string;
  contactEmail?: string;
  notes?: string;
  counts?: {
    networks: number;
    routers: number;
    cards: number;
    packages: number;
  };
}

export async function ensureCloudUserIdentity(user: User): Promise<CloudUserProfile> {
  const profilePath = `userProfiles/${user.uid}`;
  const privatePath = `userPrivate/${user.uid}`;

  let profile: CloudUserProfile | null = null;
  try {
    const snap = await getDoc(doc(db, 'userProfiles', user.uid));
    if (snap.exists()) {
      const data = snap.data();
      profile = {
        uid: user.uid,
        tenantId: typeof data.tenantId === 'string' ? data.tenantId : null,
        fullName: String(data.fullName || user.displayName || 'مستخدم جديد'),
        role: (data.role as CloudUserProfile['role']) || 'subscriber',
        status: (data.status as CloudUserProfile['status']) || 'active',
      };
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  if (!profile) {
    const fullName = clip(user.displayName || user.email?.split('@')[0] || 'مستخدم جديد', BLUEPRINT_LIMITS.NAME_MAX);
    const email = clip(user.email || '', BLUEPRINT_LIMITS.EMAIL_MAX);
    const batch = writeBatch(db);

    // إنشاء ملف الهوية بدور subscriber مبدئياً (يُمنع التصعيد الذاتي للصلاحيات في قواعد الأمان)
    batch.set(doc(db, 'userProfiles', user.uid), {
      uid: user.uid,
      fullName,
      role: 'subscriber',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (email) {
      batch.set(doc(db, 'userPrivate', user.uid), {
        uid: user.uid,
        email,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      profile = {
        uid: user.uid,
        tenantId: null,
        fullName,
        role: 'subscriber',
        status: 'active',
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${profilePath} + ${privatePath}`);
    }
  }

  // التحقق الفعلي من حالة Super Admin عبر البريد الموثق
  if (user.emailVerified && user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
    return { ...profile, role: 'super_admin' };
  }

  return profile;
}

export async function listCloudTenants(user: User, isSuperAdmin: boolean): Promise<CloudTenantSummary[]> {
  const path = 'tenants';
  try {
    const q = isSuperAdmin
      ? query(collection(db, path), limit(25))
      : query(collection(db, path), where('ownerUid', '==', user.uid), limit(10));

    const snap = await getDocs(q);
    const results: CloudTenantSummary[] = [];

    for (const d of snap.docs) {
      const data = d.data();
      let counts: CloudTenantSummary['counts'] = undefined;
      try {
        const [netCnt, rtrCnt, cardCnt, pkgCnt] = await Promise.all([
          getCountFromServer(collection(db, 'tenants', d.id, 'networks')),
          getCountFromServer(collection(db, 'tenants', d.id, 'routers')),
          getCountFromServer(collection(db, 'tenants', d.id, 'hotspotCards')),
          getCountFromServer(collection(db, 'tenants', d.id, 'packages')),
        ]);
        counts = {
          networks: netCnt.data().count,
          routers: rtrCnt.data().count,
          cards: cardCnt.data().count,
          packages: pkgCnt.data().count,
        };
      } catch {
        // الموظف أو Super Admin قد لا يملكون قراءة بعض العدّادات الفرعية — نُكمل بأمان
      }

      results.push({
        id: d.id,
        name: String(data.name || d.id),
        brandName: String(data.brandName || data.name || d.id),
        ownerUid: String(data.ownerUid || ''),
        licenseType: (data.licenseType as LicenseType) || 'saas_cloud',
        planId: String(data.planId || 'plan_starter'),
        status: (data.status as TenantStatus) || 'active',
        primaryColor: String(data.primaryColor || '#D4AF37'),
        subscriptionStart: typeof data.subscriptionStart === 'string' ? data.subscriptionStart : undefined,
        subscriptionEnd: typeof data.subscriptionEnd === 'string' ? data.subscriptionEnd : undefined,
        contactPhone: typeof data.contactPhone === 'string' ? data.contactPhone : undefined,
        contactEmail: typeof data.contactEmail === 'string' ? data.contactEmail : undefined,
        notes: typeof data.notes === 'string' ? data.notes : undefined,
        counts,
      });
    }
    return results;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * إنشاء مساحة عمل عميل حقيقية في Firestore بإجراء صريح من المستخدم (<= 5 مستندات)
 */
export async function bootstrapCloudTenantWorkspace(
  user: User,
  input: { name: string; brandName: string; licenseType: LicenseType }
): Promise<CloudTenantSummary> {
  const tenantId = safeId(`tenant_${user.uid.slice(0, 6)}_${Date.now().toString(36)}`, 'tenant_main');
  const networkId = `net_main_${Date.now().toString(36)}`;
  const packageId = `pkg_24h_${Date.now().toString(36)}`;
  const portalId = `prt_main_${Date.now().toString(36)}`;
  const logId = `log_init_${Date.now().toString(36)}`;

  const cleanName = clip(input.name || 'شبكتي السحابية', BLUEPRINT_LIMITS.NAME_MAX);
  const cleanBrand = clip(input.brandName || cleanName, BLUEPRINT_LIMITS.BRAND_MAX);

  const batch = writeBatch(db);

  // 1. مستند العميل الرئيسي
  batch.set(doc(db, 'tenants', tenantId), {
    name: cleanName,
    brandName: cleanBrand,
    ownerUid: user.uid,
    licenseType: input.licenseType,
    planId: 'plan_starter',
    status: 'active',
    subscriptionStart: new Date().toISOString().slice(0, 10),
    subscriptionEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    primaryColor: '#D4AF37',
    contactEmail: clip(user.email || '', BLUEPRINT_LIMITS.EMAIL_MAX),
    notes: 'مساحة عمل حقيقية أُنشئت في المرحلة 2 عبر Firebase Cloud Firestore.',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 2. الشبكة الافتراضية الأولى
  batch.set(doc(db, 'tenants', tenantId, 'networks', networkId), {
    tenantId,
    name: `الشبكة الرئيسية - ${cleanBrand}`,
    code: 'MAIN-01',
    description: 'الشبكة الأساسية المعزولة في قاعدة بيانات Firestore.',
    location: 'الموقع الرئيسي',
    routerId: null,
    status: 'active',
    connectionInstructions: `اتصل بشبكة ${cleanBrand} ثم أدخل رقم الكرت في صفحة الدخول.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 3. باقة سرعة نموذجية واحدة متوافقة مع Rate Limit
  batch.set(doc(db, 'tenants', tenantId, 'packages', packageId), {
    tenantId,
    networkId,
    name: 'باقة يوم كامل (4M)',
    priceUsd: 2,
    downloadLimit: '4M',
    uploadLimit: '2M',
    rateLimit: '2M/4M',
    userProfileName: 'hs_24h_4m',
    durationHours: 24,
    dataLimitMb: 4096,
    sharedUsers: 1,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 4. إعدادات بوابة الدخول الأولى
  batch.set(doc(db, 'tenants', tenantId, 'portalSettings', portalId), {
    tenantId,
    networkId,
    displayName: cleanBrand,
    welcomeTitle: `مرحباً بك في ${cleanBrand}`,
    subtitle: 'أدخل رقم الكرت للاتصال بالإنترنت',
    primaryColor: '#D4AF37',
    backgroundStyle: 'obsidian_gold',
    requirePasswordField: false,
    contactPhone: '',
    supportUrl: 'https://example.com/support',
    termsText: 'الاستخدام مخصص لجهاز واحد وفق شروط الشبكة.',
    instructionsText: 'عند انتهاء الكرت، تواصل مع الإدارة لتجديد الاشتراك.',
    socialLink: '',
    updatedAt: serverTimestamp(),
  });

  // 5. سجل Audit Log أولي غير قابل للتعديل
  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', logId), {
    tenantId,
    actorUid: user.uid,
    actorName: clip(user.displayName || user.email || 'مدير العميل', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'tenant_admin',
    action: 'تأسيس مساحة عمل سحابية معزولة على Cloud Firestore',
    targetType: 'tenants',
    targetLabel: cleanName,
    severity: 'security',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}`);
  }

  return {
    id: tenantId,
    name: cleanName,
    brandName: cleanBrand,
    ownerUid: user.uid,
    licenseType: input.licenseType,
    planId: 'plan_starter',
    status: 'active',
    primaryColor: '#D4AF37',
    counts: { networks: 1, routers: 0, cards: 0, packages: 1 },
  };
}

export async function createCloudAuditNote(
  user: User,
  tenantId: string,
  actionText: string,
  targetLabel: string
) {
  const logId = `log_${Date.now().toString(36)}`;
  const path = `tenants/${tenantId}/auditLogs/${logId}`;
  try {
    await setDoc(doc(db, 'tenants', tenantId, 'auditLogs', logId), {
      tenantId,
      actorUid: user.uid,
      actorName: clip(user.displayName || user.email || 'مستخدم', BLUEPRINT_LIMITS.NAME_MAX),
      actorRole: 'tenant_admin',
      action: clip(actionText, 240),
      targetType: 'system',
      targetLabel: clip(targetLabel, 160),
      severity: 'info',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadCloudTenantSummaryData(tenantId: string) {
  try {
    const [networksSnap, packagesSnap, cardsSnap, logsSnap] = await Promise.all([
      getDocs(query(collection(db, 'tenants', tenantId, 'networks'), where('tenantId', '==', tenantId), limit(25))),
      getDocs(query(collection(db, 'tenants', tenantId, 'packages'), where('tenantId', '==', tenantId), limit(25))),
      getDocs(query(collection(db, 'tenants', tenantId, 'hotspotCards'), where('tenantId', '==', tenantId), limit(50))),
      getDocs(query(collection(db, 'tenants', tenantId, 'auditLogs'), where('tenantId', '==', tenantId), limit(20))),
    ]);

    return {
      networks: networksSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      packages: packagesSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      cards: cardsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
      logs: logsSnap.docs.map((d) => ({ id: d.id, ...d.data() })),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}`);
  }
}

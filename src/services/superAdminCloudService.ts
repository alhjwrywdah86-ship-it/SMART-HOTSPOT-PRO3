import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { LicenseType, Plan, PlatformDatabase, TenantStatus } from '../types/domain';
import { BLUEPRINT_LIMITS, type CloudTenantSummary } from './firestoreService';

export interface CloudPlatformAuditLog {
  id: string;
  tenantId: string | null;
  actorUid: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetLabel: string;
  severity: 'info' | 'warning' | 'security';
  createdAt?: string;
}

export interface CloudSubscriptionItem {
  id: string;
  tenantId: string;
  planId: string;
  licenseType: LicenseType;
  amountUsd: number;
  paymentMethod: 'manual_transfer';
  transferReference: string;
  verificationStatus: 'pending_review' | 'verified' | 'rejected';
  startDate?: string;
  endDate?: string;
}

function clip(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function formatTs(value: unknown): string | undefined {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof value === 'string' ? value : undefined;
}

export async function listCloudPlans(): Promise<Plan[]> {
  try {
    const snap = await getDocs(query(collection(db, 'plans'), limit(25)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        nameAr: String(data.nameAr || d.id),
        targetAudience: String(data.targetAudience || ''),
        monthlyPriceUsd: Number(data.monthlyPriceUsd || 0),
        durationMonths: Number(data.durationMonths || 1),
        maxNetworks: Number(data.maxNetworks || 1),
        maxRouters: Number(data.maxRouters || 1),
        maxStaff: Number(data.maxStaff || 1),
        maxCardsPerMonth: Number(data.maxCardsPerMonth || 1000),
        features: [],
        active: Boolean(data.active),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'plans');
  }
}

export async function createCloudPlan(
  actor: User,
  input: {
    nameAr: string;
    targetAudience: string;
    monthlyPriceUsd: number;
    durationMonths: number;
    maxNetworks: number;
    maxRouters: number;
    maxStaff: number;
    maxCardsPerMonth: number;
  }
): Promise<Plan> {
  const planId = `plan_${Date.now().toString(36)}`;
  const logId = `log_pln_${Date.now().toString(36)}`;
  const batch = writeBatch(db);

  batch.set(doc(db, 'plans', planId), {
    nameAr: clip(input.nameAr, 100),
    targetAudience: clip(input.targetAudience, 200),
    monthlyPriceUsd: Math.max(0, Number(input.monthlyPriceUsd) || 0),
    durationMonths: Math.max(1, Math.floor(Number(input.durationMonths) || 1)),
    maxNetworks: Math.max(1, Math.floor(Number(input.maxNetworks) || 1)),
    maxRouters: Math.max(1, Math.floor(Number(input.maxRouters) || 1)),
    maxStaff: Math.max(1, Math.floor(Number(input.maxStaff) || 1)),
    maxCardsPerMonth: Math.max(1, Math.floor(Number(input.maxCardsPerMonth) || 1000)),
    active: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'platformAuditLogs', logId), {
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'Super Admin', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'super_admin',
    action: `إنشاء خطة اشتراك جديدة: ${clip(input.nameAr, 100)}`,
    targetType: 'plans',
    targetLabel: planId,
    severity: 'info',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `plans/${planId}`);
  }

  return {
    id: planId,
    ...input,
    features: [],
    active: true,
  };
}

export async function createCloudTenantAsSuperAdmin(
  actor: User,
  input: {
    name: string;
    brandName: string;
    licenseType: LicenseType;
    planId: string;
    subscriptionStart: string;
    subscriptionEnd: string;
    contactEmail: string;
    contactPhone: string;
    notes: string;
  }
): Promise<CloudTenantSummary> {
  const tenantId = `tenant_${Date.now().toString(36)}`;
  const networkId = `net_${Date.now().toString(36)}`;
  const portalId = `prt_${Date.now().toString(36)}`;
  const logId = `log_tnt_${Date.now().toString(36)}`;

  const cleanName = clip(input.name, BLUEPRINT_LIMITS.NAME_MAX);
  const cleanBrand = clip(input.brandName || input.name, BLUEPRINT_LIMITS.BRAND_MAX);

  const batch = writeBatch(db);
  batch.set(doc(db, 'tenants', tenantId), {
    name: cleanName,
    brandName: cleanBrand,
    ownerUid: actor.uid,
    licenseType: input.licenseType,
    planId: input.planId || 'plan_starter',
    status: 'active',
    subscriptionStart: clip(input.subscriptionStart, 32),
    subscriptionEnd: clip(input.subscriptionEnd, 32),
    primaryColor: '#D4AF37',
    contactPhone: clip(input.contactPhone, BLUEPRINT_LIMITS.PHONE_MAX),
    contactEmail: clip(input.contactEmail, BLUEPRINT_LIMITS.EMAIL_MAX),
    notes: clip(input.notes, BLUEPRINT_LIMITS.NOTES_MAX),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'tenants', tenantId, 'networks', networkId), {
    tenantId,
    name: `الشبكة الرئيسية - ${cleanBrand}`,
    code: 'MAIN-01',
    description: 'شبكة افتراضية أنشأها مالك النظام.',
    location: 'الموقع الرئيسي',
    routerId: null,
    status: 'active',
    connectionInstructions: `اتصل بشبكة ${cleanBrand} وأدخل رقم الكرت.`,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'tenants', tenantId, 'portalSettings', portalId), {
    tenantId,
    networkId,
    displayName: cleanBrand,
    welcomeTitle: `مرحباً بك في ${cleanBrand}`,
    subtitle: 'أدخل رقم الكرت للاتصال بالإنترنت',
    primaryColor: '#D4AF37',
    backgroundStyle: 'obsidian_gold',
    requirePasswordField: false,
    contactPhone: clip(input.contactPhone, BLUEPRINT_LIMITS.PHONE_MAX),
    supportUrl: 'https://example.com/support',
    termsText: 'الاستخدام مخصص لجهاز واحد فقط.',
    instructionsText: 'عند انتهاء الكرت، تواصل مع الإدارة للتجديد.',
    socialLink: '',
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'platformAuditLogs', logId), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'Super Admin', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'super_admin',
    action: 'إنشاء عميل جديد من لوحة Super Admin',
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
    ownerUid: actor.uid,
    licenseType: input.licenseType,
    planId: input.planId || 'plan_starter',
    status: 'active' as TenantStatus,
    primaryColor: '#D4AF37',
    subscriptionStart: input.subscriptionStart,
    subscriptionEnd: input.subscriptionEnd,
    contactEmail: input.contactEmail,
    contactPhone: input.contactPhone,
    notes: input.notes,
    counts: { networks: 1, routers: 0, cards: 0, packages: 0 },
  };
}

export async function listPlatformAuditLogs(): Promise<CloudPlatformAuditLog[]> {
  try {
    const snap = await getDocs(query(collection(db, 'platformAuditLogs'), limit(40)));
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          tenantId: typeof data.tenantId === 'string' ? data.tenantId : null,
          actorUid: String(data.actorUid || ''),
          actorName: String(data.actorName || ''),
          actorRole: String(data.actorRole || ''),
          action: String(data.action || ''),
          targetType: String(data.targetType || ''),
          targetLabel: String(data.targetLabel || ''),
          severity: (data.severity as CloudPlatformAuditLog['severity']) || 'info',
          createdAt: formatTs(data.createdAt),
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'platformAuditLogs');
  }
}

export async function getCloudSystemSettings(): Promise<PlatformDatabase['systemSettings'] | null> {
  try {
    const snap = await getDoc(doc(db, 'systemSettings', 'global'));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      productName: String(data.productName || 'SMART-HOTSPOT-PRO'),
      supportEmail: String(data.supportEmail || ''),
      supportPhone: String(data.supportPhone || ''),
      defaultLicenseNote: String(data.defaultLicenseNote || ''),
      allowManualTransferProof: Boolean(data.allowManualTransferProof),
      runtimeMode: 'DEMO_MODE',
      phase: Number(data.phase || 4),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'systemSettings/global');
  }
}

export async function saveCloudSystemSettings(
  actor: User,
  input: {
    productName: string;
    supportEmail: string;
    supportPhone: string;
    defaultLicenseNote: string;
    phase?: number;
  }
): Promise<void> {
  const path = 'systemSettings/global';
  const ref = doc(db, 'systemSettings', 'global');
  try {
    const snap = await getDoc(ref);
    const payload = {
      productName: clip(input.productName, 80),
      supportEmail: clip(input.supportEmail, 200),
      supportPhone: clip(input.supportPhone, 40),
      defaultLicenseNote: clip(input.defaultLicenseNote, 500),
      allowManualTransferProof: true,
      runtimeMode: 'DEMO_MODE',
      phase: input.phase ?? 4,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
    await setDoc(doc(db, 'platformAuditLogs', `log_sys_${Date.now().toString(36)}`), {
      actorUid: actor.uid,
      actorName: clip(actor.displayName || actor.email || 'Super Admin', BLUEPRINT_LIMITS.NAME_MAX),
      actorRole: 'super_admin',
      action: 'تحديث إعدادات النظام العامة في Cloud Firestore',
      targetType: 'systemSettings',
      targetLabel: 'global',
      severity: 'info',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listTenantSubscriptions(tenantId: string): Promise<CloudSubscriptionItem[]> {
  try {
    const snap = await getDocs(query(collection(db, 'tenants', tenantId, 'subscriptions'), limit(20)));
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        tenantId: String(data.tenantId || tenantId),
        planId: String(data.planId || ''),
        licenseType: (data.licenseType as LicenseType) || 'saas_cloud',
        amountUsd: Number(data.amountUsd || 0),
        paymentMethod: 'manual_transfer',
        transferReference: String(data.transferReference || ''),
        verificationStatus:
          (data.verificationStatus as CloudSubscriptionItem['verificationStatus']) || 'pending_review',
        startDate: typeof data.startDate === 'string' ? data.startDate : undefined,
        endDate: typeof data.endDate === 'string' ? data.endDate : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/subscriptions`);
  }
}

export async function reviewCloudSubscriptionTransfer(
  actor: User,
  tenantId: string,
  subscriptionId: string,
  status: 'verified' | 'rejected'
): Promise<void> {
  const path = `tenants/${tenantId}/subscriptions/${subscriptionId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenantId, 'subscriptions', subscriptionId), {
      verificationStatus: status,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'platformAuditLogs', `log_trf_${Date.now().toString(36)}`), {
      tenantId,
      actorUid: actor.uid,
      actorName: clip(actor.displayName || actor.email || 'Super Admin', BLUEPRINT_LIMITS.NAME_MAX),
      actorRole: 'super_admin',
      action: status === 'verified' ? 'اعتماد إثبات تحويل يدوي' : 'رفض إثبات تحويل يدوي',
      targetType: 'subscriptions',
      targetLabel: subscriptionId,
      severity: 'security',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

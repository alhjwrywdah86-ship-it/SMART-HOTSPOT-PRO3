import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { CardStatus, SyncStatus } from '../types/domain';
import { generateRandomCode } from '../utils/formatters';
import { BLUEPRINT_LIMITS } from './firestoreService';

export interface CloudPackage {
  id: string;
  tenantId: string;
  networkId: string;
  name: string;
  priceUsd: number;
  downloadLimit: string;
  uploadLimit: string;
  rateLimit: string;
  userProfileName: string;
  durationHours: number;
  dataLimitMb: number;
  sharedUsers: number;
  status: 'active' | 'inactive';
}

export interface CloudHotspotCard {
  id: string;
  tenantId: string;
  networkId: string;
  packageId: string;
  code: string;
  hasPassword: boolean;
  passwordHintMasked: string;
  priceUsd: number;
  rateLimit: string;
  durationHours: number;
  dataLimitMb: number;
  status: CardStatus;
  syncStatus: SyncStatus;
  batchId: string;
  createdAt?: string;
}

export interface CloudSubscriber {
  id: string;
  tenantId: string;
  networkId: string;
  username: string;
  cardCode: string;
  packageId: string;
  status: 'active' | 'suspended' | 'expired';
  consumedMb: number;
  updatedAt?: string;
}

export interface CloudSession {
  id: string;
  tenantId: string;
  networkId: string;
  subscriberId: string;
  username: string;
  ipAddress: string;
  macAddress: string;
  uptimeLabel: string;
  rxMb: number;
  txMb: number;
  status: 'active_demo' | 'disconnected';
  updatedAt?: string;
}

function clip(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function toIso(value: unknown): string | undefined {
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

/* ==================== PACKAGES ==================== */
export async function listCloudPackages(tenantId: string): Promise<CloudPackage[]> {
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'packages'),
      where('tenantId', '==', tenantId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        tenantId: String(data.tenantId || tenantId),
        networkId: String(data.networkId || ''),
        name: String(data.name || d.id),
        priceUsd: Number(data.priceUsd || 0),
        downloadLimit: String(data.downloadLimit || ''),
        uploadLimit: String(data.uploadLimit || ''),
        rateLimit: String(data.rateLimit || '2M/4M'),
        userProfileName: String(data.userProfileName || 'hs_default'),
        durationHours: Number(data.durationHours || 24),
        dataLimitMb: Number(data.dataLimitMb || 0),
        sharedUsers: Number(data.sharedUsers || 1),
        status: data.status === 'inactive' ? 'inactive' : 'active',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/packages`);
  }
}

export async function createCloudPackage(
  actor: User,
  tenantId: string,
  input: {
    networkId: string;
    name: string;
    priceUsd: number;
    uploadLimit: string;
    downloadLimit: string;
    rateLimit: string;
    userProfileName: string;
    durationHours: number;
    dataLimitMb: number;
    sharedUsers: number;
  }
): Promise<CloudPackage> {
  const packageId = `pkg_${Date.now().toString(36)}`;
  const logId = `log_pkg_${Date.now().toString(36)}`;
  const cleanName = clip(input.name, BLUEPRINT_LIMITS.NAME_MAX);
  const cleanProfile = clip(input.userProfileName.replace(/\s+/g, '_'), 64) || 'hs_profile';
  const cleanRate = clip(input.rateLimit.toUpperCase(), 32);

  const batch = writeBatch(db);
  batch.set(doc(db, 'tenants', tenantId, 'packages', packageId), {
    tenantId,
    networkId: input.networkId,
    name: cleanName,
    priceUsd: Math.max(0, Number(input.priceUsd) || 0),
    downloadLimit: clip(input.downloadLimit.toUpperCase(), 16),
    uploadLimit: clip(input.uploadLimit.toUpperCase(), 16),
    rateLimit: cleanRate,
    userProfileName: cleanProfile,
    durationHours: Math.max(1, Math.floor(Number(input.durationHours) || 1)),
    dataLimitMb: Math.max(0, Math.floor(Number(input.dataLimitMb) || 0)),
    sharedUsers: Math.min(10, Math.max(1, Math.floor(Number(input.sharedUsers) || 1))),
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', logId), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'مدير العميل', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'tenant_admin',
    action: `إضافة باقة سرعة جديدة: ${cleanName} (${cleanRate})`,
    targetType: 'packages',
    targetLabel: cleanProfile,
    severity: 'info',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/packages/${packageId}`);
  }

  return {
    id: packageId,
    tenantId,
    networkId: input.networkId,
    name: cleanName,
    priceUsd: Math.max(0, Number(input.priceUsd) || 0),
    downloadLimit: clip(input.downloadLimit.toUpperCase(), 16),
    uploadLimit: clip(input.uploadLimit.toUpperCase(), 16),
    rateLimit: cleanRate,
    userProfileName: cleanProfile,
    durationHours: Math.max(1, Math.floor(Number(input.durationHours) || 1)),
    dataLimitMb: Math.max(0, Math.floor(Number(input.dataLimitMb) || 0)),
    sharedUsers: Math.min(10, Math.max(1, Math.floor(Number(input.sharedUsers) || 1))),
    status: 'active',
  };
}

export async function toggleCloudPackageStatus(
  tenantId: string,
  packageId: string,
  nextStatus: 'active' | 'inactive'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'tenants', tenantId, 'packages', packageId), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${tenantId}/packages/${packageId}`);
  }
}

/* ==================== HOTSPOT CARDS ==================== */
export async function listCloudCards(tenantId: string): Promise<CloudHotspotCard[]> {
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'hotspotCards'),
      where('tenantId', '==', tenantId),
      limit(150)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          tenantId: String(data.tenantId || tenantId),
          networkId: String(data.networkId || ''),
          packageId: String(data.packageId || ''),
          code: String(data.code || ''),
          hasPassword: Boolean(data.hasPassword),
          passwordHintMasked: String(data.passwordHintMasked || 'بدون كلمة مرور'),
          priceUsd: Number(data.priceUsd || 0),
          rateLimit: String(data.rateLimit || '2M/4M'),
          durationHours: Number(data.durationHours || 24),
          dataLimitMb: Number(data.dataLimitMb || 0),
          status: (data.status as CardStatus) || 'new',
          syncStatus: (data.syncStatus as SyncStatus) || 'pending_demo',
          batchId: String(data.batchId || ''),
          createdAt: toIso(data.createdAt),
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/hotspotCards`);
  }
}

export async function createCloudCardBatch(
  actor: User,
  tenantId: string,
  pkg: CloudPackage,
  input: {
    networkId: string;
    count: number;
    prefix: string;
    codeLength: number;
    withPassword: boolean;
  }
): Promise<CloudHotspotCard[]> {
  const safeCount = Math.min(50, Math.max(1, Math.floor(Number(input.count) || 1)));
  const batchId = `B-${Date.now().toString(36).toUpperCase().slice(-6)}`;
  const cleanPrefix = input.prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const codeLen = Math.min(12, Math.max(4, Math.floor(Number(input.codeLength) || 6)));

  const created: CloudHotspotCard[] = [];
  const batch = writeBatch(db);

  for (let i = 0; i < safeCount; i += 1) {
    const cardId = `crd_${Date.now().toString(36)}_${i}`;
    const rawRand = generateRandomCode('', codeLen);
    const code = (cleanPrefix ? `${cleanPrefix}-${rawRand}` : rawRand).slice(0, 32);
    const hint = input.withPassword ? 'كلمة مرور مفعلة' : 'بدون كلمة مرور';

    batch.set(doc(db, 'tenants', tenantId, 'hotspotCards', cardId), {
      tenantId,
      networkId: input.networkId || pkg.networkId,
      packageId: pkg.id,
      code,
      hasPassword: input.withPassword,
      passwordHintMasked: hint,
      priceUsd: pkg.priceUsd,
      rateLimit: pkg.rateLimit,
      durationHours: Math.max(1, Math.floor(pkg.durationHours)),
      dataLimitMb: Math.max(0, Math.floor(pkg.dataLimitMb)),
      status: 'new',
      syncStatus: 'pending_demo',
      batchId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    created.push({
      id: cardId,
      tenantId,
      networkId: input.networkId || pkg.networkId,
      packageId: pkg.id,
      code,
      hasPassword: input.withPassword,
      passwordHintMasked: hint,
      priceUsd: pkg.priceUsd,
      rateLimit: pkg.rateLimit,
      durationHours: Math.max(1, Math.floor(pkg.durationHours)),
      dataLimitMb: Math.max(0, Math.floor(pkg.dataLimitMb)),
      status: 'new',
      syncStatus: 'pending_demo',
      batchId,
      createdAt: new Date().toISOString(),
    });
  }

  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', `log_crd_${Date.now().toString(36)}`), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'مدير العميل', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'tenant_admin',
    action: `توليد دفعة كروت (${safeCount} كرت) للباقة ${pkg.name}`,
    targetType: 'hotspotCards',
    targetLabel: batchId,
    severity: 'info',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/hotspotCards`);
  }

  return created;
}

export async function updateCloudCardStatus(
  tenantId: string,
  cardId: string,
  status: CardStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'tenants', tenantId, 'hotspotCards', cardId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${tenantId}/hotspotCards/${cardId}`);
  }
}

export async function recordCloudCardSale(
  actor: User,
  tenantId: string,
  card: CloudHotspotCard,
  packageName: string,
  paymentType: 'cash' | 'manual_transfer'
): Promise<void> {
  const saleId = `sal_${Date.now().toString(36)}`;
  const batch = writeBatch(db);

  batch.update(doc(db, 'tenants', tenantId, 'hotspotCards', card.id), {
    status: 'used',
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'tenants', tenantId, 'sales', saleId), {
    tenantId,
    networkId: card.networkId,
    cardId: card.id,
    cardCode: clip(card.code, 32),
    packageName: clip(packageName, 120),
    amountUsd: Math.max(0, Number(card.priceUsd) || 0),
    soldByUserId: actor.uid,
    soldByName: clip(actor.displayName || actor.email || 'موظف', 120),
    paymentType,
    isDemoData: false,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', `log_sal_${Date.now().toString(36)}`), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'موظف', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'tenant_admin',
    action: `تسجيل بيع كرت (${paymentType === 'cash' ? 'نقدي' : 'تحويل يدوي'})`,
    targetType: 'sales',
    targetLabel: clip(card.code, 160),
    severity: 'info',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/sales/${saleId}`);
  }
}

/* ==================== SUBSCRIBERS & SESSIONS ==================== */
export async function listCloudSubscribers(tenantId: string): Promise<CloudSubscriber[]> {
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'subscribers'),
      where('tenantId', '==', tenantId),
      limit(150)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        tenantId: String(data.tenantId || tenantId),
        networkId: String(data.networkId || ''),
        username: String(data.username || ''),
        cardCode: String(data.cardCode || ''),
        packageId: String(data.packageId || ''),
        status: (data.status as CloudSubscriber['status']) || 'active',
        consumedMb: Number(data.consumedMb || 0),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/subscribers`);
  }
}

export async function toggleCloudSubscriberStatus(
  tenantId: string,
  subscriberId: string,
  nextStatus: 'active' | 'suspended'
): Promise<void> {
  try {
    await updateDoc(doc(db, 'tenants', tenantId, 'subscribers', subscriberId), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${tenantId}/subscribers/${subscriberId}`);
  }
}

export async function listCloudSessions(tenantId: string): Promise<CloudSession[]> {
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'sessions'),
      where('tenantId', '==', tenantId),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        tenantId: String(data.tenantId || tenantId),
        networkId: String(data.networkId || ''),
        subscriberId: String(data.subscriberId || ''),
        username: String(data.username || ''),
        ipAddress: String(data.ipAddress || '-'),
        macAddress: String(data.macAddress || '-'),
        uptimeLabel: String(data.uptimeLabel || '00:00:00'),
        rxMb: Number(data.rxMb || 0),
        txMb: Number(data.txMb || 0),
        status: data.status === 'disconnected' ? 'disconnected' : 'active_demo',
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/sessions`);
  }
}

export async function disconnectCloudSession(tenantId: string, sessionId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'tenants', tenantId, 'sessions', sessionId), {
      status: 'disconnected',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${tenantId}/sessions/${sessionId}`);
  }
}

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
import type { ConnectionType, Network } from '../types/domain';
import { BLUEPRINT_LIMITS } from './firestoreService';

type NetworkStatus = Network['status'];

export interface CloudNetwork {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  description: string;
  location: string;
  routerId: string | null;
  status: NetworkStatus;
  connectionInstructions: string;
  createdAt?: string;
}

export interface CloudRouter {
  id: string;
  tenantId: string;
  networkId: string;
  name: string;
  host: string;
  port: number;
  connectionType: ConnectionType;
  status: 'demo_simulated' | 'disconnected' | 'connected_live';
  hardwareModel: string;
  routerOsVersion: string;
  lastMessage: string;
  secretRefId: string;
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

function safeCode(raw: string, fallback: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-').slice(0, 32);
  return cleaned.length >= 2 ? cleaned : fallback;
}

export async function listCloudNetworks(tenantId: string): Promise<CloudNetwork[]> {
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'networks'),
      where('tenantId', '==', tenantId),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        tenantId: String(data.tenantId || tenantId),
        name: String(data.name || d.id),
        code: String(data.code || 'NET-01'),
        description: String(data.description || ''),
        location: String(data.location || ''),
        routerId: typeof data.routerId === 'string' ? data.routerId : null,
        status: (data.status as NetworkStatus) || 'active',
        connectionInstructions: String(data.connectionInstructions || ''),
        createdAt: toIso(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/networks`);
  }
}

export async function createCloudNetwork(
  actor: User,
  tenantId: string,
  input: {
    name: string;
    code: string;
    description: string;
    location: string;
    connectionInstructions: string;
  }
): Promise<CloudNetwork> {
  const networkId = `net_${Date.now().toString(36)}`;
  const logId = `log_net_${Date.now().toString(36)}`;
  const cleanName = clip(input.name, BLUEPRINT_LIMITS.NAME_MAX);
  const cleanCode = safeCode(input.code, `NET-${Date.now().toString(36).slice(-4).toUpperCase()}`);

  const batch = writeBatch(db);
  batch.set(doc(db, 'tenants', tenantId, 'networks', networkId), {
    tenantId,
    name: cleanName,
    code: cleanCode,
    description: clip(input.description, 400),
    location: clip(input.location, 160),
    routerId: null,
    status: 'active',
    connectionInstructions: clip(input.connectionInstructions, 500),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', logId), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'مدير العميل', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'tenant_admin',
    action: `إنشاء شبكة جديدة: ${cleanName}`,
    targetType: 'networks',
    targetLabel: cleanCode,
    severity: 'info',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/networks/${networkId}`);
  }

  return {
    id: networkId,
    tenantId,
    name: cleanName,
    code: cleanCode,
    description: clip(input.description, 400),
    location: clip(input.location, 160),
    routerId: null,
    status: 'active',
    connectionInstructions: clip(input.connectionInstructions, 500),
    createdAt: new Date().toISOString(),
  };
}

export async function updateCloudNetworkStatus(
  actor: User,
  tenantId: string,
  networkId: string,
  networkName: string,
  status: NetworkStatus
): Promise<void> {
  const path = `tenants/${tenantId}/networks/${networkId}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'tenants', tenantId, 'networks', networkId), {
    status,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', `log_nst_${Date.now().toString(36)}`), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'مدير العميل', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'tenant_admin',
    action: `تحديث حالة الشبكة إلى ${status}`,
    targetType: 'networks',
    targetLabel: clip(networkName, 160),
    severity: 'info',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listCloudRouters(tenantId: string): Promise<CloudRouter[]> {
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'routers'),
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
        host: String(data.host || ''),
        port: Number(data.port || 8729),
        connectionType: (data.connectionType as ConnectionType) || 'wireguard_api_ssl',
        status: (data.status as CloudRouter['status']) || 'disconnected',
        hardwareModel: String(data.hardwareModel || 'RouterBOARD'),
        routerOsVersion: String(data.routerOsVersion || 'RouterOS v7'),
        lastMessage: String(data.lastMessage || ''),
        secretRefId: String(data.secretRefId || ''),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/routers`);
  }
}

/**
 * إنشاء جهاز MikroTik في Firestore مع فصل البيانات السرية داخل routerSecrets
 * بعد تشفيرها عبر الخادم الخلفي (AES-256-GCM). لا تُخزّن كلمة المرور كنص صريح أبداً.
 */
export async function createCloudRouterWithEncryptedSecret(
  actor: User,
  tenantId: string,
  input: {
    networkId: string;
    name: string;
    host: string;
    port: number;
    connectionType: ConnectionType;
    usernameMasked: string;
    encryptedHint: string;
    hardwareModel?: string;
    routerOsVersion?: string;
  }
): Promise<CloudRouter> {
  const routerId = `rtr_${Date.now().toString(36)}`;
  const secretRefId = `sec_${Date.now().toString(36)}`;
  const logId = `log_rtr_${Date.now().toString(36)}`;

  const cleanName = clip(input.name, BLUEPRINT_LIMITS.NAME_MAX);
  const cleanHost = clip(input.host, 255);
  const port = Math.min(65535, Math.max(1, Math.floor(Number(input.port) || 8729)));
  const lastMessage = 'تم حفظ الجهاز وبيانات اعتماده المشفرة (AES-256-GCM). لم يُنفّذ فحص اتصال حي بعد.';

  const batch = writeBatch(db);

  batch.set(doc(db, 'tenants', tenantId, 'routers', routerId), {
    tenantId,
    networkId: input.networkId,
    name: cleanName,
    host: cleanHost,
    port,
    connectionType: input.connectionType,
    status: 'disconnected',
    hardwareModel: clip(input.hardwareModel || 'MikroTik RouterOS', 120),
    routerOsVersion: clip(input.routerOsVersion || 'RouterOS v7', 80),
    lastMessage,
    secretRefId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // ملاحظة أمنية: routerSecrets محظورة القراءة نهائياً من المتصفح (حتى لمدير النظام)
  batch.set(doc(db, 'tenants', tenantId, 'routerSecrets', secretRefId), {
    tenantId,
    routerId,
    usernameMasked: clip(input.usernameMasked, 64),
    algorithm: 'AES-256-GCM',
    encryptedHint: clip(input.encryptedHint, 200),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', logId), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'مدير العميل', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'tenant_admin',
    action: `إضافة جهاز MikroTik مشفر: ${cleanName}`,
    targetType: 'routers',
    targetLabel: cleanHost,
    severity: 'security',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/routers/${routerId}`);
  }

  return {
    id: routerId,
    tenantId,
    networkId: input.networkId,
    name: cleanName,
    host: cleanHost,
    port,
    connectionType: input.connectionType,
    status: 'disconnected',
    hardwareModel: clip(input.hardwareModel || 'MikroTik RouterOS', 120),
    routerOsVersion: clip(input.routerOsVersion || 'RouterOS v7', 80),
    lastMessage,
    secretRefId,
    updatedAt: new Date().toISOString(),
  };
}

export async function updateCloudRouterCheckResult(
  tenantId: string,
  routerId: string,
  status: CloudRouter['status'],
  lastMessage: string,
  hardwareModel?: string,
  routerOsVersion?: string
): Promise<void> {
  const path = `tenants/${tenantId}/routers/${routerId}`;
  try {
    const payload: Record<string, unknown> = {
      status,
      lastMessage: clip(lastMessage, 400),
      updatedAt: serverTimestamp(),
    };
    if (hardwareModel) payload.hardwareModel = clip(hardwareModel, 120);
    if (routerOsVersion) payload.routerOsVersion = clip(routerOsVersion, 80);
    await updateDoc(doc(db, 'tenants', tenantId, 'routers', routerId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

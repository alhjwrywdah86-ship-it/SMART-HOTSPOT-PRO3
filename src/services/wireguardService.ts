import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  isIpInCidr,
  isValidIpv4,
  isValidWireGuardPublicKey,
  parseCidr,
  validateCustomTunnelIp,
} from '../utils/wireguardIpam';

export type WireGuardPeerStatus =
  | 'pending_hub'
  | 'active_no_handshake'
  | 'connected'
  | 'stale'
  | 'disconnected'
  | 'disabled';

export interface CloudWireGuardHubConfig {
  hubName: string;
  endpointHost: string;
  endpointPort: number;
  tunnelCidr: string;
  hubIp: string;
  serverPublicKey: string;
  tlsCertName: string;
  interfaceName: string;
  hubStatus: 'NOT_CONFIGURED' | 'PENDING_VERIFICATION' | 'ACTIVE';
  notes: string;
  updatedAt?: string;
}

export interface CloudWireGuardPeer {
  id: string;
  tenantId: string;
  routerId: string | null;
  routerName: string;
  publicKey: string;
  tunnelIp: string;
  allowedAddress: string;
  hubIp: string;
  persistentKeepalive: number;
  enabled: boolean;
  status: WireGuardPeerStatus;
  lastHandshakeAt: string | null;
  rxBytes: number;
  txBytes: number;
  endpointSeen: string;
  notes: string;
  createdAt?: string;
  updatedAt?: string;
}

export const DEFAULT_HUB_CONFIG: CloudWireGuardHubConfig = {
  hubName: 'SMART-HOTSPOT-HUB-01',
  endpointHost: '',
  endpointPort: 51820,
  tunnelCidr: '10.200.1.0/24',
  hubIp: '10.200.1.1',
  serverPublicKey: '',
  tlsCertName: 'wg-rest-tls',
  interfaceName: 'wg-hotspot',
  hubStatus: 'NOT_CONFIGURED',
  notes: 'بانتظار ربط خادم Linux VPS خارجي (UDP 51820) وضبط متغيرات البيئة على الخادم.',
};

const HUB_DOC_ID = 'primary';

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

export async function getCloudWireGuardHubConfig(): Promise<CloudWireGuardHubConfig | null> {
  const path = `wireguardHubs/${HUB_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, 'wireguardHubs', HUB_DOC_ID));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      hubName: String(data.hubName || DEFAULT_HUB_CONFIG.hubName),
      endpointHost: String(data.endpointHost || ''),
      endpointPort: Number(data.endpointPort) || 51820,
      tunnelCidr: String(data.tunnelCidr || '10.200.1.0/24'),
      hubIp: String(data.hubIp || '10.200.1.1'),
      serverPublicKey: String(data.serverPublicKey || ''),
      tlsCertName: String(data.tlsCertName || 'wg-rest-tls'),
      interfaceName: String(data.interfaceName || 'wg-hotspot'),
      hubStatus:
        (data.hubStatus as CloudWireGuardHubConfig['hubStatus']) || 'NOT_CONFIGURED',
      notes: String(data.notes || ''),
      updatedAt: toIso(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

/**
 * حفظ الإعدادات غير السرية فقط لخادم WireGuard المركزي (لا يُسمح بأي مفاتيح خاصة أو Tokens).
 */
export async function saveCloudWireGuardHubConfig(
  actor: User,
  input: Omit<CloudWireGuardHubConfig, 'updatedAt'>
): Promise<CloudWireGuardHubConfig> {
  const cidrInfo = parseCidr(input.tunnelCidr);
  if (!cidrInfo) {
    throw new Error('نطاق النفق (CIDR) غير صالح. مثال: 10.200.1.0/24 أو 10.200.0.0/16');
  }
  if (!isValidIpv4(input.hubIp) || !isIpInCidr(input.hubIp, cidrInfo.cidr)) {
    throw new Error(`يجب أن يكون عنوان الخادم المركزي (${input.hubIp}) داخل النطاق ${cidrInfo.cidr}.`);
  }
  const cleanPubKey = input.serverPublicKey.trim();
  if (cleanPubKey && !isValidWireGuardPublicKey(cleanPubKey)) {
    throw new Error('صيغة المفتاح العام للخادم غير صالحة (يجب أن تكون 44 محرفاً Base64 تنتهي بـ =).');
  }

  const endpointPort = Math.min(65535, Math.max(1, Math.floor(Number(input.endpointPort) || 51820)));
  const cleanHost = clip(input.endpointHost, 255);
  const nextStatus: CloudWireGuardHubConfig['hubStatus'] =
    cleanHost && cleanPubKey ? 'PENDING_VERIFICATION' : 'NOT_CONFIGURED';

  const payload = {
    hubName: clip(input.hubName || DEFAULT_HUB_CONFIG.hubName, 80),
    endpointHost: cleanHost,
    endpointPort,
    tunnelCidr: cidrInfo.cidr,
    hubIp: input.hubIp.trim(),
    serverPublicKey: cleanPubKey,
    tlsCertName: clip(input.tlsCertName || 'wg-rest-tls', 80),
    interfaceName: clip(input.interfaceName || 'wg-hotspot', 32),
    hubStatus: nextStatus,
    notes: clip(input.notes || '', 500),
    updatedAt: serverTimestamp(),
  };

  const path = `wireguardHubs/${HUB_DOC_ID}`;
  try {
    await setDoc(doc(db, 'wireguardHubs', HUB_DOC_ID), payload, { merge: true });
    await setDoc(doc(db, 'platformAuditLogs', `log_wghub_${Date.now().toString(36)}`), {
      actorUid: actor.uid,
      actorName: clip(actor.displayName || actor.email || 'Super Admin', 120),
      actorRole: 'super_admin',
      action: `تحديث إعدادات WireGuard Hub (${cidrInfo.cidr}) — الحالة: ${nextStatus}`,
      targetType: 'wireguardHubs',
      targetLabel: payload.hubName,
      severity: 'security',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return {
    hubName: payload.hubName,
    endpointHost: payload.endpointHost,
    endpointPort: payload.endpointPort,
    tunnelCidr: payload.tunnelCidr,
    hubIp: payload.hubIp,
    serverPublicKey: payload.serverPublicKey,
    tlsCertName: payload.tlsCertName,
    interfaceName: payload.interfaceName,
    hubStatus: nextStatus,
    notes: payload.notes,
    updatedAt: new Date().toISOString(),
  };
}

export async function listCloudWireGuardPeers(tenantId: string): Promise<CloudWireGuardPeer[]> {
  const path = `tenants/${tenantId}/wireguardPeers`;
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'wireguardPeers'),
      where('tenantId', '==', tenantId),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        tenantId: String(data.tenantId || tenantId),
        routerId: typeof data.routerId === 'string' ? data.routerId : null,
        routerName: String(data.routerName || d.id),
        publicKey: String(data.publicKey || ''),
        tunnelIp: String(data.tunnelIp || ''),
        allowedAddress: String(data.allowedAddress || ''),
        hubIp: String(data.hubIp || '10.200.1.1'),
        persistentKeepalive: Number(data.persistentKeepalive) || 25,
        enabled: Boolean(data.enabled),
        status: (data.status as WireGuardPeerStatus) || 'pending_hub',
        lastHandshakeAt: typeof data.lastHandshakeAt === 'string' ? data.lastHandshakeAt : null,
        rxBytes: Math.max(0, Math.floor(Number(data.rxBytes) || 0)),
        txBytes: Math.max(0, Math.floor(Number(data.txBytes) || 0)),
        endpointSeen: String(data.endpointSeen || ''),
        notes: String(data.notes || ''),
        createdAt: toIso(data.createdAt),
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * إنشاء سجل WireGuard Peer جديد (المفتاح العام فقط — ممنوع أي مفتاح خاص).
 * يتحقق من عدم تكرار عنوان النفق IP أو المفتاح العام داخل العميل.
 */
export async function createCloudWireGuardPeer(
  actor: User,
  actorRole: 'super_admin' | 'tenant_admin',
  tenantId: string,
  hubConfig: Pick<CloudWireGuardHubConfig, 'tunnelCidr' | 'hubIp'>,
  existingPeers: CloudWireGuardPeer[],
  input: {
    routerId?: string | null;
    routerName: string;
    publicKey: string;
    tunnelIp: string;
    persistentKeepalive?: number;
    notes?: string;
    peerId?: string;
    initialStatus?: WireGuardPeerStatus;
  }
): Promise<CloudWireGuardPeer> {
  const cleanName = clip(input.routerName, 120);
  const cleanPubKey = input.publicKey.trim();
  const cleanIp = input.tunnelIp.trim();

  if (cleanName.length < 2) {
    throw new Error('يجب إدخال اسم الجهاز (حرفين على الأقل).');
  }
  if (!isValidWireGuardPublicKey(cleanPubKey)) {
    throw new Error('المفتاح العام (Public Key) غير صالح. يجب أن يكون بطول 44 محرف Base64 وينتهي بـ =.');
  }
  if (existingPeers.some((p) => p.publicKey === cleanPubKey)) {
    throw new Error('هذا المفتاح العام مسجل مسبقاً لجهاز آخر ضمن النفق.');
  }

  const usedIps = existingPeers.map((p) => p.tunnelIp);
  const ipCheck = validateCustomTunnelIp(cleanIp, hubConfig.tunnelCidr, hubConfig.hubIp, usedIps);
  if (!ipCheck.valid) {
    throw new Error(ipCheck.reason || 'عنوان النفق IP غير صالح.');
  }

  const peerId = input.peerId && /^[a-zA-Z0-9_-]{2,128}$/.test(input.peerId)
    ? input.peerId
    : `wg_${Date.now().toString(36)}`;
  const initialStatus: WireGuardPeerStatus = input.initialStatus || 'pending_hub';
  const logId = `log_wg_${Date.now().toString(36)}`;
  const keepalive = Math.min(300, Math.max(10, Math.floor(Number(input.persistentKeepalive) || 25)));
  const allowedAddress = `${cleanIp}/32`;

  const batch = writeBatch(db);
  batch.set(doc(db, 'tenants', tenantId, 'wireguardPeers', peerId), {
    tenantId,
    routerId: input.routerId || null,
    routerName: cleanName,
    publicKey: cleanPubKey,
    tunnelIp: cleanIp,
    allowedAddress,
    hubIp: hubConfig.hubIp.trim(),
    persistentKeepalive: keepalive,
    enabled: true,
    status: initialStatus,
    lastHandshakeAt: null,
    rxBytes: 0,
    txBytes: 0,
    endpointSeen: '',
    notes: clip(input.notes || '', 400),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', logId), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'مدير النظام', 120),
    actorRole,
    action: `تسجيل WireGuard Peer جديد: ${cleanName} (${allowedAddress})`,
    targetType: 'wireguardPeers',
    targetLabel: cleanIp,
    severity: 'security',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/wireguardPeers/${peerId}`);
  }

  const nowIso = new Date().toISOString();
  return {
    id: peerId,
    tenantId,
    routerId: input.routerId || null,
    routerName: cleanName,
    publicKey: cleanPubKey,
    tunnelIp: cleanIp,
    allowedAddress,
    hubIp: hubConfig.hubIp.trim(),
    persistentKeepalive: keepalive,
    enabled: true,
    status: initialStatus,
    lastHandshakeAt: null,
    rxBytes: 0,
    txBytes: 0,
    endpointSeen: '',
    notes: clip(input.notes || '', 400),
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function toggleCloudWireGuardPeer(
  actor: User,
  actorRole: 'super_admin' | 'tenant_admin',
  tenantId: string,
  peer: CloudWireGuardPeer,
  enabled: boolean
): Promise<WireGuardPeerStatus> {
  const nextStatus: WireGuardPeerStatus = enabled ? 'pending_hub' : 'disabled';
  const path = `tenants/${tenantId}/wireguardPeers/${peer.id}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'tenants', tenantId, 'wireguardPeers', peer.id), {
    enabled,
    status: nextStatus,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', `log_wgt_${Date.now().toString(36)}`), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'مدير النظام', 120),
    actorRole,
    action: `${enabled ? 'تفعيل' : 'تعطيل'} نفق WireGuard للجهاز: ${peer.routerName}`,
    targetType: 'wireguardPeers',
    targetLabel: peer.tunnelIp,
    severity: 'security',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return nextStatus;
}

export async function deleteCloudWireGuardPeer(
  actor: User,
  actorRole: 'super_admin' | 'tenant_admin',
  tenantId: string,
  peer: CloudWireGuardPeer
): Promise<void> {
  const path = `tenants/${tenantId}/wireguardPeers/${peer.id}`;
  try {
    await deleteDoc(doc(db, 'tenants', tenantId, 'wireguardPeers', peer.id));
    await setDoc(doc(db, 'tenants', tenantId, 'auditLogs', `log_wgd_${Date.now().toString(36)}`), {
      tenantId,
      actorUid: actor.uid,
      actorName: clip(actor.displayName || actor.email || 'مدير النظام', 120),
      actorRole,
      action: `حذف WireGuard Peer: ${peer.routerName} (${peer.tunnelIp})`,
      targetType: 'wireguardPeers',
      targetLabel: peer.tunnelIp,
      severity: 'warning',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateCloudWireGuardPeerTelemetry(
  tenantId: string,
  peerId: string,
  telemetry: {
    status: WireGuardPeerStatus;
    lastHandshakeAt: string | null;
    rxBytes: number;
    txBytes: number;
    endpointSeen?: string;
  }
): Promise<void> {
  const path = `tenants/${tenantId}/wireguardPeers/${peerId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenantId, 'wireguardPeers', peerId), {
      status: telemetry.status,
      lastHandshakeAt: telemetry.lastHandshakeAt,
      rxBytes: Math.max(0, Math.floor(telemetry.rxBytes)),
      txBytes: Math.max(0, Math.floor(telemetry.txBytes)),
      endpointSeen: clip(telemetry.endpointSeen || '', 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

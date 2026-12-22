import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { BLUEPRINT_LIMITS } from './firestoreService';

export interface CloudSaleItem {
  id: string;
  tenantId: string;
  networkId: string;
  cardId: string;
  cardCode: string;
  packageName: string;
  amountUsd: number;
  soldByUserId: string;
  soldByName: string;
  paymentType: 'cash' | 'manual_transfer';
  isDemoData: boolean;
  createdAt: string;
}

export interface CloudReportItem {
  id: string;
  tenantId: string;
  label: string;
  periodStart: string;
  periodEnd: string;
  totalSalesUsd: number;
  cardsSold: number;
  totalDataGb: number;
  createdAt: string;
}

export interface CloudBackupItem {
  id: string;
  tenantId: string;
  label: string;
  scope: 'tenant_only' | 'platform_snapshot';
  recordCount: number;
  sizeKb: number;
  createdByUid: string;
  createdAt: string;
}

function clip(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function toIso(value: unknown): string {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof value === 'string' ? value : '';
}

export async function listCloudSales(tenantId: string): Promise<CloudSaleItem[]> {
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'sales'),
      where('tenantId', '==', tenantId),
      limit(200)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          tenantId: String(data.tenantId || tenantId),
          networkId: String(data.networkId || ''),
          cardId: String(data.cardId || ''),
          cardCode: String(data.cardCode || '-'),
          packageName: String(data.packageName || 'باقة إنترنت'),
          amountUsd: Number(data.amountUsd || 0),
          soldByUserId: String(data.soldByUserId || ''),
          soldByName: String(data.soldByName || 'موظف'),
          paymentType: data.paymentType === 'manual_transfer' ? ('manual_transfer' as const) : ('cash' as const),
          isDemoData: Boolean(data.isDemoData),
          createdAt: toIso(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/sales`);
  }
}

export async function listCloudReports(tenantId: string): Promise<CloudReportItem[]> {
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'reports'),
      where('tenantId', '==', tenantId),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          tenantId: String(data.tenantId || tenantId),
          label: String(data.label || 'تقرير مالي'),
          periodStart: String(data.periodStart || ''),
          periodEnd: String(data.periodEnd || ''),
          totalSalesUsd: Number(data.totalSalesUsd || 0),
          cardsSold: Number(data.cardsSold || 0),
          totalDataGb: Number(data.totalDataGb || 0),
          createdAt: toIso(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/reports`);
  }
}

export async function saveCloudReportSnapshot(
  tenantId: string,
  input: {
    label: string;
    periodStart: string;
    periodEnd: string;
    totalSalesUsd: number;
    cardsSold: number;
    totalDataGb: number;
  }
): Promise<CloudReportItem> {
  const reportId = `rpt_${Date.now().toString(36)}`;
  const payload = {
    tenantId,
    label: clip(input.label || 'لقطة تقرير مالي', 160),
    periodStart: clip(input.periodStart, 32),
    periodEnd: clip(input.periodEnd, 32),
    totalSalesUsd: Math.max(0, Number(input.totalSalesUsd) || 0),
    cardsSold: Math.max(0, Math.floor(Number(input.cardsSold) || 0)),
    totalDataGb: Math.max(0, Number(input.totalDataGb) || 0),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'tenants', tenantId, 'reports', reportId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tenants/${tenantId}/reports/${reportId}`);
  }

  return {
    id: reportId,
    tenantId,
    label: payload.label,
    periodStart: payload.periodStart,
    periodEnd: payload.periodEnd,
    totalSalesUsd: payload.totalSalesUsd,
    cardsSold: payload.cardsSold,
    totalDataGb: payload.totalDataGb,
    createdAt: new Date().toISOString(),
  };
}

export async function listCloudBackups(tenantId: string): Promise<CloudBackupItem[]> {
  try {
    const q = query(
      collection(db, 'tenants', tenantId, 'backups'),
      where('tenantId', '==', tenantId),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          tenantId: String(data.tenantId || tenantId),
          label: String(data.label || 'نسخة سحابية'),
          scope: data.scope === 'platform_snapshot' ? ('platform_snapshot' as const) : ('tenant_only' as const),
          recordCount: Number(data.recordCount || 0),
          sizeKb: Number(data.sizeKb || 0),
          createdByUid: String(data.createdByUid || ''),
          createdAt: toIso(data.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `tenants/${tenantId}/backups`);
  }
}

/**
 * تصدير نسخة JSON معزولة للعميل من Cloud Firestore مع تسجيل بياناتها في backups.
 * تُستبعد أسرار الأجهزة (routerSecrets) نهائياً من ملف النسخة الاحتياطية لحماية الأمن.
 */
export async function exportCloudTenantBackup(
  actor: User,
  tenantId: string,
  label: string
): Promise<{ jsonString: string; record: CloudBackupItem }> {
  const scope = (sub: string, maxDocs: number) =>
    query(collection(db, 'tenants', tenantId, sub), where('tenantId', '==', tenantId), limit(maxDocs));

  const [networksSnap, routersSnap, packagesSnap, cardsSnap, subsSnap, salesSnap, portalSnap] =
    await Promise.all([
      getDocs(scope('networks', 50)),
      getDocs(scope('routers', 50)),
      getDocs(scope('packages', 50)),
      getDocs(scope('hotspotCards', 200)),
      getDocs(scope('subscribers', 200)),
      getDocs(scope('sales', 200)),
      getDocs(scope('portalSettings', 25)),
    ]);

  const mapDocs = (snap: typeof networksSnap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

  const exportPayload = {
    schema: 'SMART-HOTSPOT-PRO-CLOUD-BACKUP-V1',
    tenantId,
    exportedAt: new Date().toISOString(),
    exportedBy: clip(actor.displayName || actor.email || actor.uid, BLUEPRINT_LIMITS.NAME_MAX),
    note: 'تم استبعاد أسرار أجهزة MikroTik (routerSecrets) تلقائياً لأسباب أمنية.',
    data: {
      networks: mapDocs(networksSnap),
      routers: mapDocs(routersSnap),
      packages: mapDocs(packagesSnap),
      hotspotCards: mapDocs(cardsSnap),
      subscribers: mapDocs(subsSnap),
      sales: mapDocs(salesSnap),
      portalSettings: mapDocs(portalSnap),
    },
  };

  const jsonString = JSON.stringify(exportPayload, null, 2);
  const recordCount =
    exportPayload.data.networks.length +
    exportPayload.data.routers.length +
    exportPayload.data.packages.length +
    exportPayload.data.hotspotCards.length +
    exportPayload.data.subscribers.length +
    exportPayload.data.sales.length +
    exportPayload.data.portalSettings.length;
  const sizeKb = Math.max(1, Math.round(new Blob([jsonString]).size / 1024));
  const backupId = `bkp_${Date.now().toString(36)}`;
  const cleanLabel = clip(label || `نسخة سحابية ${new Date().toISOString().slice(0, 10)}`, 160);

  try {
    await setDoc(doc(db, 'tenants', tenantId, 'backups', backupId), {
      tenantId,
      label: cleanLabel,
      scope: 'tenant_only',
      recordCount,
      sizeKb,
      createdByUid: actor.uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tenants/${tenantId}/backups/${backupId}`);
  }

  return {
    jsonString,
    record: {
      id: backupId,
      tenantId,
      label: cleanLabel,
      scope: 'tenant_only',
      recordCount,
      sizeKb,
      createdByUid: actor.uid,
      createdAt: new Date().toISOString(),
    },
  };
}

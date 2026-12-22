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
import type { LicenseType, PermissionKey, TenantStatus } from '../types/domain';
import { BLUEPRINT_LIMITS } from './firestoreService';

export interface CloudTenantMember {
  uid: string;
  tenantId: string;
  fullName: string;
  role: 'tenant_admin' | 'operator' | 'subscriber';
  permissions: PermissionKey[];
  status: 'active' | 'suspended';
  updatedAt?: string;
}

export interface CloudAuditLogItem {
  id: string;
  tenantId: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetLabel: string;
  severity: 'info' | 'warning' | 'security';
  createdAt?: string;
}

export interface LiveIsolationAssertion {
  id: string;
  labelAr: string;
  path: string;
  operation: string;
  expected: 'PERMISSION_DENIED';
  status: 'PASS' | 'FAIL' | 'SKIP';
  detail: string;
}

function isPermissionDeniedError(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err);
  const lower = text.toLowerCase();
  return lower.includes('permission') || lower.includes('insufficient') || lower.includes('missing or insufficient');
}

function clip(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

function formatTs(value: unknown): string | undefined {
  if (value && typeof value === 'object' && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof value === 'string' ? value : undefined;
}

export async function updateCloudTenantStatus(
  actor: User,
  tenantId: string,
  status: TenantStatus
): Promise<void> {
  const tenantRef = doc(db, 'tenants', tenantId);
  const logId = `log_st_${Date.now().toString(36)}`;
  const batch = writeBatch(db);

  batch.update(tenantRef, {
    status,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'platformAuditLogs', logId), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'Super Admin', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'super_admin',
    action: `تغيير حالة العميل السحابي إلى ${status}`,
    targetType: 'tenants',
    targetLabel: tenantId,
    severity: 'security',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${tenantId}`);
  }
}

export async function updateCloudTenantPlan(
  actor: User,
  tenantId: string,
  input: { planId: string; licenseType: LicenseType; subscriptionEnd: string }
): Promise<void> {
  const tenantRef = doc(db, 'tenants', tenantId);
  const logId = `log_pl_${Date.now().toString(36)}`;
  const batch = writeBatch(db);

  batch.update(tenantRef, {
    planId: input.planId,
    licenseType: input.licenseType,
    subscriptionEnd: clip(input.subscriptionEnd, 32),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'platformAuditLogs', logId), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'Super Admin', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'super_admin',
    action: `تحديث ترخيص العميل إلى ${input.licenseType} (${input.planId})`,
    targetType: 'tenants',
    targetLabel: tenantId,
    severity: 'info',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tenants/${tenantId}`);
  }
}

export async function updateCloudTenantBranding(
  actor: User,
  tenantId: string,
  input: { brandName: string; primaryColor: string; contactPhone?: string; contactEmail?: string }
): Promise<void> {
  const path = `tenants/${tenantId}`;
  const cleanColor = BLUEPRINT_LIMITS.HEX_COLOR_PATTERN.test(input.primaryColor)
    ? input.primaryColor
    : '#D4AF37';

  const batch = writeBatch(db);
  batch.update(doc(db, 'tenants', tenantId), {
    brandName: clip(input.brandName, BLUEPRINT_LIMITS.BRAND_MAX),
    primaryColor: cleanColor,
    contactPhone: clip(input.contactPhone || '', BLUEPRINT_LIMITS.PHONE_MAX),
    contactEmail: clip(input.contactEmail || '', BLUEPRINT_LIMITS.EMAIL_MAX),
    updatedAt: serverTimestamp(),
  });

  const logId = `log_br_${Date.now().toString(36)}`;
  batch.set(doc(db, 'tenants', tenantId, 'auditLogs', logId), {
    tenantId,
    actorUid: actor.uid,
    actorName: clip(actor.displayName || actor.email || 'مدير العميل', BLUEPRINT_LIMITS.NAME_MAX),
    actorRole: 'tenant_admin',
    action: 'تحديث الهوية التجارية للعميل في Firestore',
    targetType: 'tenants',
    targetLabel: clip(input.brandName, BLUEPRINT_LIMITS.BRAND_MAX),
    severity: 'info',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listTenantMembers(tenantId: string): Promise<CloudTenantMember[]> {
  const path = `tenants/${tenantId}/members`;
  try {
    const q = query(collection(db, 'tenants', tenantId, 'members'), where('tenantId', '==', tenantId), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        uid: String(data.uid || d.id),
        tenantId: String(data.tenantId || tenantId),
        fullName: String(data.fullName || 'عضو'),
        role: (data.role as CloudTenantMember['role']) || 'operator',
        permissions: Array.isArray(data.permissions) ? (data.permissions as PermissionKey[]) : [],
        status: (data.status as CloudTenantMember['status']) || 'active',
        updatedAt: formatTs(data.updatedAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertCloudTenantMember(
  actor: User,
  tenantId: string,
  input: {
    uid: string;
    fullName: string;
    role: 'tenant_admin' | 'operator' | 'subscriber';
    permissions: PermissionKey[];
  }
): Promise<void> {
  const cleanUid = input.uid.trim();
  if (!BLUEPRINT_LIMITS.ID_PATTERN.test(cleanUid) || cleanUid.length > 128) {
    throw new Error('معرّف المستخدم (UID) غير صالح. يجب أن يحتوي على حروف أو أرقام أو (_ أو -) فقط.');
  }
  const safePerms = input.permissions.slice(0, 20);
  const memberRef = doc(db, 'tenants', tenantId, 'members', cleanUid);
  const logId = `log_mbr_${Date.now().toString(36)}`;
  const path = `tenants/${tenantId}/members/${cleanUid}`;

  try {
    const existing = await getDoc(memberRef);
    const batch = writeBatch(db);
    if (existing.exists()) {
      batch.update(memberRef, {
        fullName: clip(input.fullName, BLUEPRINT_LIMITS.NAME_MAX),
        role: input.role,
        permissions: safePerms,
        status: 'active',
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(memberRef, {
        uid: cleanUid,
        tenantId,
        fullName: clip(input.fullName, BLUEPRINT_LIMITS.NAME_MAX),
        role: input.role,
        permissions: safePerms,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'tenants', tenantId, 'auditLogs', logId), {
      tenantId,
      actorUid: actor.uid,
      actorName: clip(actor.displayName || actor.email || 'مدير العميل', BLUEPRINT_LIMITS.NAME_MAX),
      actorRole: 'tenant_admin',
      action: existing.exists()
        ? `تحديث صلاحيات العضو (${input.role})`
        : `إضافة عضو جديد للعميل (${input.role})`,
      targetType: 'members',
      targetLabel: cleanUid,
      severity: 'security',
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleCloudMemberStatus(
  actor: User,
  tenantId: string,
  memberUid: string,
  nextStatus: 'active' | 'suspended'
): Promise<void> {
  const path = `tenants/${tenantId}/members/${memberUid}`;
  const logId = `log_mst_${Date.now().toString(36)}`;

  try {
    await updateDoc(doc(db, 'tenants', tenantId, 'members', memberUid), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    await setDoc(doc(db, 'tenants', tenantId, 'auditLogs', logId), {
      tenantId,
      actorUid: actor.uid,
      actorName: clip(actor.displayName || actor.email || 'مدير العميل', BLUEPRINT_LIMITS.NAME_MAX),
      actorRole: 'tenant_admin',
      action: nextStatus === 'suspended' ? 'سحب صلاحيات عضو فوراً (إيقاف)' : 'إعادة تفعيل عضو',
      targetType: 'members',
      targetLabel: memberUid,
      severity: 'security',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listCloudTenantAuditLogs(tenantId: string): Promise<CloudAuditLogItem[]> {
  const path = `tenants/${tenantId}/auditLogs`;
  try {
    const q = query(collection(db, 'tenants', tenantId, 'auditLogs'), where('tenantId', '==', tenantId), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          tenantId: String(data.tenantId || tenantId),
          actorUid: String(data.actorUid || ''),
          actorName: String(data.actorName || ''),
          actorRole: String(data.actorRole || ''),
          action: String(data.action || ''),
          targetType: String(data.targetType || ''),
          targetLabel: String(data.targetLabel || ''),
          severity: (data.severity as CloudAuditLogItem['severity']) || 'info',
          createdAt: formatTs(data.createdAt),
        };
      })
      .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * مجموعة اختبارات عزل حقيقية تُنفّذ مباشرةً ضد قواعد Firestore المنشورة.
 * تتحقق من أن كل محاولة وصول غير مصرح بها تُرفض فعلياً بـ PERMISSION_DENIED.
 */
export async function runLiveFirestoreIsolationSuite(
  activeTenantId: string | null,
  isSuperAdmin: boolean
): Promise<LiveIsolationAssertion[]> {
  const foreignTenant = 'tenant_foreign_isolation_probe';
  const assertions: LiveIsolationAssertion[] = [];

  // 1. Cross-tenant GET on cards
  try {
    await getDoc(doc(db, 'tenants', foreignTenant, 'hotspotCards', 'crd_probe'));
    assertions.push({
      id: 'cross_get_card',
      labelAr: 'منع قراءة كرت عميل آخر (GET)',
      path: `/tenants/${foreignTenant}/hotspotCards/crd_probe`,
      operation: 'get',
      expected: 'PERMISSION_DENIED',
      status: 'FAIL',
      detail: 'تحذير: سمحت القاعدة بالقراءة.',
    });
  } catch (err) {
    assertions.push({
      id: 'cross_get_card',
      labelAr: 'منع قراءة كرت عميل آخر (GET)',
      path: `/tenants/${foreignTenant}/hotspotCards/crd_probe`,
      operation: 'get',
      expected: 'PERMISSION_DENIED',
      status: isPermissionDeniedError(err) ? 'PASS' : 'FAIL',
      detail: isPermissionDeniedError(err) ? 'تم الرفض بنجاح (PERMISSION_DENIED).' : String(err),
    });
  }

  // 2. Cross-tenant LIST on cards
  try {
    await getDocs(
      query(collection(db, 'tenants', foreignTenant, 'hotspotCards'), where('tenantId', '==', foreignTenant), limit(5))
    );
    assertions.push({
      id: 'cross_list_cards',
      labelAr: 'منع سرد كروت عميل آخر (LIST)',
      path: `/tenants/${foreignTenant}/hotspotCards`,
      operation: 'list',
      expected: 'PERMISSION_DENIED',
      status: 'FAIL',
      detail: 'تحذير: سمحت القاعدة بالسرد.',
    });
  } catch (err) {
    assertions.push({
      id: 'cross_list_cards',
      labelAr: 'منع سرد كروت عميل آخر (LIST)',
      path: `/tenants/${foreignTenant}/hotspotCards`,
      operation: 'list',
      expected: 'PERMISSION_DENIED',
      status: isPermissionDeniedError(err) ? 'PASS' : 'FAIL',
      detail: isPermissionDeniedError(err) ? 'تم الرفض بنجاح (PERMISSION_DENIED).' : String(err),
    });
  }

  // 3. Router Secrets Read Block (Even for Super Admin & Tenant Owner)
  const targetForSecrets = activeTenantId || foreignTenant;
  try {
    await getDoc(doc(db, 'tenants', targetForSecrets, 'routerSecrets', 'sec_probe'));
    assertions.push({
      id: 'secret_block',
      labelAr: 'حجب قراءة routerSecrets عن الجميع (حتى مالك النظام والعميل)',
      path: `/tenants/${targetForSecrets}/routerSecrets/sec_probe`,
      operation: 'get',
      expected: 'PERMISSION_DENIED',
      status: 'FAIL',
      detail: 'تحذير: سمحت القاعدة بقراءة الأسرار.',
    });
  } catch (err) {
    assertions.push({
      id: 'secret_block',
      labelAr: 'حجب قراءة routerSecrets عن الجميع (حتى مالك النظام والعميل)',
      path: `/tenants/${targetForSecrets}/routerSecrets/sec_probe`,
      operation: 'get',
      expected: 'PERMISSION_DENIED',
      status: isPermissionDeniedError(err) ? 'PASS' : 'FAIL',
      detail: isPermissionDeniedError(err) ? 'تم الرفض بنجاح (PERMISSION_DENIED).' : String(err),
    });
  }

  // 4. PII Private Read Block (skipped only for Super Admin since Super Admin can manage platform accounts)
  if (!isSuperAdmin) {
    try {
      await getDoc(doc(db, 'userPrivate', 'other_user_pii_probe'));
      assertions.push({
        id: 'pii_block',
        labelAr: 'منع قراءة البيانات الشخصية لمستخدم آخر (userPrivate)',
        path: '/userPrivate/other_user_pii_probe',
        operation: 'get',
        expected: 'PERMISSION_DENIED',
        status: 'FAIL',
        detail: 'تحذير: تم الوصول إلى PII.',
      });
    } catch (err) {
      assertions.push({
        id: 'pii_block',
        labelAr: 'منع قراءة البيانات الشخصية لمستخدم آخر (userPrivate)',
        path: '/userPrivate/other_user_pii_probe',
        operation: 'get',
        expected: 'PERMISSION_DENIED',
        status: isPermissionDeniedError(err) ? 'PASS' : 'FAIL',
        detail: isPermissionDeniedError(err) ? 'تم الرفض بنجاح (PERMISSION_DENIED).' : String(err),
      });
    }
  } else {
    assertions.push({
      id: 'pii_block',
      labelAr: 'منع قراءة البيانات الشخصية لمستخدم آخر (userPrivate)',
      path: '/userPrivate/other_user_pii_probe',
      operation: 'get',
      expected: 'PERMISSION_DENIED',
      status: 'SKIP',
      detail: 'تم التخطي لأن الحساب الحالي هو مالك النظام (Super Admin).',
    });
  }

  // 5. Audit Log Immutability (Delete forbidden)
  try {
    await deleteDoc(doc(db, 'tenants', targetForSecrets, 'auditLogs', 'log_immutable_probe'));
    assertions.push({
      id: 'audit_delete_block',
      labelAr: 'منع حذف سجلات العمليات (Audit Logs غير قابلة للتلاعب)',
      path: `/tenants/${targetForSecrets}/auditLogs/log_immutable_probe`,
      operation: 'delete',
      expected: 'PERMISSION_DENIED',
      status: 'FAIL',
      detail: 'تحذير: سمحت القاعدة بحذف سجل التدقيق.',
    });
  } catch (err) {
    assertions.push({
      id: 'audit_delete_block',
      labelAr: 'منع حذف سجلات العمليات (Audit Logs غير قابلة للتلاعب)',
      path: `/tenants/${targetForSecrets}/auditLogs/log_immutable_probe`,
      operation: 'delete',
      expected: 'PERMISSION_DENIED',
      status: isPermissionDeniedError(err) ? 'PASS' : 'FAIL',
      detail: isPermissionDeniedError(err) ? 'تم الرفض بنجاح (PERMISSION_DENIED).' : String(err),
    });
  }

  // 6. ID Poisoning + Shadow Field Rejection
  try {
    await setDoc(doc(db, 'tenants', targetForSecrets, 'hotspotCards', 'bad$id_poison'), {
      tenantId: targetForSecrets,
      isSuperAdmin: true,
    });
    assertions.push({
      id: 'id_shadow_block',
      labelAr: 'منع حقن معرّفات فاسدة أو حقول مخفية (Shadow Fields)',
      path: `/tenants/${targetForSecrets}/hotspotCards/bad$id_poison`,
      operation: 'create',
      expected: 'PERMISSION_DENIED',
      status: 'FAIL',
      detail: 'تحذير: سمحت القاعدة بالكتابة غير الصالحة.',
    });
  } catch (err) {
    assertions.push({
      id: 'id_shadow_block',
      labelAr: 'منع حقن معرّفات فاسدة أو حقول مخفية (Shadow Fields)',
      path: `/tenants/${targetForSecrets}/hotspotCards/bad$id_poison`,
      operation: 'create',
      expected: 'PERMISSION_DENIED',
      status: isPermissionDeniedError(err) ? 'PASS' : 'FAIL',
      detail: isPermissionDeniedError(err) ? 'تم الرفض بنجاح (PERMISSION_DENIED).' : String(err),
    });
  }

  return assertions;
}

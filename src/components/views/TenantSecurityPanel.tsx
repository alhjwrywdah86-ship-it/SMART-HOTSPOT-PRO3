import React, { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import { ALL_PERMISSIONS } from '../../data/demoStore';
import {
  type CloudAuditLogItem,
  type CloudTenantMember,
  listCloudTenantAuditLogs,
  listTenantMembers,
  type LiveIsolationAssertion,
  runLiveFirestoreIsolationSuite,
  toggleCloudMemberStatus,
  updateCloudTenantBranding,
  updateCloudTenantStatus,
  upsertCloudTenantMember,
} from '../../services/tenantIsolationService';
import type { PermissionKey, TenantStatus } from '../../types/domain';
import { formatDateTimeAr, LICENSE_TYPE_LABELS, TENANT_STATUS_LABELS } from '../../utils/formatters';
import { EmptyBlock } from '../ui/SectionPrimitives';

export const TenantSecurityPanel: React.FC = () => {
  const { user, isSuperAdmin, cloudTenants, refreshCloudTenants } = useFirebase();
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [subTab, setSubTab] = useState<'isolation' | 'members' | 'branding' | 'audit'>('isolation');

  const [members, setMembers] = useState<CloudTenantMember[]>([]);
  const [logs, setLogs] = useState<CloudAuditLogItem[]>([]);
  const [assertions, setAssertions] = useState<LiveIsolationAssertion[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  const [memberForm, setMemberForm] = useState({
    uid: '',
    fullName: '',
    role: 'operator' as 'operator' | 'tenant_admin' | 'subscriber',
    permissions: ['cards:create', 'cards:sell', 'subscribers:view', 'reports:view'] as PermissionKey[],
  });

  const activeTenant = cloudTenants.find((t) => t.id === selectedTenantId) || cloudTenants[0] || null;

  const [brandForm, setBrandForm] = useState({
    brandName: '',
    primaryColor: '#D4AF37',
    contactPhone: '',
    contactEmail: '',
  });

  useEffect(() => {
    if (!selectedTenantId && cloudTenants[0]?.id) {
      setSelectedTenantId(cloudTenants[0].id);
    }
  }, [cloudTenants, selectedTenantId]);

  useEffect(() => {
    if (activeTenant) {
      setBrandForm({
        brandName: activeTenant.brandName,
        primaryColor: activeTenant.primaryColor || '#D4AF37',
        contactPhone: activeTenant.contactPhone || '',
        contactEmail: activeTenant.contactEmail || '',
      });
    }
  }, [activeTenant]);

  const loadTenantSecurityData = useCallback(async (tenantId: string) => {
    if (!tenantId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const [mbrs, audit] = await Promise.all([
        listTenantMembers(tenantId),
        listCloudTenantAuditLogs(tenantId),
      ]);
      setMembers(mbrs);
      setLogs(audit);
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : 'تعذّر قراءة بيانات الصلاحيات أو السجلات.',
        tone: 'err',
      });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (user && activeTenant?.id && (subTab === 'members' || subTab === 'audit')) {
      loadTenantSecurityData(activeTenant.id);
    }
  }, [activeTenant?.id, loadTenantSecurityData, subTab, user]);

  const handleRunLiveAudit = async () => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await runLiveFirestoreIsolationSuite(activeTenant?.id || null, isSuperAdmin);
      setAssertions(res);
      const passed = res.filter((a) => a.status === 'PASS').length;
      const failed = res.filter((a) => a.status === 'FAIL').length;
      setFeedback({
        text: `اكتمل الفحص المباشر ضد قواعد Firestore: ${passed} ناجح · ${failed} فاشل.`,
        tone: failed === 0 ? 'ok' : 'err',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeTenant) return;
    setBusy(true);
    setFeedback(null);
    try {
      await upsertCloudTenantMember(user, activeTenant.id, memberForm);
      setMemberForm({
        uid: '',
        fullName: '',
        role: 'operator',
        permissions: ['cards:create', 'cards:sell', 'subscribers:view', 'reports:view'],
      });
      await loadTenantSecurityData(activeTenant.id);
      setFeedback({ text: 'تم حفظ صلاحيات العضو وتوثيق العملية في Audit Log.', tone: 'ok' });
    } catch (err) {
      setFeedback({ text: err instanceof Error ? err.message : 'فشل حفظ العضو.', tone: 'err' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMember = async (member: CloudTenantMember) => {
    if (!user || !activeTenant) return;
    setBusy(true);
    try {
      await toggleCloudMemberStatus(
        user,
        activeTenant.id,
        member.uid,
        member.status === 'active' ? 'suspended' : 'active'
      );
      await loadTenantSecurityData(activeTenant.id);
      setFeedback({
        text:
          member.status === 'active'
            ? 'تم سحب صلاحيات العضو فوراً — سترفض قواعد Firestore أي طلب لاحق له.'
            : 'تمت إعادة تفعيل العضو.',
        tone: 'ok',
      });
    } catch (err) {
      setFeedback({ text: err instanceof Error ? err.message : 'فشل تحديث حالة العضو.', tone: 'err' });
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !activeTenant) return;
    setBusy(true);
    try {
      await updateCloudTenantBranding(user, activeTenant.id, brandForm);
      await refreshCloudTenants();
      setFeedback({ text: 'تم حفظ الهوية التجارية مباشرةً في Cloud Firestore.', tone: 'ok' });
    } catch (err) {
      setFeedback({ text: err instanceof Error ? err.message : 'فشل حفظ الهوية.', tone: 'err' });
    } finally {
      setBusy(false);
    }
  };

  const handleTenantStatus = async (status: TenantStatus) => {
    if (!user || !activeTenant || !isSuperAdmin) return;
    setBusy(true);
    try {
      await updateCloudTenantStatus(user, activeTenant.id, status);
      await refreshCloudTenants();
      setFeedback({ text: 'تم تحديث حالة اشتراك العميل في Firestore.', tone: 'ok' });
    } catch (err) {
      setFeedback({ text: err instanceof Error ? err.message : 'فشل تحديث الحالة.', tone: 'err' });
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <EmptyBlock
        title="يتطلب تسجيل الدخول بحساب Google"
        description="سجّل الدخول من تبويب (الربط السحابي) لإدارة العملاء وعزل البيانات والصلاحيات الحقيقية داخل Cloud Firestore."
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Tenant Selector & Super Admin Status Control */}
      {cloudTenants.length > 0 && activeTenant ? (
        <div className="rounded-xl border border-[#272730] bg-[#111115] p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 text-xs">
            <label htmlFor="cloud-tenant-picker" className="text-[#A1A1AA] whitespace-nowrap">
              العميل السحابي النشط:
            </label>
            <select
              id="cloud-tenant-picker"
              value={activeTenant.id}
              onChange={(e) => setSelectedTenantId(e.target.value)}
              className="rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-xs text-[#F4F4F5]"
            >
              {cloudTenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.id})
                </option>
              ))}
            </select>
            <span className="text-[#71717A]">
              {LICENSE_TYPE_LABELS[activeTenant.licenseType]} ·{' '}
              <span className={TENANT_STATUS_LABELS[activeTenant.status].colorClass}>
                {TENANT_STATUS_LABELS[activeTenant.status].label}
              </span>
            </span>
          </div>

          {isSuperAdmin ? (
            <div className="flex items-center gap-2 text-xs">
              {activeTenant.status === 'active' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTenantStatus('suspended')}
                  className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                >
                  إيقاف العميل
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleTenantStatus('active')}
                  className="px-3 py-1.5 rounded-lg border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
                >
                  إعادة التفعيل
                </button>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Sub Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#111115] border border-[#272730] rounded-lg w-fit">
        {[
          { id: 'isolation', label: 'اختبار عزل البيانات الحي' },
          { id: 'members', label: 'الأعضاء والصلاحيات (RBAC)' },
          { id: 'branding', label: 'هوية العميل السحابية' },
          { id: 'audit', label: 'سجل التدقيق (Audit Log)' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer whitespace-nowrap ${
              subTab === t.id ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {feedback ? (
        <div
          className={`rounded-lg border px-4 py-3 text-xs leading-relaxed ${
            feedback.tone === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-200'
          }`}
        >
          {feedback.text}
        </div>
      ) : null}

      {/* 1. Live Firestore Isolation Test Suite */}
      {subTab === 'isolation' ? (
        <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-[#F4F4F5]">فحص عزل العملاء المباشر ضد Firestore Rules</h3>
              <p className="text-xs text-[#A1A1AA] max-w-2xl leading-relaxed">
                يرسل هذا الفحص محاولات حقيقية إلى خادم Cloud Firestore المنشور ليتأكد من رفض القراءة المتبادلة بين العملاء وحجب `routerSecrets` ومنع حذف سجلات التدقيق وحقن المعرّفات الفاسدة.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={handleRunLiveAudit}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <ShieldCheck size={15} />
              {busy ? 'جاري تنفيذ الفحص...' : 'تشغيل الفحص الأمني الحي'}
            </button>
          </div>

          {assertions ? (
            <div className="overflow-x-auto border border-[#272730] rounded-lg">
              <table className="w-full text-sm text-right">
                <thead className="border-b border-[#272730] text-xs text-[#71717A] bg-[#16161C]">
                  <tr>
                    <th className="py-3 px-4 font-medium">الاختبار</th>
                    <th className="py-3 px-4 font-medium">المسار</th>
                    <th className="py-3 px-4 font-medium">العملية</th>
                    <th className="py-3 px-4 font-medium">النتيجة</th>
                    <th className="py-3 px-4 font-medium">التفاصيل</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#272730]/70">
                  {assertions.map((a) => (
                    <tr key={a.id}>
                      <td className="py-3 px-4 text-xs text-[#F4F4F5]">{a.labelAr}</td>
                      <td className="py-3 px-4 text-xs font-mono text-[#A1A1AA]">{a.path}</td>
                      <td className="py-3 px-4 text-xs font-mono text-[#D4D4D8]">{a.operation}</td>
                      <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            a.status === 'PASS'
                              ? 'text-emerald-400'
                              : a.status === 'SKIP'
                              ? 'text-amber-300'
                              : 'text-rose-400'
                          }
                        >
                          {a.status === 'PASS' ? 'ناجح' : a.status === 'SKIP' ? 'تخطي' : 'فاشل'}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-[#A1A1AA]">{a.detail}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="text-xs text-[#71717A] border-t border-[#272730] pt-4">
              اضغط على «تشغيل الفحص الأمني الحي» لإصدار تقرير التحقق من قواعد Firestore مباشرةً.
            </div>
          )}
        </div>
      ) : null}

      {/* 2. RBAC Members */}
      {subTab === 'members' ? (
        !activeTenant ? (
          <EmptyBlock title="لا توجد مساحة عميل نشطة" description="أنشئ مساحة عمل سحابية أولاً من تبويب (الربط السحابي) لتتمكن من إضافة الموظفين." />
        ) : (
          <div className="space-y-5">
            <form onSubmit={handleAddMember} className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-[#F4F4F5]">إضافة أو تحديث عضو ضمن {activeTenant.brandName}</h3>
                <button
                  type="button"
                  onClick={() => loadTenantSecurityData(activeTenant.id)}
                  className="inline-flex items-center gap-1 text-xs text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                >
                  <RefreshCw size={13} />
                  تحديث
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <label className="space-y-1">
                  <span className="text-[#A1A1AA]">Firebase UID للعضو</span>
                  <input
                    required
                    value={memberForm.uid}
                    onChange={(e) => setMemberForm({ ...memberForm, uid: e.target.value })}
                    placeholder="uid_member_01"
                    className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#A1A1AA]">الاسم الكامل</span>
                  <input
                    required
                    value={memberForm.fullName}
                    onChange={(e) => setMemberForm({ ...memberForm, fullName: e.target.value })}
                    placeholder="موظف تشغيل"
                    className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[#A1A1AA]">الدور</span>
                  <select
                    value={memberForm.role}
                    onChange={(e) =>
                      setMemberForm({ ...memberForm, role: e.target.value as typeof memberForm.role })
                    }
                    className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                  >
                    <option value="operator">موظف (Operator)</option>
                    <option value="tenant_admin">مدير مساعد (Tenant Admin)</option>
                    <option value="subscriber">مشترك (Subscriber)</option>
                  </select>
                </label>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2 pt-1">
                {ALL_PERMISSIONS.map((perm) => {
                  const checked = memberForm.permissions.includes(perm.key);
                  return (
                    <label key={perm.key} className="flex items-center gap-2 text-xs text-[#D4D4D8] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setMemberForm((prev) => ({
                            ...prev,
                            permissions: checked
                              ? prev.permissions.filter((k) => k !== perm.key)
                              : [...prev.permissions, perm.key],
                          }))
                        }
                        className="accent-[#D4AF37]"
                      />
                      <span>{perm.labelAr}</span>
                    </label>
                  );
                })}
              </div>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
              >
                <Plus size={14} />
                حفظ العضو في Firestore
              </button>
            </form>

            <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="border-b border-[#272730] text-xs text-[#71717A]">
                  <tr>
                    <th className="py-3 px-4 font-medium">العضو</th>
                    <th className="py-3 px-4 font-medium">الدور</th>
                    <th className="py-3 px-4 font-medium">الصلاحيات</th>
                    <th className="py-3 px-4 font-medium">الحالة</th>
                    <th className="py-3 px-4 font-medium">إجراء</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#272730]/70">
                  {members.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-[#71717A]">
                        لا يوجد أعضاء مسجّلون بعد في المجموعة الفرعية members.
                      </td>
                    </tr>
                  ) : (
                    members.map((m) => (
                      <tr key={m.uid}>
                        <td className="py-3 px-4">
                          <div className="text-xs font-medium text-[#F4F4F5]">{m.fullName}</div>
                          <div className="text-[11px] font-mono text-[#71717A]">{m.uid}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-[#D4D4D8]">{m.role}</td>
                        <td className="py-3 px-4 text-xs font-mono tabular-nums text-[#E5C558]">
                          {m.permissions.length}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <span className={m.status === 'active' ? 'text-emerald-400' : 'text-rose-400'}>
                            {m.status === 'active' ? 'نشط' : 'موقوف'}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleToggleMember(m)}
                            className="px-2.5 py-1 rounded border border-[#272730] text-xs text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                          >
                            {m.status === 'active' ? 'سحب الصلاحية' : 'إعادة التفعيل'}
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}

      {/* 3. Cloud Branding */}
      {subTab === 'branding' ? (
        !activeTenant ? (
          <EmptyBlock title="لا توجد مساحة عميل نشطة" description="أنشئ عميلاً سحابياً أولاً لتعديل هويته في Firestore." />
        ) : (
          <form onSubmit={handleUpdateBranding} className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4 max-w-2xl">
            <h3 className="text-base font-semibold text-[#F4F4F5]">تحديث الهوية التجارية مباشرةً في Firestore</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">الاسم التجاري</span>
                <input
                  required
                  value={brandForm.brandName}
                  onChange={(e) => setBrandForm({ ...brandForm, brandName: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">اللون المميز</span>
                <input
                  type="color"
                  value={brandForm.primaryColor}
                  onChange={(e) => setBrandForm({ ...brandForm, primaryColor: e.target.value })}
                  className="w-full h-10 rounded-lg bg-[#16161C] border border-[#272730] p-1"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">هاتف التواصل</span>
                <input
                  value={brandForm.contactPhone}
                  onChange={(e) => setBrandForm({ ...brandForm, contactPhone: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">البريد الإلكتروني</span>
                <input
                  type="email"
                  value={brandForm.contactEmail}
                  onChange={(e) => setBrandForm({ ...brandForm, contactEmail: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              حفظ في Cloud Firestore
            </button>
          </form>
        )
      ) : null}

      {/* 4. Immutable Audit Logs */}
      {subTab === 'audit' ? (
        !activeTenant ? (
          <EmptyBlock title="لا توجد مساحة عميل نشطة" description="أنشئ عميلاً سحابياً أولاً لاستعراض سجل التدقيق." />
        ) : (
          <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-x-auto">
            <div className="px-6 py-4 border-b border-[#272730] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#F4F4F5]">سجل العمليات غير القابل للتعديل (Firestore Audit Logs)</h3>
              <button
                type="button"
                onClick={() => loadTenantSecurityData(activeTenant.id)}
                className="text-xs text-[#E5C558] hover:underline cursor-pointer"
              >
                تحديث
              </button>
            </div>
            <table className="w-full text-sm text-right">
              <thead className="border-b border-[#272730] text-xs text-[#71717A]">
                <tr>
                  <th className="py-3 px-4 font-medium">التوقيت</th>
                  <th className="py-3 px-4 font-medium">المنفّذ</th>
                  <th className="py-3 px-4 font-medium">الإجراء</th>
                  <th className="py-3 px-4 font-medium">الهدف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#272730]/70">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-xs text-[#71717A]">
                      لا توجد سجلات بعد.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.id}>
                      <td className="py-3 px-4 text-xs text-[#71717A] whitespace-nowrap">
                        {formatDateTimeAr(l.createdAt || null)}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#D4D4D8]">{l.actorName}</td>
                      <td className="py-3 px-4 text-xs text-[#F4F4F5]">{l.action}</td>
                      <td className="py-3 px-4 text-xs font-mono text-[#E5C558]">{l.targetLabel}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )
      ) : null}
    </div>
  );
};

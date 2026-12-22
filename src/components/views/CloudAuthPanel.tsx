import React, { useState } from 'react';
import { Cloud, LogIn, LogOut, Plus, RefreshCw, ShieldCheck } from 'lucide-react';
import { useFirebase } from '../../context/FirebaseContext';
import type { LicenseType } from '../../types/domain';
import { LICENSE_TYPE_LABELS } from '../../utils/formatters';
import { MetricTile, PageHeading } from '../ui/SectionPrimitives';
import { TenantSecurityPanel } from './TenantSecurityPanel';

export const CloudAuthPanel: React.FC = () => {
  const {
    authReady,
    user,
    profile,
    isSuperAdmin,
    connectionStatus,
    cloudTenants,
    loadingTenants,
    authBusy,
    errorMessage,
    firebaseMeta,
    signInWithGoogle,
    signOut,
    refreshCloudTenants,
    createMyCloudTenant,
    loadTenantDetails,
    runLiveSecretBlockTest,
    clearError,
  } = useFirebase();

  const [newTenantName, setNewTenantName] = useState('');
  const [newBrandName, setNewBrandName] = useState('');
  const [licenseType, setLicenseType] = useState<LicenseType>('saas_cloud');
  const [selectedDetails, setSelectedDetails] = useState<{
    tenantId: string;
    networks: number;
    packages: number;
    cards: number;
    logs: number;
  } | null>(null);
  const [secretTestResult, setSecretTestResult] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTenantName.trim()) return;
    setBusyAction(true);
    const created = await createMyCloudTenant({
      name: newTenantName.trim(),
      brandName: newBrandName.trim() || newTenantName.trim(),
      licenseType,
    });
    if (created) {
      setNewTenantName('');
      setNewBrandName('');
    }
    setBusyAction(false);
  };

  const handleInspectTenant = async (tenantId: string) => {
    setBusyAction(true);
    try {
      const data = await loadTenantDetails(tenantId);
      if (data) {
        setSelectedDetails({
          tenantId,
          networks: data.networks.length,
          packages: data.packages.length,
          cards: data.cards.length,
          logs: data.logs.length,
        });
      }
    } finally {
      setBusyAction(false);
    }
  };

  const handleSecretProbe = async (tenantId: string) => {
    setBusyAction(true);
    const res = await runLiveSecretBlockTest(tenantId);
    setSecretTestResult(res.detail);
    setBusyAction(false);
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="الربط السحابي (Firebase Auth & Cloud Firestore)"
        subtitle="تسجيل الدخول الحقيقي بحساب Google وإدارة مساحات عمل العملاء المحفوظة فعلياً في قاعدة بيانات Firestore مع قواعد الحماية المنشورة."
        action={
          user ? (
            <button
              type="button"
              disabled={authBusy}
              onClick={signOut}
              className="flex items-center gap-2 px-4 py-2 rounded-lg border border-[#272730] hover:border-rose-500/50 text-xs text-[#F4F4F5] hover:text-rose-300 cursor-pointer whitespace-nowrap"
            >
              <LogOut size={14} />
              تسجيل الخروج
            </button>
          ) : (
            <button
              type="button"
              disabled={!authReady || authBusy}
              onClick={signInWithGoogle}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-60"
            >
              <LogIn size={14} />
              تسجيل الدخول بحساب Google
            </button>
          )
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="حالة الاتصال بـ Firestore"
          value={connectionStatus?.online ? 'متاح' : 'غير متصل'}
          detail={connectionStatus?.message || 'جاري التحقق عند الإقلاع...'}
          accent={Boolean(connectionStatus?.online)}
        />
        <MetricTile
          label="معرّف المشروع (Project ID)"
          value={firebaseMeta.projectId}
          detail="خطة Spark المجانية"
        />
        <MetricTile
          label="حالة جلسة المستخدم"
          value={user ? 'موثّق' : 'غير مسجّل'}
          detail={user ? user.email || '' : 'الواجهة الحالية تعمل ببيانات Demo'}
        />
        <MetricTile
          label="دورك السحابي"
          value={!user ? 'زائر' : isSuperAdmin ? 'Super Admin' : 'صاحب مساحة'}
          detail={profile?.status === 'active' ? 'حساب نشط' : '—'}
        />
      </div>

      {errorMessage ? (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-200 flex items-start justify-between gap-3">
          <div className="leading-relaxed break-all">{errorMessage}</div>
          <button type="button" onClick={clearError} className="text-rose-300 underline cursor-pointer shrink-0">
            إخفاء
          </button>
        </div>
      ) : null}

      {!user ? (
        <div className="rounded-xl border border-[#272730] bg-[#111115] p-8 text-center space-y-4">
          <Cloud size={34} className="mx-auto text-[#D4AF37]" />
          <h2 className="text-lg font-semibold text-[#F4F4F5]">سجّل الدخول لتفعيل قاعدة البيانات الحقيقية</h2>
          <p className="text-sm text-[#A1A1AA] max-w-xl mx-auto leading-relaxed">
            تم تجهيز Firebase Authentication وقاعدة Cloud Firestore ونشر قواعد الحماية المشددة بنجاح. اضغط الزر التالي لتسجيل الدخول بحساب Google وإنشاء أول مساحة عمل سحابية معزولة.
          </p>
          <button
            type="button"
            disabled={!authReady || authBusy}
            onClick={signInWithGoogle}
            className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-sm font-semibold cursor-pointer disabled:opacity-60"
          >
            <LogIn size={16} />
            {authBusy ? 'جاري فتح نافذة Google...' : 'تسجيل الدخول بحساب Google'}
          </button>
          <div className="text-xs text-[#71717A] font-mono">
            Database ID: {firebaseMeta.databaseId}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Create Cloud Tenant Workspace */}
          <form
            onSubmit={handleCreateTenant}
            className="rounded-xl border border-[#D4AF37]/30 bg-[#111115] p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[#F4F4F5]">إنشاء مساحة عمل عميل حقيقية في Firestore</h2>
                <p className="text-xs text-[#A1A1AA] mt-0.5">
                  يحفظ هذا الإجراء مستند العميل وشبكته الأولى وباقة نموذجية وإعدادات البوابة وسجل Audit Log ضمن معاملة ذرية واحدة.
                </p>
              </div>
              <button
                type="button"
                disabled={loadingTenants}
                onClick={refreshCloudTenants}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#272730] text-xs text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer whitespace-nowrap"
              >
                <RefreshCw size={13} className={loadingTenants ? 'animate-spin' : ''} />
                تحديث القائمة
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">اسم العميل / المنشأة</span>
                <input
                  required
                  value={newTenantName}
                  onChange={(e) => setNewTenantName(e.target.value)}
                  placeholder="مثال: شبكة النور السريعة"
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">الاسم التجاري للشبكة</span>
                <input
                  value={newBrandName}
                  onChange={(e) => setNewBrandName(e.target.value)}
                  placeholder="النور نت"
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">نوع الترخيص</span>
                <select
                  value={licenseType}
                  onChange={(e) => setLicenseType(e.target.value as LicenseType)}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                >
                  <option value="saas_cloud">منصة SaaS سحابية</option>
                  <option value="standalone_license">نسخة مستقلة للعميل</option>
                </select>
              </label>
            </div>
            <button
              type="submit"
              disabled={busyAction || loadingTenants}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              <Plus size={14} />
              {busyAction ? 'جاري الحفظ في السحابة...' : 'إنشاء وحفظ في Firestore'}
            </button>
          </form>

          {/* Cloud Tenants List */}
          <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#272730] flex items-center justify-between">
              <h3 className="text-base font-semibold text-[#F4F4F5]">مساحات العمل المحفوظة في Firestore</h3>
              <span className="text-xs text-[#71717A] tabular-nums">{cloudTenants.length} سجل</span>
            </div>
            {cloudTenants.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#A1A1AA]">
                لا توجد مساحات عمل سحابية بعد. استخدم النموذج أعلاه لإنشاء أول عميل فعلي داخل قاعدة البيانات.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-right">
                  <thead className="border-b border-[#272730] text-xs text-[#71717A]">
                    <tr>
                      <th className="py-3 px-4 font-medium">العميل / الهوية</th>
                      <th className="py-3 px-4 font-medium">الترخيص</th>
                      <th className="py-3 px-4 font-medium">الحالة</th>
                      <th className="py-3 px-4 font-medium">إجراءات التحقق</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#272730]/70">
                    {cloudTenants.map((t) => (
                      <tr key={t.id} className="hover:bg-[#16161C]">
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-[#F4F4F5]">{t.name}</div>
                          <div className="text-xs font-mono text-[#71717A]">{t.id}</div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#D4D4D8]">
                          {LICENSE_TYPE_LABELS[t.licenseType]}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-emerald-400">
                          {t.status === 'active' ? 'نشط' : t.status}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => handleInspectTenant(t.id)}
                              className="px-2.5 py-1 rounded border border-[#272730] text-[#E5C558] hover:border-[#D4AF37]/50 cursor-pointer"
                            >
                              قراءة السجلات
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSecretProbe(t.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#272730] text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                            >
                              <ShieldCheck size={12} />
                              اختبار حجب الأسرار
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {selectedDetails ? (
            <div className="rounded-xl border border-[#272730] bg-[#16161C] p-5 text-xs text-[#D4D4D8] space-y-2">
              <div className="font-semibold text-[#E5C558]">
                ملخص القراءة الفعلية من Firestore للمساحة: {selectedDetails.tenantId}
              </div>
              <div className="font-mono tabular-nums">
                networks: {selectedDetails.networks} · packages: {selectedDetails.packages} · hotspotCards: {selectedDetails.cards} · auditLogs: {selectedDetails.logs}
              </div>
            </div>
          ) : null}

          {secretTestResult ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-200">
              {secretTestResult}
            </div>
          ) : null}

          <div className="pt-4 border-t border-[#272730] space-y-4">
            <h2 className="text-lg font-semibold text-[#F4F4F5]">
              نظام العملاء وعزل البيانات والصلاحيات (المرحلة 3 — Cloud Firestore)
            </h2>
            <TenantSecurityPanel />
          </div>
        </div>
      )}
    </div>
  );
};

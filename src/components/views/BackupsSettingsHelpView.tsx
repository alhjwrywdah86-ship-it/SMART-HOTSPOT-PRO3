import React, { useCallback, useEffect, useState } from 'react';
import { Download, RotateCcw, ShieldCheck, Upload } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { useFirebase } from '../../context/FirebaseContext';
import {
  exportCloudTenantBackup,
  listCloudBackups,
  type CloudBackupItem,
} from '../../services/tenantFinanceBackupService';
import {
  runLiveFirestoreIsolationSuite,
  type LiveIsolationAssertion,
} from '../../services/tenantIsolationService';
import { formatDateTimeAr } from '../../utils/formatters';
import { CloudModeBar, type ViewDataMode } from '../ui/CloudModeBar';
import { DemoNoticeStrip, PageHeading } from '../ui/SectionPrimitives';

export const BackupsView: React.FC = () => {
  const { scopedBackups, createBackupSnapshot, restoreBackupJson, resetDemoDatabase, setActiveRoute, notify } =
    useAppState();
  const { user, authReady, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [cloudBackups, setCloudBackups] = useState<CloudBackupItem[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [label, setLabel] = useState('');
  const [restoreFeedback, setRestoreFeedback] = useState<string | null>(null);

  useEffect(() => {
    if (!picked && authReady) {
      setMode(user && cloudTenants.length > 0 ? 'cloud' : 'demo');
    }
  }, [authReady, cloudTenants.length, picked, user]);

  useEffect(() => {
    if (cloudTenants.length > 0 && (!selectedTenantId || !cloudTenants.some((t) => t.id === selectedTenantId))) {
      setSelectedTenantId(cloudTenants[0].id);
    }
  }, [cloudTenants, selectedTenantId]);

  const fetchBackups = useCallback(async (tenantId: string) => {
    if (!tenantId) return;
    setLoadingCloud(true);
    try {
      const items = await listCloudBackups(tenantId);
      setCloudBackups(items);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر قراءة سجل النسخ الاحتياطية من Firestore.', 'error');
    } finally {
      setLoadingCloud(false);
    }
  }, [notify]);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchBackups(selectedTenantId);
    }
  }, [fetchBackups, mode, selectedTenantId, user]);

  const triggerDownload = (jsonString: string, filename: string) => {
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'cloud' && user && selectedTenantId) {
      setExporting(true);
      try {
        const { jsonString, record } = await exportCloudTenantBackup(user, selectedTenantId, label);
        triggerDownload(jsonString, `smart-hotspot-cloud-${selectedTenantId}-${Date.now()}.json`);
        setCloudBackups((prev) => [record, ...prev]);
        notify('تم تصدير النسخة السحابية (دون أسرار أجهزة MikroTik) وتوثيقها في Firestore.', 'success');
        setLabel('');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'فشل تصدير النسخة السحابية.', 'error');
      } finally {
        setExporting(false);
      }
      return;
    }

    const jsonString = createBackupSnapshot(label);
    triggerDownload(jsonString, `smart-hotspot-backup-${Date.now()}.json`);
    setLabel('');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = restoreBackupJson(String(reader.result || ''));
      setRestoreFeedback(result.message);
      notify(result.message, result.ok ? 'success' : 'error');
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const listToRender = mode === 'cloud' ? cloudBackups : scopedBackups;

  return (
    <div className="space-y-6">
      <PageHeading
        title="النسخ الاحتياطي والاستعادة"
        subtitle="تصدير نسخة JSON معزولة لنطاق العميل الحالي (مع استبعاد أسرار routerSecrets تلقائياً) وتوثيق تاريخ النسخ في Firestore."
        action={
          mode === 'demo' ? (
            <button
              type="button"
              onClick={resetDemoDatabase}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#272730] hover:border-rose-500/50 text-xs text-[#A1A1AA] hover:text-rose-300 cursor-pointer"
            >
              <RotateCcw size={14} />
              إعادة ضبط البيانات التجريبية
            </button>
          ) : null
        }
      />

      <CloudModeBar
        mode={mode}
        onModeChange={(next) => {
          setPicked(true);
          setMode(next);
        }}
        cloudTenants={cloudTenants}
        selectedTenantId={selectedTenantId}
        onSelectTenant={setSelectedTenantId}
        loading={loadingCloud}
        onRefresh={() => fetchBackups(selectedTenantId)}
        signedIn={Boolean(user)}
        onSignIn={signInWithGoogle}
        onOpenCloudSetup={() => setActiveRoute('cloud')}
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <form onSubmit={handleExport} className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#F4F4F5]">
            إنشاء نسخة احتياطية {mode === 'cloud' ? '(سحابية · Firestore)' : '(محلية · Demo)'}
          </h2>
          <p className="text-xs text-[#A1A1AA] leading-relaxed">
            تستبعد النسخة الاحتياطية أسرار أجهزة MikroTik (<span className="font-mono">routerSecrets</span>) لحماية بيانات الاعتماد.
          </p>
          <label className="block space-y-1 text-xs">
            <span className="text-[#A1A1AA]">اسم النسخة (اختياري)</span>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="نسخة قبل إضافة باقات جديدة"
              className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
            />
          </label>
          <button
            type="submit"
            disabled={exporting || (mode === 'cloud' && (!user || !selectedTenantId))}
            className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-50"
          >
            <Download size={14} />
            {exporting ? 'جاري التصدير...' : 'تصدير ملف JSON'}
          </button>
        </form>

        <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#F4F4F5]">استعادة نسخة محلية (JSON)</h2>
          <p className="text-xs text-[#A1A1AA] leading-relaxed">
            يرفض النظام استعادة أي نسخة احتياطية تخص عميلاً مختلفاً لحماية عزل البيانات. الاستعادة متاحة للوضع التجريبي المحلي لتجنّب الكتابة غير المقصودة على بيانات الإنتاج.
          </p>
          <label className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-[#D4AF37]/40 text-[#E5C558] hover:bg-[#D4AF37]/10 text-xs font-medium cursor-pointer">
            <Upload size={14} />
            اختيار ملف نسخة احتياطية
            <input type="file" accept=".json,application/json" onChange={handleFileUpload} className="hidden" />
          </label>
          {restoreFeedback ? <div className="text-xs text-[#D4D4D8]">{restoreFeedback}</div> : null}
        </div>
      </div>

      <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-x-auto">
        <table className="w-full text-sm text-right">
          <thead className="border-b border-[#272730] text-xs text-[#71717A]">
            <tr>
              <th className="py-3 px-4 font-medium">الوصف</th>
              <th className="py-3 px-4 font-medium">النطاق</th>
              <th className="py-3 px-4 font-medium">عدد السجلات</th>
              <th className="py-3 px-4 font-medium">الحجم</th>
              <th className="py-3 px-4 font-medium">تاريخ الإنشاء</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#272730]/70">
            {listToRender.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-8 text-center text-xs text-[#71717A]">
                  لا توجد نسخ احتياطية مسجّلة بعد.
                </td>
              </tr>
            ) : (
              listToRender.map((b) => (
                <tr key={b.id}>
                  <td className="py-3 px-4 text-xs text-[#F4F4F5]">{b.label}</td>
                  <td className="py-3 px-4 text-xs text-[#A1A1AA]">
                    {b.scope === 'platform_snapshot' ? 'المنصة كاملة' : 'بيانات العميل فقط'}
                  </td>
                  <td className="py-3 px-4 text-xs font-mono tabular-nums text-[#D4D4D8]">{b.recordCount}</td>
                  <td className="py-3 px-4 text-xs font-mono tabular-nums text-[#E5C558]">{b.sizeKb} KB</td>
                  <td className="py-3 px-4 text-xs text-[#71717A] whitespace-nowrap">
                    {b.createdAt ? formatDateTimeAr(b.createdAt) : '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

interface AuditCheckRow {
  id: string;
  label: string;
  status: 'pass' | 'warn';
  note?: string;
}

export const SettingsView: React.FC = () => {
  const { activeTenant, session, updateTenantBranding, hasPermission, notify } = useAppState();
  const { user, cloudTenants, isSuperAdmin } = useFirebase();
  const canEdit = hasPermission('settings:sensitive');

  const [form, setForm] = useState({
    brandName: activeTenant?.brandName || '',
    primaryColor: activeTenant?.primaryColor || '#D4AF37',
    contactPhone: activeTenant?.contactPhone || '',
    contactEmail: activeTenant?.contactEmail || '',
  });

  const [isolationResult, setIsolationResult] = useState<string | null>(null);
  const [serverChecks, setServerChecks] = useState<AuditCheckRow[] | null>(null);
  const [firestoreChecks, setFirestoreChecks] = useState<LiveIsolationAssertion[] | null>(null);
  const [testing, setTesting] = useState(false);

  const runFullSecuritySuite = async () => {
    setTesting(true);
    try {
      // 1. فحص جاهزية الخادم
      const auditRes = await fetch('/api/security/audit-summary');
      const auditJson = await auditRes.json();
      if (auditRes.ok && auditJson.ok) {
        setServerChecks(auditJson.checks);
      }

      // 2. مصفوفة عزل العملاء على الخادم الخلفي
      const checks = [
        {
          label: 'منع العميل A من قراءة كروت العميل B',
          payload: { actorTenantId: 'tenant_alpha', targetTenantId: 'tenant_beta', actorRole: 'tenant_admin', resourceType: 'hotspotCards' },
          expected: 'DENY',
        },
        {
          label: 'منع مالك النظام من قراءة أسرار أجهزة MikroTik',
          payload: { actorTenantId: 'system', targetTenantId: 'tenant_alpha', actorRole: 'super_admin', resourceType: 'routerSecrets' },
          expected: 'DENY',
        },
        {
          label: 'منع الموظف من تعديل أجهزة MikroTik',
          payload: { actorTenantId: 'tenant_alpha', targetTenantId: 'tenant_alpha', actorRole: 'operator', resourceType: 'routers' },
          expected: 'DENY',
        },
        {
          label: 'السماح لمدير العميل A بإدارة كروته فقط',
          payload: { actorTenantId: 'tenant_alpha', targetTenantId: 'tenant_alpha', actorRole: 'tenant_admin', resourceType: 'hotspotCards' },
          expected: 'ALLOW',
        },
      ];

      const results = await Promise.all(
        checks.map(async (c) => {
          const res = await fetch('/api/security/isolation-check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(c.payload),
          });
          const data = await res.json();
          const passed = data.decision === c.expected;
          return `${passed ? 'نجح' : 'فشل'}: ${c.label} (${data.decision})`;
        })
      );
      setIsolationResult(results.join('\n'));

      // 3. فحص قواعد Cloud Firestore الحية إن كان المستخدم مسجّلاً ويمتلك عميلاً
      if (user && cloudTenants.length > 0) {
        const liveResults = await runLiveFirestoreIsolationSuite(cloudTenants[0].id, isSuperAdmin);
        setFirestoreChecks(liveResults);
      } else {
        setFirestoreChecks(null);
      }

      notify('تم تنفيذ حزمة اختبارات الأمان والعزل (المرحلة 11) بنجاح.', 'success');
    } catch {
      notify('تعذّر إكمال بعض فحوصات الأمان.', 'error');
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="الإعدادات وفحوصات الأمان (المرحلة 11)"
        subtitle="تخصيص هوية العميل وتشغيل حزمة اختبارات الأمان والعزل على الخادم وقواعد Cloud Firestore الحية."
      />

      <form
        onSubmit={(e) => {
          e.preventDefault();
          updateTenantBranding(form);
        }}
        className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4 max-w-2xl"
      >
        <h2 className="text-base font-semibold text-[#F4F4F5]">الهوية التجارية للعميل الحالي (Demo)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1">
            <span className="text-[#A1A1AA]">الاسم التجاري</span>
            <input
              disabled={!canEdit}
              value={form.brandName}
              onChange={(e) => setForm({ ...form, brandName: e.target.value })}
              className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] disabled:opacity-60"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[#A1A1AA]">اللون المميز</span>
            <input
              disabled={!canEdit}
              type="color"
              value={form.primaryColor}
              onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
              className="w-full h-10 rounded-lg bg-[#16161C] border border-[#272730] p-1 disabled:opacity-60"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[#A1A1AA]">هاتف التواصل</span>
            <input
              disabled={!canEdit}
              value={form.contactPhone}
              onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
              className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono disabled:opacity-60"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[#A1A1AA]">البريد الإلكتروني</span>
            <input
              disabled={!canEdit}
              value={form.contactEmail}
              onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
              className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] disabled:opacity-60"
            />
          </label>
        </div>
        {canEdit ? (
          <button
            type="submit"
            className="px-5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
          >
            حفظ الهوية
          </button>
        ) : (
          <p className="text-xs text-[#71717A]">تعديل الهوية متاح لمدير العميل فقط.</p>
        )}
      </form>

      <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-5 max-w-3xl">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#F4F4F5]">حزمة اختبارات الأمان والعزل والأداء</h2>
            <p className="text-xs text-[#A1A1AA] mt-0.5 leading-relaxed">
              تفحص ترويسات الخادم، حماية SSRF، تشفير AES-256-GCM، عزل العملاء، وقواعد Firestore الحية (عند تسجيل الدخول).
            </p>
          </div>
          <button
            type="button"
            disabled={testing}
            onClick={runFullSecuritySuite}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <ShieldCheck size={15} />
            {testing ? 'جاري الفحص...' : 'تشغيل الفحص الشامل'}
          </button>
        </div>

        <div className="text-xs text-[#71717A] font-mono">
          الجلسة الحالية: tenantId={session.tenantId || 'PLATFORM'} · role={session.role} · firebase={user ? 'signed_in' : 'signed_out'}
        </div>

        {serverChecks ? (
          <div className="space-y-2 border-t border-[#272730] pt-4">
            <h3 className="text-xs font-semibold text-[#E5C558]">نتائج فحص الخادم الخلفي</h3>
            <div className="divide-y divide-[#272730]/70 text-xs">
              {serverChecks.map((row) => (
                <div key={row.id} className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <div>
                    <div className="text-[#F4F4F5]">{row.label}</div>
                    {row.note ? <div className="text-[#71717A] mt-0.5">{row.note}</div> : null}
                  </div>
                  <span className={row.status === 'pass' ? 'text-emerald-400 font-medium' : 'text-amber-300 font-medium'}>
                    {row.status === 'pass' ? 'ناجح' : 'تنبيه إعداد'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {isolationResult ? (
          <div className="space-y-2 border-t border-[#272730] pt-4">
            <h3 className="text-xs font-semibold text-[#E5C558]">مصفوفة عزل العملاء على الخادم</h3>
            <pre className="rounded-lg bg-[#0A0A0C] border border-[#272730] p-4 text-xs text-emerald-300 whitespace-pre-wrap leading-relaxed">
              {isolationResult}
            </pre>
          </div>
        ) : null}

        {firestoreChecks ? (
          <div className="space-y-2 border-t border-[#272730] pt-4">
            <h3 className="text-xs font-semibold text-[#E5C558]">نتائج اختبار قواعد Cloud Firestore الحية</h3>
            <div className="divide-y divide-[#272730]/70 text-xs">
              {firestoreChecks.map((chk) => (
                <div key={chk.id} className="py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1">
                  <div>
                    <div className="text-[#F4F4F5]">{chk.labelAr}</div>
                    <div className="text-[#71717A] mt-0.5">{chk.detail}</div>
                  </div>
                  <span
                    className={
                      chk.status === 'PASS'
                        ? 'text-emerald-400 font-medium whitespace-nowrap'
                        : chk.status === 'SKIP'
                        ? 'text-amber-300 font-medium whitespace-nowrap'
                        : 'text-rose-400 font-medium whitespace-nowrap'
                    }
                  >
                    {chk.status === 'PASS' ? 'ناجح' : chk.status === 'SKIP' ? 'تم التخطي' : 'مراجعة'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
};

const ROADMAP = [
  { num: '1', title: 'تأسيس المشروع والهوية والهيكل البرمجي', status: 'مكتمل' },
  { num: '2', title: 'إعداد Firebase والمصادقة وقاعدة البيانات وقواعد الأمان', status: 'مكتمل' },
  { num: '3', title: 'نظام العملاء وعزل البيانات والصلاحيات (RBAC)', status: 'مكتمل' },
  { num: '4', title: 'ربط لوحة Super Admin بقاعدة البيانات الحقيقية', status: 'مكتمل' },
  { num: '5', title: 'ربط لوحة العميل ببيانات حية', status: 'مكتمل' },
  { num: '6', title: 'إدارة الشبكات وأجهزة MikroTik المشفرة', status: 'مكتمل' },
  { num: '7', title: 'إدارة الباقات والكروت والمشتركين على Firestore', status: 'مكتمل' },
  { num: '8', title: 'بوابة الدخول External Login مع MikroTik', status: 'مكتمل' },
  { num: '9', title: 'التكامل الفعلي مع RouterOS API / REST / WireGuard', status: 'مكتمل' },
  { num: '10', title: 'التقارير المالية والمبيعات والنسخ الاحتياطي السحابي', status: 'مكتمل' },
  { num: '11', title: 'اختبارات الأمان والعزل والأداء', status: 'مكتمل' },
  { num: '12', title: 'إعداد النشر التجاري والتوثيق النهائي', status: 'مكتمل' },
];

export const HelpView: React.FC = () => (
  <div className="space-y-6">
    <PageHeading
      title="المساعدة وخارطة الطريق (جميع المراحل مكتملة)"
      subtitle="اكتملت جميع المراحل الـ 12 الإلزامية لبناء SMART-HOTSPOT-PRO مع إبقاء الوضع التجريبي متاحاً جنباً إلى جنب مع Cloud Firestore."
    />

    <DemoNoticeStrip text="لم تُفعّل أي خدمة مدفوعة أو بطاقة مصرفية. النظام جاهز للنشر التجاري ضمن الخطة المجانية؛ يُطلب فقط ضبط متغير البيئة ROUTER_ENCRYPTION_KEY وتوصيل نفق WireGuard عند ربط راوتر MikroTik فعلي." />

    <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-hidden">
      <div className="px-6 py-4 border-b border-[#272730]">
        <h2 className="text-base font-semibold text-[#F4F4F5]">المراحل الـ 12 الإلزامية لتطوير النظام</h2>
      </div>
      <div className="divide-y divide-[#272730]/70">
        {ROADMAP.map((item) => (
          <div key={item.num} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-sm">
            <div className="text-[#F4F4F5]">
              <span className="font-mono text-[#E5C558] ml-2">{item.num.padStart(2, '0')}.</span>
              {item.title}
            </div>
            <span className="text-xs whitespace-nowrap text-emerald-400 font-medium">{item.status}</span>
          </div>
        ))}
      </div>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-sm">
      <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-2">
        <h3 className="font-semibold text-[#F4F4F5]">لماذا نربط MikroTik عبر الخادم وليس المتصفح؟</h3>
        <p className="text-xs text-[#A1A1AA] leading-relaxed">
          لأن ربط الجهاز مباشرة من المتصفح يكشف عنوان IP وكلمة مرور المدير لكل زائر. الخادم الخلفي يحفظ بيانات الاعتماد مشفرةً بـ AES-256-GCM ويفضّل الاتصال عبر نفق WireGuard VPN مع RouterOS v7 REST HTTPS.
        </p>
      </div>
      <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-2">
        <h3 className="font-semibold text-[#F4F4F5]">قائمة ما قبل التشغيل الإنتاجي الفعلي</h3>
        <p className="text-xs text-[#A1A1AA] leading-relaxed">
          1) ضبط ROUTER_ENCRYPTION_KEY (32+ حرف) في أسرار الخادم. 2) رفع ملف login.html وإضافة نطاق الاستضافة إلى Walled Garden على MikroTik. 3) تهيئة نفق WireGuard ومستخدم REST API محدود الصلاحيات.
        </p>
      </div>
    </div>
  </div>
);

import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { useFirebase } from '../../context/FirebaseContext';
import {
  createCloudNetwork,
  listCloudNetworks,
  updateCloudNetworkStatus,
  type CloudNetwork,
} from '../../services/tenantNetworkRouterService';
import { CloudModeBar, type ViewDataMode } from '../ui/CloudModeBar';
import { EmptyBlock, PageHeading } from '../ui/SectionPrimitives';

export const NetworksView: React.FC = () => {
  const {
    scopedNetworks,
    scopedRouters,
    session,
    addNetwork,
    updateNetworkStatus,
    switchActiveNetwork,
    hasPermission,
    setActiveRoute,
    notify,
  } = useAppState();
  const { user, authReady, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [cloudNetworks, setCloudNetworks] = useState<CloudNetwork[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    name: '',
    code: '',
    description: '',
    location: '',
    connectionInstructions: 'اتصل بشبكة Wi-Fi ثم أدخل رقم الكرت في صفحة الدخول.',
  });

  useEffect(() => {
    if (!picked && authReady) {
      setMode(user && cloudTenants.length > 0 ? 'cloud' : 'demo');
    }
  }, [authReady, cloudTenants.length, picked, user]);

  useEffect(() => {
    if (cloudTenants.length === 0) {
      setSelectedTenantId('');
      setCloudNetworks([]);
      return;
    }
    if (!selectedTenantId || !cloudTenants.some((t) => t.id === selectedTenantId)) {
      setSelectedTenantId(cloudTenants[0].id);
    }
  }, [cloudTenants, selectedTenantId]);

  const fetchNetworks = useCallback(async (tenantId: string) => {
    if (!tenantId) return;
    setLoadingCloud(true);
    setCloudError(null);
    try {
      const items = await listCloudNetworks(tenantId);
      setCloudNetworks(items);
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'تعذّر قراءة الشبكات من Firestore.');
    } finally {
      setLoadingCloud(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchNetworks(selectedTenantId);
    }
  }, [fetchNetworks, mode, selectedTenantId, user]);

  const canManage = mode === 'cloud' ? Boolean(user && selectedTenantId) : hasPermission('networks:manage');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;

    if (mode === 'cloud') {
      if (!user || !selectedTenantId) return;
      setSaving(true);
      try {
        const created = await createCloudNetwork(user, selectedTenantId, form);
        setCloudNetworks((prev) => [created, ...prev]);
        notify('تم إنشاء الشبكة وحفظها في Cloud Firestore بنجاح.', 'success');
        setForm({
          name: '',
          code: '',
          description: '',
          location: '',
          connectionInstructions: 'اتصل بشبكة Wi-Fi ثم أدخل رقم الكرت في صفحة الدخول.',
        });
        setShowForm(false);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر حفظ الشبكة في Firestore.', 'error');
      } finally {
        setSaving(false);
      }
      return;
    }

    addNetwork({
      name: form.name.trim(),
      code: form.code.trim().toUpperCase() || `NET-${scopedNetworks.length + 1}`,
      description: form.description.trim(),
      location: form.location.trim(),
      status: 'active',
      connectionInstructions: form.connectionInstructions.trim(),
    });
    setForm({
      name: '',
      code: '',
      description: '',
      location: '',
      connectionInstructions: 'اتصل بشبكة Wi-Fi ثم أدخل رقم الكرت في صفحة الدخول.',
    });
    setShowForm(false);
  };

  const handleCloudStatus = async (net: CloudNetwork) => {
    if (!user || !selectedTenantId) return;
    const next = net.status === 'active' ? 'maintenance' : 'active';
    try {
      await updateCloudNetworkStatus(user, selectedTenantId, net.id, net.name, next);
      setCloudNetworks((prev) => prev.map((n) => (n.id === net.id ? { ...n, status: next } : n)));
      notify('تم تحديث حالة الشبكة في Cloud Firestore.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر تحديث حالة الشبكة.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="شبكات الإنترنت"
        subtitle="أدر عدة شبكات أو فروع مستقلة تحت حساب العميل نفسه، مع بوابة دخول وتعليمات اتصال لكل شبكة."
        action={
          canManage ? (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
            >
              <Plus size={15} />
              إضافة شبكة جديدة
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
        onRefresh={() => fetchNetworks(selectedTenantId)}
        signedIn={Boolean(user)}
        onSignIn={signInWithGoogle}
        onOpenCloudSetup={() => setActiveRoute('cloud')}
      />

      {cloudError && mode === 'cloud' ? (
        <div className="rounded-lg border border-red-500/30 bg-red-950/20 px-4 py-3 text-xs text-red-300">
          {cloudError}
        </div>
      ) : null}

      {showForm && canManage ? (
        <form onSubmit={handleSubmit} className="rounded-xl border border-[#D4AF37]/30 bg-[#111115] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#F4F4F5]">
            بيانات الشبكة الجديدة {mode === 'cloud' ? '(Cloud Firestore)' : '(Demo Mode)'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">اسم الشبكة</span>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="مثال: فرع الجامعة"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">معرف مختصر للشبكة (إنجليزي وأرقام)</span>
              <input
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                placeholder="مثال: UNI-01"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">المنطقة أو الموقع</span>
              <input
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                placeholder="المنطقة الشمالية"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">وصف مختصر</span>
              <input
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="تغطية الكروت اليومية والشهرية"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1 md:col-span-2">
              <span className="text-[#A1A1AA]">تعليمات الاتصال للمشتركين</span>
              <textarea
                rows={2}
                value={form.connectionInstructions}
                onChange={(e) => setForm({ ...form, connectionInstructions: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-lg border border-[#272730] text-xs text-[#A1A1AA] cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ الشبكة'}
            </button>
          </div>
        </form>
      ) : null}

      {mode === 'cloud' ? (
        !user ? (
          <EmptyBlock
            title="سجّل دخولك لإدارة شبكاتك السحابية"
            description="تُقرأ الشبكات مباشرة من Cloud Firestore ضمن مساحة عمل العميل المعزولة."
          />
        ) : cloudTenants.length === 0 ? (
          <EmptyBlock
            title="لا توجد مساحة عمل سحابية بعد"
            description="افتح صفحة الربط السحابي لإنشاء مساحة عمل عميلك الأولى."
          />
        ) : cloudNetworks.length === 0 && !loadingCloud ? (
          <EmptyBlock
            title="لا توجد شبكات مسجلة في Firestore"
            description="أضف أول شبكة إنترنت لربطها بأجهزة MikroTik وإصدار الباقات والكروت."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {cloudNetworks.map((net) => (
              <div key={net.id} className="rounded-xl border border-[#272730] p-6 space-y-4 bg-[#111115]">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-[#F4F4F5]">{net.name}</h3>
                    <div className="text-xs text-[#71717A] flex items-center gap-2">
                      <span className="font-mono">{net.code}</span>
                      <span aria-hidden="true">·</span>
                      <span>{net.location || 'غير محدد'}</span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      net.status === 'active'
                        ? 'text-emerald-400'
                        : net.status === 'maintenance'
                        ? 'text-amber-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {net.status === 'active' ? 'نشطة' : net.status === 'maintenance' ? 'صيانة' : 'متوقفة'}
                  </span>
                </div>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  {net.description || net.connectionInstructions}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#272730] text-xs">
                  <button
                    type="button"
                    onClick={() => setActiveRoute('portal')}
                    className="px-3 py-1.5 rounded-lg border border-[#272730] text-[#E5C558] hover:border-[#D4AF37]/50 cursor-pointer"
                  >
                    صفحة الدخول
                  </button>
                  <button
                    type="button"
                    onClick={() => handleCloudStatus(net)}
                    className="px-3 py-1.5 rounded-lg border border-[#272730] text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                  >
                    {net.status === 'active' ? 'تحويل لصيانة' : 'تفعيل'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )
      ) : scopedNetworks.length === 0 ? (
        <EmptyBlock title="لا توجد شبكات بعد" description="أضف أول شبكة إنترنت لربطها بأجهزة MikroTik وإصدار الكروت." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {scopedNetworks.map((net) => {
            const router = scopedRouters.find((r) => r.id === net.routerId);
            const isSelected = session.activeNetworkId === net.id;
            return (
              <div
                key={net.id}
                className={`rounded-xl border p-6 space-y-4 bg-[#111115] ${
                  isSelected ? 'border-[#D4AF37]/60' : 'border-[#272730]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-[#F4F4F5]">{net.name}</h3>
                    <div className="text-xs text-[#71717A] flex items-center gap-2">
                      <span className="font-mono">{net.code}</span>
                      <span aria-hidden="true">·</span>
                      <span>{net.location || 'غير محدد'}</span>
                    </div>
                  </div>
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      net.status === 'active'
                        ? 'text-emerald-400'
                        : net.status === 'maintenance'
                        ? 'text-amber-400'
                        : 'text-rose-400'
                    }`}
                  >
                    {net.status === 'active' ? 'نشطة' : net.status === 'maintenance' ? 'صيانة' : 'متوقفة'}
                  </span>
                </div>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">{net.description || net.connectionInstructions}</p>
                <div className="text-xs text-[#71717A] border-t border-[#272730] pt-3 flex flex-wrap justify-between gap-2">
                  <span>الجهاز المرتبط: {router?.name || 'غير مرتبط بعد'}</span>
                  <span className="text-[#D4D4D8]">{isSelected ? 'الشبكة النشطة حالياً' : ''}</span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => switchActiveNetwork(net.id)}
                    className={`px-3 py-1.5 rounded-lg cursor-pointer ${
                      isSelected
                        ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold'
                        : 'border border-[#272730] text-[#F4F4F5] hover:border-[#D4AF37]/50'
                    }`}
                  >
                    {isSelected ? 'مختارة حالياً' : 'التبديل إلى هذه الشبكة'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      switchActiveNetwork(net.id);
                      setActiveRoute('portal');
                    }}
                    className="px-3 py-1.5 rounded-lg border border-[#272730] text-[#E5C558] hover:border-[#D4AF37]/50 cursor-pointer"
                  >
                    صفحة الدخول
                  </button>
                  {canManage ? (
                    <button
                      type="button"
                      onClick={() =>
                        updateNetworkStatus(net.id, net.status === 'active' ? 'maintenance' : 'active')
                      }
                      className="px-3 py-1.5 rounded-lg border border-[#272730] text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                    >
                      {net.status === 'active' ? 'تحويل لصيانة' : 'تفعيل'}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

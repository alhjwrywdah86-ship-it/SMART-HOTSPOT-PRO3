import React, { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { useFirebase } from '../../context/FirebaseContext';
import {
  createCloudPackage,
  listCloudPackages,
  toggleCloudPackageStatus,
  type CloudPackage,
} from '../../services/tenantHotspotService';
import { listCloudNetworks, type CloudNetwork } from '../../services/tenantNetworkRouterService';
import { formatCurrency, formatDataMb, isValidRateLimit } from '../../utils/formatters';
import { CloudModeBar, type ViewDataMode } from '../ui/CloudModeBar';
import { EmptyBlock, PageHeading } from '../ui/SectionPrimitives';

export const PackagesView: React.FC = () => {
  const { scopedNetworks, scopedPackages, session, addPackage, togglePackageStatus, hasPermission, setActiveRoute, notify } =
    useAppState();
  const { user, authReady, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [cloudNetworks, setCloudNetworks] = useState<CloudNetwork[]>([]);
  const [cloudPackages, setCloudPackages] = useState<CloudPackage[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [saving, setSaving] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    networkId: session.activeNetworkId || scopedNetworks[0]?.id || '',
    name: '',
    priceUsd: 2,
    uploadLimit: '2M',
    downloadLimit: '5M',
    userProfileName: 'hs_profile_5m',
    validityLabel: '24 ساعة',
    durationHours: 24,
    dataLimitMb: 2048,
    sharedUsers: 1,
  });

  useEffect(() => {
    if (!picked && authReady) {
      setMode(user && cloudTenants.length > 0 ? 'cloud' : 'demo');
    }
  }, [authReady, cloudTenants.length, picked, user]);

  useEffect(() => {
    if (cloudTenants.length === 0) {
      setSelectedTenantId('');
      setCloudPackages([]);
      return;
    }
    if (!selectedTenantId || !cloudTenants.some((t) => t.id === selectedTenantId)) {
      setSelectedTenantId(cloudTenants[0].id);
    }
  }, [cloudTenants, selectedTenantId]);

  const fetchCloud = useCallback(async (tenantId: string) => {
    if (!tenantId) return;
    setLoadingCloud(true);
    try {
      const [nets, pkgs] = await Promise.all([listCloudNetworks(tenantId), listCloudPackages(tenantId)]);
      setCloudNetworks(nets);
      setCloudPackages(pkgs);
      if (nets.length > 0) {
        setForm((prev) => ({ ...prev, networkId: prev.networkId || nets[0].id }));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر قراءة الباقات من Firestore.', 'error');
    } finally {
      setLoadingCloud(false);
    }
  }, [notify]);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchCloud(selectedTenantId);
    }
  }, [fetchCloud, mode, selectedTenantId, user]);

  const canManage = mode === 'cloud' ? Boolean(user && selectedTenantId) : hasPermission('packages:manage');
  const activeNetworks = mode === 'cloud' ? cloudNetworks : scopedNetworks;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rateLimit = `${form.uploadLimit.trim()}/${form.downloadLimit.trim()}`;
    if (!isValidRateLimit(rateLimit)) {
      notify('صيغة السرعة Rate Limit غير متوافقة مع MikroTik. مثال صحيح: 2M/5M أو 512k/2M.', 'error');
      return;
    }

    const netId = form.networkId || activeNetworks[0]?.id || '';
    if (mode === 'cloud' && user && selectedTenantId) {
      setSaving(true);
      try {
        const created = await createCloudPackage(user, selectedTenantId, {
          networkId: netId,
          name: form.name,
          priceUsd: Number(form.priceUsd) || 0,
          uploadLimit: form.uploadLimit,
          downloadLimit: form.downloadLimit,
          rateLimit,
          userProfileName: form.userProfileName,
          durationHours: Number(form.durationHours) || 1,
          dataLimitMb: Number(form.dataLimitMb) || 0,
          sharedUsers: Number(form.sharedUsers) || 1,
        });
        setCloudPackages((prev) => [created, ...prev]);
        notify('تم حفظ الباقة في Cloud Firestore بنجاح.', 'success');
        setForm((prev) => ({ ...prev, name: '' }));
        setShowForm(false);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر حفظ الباقة في Firestore.', 'error');
      } finally {
        setSaving(false);
      }
      return;
    }

    addPackage({
      networkId: netId,
      name: form.name.trim(),
      priceUsd: Number(form.priceUsd) || 0,
      downloadLimit: form.downloadLimit.trim().toUpperCase(),
      uploadLimit: form.uploadLimit.trim().toUpperCase(),
      rateLimit: rateLimit.toUpperCase(),
      userProfileName: form.userProfileName.trim().replace(/\s+/g, '_'),
      validityLabel: form.validityLabel.trim(),
      durationHours: Number(form.durationHours) || 1,
      dataLimitMb: Number(form.dataLimitMb) || 0,
      sharedUsers: Math.max(1, Number(form.sharedUsers) || 1),
      status: 'active',
    });
    setForm((prev) => ({ ...prev, name: '' }));
    setShowForm(false);
  };

  const handleToggleCloud = async (pkg: CloudPackage) => {
    if (!selectedTenantId) return;
    const next = pkg.status === 'active' ? 'inactive' : 'active';
    try {
      await toggleCloudPackageStatus(selectedTenantId, pkg.id, next);
      setCloudPackages((prev) => prev.map((p) => (p.id === pkg.id ? { ...p, status: next } : p)));
      notify('تم تحديث حالة الباقة في Firestore.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر تحديث حالة الباقة.', 'error');
    }
  };

  const listToRender = mode === 'cloud' ? cloudPackages : scopedPackages;

  return (
    <div className="space-y-6">
      <PageHeading
        title="الباقات والسرعات"
        subtitle="إعداد باقات الاشتراك ومفاهيم MikroTik مثل Rate Limit (upload/download) واسم User Profile مع التحقق من صحة الصيغة قبل الحفظ."
        action={
          canManage ? (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
            >
              <Plus size={15} />
              باقة جديدة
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
        onRefresh={() => fetchCloud(selectedTenantId)}
        signedIn={Boolean(user)}
        onSignIn={signInWithGoogle}
        onOpenCloudSetup={() => setActiveRoute('cloud')}
      />

      {showForm && canManage ? (
        <form onSubmit={handleSubmit} className="rounded-xl border border-[#D4AF37]/30 bg-[#111115] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#F4F4F5]">تعريف باقة MikroTik Hotspot</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">اسم الباقة</span>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="مثال: باقة 12 ساعة"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">الشبكة التابعة لها</span>
              <select
                value={form.networkId}
                onChange={(e) => setForm({ ...form, networkId: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              >
                {activeNetworks.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">السعر (USD)</span>
              <input
                type="number"
                step="0.25"
                min={0}
                value={form.priceUsd}
                onChange={(e) => setForm({ ...form, priceUsd: Number(e.target.value) })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">سرعة الرفع (Upload)</span>
              <input
                required
                value={form.uploadLimit}
                onChange={(e) => setForm({ ...form, uploadLimit: e.target.value })}
                placeholder="2M"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">سرعة التحميل (Download)</span>
              <input
                required
                value={form.downloadLimit}
                onChange={(e) => setForm({ ...form, downloadLimit: e.target.value })}
                placeholder="5M"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">اسم User Profile في MikroTik</span>
              <input
                required
                value={form.userProfileName}
                onChange={(e) => setForm({ ...form, userProfileName: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">المدة (بالساعات)</span>
              <input
                type="number"
                min={1}
                value={form.durationHours}
                onChange={(e) => setForm({ ...form, durationHours: Number(e.target.value) })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">حد البيانات (MB) — 0 لغير محدود</span>
              <input
                type="number"
                min={0}
                value={form.dataLimitMb}
                onChange={(e) => setForm({ ...form, dataLimitMb: Number(e.target.value) })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">عدد الأجهزة المسموح بها</span>
              <input
                type="number"
                min={1}
                max={10}
                value={form.sharedUsers}
                onChange={(e) => setForm({ ...form, sharedUsers: Number(e.target.value) })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
          </div>
          <div className="text-xs text-[#71717A] font-mono">
            معاينة Rate Limit: {form.uploadLimit}/{form.downloadLimit}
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
              {saving ? 'جاري الحفظ...' : 'حفظ الباقة'}
            </button>
          </div>
        </form>
      ) : null}

      {mode === 'cloud' && !user ? (
        <EmptyBlock title="سجّل دخولك لإدارة باقاتك السحابية" description="يتطلب الوصول لباقات العميل توثيق الهوية." />
      ) : listToRender.length === 0 && !loadingCloud ? (
        <EmptyBlock title="لا توجد باقات مسجلة بعد" description="أضف أول باقة بسرعة وسعر محددين لبدء إصدار الكروت." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {listToRender.map((pkg) => {
            const network = activeNetworks.find((n) => n.id === pkg.networkId);
            return (
              <div key={pkg.id} className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[#F4F4F5]">{pkg.name}</h3>
                    <div className="text-xs text-[#71717A] mt-0.5">{network?.name || 'الشبكة الرئيسية'}</div>
                  </div>
                  <span className={`text-xs font-medium ${pkg.status === 'active' ? 'text-emerald-400' : 'text-zinc-500'}`}>
                    {pkg.status === 'active' ? 'نشطة' : 'معطلة'}
                  </span>
                </div>

                <div className="text-2xl font-semibold font-mono tabular-nums text-[#E5C558]">
                  {formatCurrency(pkg.priceUsd)}
                </div>

                <div className="space-y-1.5 text-xs text-[#D4D4D8] border-t border-[#272730] pt-4 font-mono tabular-nums">
                  <div>Rate Limit: {pkg.rateLimit}</div>
                  <div>Profile: {pkg.userProfileName}</div>
                  <div className="font-sans">
                    الصلاحية: {pkg.durationHours} ساعة · البيانات: {formatDataMb(pkg.dataLimitMb)} · الأجهزة: {pkg.sharedUsers}
                  </div>
                </div>

                {canManage ? (
                  <button
                    type="button"
                    onClick={() =>
                      mode === 'cloud'
                        ? handleToggleCloud(pkg as CloudPackage)
                        : togglePackageStatus(pkg.id)
                    }
                    className="text-xs text-[#A1A1AA] hover:text-[#E5C558] cursor-pointer"
                  >
                    {pkg.status === 'active' ? 'تعطيل الباقة مؤقتاً' : 'إعادة تفعيل الباقة'}
                  </button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

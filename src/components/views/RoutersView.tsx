import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Plus, RefreshCw, Shield, ShieldCheck, Terminal } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { useFirebase } from '../../context/FirebaseContext';
import {
  createCloudRouterWithEncryptedSecret,
  listCloudNetworks,
  listCloudRouters,
  updateCloudRouterCheckResult,
  type CloudNetwork,
  type CloudRouter,
} from '../../services/tenantNetworkRouterService';
import type { ConnectionType } from '../../types/domain';
import { CONNECTION_TYPE_LABELS, formatDateTimeAr } from '../../utils/formatters';
import { CloudModeBar, type ViewDataMode } from '../ui/CloudModeBar';
import { EmptyBlock, PageHeading } from '../ui/SectionPrimitives';

export const RoutersView: React.FC = () => {
  const {
    db,
    session,
    scopedNetworks,
    scopedRouters,
    addRouter,
    recordRouterTestResult,
    hasPermission,
    setActiveRoute,
    notify,
  } = useAppState();
  const { user, authReady, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [cloudNetworks, setCloudNetworks] = useState<CloudNetwork[]>([]);
  const [cloudRouters, setCloudRouters] = useState<CloudRouter[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // نافذة قالب WireGuard (المرحلة 9)
  const [wgModal, setWgModal] = useState<{ title: string; script: string } | null>(null);

  // اختبار REST API الحيّ المؤقت
  const [liveProbeRouter, setLiveProbeRouter] = useState<CloudRouter | null>(null);
  const [probeCreds, setProbeCreds] = useState({ username: '', password: '' });

  const [form, setForm] = useState({
    name: '',
    networkId: session.activeNetworkId || scopedNetworks[0]?.id || '',
    host: '10.200.1.10',
    port: 443,
    connectionType: 'rest_api' as ConnectionType,
    username: '',
    password: '',
  });

  useEffect(() => {
    if (!picked && authReady) {
      setMode(user && cloudTenants.length > 0 ? 'cloud' : 'demo');
    }
  }, [authReady, cloudTenants.length, picked, user]);

  useEffect(() => {
    if (cloudTenants.length === 0) {
      setSelectedTenantId('');
      setCloudRouters([]);
      setCloudNetworks([]);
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
      const [nets, rtrs] = await Promise.all([listCloudNetworks(tenantId), listCloudRouters(tenantId)]);
      setCloudNetworks(nets);
      setCloudRouters(rtrs);
      if (nets.length > 0) {
        setForm((prev) => ({ ...prev, networkId: prev.networkId || nets[0].id }));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر تحميل أجهزة MikroTik من Firestore.', 'error');
    } finally {
      setLoadingCloud(false);
    }
  }, [notify]);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchCloud(selectedTenantId);
    }
  }, [fetchCloud, mode, selectedTenantId, user]);

  const canManage = mode === 'cloud' ? Boolean(user && selectedTenantId) : hasPermission('routers:manage');
  const activeNetworks = mode === 'cloud' ? cloudNetworks : scopedNetworks;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetNetId = form.networkId || activeNetworks[0]?.id || '';
    if (!form.name.trim() || !targetNetId || !form.username.trim() || form.password.length < 4) {
      notify('يرجى تعبئة اسم الجهاز والشبكة واسم المستخدم وكلمة مرور لا تقل عن 4 أحرف.', 'warning');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/mikrotik/encrypt-preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: form.username, password: form.password }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        notify(data.error || 'فشل تشفير بيانات الجهاز على الخادم.', 'error');
        return;
      }

      const usernameMasked = `${form.username.slice(0, 2)}***`;
      const encryptedHint = `${data.storageMeta.algorithm} · ${data.storageMeta.ciphertextPreview}`;

      if (mode === 'cloud' && user && selectedTenantId) {
        const created = await createCloudRouterWithEncryptedSecret(user, selectedTenantId, {
          networkId: targetNetId,
          name: form.name,
          host: form.host,
          port: Number(form.port) || 443,
          connectionType: form.connectionType,
          usernameMasked,
          encryptedHint,
        });
        setCloudRouters((prev) => [created, ...prev]);
        notify('تم حفظ الجهاز وبيانات اعتماده المشفرة في Cloud Firestore (محجوبة القراءة نهائياً من المتصفح).', 'success');
      } else {
        addRouter({
          networkId: targetNetId,
          name: form.name,
          host: form.host,
          port: Number(form.port) || 8729,
          connectionType: form.connectionType,
          usernameMasked,
          encryptedHint,
        });
      }

      setForm((prev) => ({ ...prev, name: '', username: '', password: '' }));
      setShowForm(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر حفظ بيانات الجهاز.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestConnection = async (
    router: { id: string; tenantId: string; name: string; host: string; port: number; connectionType: ConnectionType },
    options?: { attemptLiveProbe?: boolean; username?: string; password?: string }
  ) => {
    setTestingId(router.id);
    try {
      const res = await fetch('/api/mikrotik/test-connection', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantId: router.tenantId,
          routerId: router.id,
          routerName: router.name,
          host: router.host,
          port: router.port,
          connectionType: router.connectionType,
          attemptLiveProbe: Boolean(options?.attemptLiveProbe),
          username: options?.username,
          password: options?.password,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const msg = data.error || 'فشل اختبار الاتصال.';
        if (mode === 'cloud' && selectedTenantId) {
          await updateCloudRouterCheckResult(selectedTenantId, router.id, 'disconnected', msg);
          setCloudRouters((prev) =>
            prev.map((r) => (r.id === router.id ? { ...r, status: 'disconnected', lastMessage: msg } : r))
          );
        } else {
          recordRouterTestResult(router.id, msg);
        }
        notify(msg, 'error');
        return;
      }

      const combined = `${data.result.message} ${data.result.recommendation || ''}`.trim();
      const nextStatus = data.connected ? 'connected_live' : data.mode === 'LIVE' ? 'disconnected' : 'demo_simulated';

      if (mode === 'cloud' && selectedTenantId) {
        await updateCloudRouterCheckResult(
          selectedTenantId,
          router.id,
          nextStatus,
          combined,
          data.result.hardwareModel,
          data.result.routerOsVersion
        );
        setCloudRouters((prev) =>
          prev.map((r) =>
            r.id === router.id
              ? {
                  ...r,
                  status: nextStatus,
                  lastMessage: combined,
                  hardwareModel: data.result.hardwareModel || r.hardwareModel,
                  routerOsVersion: data.result.routerOsVersion || r.routerOsVersion,
                  updatedAt: new Date().toISOString(),
                }
              : r
          )
        );
      } else {
        recordRouterTestResult(router.id, combined);
      }

      notify(
        data.connected
          ? 'نجح الاتصال الحي بجهاز MikroTik عبر REST HTTPS!'
          : data.mode === 'LIVE'
          ? 'لم يُستجب الجهاز الحي — تم تسجيل الحالة بصدق كـ غير متصل.'
          : 'اكتمل فحص الإعداد (وضع Demo Mode — لم يُفتح اتصال فعلي).',
        data.connected ? 'success' : 'warning'
      );
    } catch {
      notify('تعذّر التواصل مع الخادم الخلفي.', 'error');
    } finally {
      setTestingId(null);
    }
  };

  const handleGenerateWgTemplate = async (routerName: string, host: string) => {
    try {
      const res = await fetch('/api/mikrotik/wireguard-template', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          routerName,
          routerTunnelIp: /^10\./.test(host) ? host : '10.200.1.10',
          hubTunnelIp: '10.200.1.1',
          tunnelSubnet: '10.200.1.0/24',
          tlsCertName: 'wg-rest-tls',
          enableRestApi: true,
          enableApiSsl: true,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        setWgModal({ title: `قالب WireGuard + REST API — ${routerName}`, script: data.script });
      }
    } catch {
      notify('تعذّر توليد قالب WireGuard.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="أجهزة MikroTik"
        subtitle="إدارة أجهزة RouterOS عبر الخادم الخلفي فقط، مع تشفير AES-256-GCM ومحول RouterOS v7 REST HTTPS وقالب WireGuard VPN."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveRoute('wireguard')}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4AF37]/40 text-[#E5C558] hover:bg-[#D4AF37]/10 text-xs font-medium cursor-pointer"
            >
              <Shield size={14} />
              إدارة أنفاق WireGuard
            </button>
            {canManage ? (
              <button
                type="button"
                onClick={() => setShowForm((v) => !v)}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
              >
                <Plus size={15} />
                إضافة جهاز MikroTik
              </button>
            ) : null}
          </div>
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

      <div className="rounded-lg border border-[#D4AF37]/30 bg-[#16140F] px-4 py-3 text-xs text-[#E5C558] leading-relaxed flex items-start gap-2">
        <ShieldCheck size={15} className="shrink-0 mt-0.5" />
        <span className="text-[#D4D4D8]">
          تُحفظ كلمات المرور مشفرة بـ <span className="font-mono text-[#E5C558]">AES-256-GCM</span> عبر الخادم وتُفصل في{' '}
          <span className="font-mono">routerSecrets</span> المحجوبة القراءة نهائياً من المتصفح. لا يزعم النظام نجاح اتصال حي إلا عند استجابة جهاز RouterOS فعلي عبر HTTPS/WireGuard.
        </span>
      </div>

      {showForm && canManage ? (
        <form onSubmit={handleSave} className="rounded-xl border border-[#D4AF37]/30 bg-[#111115] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#F4F4F5]">تسجيل جهاز MikroTik جديد</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">اسم الجهاز</span>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="مثال: Core-Branch-01"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">الشبكة المرتبطة</span>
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
              <span className="text-[#A1A1AA]">نوع الاتصال الآمن</span>
              <select
                value={form.connectionType}
                onChange={(e) => {
                  const type = e.target.value as ConnectionType;
                  const port = type === 'rest_api' ? 443 : type === 'api' ? 8728 : 8729;
                  setForm({ ...form, connectionType: type, port });
                }}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              >
                {(Object.keys(CONNECTION_TYPE_LABELS) as ConnectionType[]).map((key) => (
                  <option key={key} value={key}>
                    {CONNECTION_TYPE_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">عنوان IP أو اسم المضيف</span>
              <input
                required
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
                placeholder="10.200.1.10"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">المنفذ (Port)</span>
              <input
                type="number"
                min={1}
                max={65535}
                value={form.port}
                onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">اسم مستخدم API</span>
              <input
                required
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                placeholder="smart_hotspot_api"
                autoComplete="off"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1 md:col-span-2">
              <span className="text-[#A1A1AA]">كلمة المرور (تُشفّر على الخادم ولا تُعرض مجدداً)</span>
              <input
                required
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="••••••••"
                autoComplete="new-password"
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
              {saving ? 'جاري التشفير والحفظ...' : 'تشفير وحفظ الجهاز'}
            </button>
          </div>
        </form>
      ) : null}

      {mode === 'cloud' ? (
        !user ? (
          <EmptyBlock title="سجّل دخولك لإدارة أجهزتك السحابية" description="يتطلب الوصول إلى أجهزة MikroTik توثيق حسابك في Google." />
        ) : cloudRouters.length === 0 && !loadingCloud ? (
          <EmptyBlock
            title="لا توجد أجهزة MikroTik مسجلة في Firestore بعد"
            description="أضف جهازك الأول لحفظ بياناته الوصفية ومغلف الاعتماد المشفر بأمان تام."
          />
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {cloudRouters.map((router) => {
              const network = cloudNetworks.find((n) => n.id === router.networkId);
              return (
                <div key={router.id} className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="space-y-1">
                      <h3 className="text-base font-semibold text-[#F4F4F5]">{router.name}</h3>
                      <div className="text-xs text-[#71717A] flex flex-wrap items-center gap-2 font-mono">
                        <span>
                          {router.host}:{router.port}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans">{CONNECTION_TYPE_LABELS[router.connectionType]}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-sans">الشبكة: {network?.name || 'غير محددة'}</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleGenerateWgTemplate(router.name, router.host)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#272730] text-[#D4D4D8] hover:border-[#D4AF37]/40 text-xs cursor-pointer"
                      >
                        <Terminal size={13} />
                        قالب WireGuard
                      </button>
                      {router.connectionType === 'rest_api' ? (
                        <button
                          type="button"
                          onClick={() => {
                            setLiveProbeRouter(router);
                            setProbeCreds({ username: '', password: '' });
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 text-xs cursor-pointer"
                        >
                          فحص REST حي
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={testingId === router.id}
                        onClick={() => handleTestConnection(router)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4AF37]/40 text-[#E5C558] hover:bg-[#D4AF37]/10 text-xs font-medium cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw size={13} className={testingId === router.id ? 'animate-spin' : ''} />
                        {testingId === router.id ? 'جاري الفحص...' : 'فحص الإعداد'}
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs border-t border-[#272730] pt-4">
                    <div>
                      <div className="text-[#71717A]">حالة الاتصال</div>
                      <div className="text-[#E5C558] mt-1 font-medium">
                        {router.status === 'connected_live'
                          ? 'متصل فعلياً (REST)'
                          : router.status === 'demo_simulated'
                          ? 'وضع فحص تجريبي'
                          : 'غير متصل'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#71717A]">بيانات الاعتماد</div>
                      <div className="text-[#D4D4D8] mt-1 font-mono">محجوبة (AES-256-GCM)</div>
                    </div>
                    <div>
                      <div className="text-[#71717A]">الطراز / الإصدار</div>
                      <div className="text-[#D4D4D8] mt-1">
                        {router.hardwareModel} · {router.routerOsVersion}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#71717A]">آخر تحديث</div>
                      <div className="text-[#D4D4D8] mt-1">
                        {router.updatedAt ? formatDateTimeAr(router.updatedAt) : '-'}
                      </div>
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#16161C] border border-[#272730] px-4 py-3 text-xs text-[#A1A1AA] leading-relaxed">
                    {router.lastMessage}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {scopedRouters.map((router) => {
            const network = scopedNetworks.find((n) => n.id === router.networkId);
            const secretMeta = db.routerSecrets.find((s) => s.id === router.secretRefId);
            return (
              <div key={router.id} className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-base font-semibold text-[#F4F4F5]">{router.name}</h3>
                    <div className="text-xs text-[#71717A] flex flex-wrap items-center gap-2 font-mono">
                      <span>
                        {router.host}:{router.port}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">{CONNECTION_TYPE_LABELS[router.connectionType]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">الشبكة: {network?.name || 'غير محددة'}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleGenerateWgTemplate(router.name, router.host)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#272730] text-[#D4D4D8] hover:border-[#D4AF37]/40 text-xs cursor-pointer"
                    >
                      <Terminal size={13} />
                      قالب WireGuard
                    </button>
                    <button
                      type="button"
                      disabled={testingId === router.id}
                      onClick={() => handleTestConnection(router)}
                      className="flex items-center gap-2 px-4 py-2 rounded-lg border border-[#D4AF37]/40 text-[#E5C558] hover:bg-[#D4AF37]/10 text-xs font-medium cursor-pointer whitespace-nowrap disabled:opacity-50"
                    >
                      <RefreshCw size={14} className={testingId === router.id ? 'animate-spin' : ''} />
                      {testingId === router.id ? 'جاري الاختبار...' : 'اختبار الاتصال (الخادم)'}
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs border-t border-[#272730] pt-4">
                  <div>
                    <div className="text-[#71717A]">حالة الاتصال</div>
                    <div className="text-[#E5C558] mt-1 font-medium">
                      {router.status === 'connected_live' ? 'متصل فعلياً' : 'وضع Demo غير متصل فعلياً'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#71717A]">بيانات الاعتماد</div>
                    <div className="text-[#D4D4D8] mt-1 font-mono">
                      {secretMeta ? `${secretMeta.usernameMasked} (${secretMeta.algorithm})` : 'مشفرة ومحجوبة'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#71717A]">الطراز / الإصدار</div>
                    <div className="text-[#D4D4D8] mt-1">
                      {router.hardwareModel} · {router.routerOsVersion}
                    </div>
                  </div>
                  <div>
                    <div className="text-[#71717A]">آخر فحص</div>
                    <div className="text-[#D4D4D8] mt-1">{formatDateTimeAr(router.lastCheckedAt)}</div>
                  </div>
                </div>
                <div className="rounded-lg bg-[#16161C] border border-[#272730] px-4 py-3 text-xs text-[#A1A1AA] leading-relaxed">
                  {router.lastMessage}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: WireGuard Template */}
      {wgModal ? (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#111115] border border-[#272730] rounded-xl max-w-2xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-[#F4F4F5]">{wgModal.title}</h3>
              <button
                type="button"
                onClick={() => setWgModal(null)}
                className="text-xs text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
              >
                إغلاق
              </button>
            </div>
            <pre
              dir="ltr"
              className="rounded-lg bg-[#0A0A0C] border border-[#272730] p-4 text-[11px] text-emerald-300 overflow-x-auto leading-relaxed font-mono"
            >
              {wgModal.script}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(wgModal.script);
                  notify('تم نسخ قالب WireGuard إلى الحافظة.', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
              >
                <Copy size={13} />
                نسخ القالب
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Modal: Ephemeral Live REST Probe */}
      {liveProbeRouter ? (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const target = liveProbeRouter;
              setLiveProbeRouter(null);
              await handleTestConnection(target, {
                attemptLiveProbe: true,
                username: probeCreds.username,
                password: probeCreds.password,
              });
              setProbeCreds({ username: '', password: '' });
            }}
            className="bg-[#111115] border border-[#272730] rounded-xl max-w-md w-full p-6 space-y-4 text-xs"
          >
            <h3 className="text-base font-semibold text-[#F4F4F5]">
              فحص REST API حي — {liveProbeRouter.name}
            </h3>
            <p className="text-[#A1A1AA] leading-relaxed">
              تُرسل بيانات الاعتماد مؤقتاً عبر الخادم فقط ولا تُخزّن أو تُسجّل في السجلات. يُتصل بـ{' '}
              <span className="font-mono text-[#E5C558]">
                https://{liveProbeRouter.host}:{liveProbeRouter.port}/rest/system/resource
              </span>
              .
            </p>
            <input
              required
              value={probeCreds.username}
              onChange={(e) => setProbeCreds({ ...probeCreds, username: e.target.value })}
              placeholder="اسم مستخدم REST API"
              autoComplete="off"
              className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
            />
            <input
              required
              type="password"
              value={probeCreds.password}
              onChange={(e) => setProbeCreds({ ...probeCreds, password: e.target.value })}
              placeholder="كلمة المرور المؤقتة"
              autoComplete="new-password"
              className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLiveProbeRouter(null)}
                className="px-4 py-2 rounded-lg border border-[#272730] text-[#A1A1AA] cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] font-semibold cursor-pointer"
              >
                بدء الفحص الحي
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
};

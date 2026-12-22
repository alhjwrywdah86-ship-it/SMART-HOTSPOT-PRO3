import React, { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { useFirebase } from '../../context/FirebaseContext';
import {
  disconnectCloudSession,
  listCloudPackages,
  listCloudSessions,
  listCloudSubscribers,
  toggleCloudSubscriberStatus,
  type CloudPackage,
  type CloudSession,
  type CloudSubscriber,
} from '../../services/tenantHotspotService';
import { listCloudNetworks, type CloudNetwork } from '../../services/tenantNetworkRouterService';
import { formatDataMb, formatDateTimeAr } from '../../utils/formatters';
import { CloudModeBar, type ViewDataMode } from '../ui/CloudModeBar';
import { EmptyBlock, PageHeading } from '../ui/SectionPrimitives';

export const SubscribersView: React.FC = () => {
  const { scopedSubscribers, scopedPackages, scopedNetworks, toggleSubscriberStatus, hasPermission, setActiveRoute, notify } =
    useAppState();
  const { user, authReady, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [cloudSubs, setCloudSubs] = useState<CloudSubscriber[]>([]);
  const [cloudPkgs, setCloudPkgs] = useState<CloudPackage[]>([]);
  const [cloudNets, setCloudNets] = useState<CloudNetwork[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [search, setSearch] = useState('');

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

  const fetchCloud = useCallback(async (tenantId: string) => {
    if (!tenantId) return;
    setLoadingCloud(true);
    try {
      const [subs, pkgs, nets] = await Promise.all([
        listCloudSubscribers(tenantId),
        listCloudPackages(tenantId),
        listCloudNetworks(tenantId),
      ]);
      setCloudSubs(subs);
      setCloudPkgs(pkgs);
      setCloudNets(nets);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر قراءة المشتركين من Firestore.', 'error');
    } finally {
      setLoadingCloud(false);
    }
  }, [notify]);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchCloud(selectedTenantId);
    }
  }, [fetchCloud, mode, selectedTenantId, user]);

  const canSuspend = mode === 'cloud' ? Boolean(user && selectedTenantId) : hasPermission('cards:suspend');
  const activePkgs = mode === 'cloud' ? cloudPkgs : scopedPackages;
  const activeNets = mode === 'cloud' ? cloudNets : scopedNetworks;
  const q = search.trim().toLowerCase();

  const rows =
    mode === 'cloud'
      ? cloudSubs.filter((s) => !q || s.username.toLowerCase().includes(q) || s.cardCode.toLowerCase().includes(q))
      : scopedSubscribers.filter((s) => !q || s.username.toLowerCase().includes(q) || s.cardCode.toLowerCase().includes(q));

  const handleToggle = async (id: string, current: string) => {
    if (mode === 'cloud' && selectedTenantId) {
      const next = current === 'active' ? 'suspended' : 'active';
      try {
        await toggleCloudSubscriberStatus(selectedTenantId, id, next);
        setCloudSubs((prev) => prev.map((s) => (s.id === id ? { ...s, status: next } : s)));
        notify('تم تحديث حالة المشترك في Firestore.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر تحديث حالة المشترك.', 'error');
      }
      return;
    }
    toggleSubscriberStatus(id);
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="المشتركين"
        subtitle="متابعة المشتركين المرتبطين بكروت العميل الحالي، حالة الحساب، وآخر اتصال واستهلاك."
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

      <div className="relative max-w-sm">
        <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#71717A]" />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="بحث باسم المستخدم أو الكرت..."
          className="w-full rounded-lg bg-[#111115] border border-[#272730] pr-9 pl-3 py-2 text-sm text-[#F4F4F5]"
        />
      </div>

      {rows.length === 0 && !loadingCloud ? (
        <EmptyBlock
          title={mode === 'cloud' ? 'لا يوجد مشتركون في Firestore بعد' : 'لا يوجد مشتركون مطابقون'}
          description="ستظهر بيانات المشتركين هنا تلقائياً عند تفعيل الكروت وربط جهاز MikroTik."
        />
      ) : (
        <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="border-b border-[#272730] text-xs text-[#71717A]">
              <tr>
                <th className="py-3 px-4 font-medium">المشترك / الكرت</th>
                <th className="py-3 px-4 font-medium">الشبكة</th>
                <th className="py-3 px-4 font-medium">الباقة</th>
                <th className="py-3 px-4 font-medium">الاستهلاك</th>
                <th className="py-3 px-4 font-medium">آخر تحديث</th>
                <th className="py-3 px-4 font-medium">الحالة</th>
                <th className="py-3 px-4 font-medium">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#272730]/70">
              {rows.map((sub) => {
                const pkg = activePkgs.find((p) => p.id === sub.packageId);
                const net = activeNets.find((n) => n.id === sub.networkId);
                const timeVal = 'lastSeenAt' in sub ? sub.lastSeenAt : sub.updatedAt || '';
                return (
                  <tr key={sub.id} className="hover:bg-[#16161C]">
                    <td className="py-3 px-4 font-mono text-xs text-[#F4F4F5]">{sub.username}</td>
                    <td className="py-3 px-4 text-xs text-[#D4D4D8]">{net?.name || '—'}</td>
                    <td className="py-3 px-4 text-xs text-[#D4D4D8]">{pkg?.name || '—'}</td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-[#E5C558]">
                      {formatDataMb(sub.consumedMb)}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#71717A] whitespace-nowrap">
                      {timeVal ? formatDateTimeAr(timeVal) : '—'}
                    </td>
                    <td className="py-3 px-4 text-xs">
                      <span
                        className={
                          sub.status === 'active'
                            ? 'text-emerald-400'
                            : sub.status === 'suspended'
                            ? 'text-rose-400'
                            : 'text-zinc-400'
                        }
                      >
                        {sub.status === 'active' ? 'نشط' : sub.status === 'suspended' ? 'موقوف' : 'منتهي'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      {canSuspend && sub.status !== 'expired' ? (
                        <button
                          type="button"
                          onClick={() => handleToggle(sub.id, sub.status)}
                          className="text-xs px-2.5 py-1 rounded border border-[#272730] text-[#A1A1AA] hover:text-[#E5C558] cursor-pointer whitespace-nowrap"
                        >
                          {sub.status === 'active' ? 'إيقاف' : 'تفعيل'}
                        </button>
                      ) : (
                        <span className="text-xs text-[#71717A]">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const SessionsView: React.FC = () => {
  const { scopedSessions, disconnectSession, hasPermission, setActiveRoute, notify } = useAppState();
  const { user, authReady, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [cloudSessions, setCloudSessions] = useState<CloudSession[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);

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

  const fetchCloud = useCallback(async (tenantId: string) => {
    if (!tenantId) return;
    setLoadingCloud(true);
    try {
      const items = await listCloudSessions(tenantId);
      setCloudSessions(items);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر قراءة الجلسات من Firestore.', 'error');
    } finally {
      setLoadingCloud(false);
    }
  }, [notify]);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchCloud(selectedTenantId);
    }
  }, [fetchCloud, mode, selectedTenantId, user]);

  const canDisconnect = mode === 'cloud' ? Boolean(user && selectedTenantId) : hasPermission('sessions:disconnect');
  const rows = mode === 'cloud' ? cloudSessions : scopedSessions;

  const handleDisconnect = async (id: string) => {
    if (mode === 'cloud' && selectedTenantId) {
      try {
        await disconnectCloudSession(selectedTenantId, id);
        setCloudSessions((prev) => prev.map((s) => (s.id === id ? { ...s, status: 'disconnected' } : s)));
        notify('تم تحديث حالة الجلسة إلى مفصولة في Firestore.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر فصل الجلسة.', 'error');
      }
      return;
    }
    disconnectSession(id);
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="الجلسات والاتصالات"
        subtitle="مراقبة الجلسات النشطة وعناوين IP/MAC وحجم البيانات المرسلة والمستقبلة."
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

      {rows.length === 0 && !loadingCloud ? (
        <EmptyBlock
          title="لا توجد جلسات اتصال مسجلة"
          description="تُزامَن الجلسات الحية عند توصيل جهاز MikroTik عبر نفق WireGuard / REST API."
        />
      ) : (
        <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="border-b border-[#272730] text-xs text-[#71717A]">
              <tr>
                <th className="py-3 px-4 font-medium">المشترك</th>
                <th className="py-3 px-4 font-medium">IP Address</th>
                <th className="py-3 px-4 font-medium">MAC Address</th>
                <th className="py-3 px-4 font-medium">مدة الاتصال</th>
                <th className="py-3 px-4 font-medium">مستقبل / مرسل</th>
                <th className="py-3 px-4 font-medium">الحالة</th>
                <th className="py-3 px-4 font-medium">إجراء</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#272730]/70">
              {rows.map((ses) => (
                <tr key={ses.id} className="hover:bg-[#16161C]">
                  <td className="py-3 px-4 font-mono text-xs text-[#F4F4F5]">{ses.username}</td>
                  <td className="py-3 px-4 font-mono text-xs text-[#D4D4D8] tabular-nums">{ses.ipAddress}</td>
                  <td className="py-3 px-4 font-mono text-xs text-[#71717A] tabular-nums">{ses.macAddress}</td>
                  <td className="py-3 px-4 font-mono text-xs text-[#D4D4D8] tabular-nums">{ses.uptimeLabel}</td>
                  <td className="py-3 px-4 font-mono text-xs text-[#E5C558] tabular-nums">
                    {formatDataMb(ses.rxMb)} / {formatDataMb(ses.txMb)}
                  </td>
                  <td className="py-3 px-4 text-xs">
                    <span className={ses.status === 'active_demo' ? 'text-emerald-400' : 'text-zinc-500'}>
                      {ses.status === 'active_demo' ? 'متصل' : 'مفصولة'}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    {ses.status === 'active_demo' && canDisconnect ? (
                      <button
                        type="button"
                        onClick={() => handleDisconnect(ses.id)}
                        className="text-xs px-2.5 py-1 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 cursor-pointer whitespace-nowrap"
                      >
                        فصل الجلسة
                      </button>
                    ) : (
                      <span className="text-xs text-[#71717A]">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

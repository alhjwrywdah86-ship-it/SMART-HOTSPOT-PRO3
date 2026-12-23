import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Cloud, Database, ShieldAlert } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAppState } from '../../context/AppStateContext';
import { useFirebase } from '../../context/FirebaseContext';
import {
  loadLiveTenantDashboard,
  type LiveTenantDashboardData,
} from '../../services/tenantDashboardService';
import {
  formatCurrency,
  formatDataMb,
  formatDateTimeAr,
} from '../../utils/formatters';
import { DemoNoticeStrip, EmptyBlock, MetricTile, PageHeading } from '../ui/SectionPrimitives';

type DataMode = 'cloud' | 'demo';

const COLLECTION_LABEL_AR: Record<string, string> = {
  networks: 'الشبكات',
  routers: 'أجهزة MikroTik',
  packages: 'الباقات',
  hotspotCards: 'الكروت',
  subscribers: 'المشتركين',
  sessions: 'الجلسات',
  sales: 'المبيعات',
  auditLogs: 'سجل التدقيق',
};

export const DashboardView: React.FC = () => {
  const {
    activeTenant,
    scopedNetworks,
    scopedRouters,
    scopedCards,
    scopedSubscribers,
    scopedSessions,
    scopedSales,
    scopedAuditLogs,
    setActiveRoute,
  } = useAppState();

  const {
    user,
    authReady,
    authBusy,
    cloudTenants,
    loadingTenants,
    signInWithGoogle,
  } = useFirebase();

  const [mode, setMode] = useState<DataMode>('demo');
  const [userPickedMode, setUserPickedMode] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState<string>('');
  const [liveData, setLiveData] = useState<LiveTenantDashboardData | null>(null);
  const [loadingLive, setLoadingLive] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [wgHubStatus, setWgHubStatus] = useState<'NOT_CONFIGURED' | 'REACHABLE' | 'UNREACHABLE' | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/wireguard/hub-status')
      .then((res) => res.json())
      .then((data) => {
        if (active && data && typeof data.hubStatus === 'string') {
          setWgHubStatus(data.hubStatus);
        }
      })
      .catch(() => {
        if (active) setWgHubStatus('NOT_CONFIGURED');
      });
    return () => {
      active = false;
    };
  }, []);

  // التبديل التلقائي للوضع السحابي عند توفر حساب موثق ومساحة عمل في Firestore
  useEffect(() => {
    if (!userPickedMode && authReady) {
      if (user && cloudTenants.length > 0) {
        setMode('cloud');
      } else {
        setMode('demo');
      }
    }
  }, [authReady, cloudTenants.length, user, userPickedMode]);

  // اختيار أول مساحة عمل سحابية متاحة
  useEffect(() => {
    if (cloudTenants.length === 0) {
      setSelectedTenantId('');
      setLiveData(null);
      return;
    }
    if (!selectedTenantId || !cloudTenants.some((t) => t.id === selectedTenantId)) {
      setSelectedTenantId(cloudTenants[0].id);
    }
  }, [cloudTenants, selectedTenantId]);

  const activeCloudTenant = useMemo(
    () => cloudTenants.find((t) => t.id === selectedTenantId) || null,
    [cloudTenants, selectedTenantId]
  );

  const fetchLive = useCallback(async (tenantId: string) => {
    if (!tenantId) return;
    setLoadingLive(true);
    setLiveError(null);
    try {
      const data = await loadLiveTenantDashboard(tenantId);
      setLiveData(data);
    } catch (err) {
      setLiveError(err instanceof Error ? err.message : 'تعذّر تحميل بيانات لوحة العميل من Firestore.');
    } finally {
      setLoadingLive(false);
    }
  }, []);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchLive(selectedTenantId);
    }
  }, [fetchLive, mode, selectedTenantId, user]);

  // حسابات الوضع التجريبي المحلي (Demo Mode)
  const demoMetrics = useMemo(() => {
    const activeCards = scopedCards.filter((c) => c.status === 'active' || c.status === 'new').length;
    const usedCards = scopedCards.filter((c) => c.status === 'used').length;
    const expiredCards = scopedCards.filter((c) => c.status === 'expired').length;
    const onlineSessions = scopedSessions.filter((s) => s.status === 'active_demo').length;
    const monthlySales = scopedSales.reduce((acc, s) => acc + s.amountUsd, 0);
    const todayKey = new Date().toISOString().slice(0, 10);
    const dailySales = scopedSales
      .filter((s) => s.createdAt.slice(0, 10) === todayKey)
      .reduce((acc, s) => acc + s.amountUsd, 0);
    const totalConsumedMb = scopedSubscribers.reduce((acc, s) => acc + s.consumedMb, 0);

    return {
      activeCards,
      usedCards,
      expiredCards,
      onlineSessions,
      monthlySales,
      dailySales,
      totalConsumedMb,
    };
  }, [scopedCards, scopedSales, scopedSessions, scopedSubscribers]);

  const demoSalesByDay = useMemo(() => {
    const grouped = new Map<string, number>();
    scopedSales.forEach((sale) => {
      const day = sale.createdAt.slice(5, 10);
      grouped.set(day, (grouped.get(day) || 0) + sale.amountUsd);
    });
    return Array.from(grouped.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, amount]) => ({ day, amount }));
  }, [scopedSales]);

  const handleModeSwitch = (nextMode: DataMode) => {
    setUserPickedMode(true);
    setMode(nextMode);
  };

  const titleBrand =
    mode === 'cloud' && activeCloudTenant
      ? activeCloudTenant.brandName
      : activeTenant?.brandName || 'شبكتي';

  return (
    <div className="space-y-6">
      <PageHeading
        title={`لوحة التحكم — ${titleBrand}`}
        subtitle={
          mode === 'cloud'
            ? 'مؤشرات حية مقروءة مباشرة من Cloud Firestore ومعزولة بالكامل لمعرّف العميل المحدد.'
            : 'نظرة تنفيذية معزولة تماماً لبيانات العميل التجريبية: المشتركين، الكروت، الأجهزة، والمبيعات.'
        }
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg border border-[#272730] bg-[#111115] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => handleModeSwitch('cloud')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                  mode === 'cloud'
                    ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                <Cloud size={13} />
                بيانات حية (Firestore)
              </button>
              <button
                type="button"
                onClick={() => handleModeSwitch('demo')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                  mode === 'demo'
                    ? 'bg-[#272730] text-[#F4F4F5] font-semibold'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                }`}
              >
                <Database size={13} />
                وضع تجريبي (Demo)
              </button>
            </div>
            <button
              type="button"
              onClick={() => setActiveRoute('portal')}
              className="px-3.5 py-2 rounded-lg border border-[#272730] hover:border-[#D4AF37]/50 text-xs text-[#F4F4F5] cursor-pointer whitespace-nowrap"
            >
              معاينة بوابة الدخول
            </button>
            <button
              type="button"
              onClick={() => setActiveRoute('cards')}
              className="px-3.5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              إنشاء دفعة كروت
            </button>
          </div>
        }
      />

      {wgHubStatus === 'NOT_CONFIGURED' ? (
        <div className="rounded-xl border border-[#D4AF37]/30 bg-[#16140F] px-5 py-3.5 text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-0.5 leading-relaxed">
            <div className="font-medium text-[#E5C558]">
              إعداد خادم WireGuard الخارجي مطلوب{' '}
              <span className="text-[#71717A] font-normal" aria-hidden="true">·</span>{' '}
              <span className="font-mono">NOT_CONFIGURED</span>
            </div>
            <p className="text-[#D4D4D8]">
              متغيرا البيئة <span className="font-mono">WIREGUARD_HUB_URL</span> و{' '}
              <span className="font-mono">WIREGUARD_HUB_API_TOKEN</span> غير مضبوطين حالياً. يعمل النظام بأمان في وضع{' '}
              <span className="font-mono">DEMO_MODE</span> وتم تعطيل إضافة أو حذف أنفاق WireGuard الحقيقية حتى تجهيز خادم VPS خارجي.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveRoute('wireguard')}
            className="px-3.5 py-2 rounded-lg border border-[#D4AF37]/40 text-[#E5C558] hover:bg-[#D4AF37]/10 text-xs font-medium shrink-0 cursor-pointer whitespace-nowrap"
          >
            إدارة أنفاق WireGuard
          </button>
        </div>
      ) : null}

      {mode === 'cloud' ? (
        <div className="space-y-6">
          {/* غير مسجّل الدخول */}
          {!authReady || loadingTenants ? (
            <div className="rounded-xl border border-[#272730] bg-[#111115] p-8 text-center text-sm text-[#A1A1AA]">
              جاري التحقق من جلسة Cloud Firestore...
            </div>
          ) : !user ? (
            <EmptyBlock
              title="سجّل دخولك لعرض بيانات شبكتك الحية"
              description="تتطلب قراءة مؤشرات العميل الحية من Cloud Firestore التحقق من هويتك عبر Google لتطبيق قواعد العزل الأمني."
              action={
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={signInWithGoogle}
                    className="px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    تسجيل الدخول بحساب Google
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModeSwitch('demo')}
                    className="px-4 py-2 rounded-lg border border-[#272730] hover:border-[#D4AF37]/40 text-xs text-[#F4F4F5] cursor-pointer"
                  >
                    الاستمرار في الوضع التجريبي
                  </button>
                </div>
              }
            />
          ) : cloudTenants.length === 0 ? (
            <EmptyBlock
              title="لا توجد مساحة عمل سحابية لهذا الحساب بعد"
              description="أنشئ مساحة عمل عميلك الأولى في Cloud Firestore لتبدأ بعرض المؤشرات الحية وإدارة الشبكات والباقات والكروت."
              action={
                <button
                  type="button"
                  onClick={() => setActiveRoute('cloud')}
                  className="px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
                >
                  فتح الربط السحابي وإنشاء مساحة عمل
                </button>
              }
            />
          ) : (
            <>
              {/* شريط اختيار العميل والتحديث */}
              <div className="rounded-xl border border-[#272730] bg-[#111115] px-5 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="text-[#A1A1AA]">العميل المعروض:</span>
                  <select
                    value={selectedTenantId}
                    onChange={(e) => setSelectedTenantId(e.target.value)}
                    className="rounded-lg border border-[#272730] bg-[#0A0A0C] px-3 py-1.5 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
                  >
                    {cloudTenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.brandName} ({t.name})
                      </option>
                    ))}
                  </select>
                  {activeCloudTenant ? (
                    <span className="text-[#71717A] font-mono">
                      {activeCloudTenant.id} ·{' '}
                      {activeCloudTenant.status === 'active'
                        ? 'نشط'
                        : activeCloudTenant.status === 'suspended'
                        ? 'موقوف'
                        : 'منتهي'}
                    </span>
                  ) : null}
                </div>

                <div className="flex items-center gap-3">
                  {liveData ? (
                    <span className="text-xs text-[#71717A] tabular-nums">
                      آخر تحديث: {formatDateTimeAr(liveData.fetchedAt)}
                    </span>
                  ) : null}
                  <button
                    type="button"
                    disabled={loadingLive}
                    onClick={() => fetchLive(selectedTenantId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#272730] hover:border-[#D4AF37]/50 text-xs text-[#F4F4F5] cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw size={13} className={loadingLive ? 'animate-spin' : ''} />
                    تحديث البيانات
                  </button>
                </div>
              </div>

              {/* تنبيهات الأمان / الصلاحيات / البيانات التجريبية */}
              {liveError ? (
                <div className="rounded-lg border border-red-500/30 bg-red-950/20 px-4 py-3 text-xs text-red-300 flex items-start gap-2">
                  <ShieldAlert size={15} className="shrink-0 mt-0.5" />
                  <span>{liveError}</span>
                </div>
              ) : null}

              {liveData && liveData.restrictedCollections.length > 0 ? (
                <div className="rounded-lg border border-[#D4AF37]/30 bg-[#16140F] px-4 py-3 text-xs text-[#E5C558] leading-relaxed">
                  <span className="font-semibold">تقييد صلاحيات فعّال: </span>
                  <span className="text-[#D4D4D8]">
                    حجبت قواعد الأمان (Firestore Security Rules) قراءة الأقسام التالية لهذا الحساب لأنها مخصصة لمالك العميل وأعضائه فقط:{' '}
                    {liveData.restrictedCollections
                      .map((c) => COLLECTION_LABEL_AR[c] || c)
                      .join(' · ')}
                    .
                  </span>
                </div>
              ) : null}

              {liveData && liveData.errors.length > 0 ? (
                <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 px-4 py-3 text-xs text-amber-200 leading-relaxed">
                  تعذّر قراءة بعض المجموعات مؤقتاً: {liveData.errors.join(' · ')}
                </div>
              ) : null}

              {liveData && liveData.metrics.demoSalesCount > 0 ? (
                <DemoNoticeStrip
                  text={`يوجد ${liveData.metrics.demoSalesCount} سجل مبيعات معلّم بـ isDemoData=true داخل Firestore ولا يمثل تحصيلاً مالياً فعلياً.`}
                />
              ) : null}

              {loadingLive && !liveData ? (
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {[1, 2, 3, 4].map((idx) => (
                    <div
                      key={idx}
                      className="h-[112px] rounded-xl border border-[#272730] bg-[#111115] p-5 text-xs text-[#71717A]"
                    >
                      جاري القراءة من Firestore...
                    </div>
                  ))}
                </div>
              ) : liveData ? (
                <>
                  {/* Main Live KPI Grid */}
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                    <MetricTile
                      label="المشتركون المسجّلون"
                      value={
                        liveData.restrictedCollections.includes('subscribers')
                          ? 'مقيّد'
                          : liveData.metrics.subscribersCount
                      }
                      detail={
                        liveData.restrictedCollections.includes('sessions')
                          ? 'الجلسات مقيّدة لحساب العميل'
                          : `الجلسات النشطة: ${liveData.metrics.onlineSessionsCount}`
                      }
                    />
                    <MetricTile
                      label="الكروت النشطة / الجديدة"
                      value={
                        liveData.restrictedCollections.includes('hotspotCards')
                          ? 'مقيّد'
                          : liveData.metrics.activeOrNewCards
                      }
                      detail={
                        liveData.restrictedCollections.includes('hotspotCards')
                          ? 'يتطلب عضوية مفعّلة لدى العميل'
                          : `إجمالي: ${liveData.metrics.cardsCount} · مستخدمة: ${liveData.metrics.usedCards} · منتهية: ${liveData.metrics.expiredCards}`
                      }
                      accent
                    />
                    <MetricTile
                      label="إجمالي المبيعات المسجّلة"
                      value={
                        liveData.restrictedCollections.includes('sales')
                          ? 'مقيّد'
                          : formatCurrency(liveData.metrics.totalSalesUsd)
                      }
                      detail={
                        liveData.restrictedCollections.includes('sales')
                          ? 'سجل المبيعات خاص بأعضاء العميل'
                          : `اليوم: ${formatCurrency(liveData.metrics.dailySalesUsd)} · عمليات: ${liveData.metrics.salesCount}`
                      }
                    />
                    <MetricTile
                      label="الشبكات والباقات"
                      value={`${liveData.metrics.networksCount} / ${
                        liveData.restrictedCollections.includes('packages')
                          ? 'مقيّد'
                          : liveData.metrics.packagesCount
                      }`}
                      detail={`استهلاك البيانات: ${formatDataMb(liveData.metrics.totalConsumedMb)}`}
                    />
                  </div>

                  {/* Sales Chart + Cards Distribution + Routers */}
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
                    <div className="lg:col-span-2 rounded-xl border border-[#272730] bg-[#111115] p-6 flex flex-col gap-4">
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <h2 className="text-base font-semibold text-[#F4F4F5]">
                            سجل المبيعات اليومية (Cloud Firestore)
                          </h2>
                          <p className="text-xs text-[#71717A] mt-0.5">
                            أرقام فعلية من المجموعة الفرعية sales — القيم بالدولار الأمريكي (USD)
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveRoute('reports')}
                          className="text-xs text-[#E5C558] hover:underline cursor-pointer whitespace-nowrap"
                        >
                          التقارير
                        </button>
                      </div>

                      {liveData.salesByDay.length === 0 ? (
                        <div className="flex-1 flex items-center justify-center min-h-[220px]">
                          <EmptyBlock
                            title="لا توجد مبيعات مسجلة في Firestore بعد"
                            description={
                              liveData.restrictedCollections.includes('sales')
                                ? 'حسابك الحالي ليس عضواً داخل هذا العميل، لذا تُحجب سجلات مبيعاته لحماية خصوصيته.'
                                : 'ستظهر الرسوم البيانية تلقائياً بمجرد تسجيل عمليات بيع كروت فعلية في المراحل التشغيلية.'
                            }
                          />
                        </div>
                      ) : (
                        <div className="h-[260px] w-full">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart
                              data={liveData.salesByDay}
                              margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                            >
                              <CartesianGrid strokeDasharray="3 3" stroke="#272730" vertical={false} />
                              <XAxis dataKey="day" stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} />
                              <YAxis stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} />
                              <Tooltip
                                contentStyle={{
                                  backgroundColor: '#16161C',
                                  borderColor: '#272730',
                                  borderRadius: '8px',
                                  color: '#F4F4F5',
                                  fontSize: '12px',
                                }}
                              />
                              <Bar
                                dataKey="amount"
                                name="المبيعات (USD)"
                                fill="#D4AF37"
                                radius={[6, 6, 0, 0]}
                                maxBarSize={44}
                              />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 flex flex-col gap-5">
                      {/* Card Status Breakdown */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="text-base font-semibold text-[#F4F4F5]">توزيع الكروت</h2>
                          <span className="text-xs text-[#71717A] font-mono tabular-nums">
                            {liveData.metrics.cardsCount} كرت
                          </span>
                        </div>

                        {liveData.cardBreakdown.length === 0 ? (
                          <p className="text-xs text-[#71717A] py-4 border-y border-[#272730]/60">
                            {liveData.restrictedCollections.includes('hotspotCards')
                              ? 'قراءة توزيع الكروت مقيّدة لحساب مالك العميل.'
                              : 'لم تُضف كروت بعد في قاعدة البيانات السحابية لهذا العميل.'}
                          </p>
                        ) : (
                          <div className="flex items-center gap-4 border-b border-[#272730]/60 pb-4">
                            <div className="w-[100px] h-[100px] shrink-0">
                              <ResponsiveContainer width="100%" height="100%">
                                <PieChart>
                                  <Pie
                                    data={liveData.cardBreakdown}
                                    dataKey="value"
                                    nameKey="name"
                                    innerRadius={28}
                                    outerRadius={44}
                                    stroke="none"
                                  >
                                    {liveData.cardBreakdown.map((entry) => (
                                      <Cell key={entry.key} fill={entry.color} />
                                    ))}
                                  </Pie>
                                  <Tooltip
                                    contentStyle={{
                                      backgroundColor: '#16161C',
                                      borderColor: '#272730',
                                      borderRadius: '8px',
                                      color: '#F4F4F5',
                                      fontSize: '12px',
                                    }}
                                  />
                                </PieChart>
                              </ResponsiveContainer>
                            </div>
                            <div className="flex-1 space-y-1.5 text-xs">
                              {liveData.cardBreakdown.map((item) => (
                                <div key={item.key} className="flex items-center justify-between gap-2">
                                  <span className="flex items-center gap-2 text-[#D4D4D8]">
                                    <span
                                      className="inline-block w-2 h-2 rounded-full"
                                      style={{ backgroundColor: item.color }}
                                    />
                                    {item.name}
                                  </span>
                                  <span className="font-mono tabular-nums text-[#F4F4F5]">{item.value}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Routers List (Metadata Only) */}
                      <div className="space-y-3 flex-1">
                        <div className="flex items-center justify-between">
                          <h3 className="text-sm font-semibold text-[#F4F4F5]">أجهزة MikroTik المسجّلة</h3>
                          <button
                            type="button"
                            onClick={() => setActiveRoute('routers')}
                            className="text-xs text-[#E5C558] hover:underline cursor-pointer"
                          >
                            إدارة
                          </button>
                        </div>
                        {liveData.routers.length === 0 ? (
                          <p className="text-xs text-[#71717A] leading-relaxed">
                            لا توجد أجهزة MikroTik مرتبطة بهذا العميل في Firestore بعد. ستُضاف الإدارة المشفرة في المرحلة 6.
                          </p>
                        ) : (
                          <div className="divide-y divide-[#272730]/70">
                            {liveData.routers.slice(0, 4).map((router) => (
                              <div key={router.id} className="py-2.5 first:pt-0 space-y-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-medium text-[#F4F4F5] truncate">
                                    {router.name}
                                  </span>
                                  <span className="text-xs text-[#E5C558] whitespace-nowrap">
                                    {router.status === 'connected_live'
                                      ? 'متصل فعلياً'
                                      : router.status === 'demo_simulated'
                                      ? 'محاكاة'
                                      : 'غير متصل'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-[#71717A] font-mono tabular-nums">
                                  {router.host}:{router.port} · {router.routerOsVersion}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Live Audit Logs */}
                  <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-hidden">
                    <div className="px-6 py-4 border-b border-[#272730] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <h2 className="text-base font-semibold text-[#F4F4F5]">آخر العمليات المسجّلة (سحابي)</h2>
                      <span className="text-xs text-[#71717A]">سجل Audit Log غير قابل للتعديل خاص بهذا العميل</span>
                    </div>
                    {liveData.recentLogs.length === 0 ? (
                      <div className="px-6 py-8 text-center text-xs text-[#71717A]">
                        لا توجد سجلات تدقيق متاحة للعرض حالياً.
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm text-right">
                          <thead className="border-b border-[#272730] text-xs text-[#71717A]">
                            <tr>
                              <th className="py-3 px-5 font-medium">التوقيت</th>
                              <th className="py-3 px-5 font-medium">المستخدم</th>
                              <th className="py-3 px-5 font-medium">الإجراء</th>
                              <th className="py-3 px-5 font-medium">الهدف</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#272730]/70">
                            {liveData.recentLogs.map((log) => (
                              <tr key={log.id} className="hover:bg-[#16161C]">
                                <td className="py-3 px-5 text-xs text-[#71717A] whitespace-nowrap tabular-nums">
                                  {log.createdAt ? formatDateTimeAr(log.createdAt) : '-'}
                                </td>
                                <td className="py-3 px-5 text-xs text-[#D4D4D8]">{log.actorName}</td>
                                <td className="py-3 px-5 text-xs text-[#F4F4F5]">{log.action}</td>
                                <td className="py-3 px-5 text-xs font-mono text-[#E5C558]">{log.targetLabel}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </>
          )}
        </div>
      ) : (
        /* ==================== DEMO MODE (Phase 1 Preserved) ==================== */
        <div className="space-y-6">
          <DemoNoticeStrip text="الأرقام المالية والجلسات وأجهزة MikroTik المعروضة هنا هي بيانات محاكاة محلية (لا تُمثل مبيعات فعلية ولا اتصالاً حقيقياً بأجهزة الشبكة). بدّل إلى (بيانات حية) بالأعلى لقراءة مساحة عملك في Cloud Firestore." />

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <MetricTile
              label="إجمالي المشتركين"
              value={scopedSubscribers.length}
              detail={`المتصلون حالياً (Demo): ${demoMetrics.onlineSessions}`}
            />
            <MetricTile
              label="الكروت النشطة / الجديدة"
              value={demoMetrics.activeCards}
              detail={`مستخدمة: ${demoMetrics.usedCards} · منتهية: ${demoMetrics.expiredCards}`}
              accent
            />
            <MetricTile
              label="المبيعات اليومية / الشهرية (تجريبي)"
              value={formatCurrency(demoMetrics.monthlySales)}
              detail={`اليوم: ${formatCurrency(demoMetrics.dailySales)}`}
            />
            <MetricTile
              label="إجمالي الاستهلاك المسجّل"
              value={formatDataMb(demoMetrics.totalConsumedMb)}
              detail={`عدد الشبكات: ${scopedNetworks.length}`}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
            <div className="lg:col-span-2 rounded-xl border border-[#272730] bg-[#111115] p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-[#F4F4F5]">نشاط المبيعات التجريبية حسب اليوم</h2>
                  <p className="text-xs text-[#71717A] mt-0.5">القيم بالدولار الأمريكي (USD)</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveRoute('reports')}
                  className="text-xs text-[#E5C558] hover:underline cursor-pointer whitespace-nowrap"
                >
                  فتح التقارير الكاملة
                </button>
              </div>
              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={demoSalesByDay} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#272730" vertical={false} />
                    <XAxis dataKey="day" stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} />
                    <YAxis stroke="#71717A" fontSize={12} tickLine={false} axisLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#16161C',
                        borderColor: '#272730',
                        borderRadius: '8px',
                        color: '#F4F4F5',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="amount" name="المبيعات (USD)" fill="#D4AF37" radius={[6, 6, 0, 0]} maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-[#F4F4F5]">حالة أجهزة MikroTik</h2>
                <button
                  type="button"
                  onClick={() => setActiveRoute('routers')}
                  className="text-xs text-[#E5C558] hover:underline cursor-pointer"
                >
                  إدارة
                </button>
              </div>
              <div className="divide-y divide-[#272730]/70 flex-1">
                {scopedRouters.map((router) => (
                  <div key={router.id} className="py-3.5 first:pt-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-[#F4F4F5] truncate">{router.name}</span>
                      <span className="text-xs text-[#E5C558] whitespace-nowrap">
                        {router.status === 'connected_live'
                          ? 'متصل فعلياً'
                          : router.status === 'demo_simulated'
                          ? 'وضع تجريبي'
                          : 'غير متصل'}
                      </span>
                    </div>
                    <div className="text-xs text-[#71717A] font-mono tabular-nums">
                      {router.host}:{router.port} · {router.routerOsVersion}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#272730] flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#F4F4F5]">آخر العمليات المسجّلة</h2>
              <span className="text-xs text-[#71717A]">سجل خاص بالعميل الحالي فقط</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-right">
                <thead className="border-b border-[#272730] text-xs text-[#71717A]">
                  <tr>
                    <th className="py-3 px-5 font-medium">التوقيت</th>
                    <th className="py-3 px-5 font-medium">المستخدم</th>
                    <th className="py-3 px-5 font-medium">الإجراء</th>
                    <th className="py-3 px-5 font-medium">الهدف</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#272730]/70">
                  {scopedAuditLogs.slice(0, 6).map((log) => (
                    <tr key={log.id} className="hover:bg-[#16161C]">
                      <td className="py-3 px-5 text-xs text-[#71717A] whitespace-nowrap">
                        {formatDateTimeAr(log.createdAt)}
                      </td>
                      <td className="py-3 px-5 text-xs text-[#D4D4D8]">{log.actorName}</td>
                      <td className="py-3 px-5 text-xs text-[#F4F4F5]">{log.action}</td>
                      <td className="py-3 px-5 text-xs font-mono text-[#E5C558]">{log.targetLabel}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

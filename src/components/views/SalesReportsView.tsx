import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Printer, Save } from 'lucide-react';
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
  listCloudReports,
  listCloudSales,
  saveCloudReportSnapshot,
  type CloudReportItem,
  type CloudSaleItem,
} from '../../services/tenantFinanceBackupService';
import { listCloudCards, type CloudHotspotCard } from '../../services/tenantHotspotService';
import {
  CARD_STATUS_LABELS,
  exportRowsToCsv,
  formatCurrency,
  formatDateTimeAr,
} from '../../utils/formatters';
import { CloudModeBar, type ViewDataMode } from '../ui/CloudModeBar';
import { EmptyBlock, MetricTile, PageHeading } from '../ui/SectionPrimitives';

export const SalesView: React.FC = () => {
  const { scopedSales, activeTenant, setActiveRoute, notify } = useAppState();
  const { user, authReady, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [cloudSales, setCloudSales] = useState<CloudSaleItem[]>([]);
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
      const items = await listCloudSales(tenantId);
      setCloudSales(items);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر قراءة المبيعات من Firestore.', 'error');
    } finally {
      setLoadingCloud(false);
    }
  }, [notify]);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchCloud(selectedTenantId);
    }
  }, [fetchCloud, mode, selectedTenantId, user]);

  const source = mode === 'cloud' ? cloudSales : scopedSales;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return source.filter(
      (s) =>
        !q ||
        s.cardCode.toLowerCase().includes(q) ||
        s.packageName.toLowerCase().includes(q) ||
        s.soldByName.toLowerCase().includes(q)
    );
  }, [source, search]);

  const totalAmount = filtered.reduce((acc, s) => acc + s.amountUsd, 0);

  const handleExport = () => {
    exportRowsToCsv(
      `sales-${mode === 'cloud' ? selectedTenantId : activeTenant?.id || 'demo'}.csv`,
      ['رقم الكرت', 'الباقة', 'المبلغ (USD)', 'البائع', 'طريقة الدفع', 'التاريخ', 'النوع'],
      filtered.map((s) => [
        s.cardCode,
        s.packageName,
        s.amountUsd,
        s.soldByName,
        s.paymentType === 'cash' ? 'نقدي' : 'تحويل يدوي',
        s.createdAt,
        s.isDemoData ? 'بيانات تجريبية' : 'فعلي',
      ])
    );
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="المبيعات"
        subtitle="سجل مبيعات الكروت الخاص بالعميل الحالي مع دعم التصدير إلى CSV."
        action={
          <button
            type="button"
            onClick={handleExport}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#272730] hover:border-[#D4AF37]/50 text-xs text-[#F4F4F5] cursor-pointer"
          >
            <Download size={14} />
            تصدير CSV
          </button>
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <MetricTile label="إجمالي السجلات المعروضة" value={filtered.length} />
        <MetricTile label="إجمالي المبيعات" value={formatCurrency(totalAmount)} accent />
        <MetricTile
          label="متوسط قيمة الكرت"
          value={formatCurrency(filtered.length ? totalAmount / filtered.length : 0)}
        />
      </div>

      <input
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="بحث برقم الكرت أو الباقة أو الموظف..."
        className="w-full max-w-sm rounded-lg bg-[#111115] border border-[#272730] px-3.5 py-2 text-sm text-[#F4F4F5]"
      />

      {filtered.length === 0 && !loadingCloud ? (
        <EmptyBlock
          title={mode === 'cloud' ? 'لا توجد مبيعات في Firestore بعد' : 'لا توجد سجلات مطابقة'}
          description="ستظهر عمليات البيع تلقائياً هنا عند تسجيل بيع أي كرت من صفحة الكروت."
        />
      ) : (
        <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="border-b border-[#272730] text-xs text-[#71717A]">
              <tr>
                <th className="py-3 px-4 font-medium">رقم الكرت</th>
                <th className="py-3 px-4 font-medium">الباقة</th>
                <th className="py-3 px-4 font-medium">المبلغ</th>
                <th className="py-3 px-4 font-medium">طريقة الدفع</th>
                <th className="py-3 px-4 font-medium">الموظف</th>
                <th className="py-3 px-4 font-medium">التاريخ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#272730]/70">
              {filtered.map((s) => (
                <tr key={s.id} className="hover:bg-[#16161C]">
                  <td className="py-3 px-4 font-mono text-xs text-[#F4F4F5]">{s.cardCode}</td>
                  <td className="py-3 px-4 text-xs text-[#D4D4D8]">{s.packageName}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-xs text-[#E5C558]">
                    {formatCurrency(s.amountUsd)}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#A1A1AA]">
                    {s.paymentType === 'cash' ? 'نقدي' : 'تحويل يدوي'}
                  </td>
                  <td className="py-3 px-4 text-xs text-[#D4D4D8]">{s.soldByName}</td>
                  <td className="py-3 px-4 text-xs text-[#71717A] whitespace-nowrap">
                    {s.createdAt ? formatDateTimeAr(s.createdAt) : '—'}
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

const PIE_COLORS = ['#D4AF37', '#10B981', '#38BDF8', '#71717A', '#F59E0B', '#F43F5E'];

export const ReportsView: React.FC = () => {
  const { scopedSales, scopedCards, activeTenant, setActiveRoute, notify } = useAppState();
  const { user, authReady, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [cloudSales, setCloudSales] = useState<CloudSaleItem[]>([]);
  const [cloudCards, setCloudCards] = useState<CloudHotspotCard[]>([]);
  const [savedReports, setSavedReports] = useState<CloudReportItem[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [savingSnapshot, setSavingSnapshot] = useState(false);

  const [dateFrom, setDateFrom] = useState('2026-01-01');
  const [dateTo, setDateTo] = useState('2026-12-31');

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
      const [sales, cards, reports] = await Promise.all([
        listCloudSales(tenantId),
        listCloudCards(tenantId),
        listCloudReports(tenantId),
      ]);
      setCloudSales(sales);
      setCloudCards(cards);
      setSavedReports(reports);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر قراءة التقارير من Firestore.', 'error');
    } finally {
      setLoadingCloud(false);
    }
  }, [notify]);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchCloud(selectedTenantId);
    }
  }, [fetchCloud, mode, selectedTenantId, user]);

  const activeSales = mode === 'cloud' ? cloudSales : scopedSales;
  const activeCards = mode === 'cloud' ? cloudCards : scopedCards;

  const filteredSales = useMemo(
    () =>
      activeSales.filter((s) => {
        if (!s.createdAt) return true;
        const day = s.createdAt.slice(0, 10);
        return (!dateFrom || day >= dateFrom) && (!dateTo || day <= dateTo);
      }),
    [activeSales, dateFrom, dateTo]
  );

  const byPackage = useMemo(() => {
    const map = new Map<string, number>();
    filteredSales.forEach((s) => map.set(s.packageName, (map.get(s.packageName) || 0) + s.amountUsd));
    return Array.from(map.entries()).map(([name, revenue]) => ({ name, revenue }));
  }, [filteredSales]);

  const cardDist = useMemo(() => {
    const map = new Map<string, number>();
    activeCards.forEach((c) => {
      const label = CARD_STATUS_LABELS[c.status].label;
      map.set(label, (map.get(label) || 0) + 1);
    });
    return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
  }, [activeCards]);

  const handleSaveCloudSnapshot = async () => {
    if (!selectedTenantId) return;
    setSavingSnapshot(true);
    try {
      const totalUsd = filteredSales.reduce((acc, s) => acc + s.amountUsd, 0);
      const totalDataGb = Number(
        (activeCards.reduce((acc, c) => acc + (c.dataLimitMb || 0), 0) / 1024).toFixed(2)
      );
      const created = await saveCloudReportSnapshot(selectedTenantId, {
        label: `لقطة مالية (${dateFrom} إلى ${dateTo})`,
        periodStart: dateFrom,
        periodEnd: dateTo,
        totalSalesUsd: Number(totalUsd.toFixed(2)),
        cardsSold: filteredSales.length,
        totalDataGb,
      });
      setSavedReports((prev) => [created, ...prev]);
      notify('تم حفظ لقطة التقرير المالي في Cloud Firestore.', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر حفظ لقطة التقرير.', 'error');
    } finally {
      setSavingSnapshot(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="التقارير"
        subtitle="تحليل الباقات الأكثر مبيعاً وتوزيع حالات الكروت مع حفظ اللقطات السحابية والطباعة وتصدير CSV."
        action={
          <div className="no-print flex flex-wrap items-center gap-2">
            {mode === 'cloud' && user && selectedTenantId ? (
              <button
                type="button"
                disabled={savingSnapshot}
                onClick={handleSaveCloudSnapshot}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#D4AF37]/40 text-[#E5C558] hover:bg-[#D4AF37]/10 text-xs cursor-pointer disabled:opacity-50"
              >
                <Save size={14} />
                {savingSnapshot ? 'جاري الحفظ...' : 'حفظ لقطة في Firestore'}
              </button>
            ) : null}
            <button
              type="button"
              onClick={() =>
                exportRowsToCsv(
                  `report-${mode === 'cloud' ? selectedTenantId : activeTenant?.id || 'tenant'}.csv`,
                  ['الباقة', 'المبيعات (USD)'],
                  byPackage.map((r) => [r.name, r.revenue])
                )
              }
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#272730] text-xs text-[#F4F4F5] cursor-pointer"
            >
              <Download size={14} />
              تصدير CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
            >
              <Printer size={14} />
              طباعة التقرير
            </button>
          </div>
        }
      />

      <div className="no-print">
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
      </div>

      <div className="no-print flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-2 text-[#A1A1AA]">
          <span>من</span>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="rounded-lg bg-[#111115] border border-[#272730] px-3 py-1.5 text-[#F4F4F5] font-mono"
          />
        </label>
        <label className="flex items-center gap-2 text-[#A1A1AA]">
          <span>إلى</span>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="rounded-lg bg-[#111115] border border-[#272730] px-3 py-1.5 text-[#F4F4F5] font-mono"
          />
        </label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
          <h3 className="text-base font-semibold text-[#F4F4F5]">الباقات الأكثر مبيعاً (USD)</h3>
          {byPackage.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-xs text-[#71717A]">
              لا توجد مبيعات ضمن هذه الفترة الزمنية.
            </div>
          ) : (
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byPackage} layout="vertical" margin={{ top: 5, right: 20, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#272730" horizontal={false} />
                  <XAxis type="number" stroke="#71717A" fontSize={12} />
                  <YAxis type="category" dataKey="name" stroke="#D4D4D8" fontSize={12} width={110} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#16161C',
                      borderColor: '#272730',
                      color: '#F4F4F5',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="revenue" name="الإيراد (USD)" fill="#D4AF37" radius={[0, 6, 6, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
          <h3 className="text-base font-semibold text-[#F4F4F5]">توزيع حالات الكروت</h3>
          {cardDist.length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-xs text-[#71717A]">
              لا توجد كروت مسجلة لعرض توزيعها.
            </div>
          ) : (
            <>
              <div className="h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={cardDist} dataKey="value" nameKey="name" innerRadius={58} outerRadius={90} paddingAngle={2}>
                      {cardDist.map((entry, idx) => (
                        <Cell key={entry.name} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#16161C',
                        borderColor: '#272730',
                        color: '#F4F4F5',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-[#A1A1AA] justify-center">
                {cardDist.map((entry, idx) => (
                  <span key={entry.name} className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block w-2.5 h-2.5 rounded-sm"
                      style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                    />
                    {entry.name}: {entry.value}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {mode === 'cloud' && savedReports.length > 0 ? (
        <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#272730]">
            <h3 className="text-base font-semibold text-[#F4F4F5]">اللقطات المالية المحفوظة في Firestore</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="border-b border-[#272730] text-xs text-[#71717A]">
                <tr>
                  <th className="py-3 px-4 font-medium">التقرير</th>
                  <th className="py-3 px-4 font-medium">إجمالي المبيعات</th>
                  <th className="py-3 px-4 font-medium">الكروت المباعة</th>
                  <th className="py-3 px-4 font-medium">حجم البيانات</th>
                  <th className="py-3 px-4 font-medium">تاريخ الحفظ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#272730]/70 text-xs">
                {savedReports.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-4 text-[#F4F4F5]">{r.label}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#E5C558]">
                      {formatCurrency(r.totalSalesUsd)}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#D4D4D8]">{r.cardsSold}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#D4D4D8]">{r.totalDataGb} GB</td>
                    <td className="py-3 px-4 text-[#71717A] whitespace-nowrap">
                      {r.createdAt ? formatDateTimeAr(r.createdAt) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
};

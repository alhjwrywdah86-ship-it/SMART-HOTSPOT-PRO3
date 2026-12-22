import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plus, Printer, Search, X } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { useFirebase } from '../../context/FirebaseContext';
import {
  createCloudCardBatch,
  listCloudCards,
  listCloudPackages,
  recordCloudCardSale,
  updateCloudCardStatus,
  type CloudHotspotCard,
  type CloudPackage,
} from '../../services/tenantHotspotService';
import { listCloudNetworks, type CloudNetwork } from '../../services/tenantNetworkRouterService';
import type { CardStatus } from '../../types/domain';
import {
  CARD_STATUS_LABELS,
  exportRowsToCsv,
  formatCurrency,
  formatDataMb,
} from '../../utils/formatters';
import { CloudModeBar, type ViewDataMode } from '../ui/CloudModeBar';
import { BrandEmblem, EmptyBlock, PageHeading } from '../ui/SectionPrimitives';

interface DisplayCard {
  id: string;
  networkId: string;
  packageId: string;
  code: string;
  passwordHintMasked: string;
  priceUsd: number;
  rateLimit: string;
  durationHours: number;
  dataLimitMb: number;
  status: CardStatus;
  syncStatus: string;
  batchId?: string | null;
}

export const CardsView: React.FC = () => {
  const {
    activeTenant,
    scopedNetworks,
    scopedPackages,
    scopedCards,
    session,
    generateCardBatch,
    updateCardStatus,
    recordCardSale,
    hasPermission,
    setActiveRoute,
    notify,
  } = useAppState();
  const { user, authReady, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [cloudNetworks, setCloudNetworks] = useState<CloudNetwork[]>([]);
  const [cloudPackages, setCloudPackages] = useState<CloudPackage[]>([]);
  const [cloudCards, setCloudCards] = useState<CloudHotspotCard[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | CardStatus>('all');
  const [showGenerator, setShowGenerator] = useState(false);
  const [printCards, setPrintCards] = useState<DisplayCard[] | null>(null);
  const [printTemplateTitle, setPrintTemplateTitle] = useState(activeTenant?.brandName || 'SMART-HOTSPOT-PRO');

  const [genForm, setGenForm] = useState({
    networkId: session.activeNetworkId || scopedNetworks[0]?.id || '',
    packageId: scopedPackages[0]?.id || '',
    count: 5,
    prefix: 'PRO',
    codeLength: 6,
    withPassword: false,
  });

  useEffect(() => {
    if (!picked && authReady) {
      setMode(user && cloudTenants.length > 0 ? 'cloud' : 'demo');
    }
  }, [authReady, cloudTenants.length, picked, user]);

  useEffect(() => {
    if (cloudTenants.length === 0) {
      setSelectedTenantId('');
      setCloudCards([]);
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
      const [nets, pkgs, crds] = await Promise.all([
        listCloudNetworks(tenantId),
        listCloudPackages(tenantId),
        listCloudCards(tenantId),
      ]);
      setCloudNetworks(nets);
      setCloudPackages(pkgs);
      setCloudCards(crds);
      setGenForm((prev) => ({
        ...prev,
        networkId: prev.networkId || nets[0]?.id || '',
        packageId: prev.packageId || pkgs[0]?.id || '',
      }));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر قراءة الكروت من Firestore.', 'error');
    } finally {
      setLoadingCloud(false);
    }
  }, [notify]);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchCloud(selectedTenantId);
    }
  }, [fetchCloud, mode, selectedTenantId, user]);

  const canCreate = mode === 'cloud' ? Boolean(user && selectedTenantId) : hasPermission('cards:create');
  const canSell = mode === 'cloud' ? Boolean(user && selectedTenantId) : hasPermission('cards:sell');
  const canSuspend = mode === 'cloud' ? Boolean(user && selectedTenantId) : hasPermission('cards:suspend');

  const activeNetworks = mode === 'cloud' ? cloudNetworks : scopedNetworks;
  const activePackages = mode === 'cloud' ? cloudPackages : scopedPackages;
  const sourceCards: DisplayCard[] = mode === 'cloud' ? cloudCards : scopedCards;

  const filteredCards = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sourceCards.filter((card) => {
      const matchStatus = statusFilter === 'all' || card.status === statusFilter;
      const matchQuery =
        !q || card.code.toLowerCase().includes(q) || (card.batchId || '').toLowerCase().includes(q);
      return matchStatus && matchQuery;
    });
  }, [sourceCards, search, statusFilter]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const netId = genForm.networkId || activeNetworks[0]?.id || '';
    const pkgId = genForm.packageId || activePackages[0]?.id || '';

    if (mode === 'cloud') {
      if (!user || !selectedTenantId) return;
      const pkg = cloudPackages.find((p) => p.id === pkgId);
      if (!pkg) {
        notify('يرجى إضافة باقة واحدة على الأقل قبل توليد الكروت.', 'warning');
        return;
      }
      setSaving(true);
      try {
        const created = await createCloudCardBatch(user, selectedTenantId, pkg, {
          networkId: netId,
          count: Number(genForm.count) || 1,
          prefix: genForm.prefix,
          codeLength: Number(genForm.codeLength) || 6,
          withPassword: genForm.withPassword,
        });
        setCloudCards((prev) => [...created, ...prev]);
        notify(`تم إنشاء ${created.length} كرت في Cloud Firestore بنجاح.`, 'success');
        setShowGenerator(false);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر توليد الكروت في Firestore.', 'error');
      } finally {
        setSaving(false);
      }
      return;
    }

    const created = generateCardBatch({
      networkId: netId,
      packageId: pkgId,
      count: Number(genForm.count) || 1,
      prefix: genForm.prefix,
      codeLength: Number(genForm.codeLength) || 6,
      withPassword: genForm.withPassword,
    });
    if (created.length > 0) {
      setShowGenerator(false);
    }
  };

  const handleSell = async (card: DisplayCard) => {
    if (mode === 'cloud' && user && selectedTenantId) {
      const fullCard = cloudCards.find((c) => c.id === card.id);
      if (!fullCard) return;
      const pkg = cloudPackages.find((p) => p.id === card.packageId);
      try {
        await recordCloudCardSale(user, selectedTenantId, fullCard, pkg?.name || 'باقة إنترنت', 'cash');
        setCloudCards((prev) => prev.map((c) => (c.id === card.id ? { ...c, status: 'used' } : c)));
        notify('تم تسجيل عملية البيع في Cloud Firestore بنجاح.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر تسجيل البيع.', 'error');
      }
      return;
    }
    recordCardSale(card.id, 'cash');
  };

  const handleStatusChange = async (cardId: string, nextStatus: CardStatus) => {
    if (mode === 'cloud' && selectedTenantId) {
      try {
        await updateCloudCardStatus(selectedTenantId, cardId, nextStatus);
        setCloudCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, status: nextStatus } : c)));
        notify('تم تحديث حالة الكرت في Firestore.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر تحديث حالة الكرت.', 'error');
      }
      return;
    }
    updateCardStatus(cardId, nextStatus);
  };

  const handleExportCsv = () => {
    exportRowsToCsv(
      `hotspot-cards-${mode === 'cloud' ? selectedTenantId : activeTenant?.id || 'tenant'}.csv`,
      ['رقم الكرت', 'الحالة', 'الباقة', 'السرعة', 'المدة (ساعة)', 'حد البيانات', 'السعر (USD)', 'حالة المزامنة', 'الدفعة'],
      filteredCards.map((c) => {
        const pkg = activePackages.find((p) => p.id === c.packageId);
        return [
          c.code,
          CARD_STATUS_LABELS[c.status].label,
          pkg?.name || c.packageId,
          c.rateLimit,
          c.durationHours,
          formatDataMb(c.dataLimitMb),
          c.priceUsd,
          c.syncStatus === 'pending_demo' ? 'بانتظار المزامنة' : c.syncStatus,
          c.batchId || '',
        ];
      })
    );
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="كروت الإنترنت"
        subtitle="إصدار كرت مفرد أو دفعات عشوائية على Cloud Firestore مع طباعة القوالب وتصدير CSV."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#272730] hover:border-[#D4AF37]/50 text-xs text-[#F4F4F5] cursor-pointer whitespace-nowrap"
            >
              <Download size={14} />
              تصدير CSV
            </button>
            <button
              type="button"
              onClick={() => setPrintCards(filteredCards.slice(0, 12))}
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#272730] hover:border-[#D4AF37]/50 text-xs text-[#F4F4F5] cursor-pointer whitespace-nowrap"
            >
              <Printer size={14} />
              قالب الطباعة
            </button>
            {canCreate ? (
              <button
                type="button"
                onClick={() => setShowGenerator((v) => !v)}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <Plus size={15} />
                إنشاء كروت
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

      {showGenerator && canCreate ? (
        <form onSubmit={handleGenerate} className="rounded-xl border border-[#D4AF37]/30 bg-[#111115] p-6 space-y-4">
          <h2 className="text-base font-semibold text-[#F4F4F5]">
            مولّد الكروت {mode === 'cloud' ? '(حد أقصى 50 كرت في الدفعة السحابية)' : '(Demo Mode)'}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">الشبكة</span>
              <select
                value={genForm.networkId}
                onChange={(e) => setGenForm({ ...genForm, networkId: e.target.value })}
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
              <span className="text-[#A1A1AA]">الباقة والسرعة</span>
              <select
                value={genForm.packageId}
                onChange={(e) => setGenForm({ ...genForm, packageId: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              >
                {activePackages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.rateLimit} · {formatCurrency(p.priceUsd)})
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">عدد الكروت</span>
              <input
                type="number"
                min={1}
                max={mode === 'cloud' ? 50 : 200}
                value={genForm.count}
                onChange={(e) => setGenForm({ ...genForm, count: Number(e.target.value) })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">بادئة الكرت (Prefix)</span>
              <input
                value={genForm.prefix}
                onChange={(e) => setGenForm({ ...genForm, prefix: e.target.value })}
                maxLength={6}
                placeholder="PRO"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono uppercase"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">طول الرقم العشوائي</span>
              <input
                type="number"
                min={4}
                max={12}
                value={genForm.codeLength}
                onChange={(e) => setGenForm({ ...genForm, codeLength: Number(e.target.value) })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="flex items-center gap-2 pt-5 cursor-pointer">
              <input
                type="checkbox"
                checked={genForm.withPassword}
                onChange={(e) => setGenForm({ ...genForm, withPassword: e.target.checked })}
                className="accent-[#D4AF37]"
              />
              <span className="text-xs text-[#D4D4D8]">تفعيل كلمة مرور منفصلة لكل كرت</span>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowGenerator(false)}
              className="px-4 py-2 rounded-lg border border-[#272730] text-xs text-[#A1A1AA] cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'جاري التوليد...' : 'توليد الدفعة الآن'}
            </button>
          </div>
        </form>
      ) : null}

      <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#71717A]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث برقم الكرت أو رقم الدفعة..."
            className="w-full rounded-lg bg-[#111115] border border-[#272730] pr-9 pl-3 py-2 text-sm text-[#F4F4F5]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#111115] border border-[#272730] rounded-lg">
          {[
            { id: 'all', label: 'الكل' },
            { id: 'new', label: 'جديد' },
            { id: 'active', label: 'نشط' },
            { id: 'used', label: 'مستخدم' },
            { id: 'expired', label: 'منتهي' },
            { id: 'suspended', label: 'موقوف' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id as 'all' | CardStatus)}
              className={`px-3 py-1 text-xs rounded-md cursor-pointer whitespace-nowrap ${
                statusFilter === f.id ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {mode === 'cloud' && !user ? (
        <EmptyBlock title="سجّل دخولك لإدارة كروتك السحابية" description="تُخزّن الكروت معزولة داخل Cloud Firestore." />
      ) : filteredCards.length === 0 && !loadingCloud ? (
        <EmptyBlock title="لا توجد كروت مطابقة" description="ولّد دفعة كروت جديدة أو غيّر مرشّح البحث." />
      ) : (
        <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="border-b border-[#272730] text-xs text-[#71717A]">
              <tr>
                <th className="py-3 px-4 font-medium">رقم الكرت</th>
                <th className="py-3 px-4 font-medium">الباقة / السرعة</th>
                <th className="py-3 px-4 font-medium">البيانات</th>
                <th className="py-3 px-4 font-medium">السعر</th>
                <th className="py-3 px-4 font-medium">الحالة</th>
                <th className="py-3 px-4 font-medium">مزامنة MikroTik</th>
                <th className="py-3 px-4 font-medium">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#272730]/70">
              {filteredCards.map((card) => {
                const pkg = activePackages.find((p) => p.id === card.packageId);
                const st = CARD_STATUS_LABELS[card.status];
                return (
                  <tr key={card.id} className="hover:bg-[#16161C]">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-[#F4F4F5] tabular-nums">{card.code}</div>
                      <div className="text-[11px] text-[#71717A]">
                        {card.batchId || 'مفرد'} · {card.passwordHintMasked}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-[#D4D4D8]">
                      <div>{pkg?.name || 'باقة مخصصة'}</div>
                      <div className="font-mono text-[#71717A]">
                        {card.rateLimit} · {card.durationHours} ساعة
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-[#D4D4D8]">
                      {formatDataMb(card.dataLimitMb)}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono tabular-nums text-[#E5C558]">
                      {formatCurrency(card.priceUsd)}
                    </td>
                    <td className={`py-3 px-4 text-xs font-medium ${st.colorClass}`}>{st.label}</td>
                    <td className="py-3 px-4 text-xs text-[#A1A1AA]">
                      {card.syncStatus === 'synced_live' ? 'متزامن' : 'بانتظار المزامنة'}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2 text-xs whitespace-nowrap">
                        {card.status === 'new' && canSell ? (
                          <button
                            type="button"
                            onClick={() => handleSell(card)}
                            className="px-2.5 py-1 rounded border border-[#D4AF37]/40 text-[#E5C558] hover:bg-[#D4AF37]/10 cursor-pointer"
                          >
                            بيع
                          </button>
                        ) : null}
                        {canSuspend ? (
                          card.status === 'suspended' ? (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(card.id, 'new')}
                              className="px-2.5 py-1 rounded border border-emerald-500/40 text-emerald-300 cursor-pointer"
                            >
                              إعادة تفعيل
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleStatusChange(card.id, 'suspended')}
                              className="px-2.5 py-1 rounded border border-[#272730] text-[#A1A1AA] hover:text-rose-300 cursor-pointer"
                            >
                              إيقاف
                            </button>
                          )
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {printCards ? (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#111115] border border-[#272730] rounded-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="no-print flex items-center justify-between gap-4 border-b border-[#272730] pb-4">
              <div>
                <h3 className="text-base font-semibold text-[#F4F4F5]">معاينة قالب طباعة الكروت</h3>
                <p className="text-xs text-[#71717A]">تخصيص عنوان الشبكة قبل الطباعة الورقية ({printCards.length} كرت).</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
                >
                  <Printer size={14} />
                  طباعة الآن
                </button>
                <button
                  type="button"
                  onClick={() => setPrintCards(null)}
                  className="p-2 text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="no-print">
              <label className="text-xs text-[#A1A1AA] block mb-1">اسم الشبكة على الكرت المطبوع</label>
              <input
                value={printTemplateTitle}
                onChange={(e) => setPrintTemplateTitle(e.target.value)}
                className="w-full max-w-sm rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </div>

            <div className="voucher-print-sheet grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {printCards.map((c) => {
                const pkg = activePackages.find((p) => p.id === c.packageId);
                return (
                  <div
                    key={c.id}
                    className="voucher-print-card rounded-lg border border-dashed border-[#D4AF37]/50 bg-[#0A0A0C] p-4 space-y-2 text-center"
                  >
                    <div className="flex items-center justify-center gap-2">
                      <BrandEmblem size={22} />
                      <span className="text-xs font-semibold text-[#E5C558]">{printTemplateTitle}</span>
                    </div>
                    <div className="py-2 px-3 rounded bg-[#16161C] font-mono text-lg font-semibold tracking-wider text-[#F4F4F5] tabular-nums">
                      {c.code}
                    </div>
                    <div className="text-[11px] text-[#A1A1AA]">
                      {pkg?.name || 'باقة إنترنت'} · {c.rateLimit} · {formatDataMb(c.dataLimitMb)}
                    </div>
                    <div className="text-xs font-mono font-semibold text-[#E5C558]">
                      {formatCurrency(c.priceUsd)}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

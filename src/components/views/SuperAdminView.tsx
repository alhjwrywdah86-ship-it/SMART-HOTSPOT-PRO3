import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Cloud, Plus, RefreshCw, Search } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { useFirebase } from '../../context/FirebaseContext';
import {
  type CloudPlatformAuditLog,
  type CloudSubscriptionItem,
  createCloudPlan,
  createCloudTenantAsSuperAdmin,
  getCloudSystemSettings,
  listCloudPlans,
  listPlatformAuditLogs,
  listTenantSubscriptions,
  reviewCloudSubscriptionTransfer,
  saveCloudSystemSettings,
} from '../../services/superAdminCloudService';
import { updateCloudTenantStatus } from '../../services/tenantIsolationService';
import type { LicenseType, Plan, TenantStatus } from '../../types/domain';
import {
  formatCurrency,
  formatDateAr,
  formatDateTimeAr,
  LICENSE_TYPE_LABELS,
  TENANT_STATUS_LABELS,
} from '../../utils/formatters';
import { DemoNoticeStrip, MetricTile, PageHeading } from '../ui/SectionPrimitives';

export const SuperAdminView: React.FC = () => {
  const {
    db,
    addTenant,
    updateTenantStatus,
    addPlan,
    verifySubscriptionTransfer,
    updateSystemSettings,
    switchRoleDemo,
    notify,
  } = useAppState();

  const { user, isSuperAdmin: isCloudSuperAdmin, cloudTenants, refreshCloudTenants } = useFirebase();

  const [sourceMode, setSourceMode] = useState<'cloud' | 'demo'>(
    user && isCloudSuperAdmin ? 'cloud' : 'demo'
  );
  const usingCloud = sourceMode === 'cloud' && Boolean(user && isCloudSuperAdmin);

  useEffect(() => {
    if (user && isCloudSuperAdmin) {
      setSourceMode('cloud');
    }
  }, [isCloudSuperAdmin, user]);

  const [tab, setTab] = useState<'tenants' | 'plans' | 'transfers' | 'logs' | 'system'>('tenants');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | TenantStatus>('all');
  const [showAddTenant, setShowAddTenant] = useState(false);

  // بيانات Cloud Firestore الحقيقية
  const [cloudPlans, setCloudPlans] = useState<Plan[]>([]);
  const [cloudLogs, setCloudLogs] = useState<CloudPlatformAuditLog[]>([]);
  const [cloudSubs, setCloudSubs] = useState<CloudSubscriptionItem[]>([]);
  const [selectedSubTenantId, setSelectedSubTenantId] = useState<string>('');
  const [cloudBusy, setCloudBusy] = useState(false);

  const [newTenant, setNewTenant] = useState({
    name: '',
    brandName: '',
    licenseType: 'saas_cloud' as LicenseType,
    planId: db.plans[0]?.id || 'plan_starter',
    subscriptionStart: '2026-12-21',
    subscriptionEnd: '2027-01-21',
    contactEmail: '',
    contactPhone: '',
    notes: '',
  });

  const [newPlan, setNewPlan] = useState({
    nameAr: '',
    targetAudience: '',
    monthlyPriceUsd: 35,
    durationMonths: 1,
    maxNetworks: 4,
    maxRouters: 5,
    maxStaff: 6,
    maxCardsPerMonth: 8000,
    featuresText: 'تقارير مبيعات, عزل بيانات كامل, قوالب طباعة',
  });

  const [sysForm, setSysForm] = useState({
    productName: db.systemSettings.productName,
    supportEmail: db.systemSettings.supportEmail,
    supportPhone: db.systemSettings.supportPhone,
    defaultLicenseNote: db.systemSettings.defaultLicenseNote,
  });

  const loadCloudData = useCallback(async () => {
    if (!user || !isCloudSuperAdmin) return;
    setCloudBusy(true);
    try {
      await refreshCloudTenants();
      const [plans, logs, settings] = await Promise.all([
        listCloudPlans(),
        listPlatformAuditLogs(),
        getCloudSystemSettings(),
      ]);
      setCloudPlans(plans);
      setCloudLogs(logs);
      if (settings) {
        setSysForm({
          productName: settings.productName,
          supportEmail: settings.supportEmail,
          supportPhone: settings.supportPhone,
          defaultLicenseNote: settings.defaultLicenseNote,
        });
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر جلب بيانات لوحة مالك النظام من Firestore.', 'error');
    } finally {
      setCloudBusy(false);
    }
  }, [isCloudSuperAdmin, notify, refreshCloudTenants, user]);

  useEffect(() => {
    if (usingCloud) {
      loadCloudData();
    }
  }, [loadCloudData, usingCloud]);

  useEffect(() => {
    if (usingCloud && tab === 'transfers') {
      const targetId = selectedSubTenantId || cloudTenants[0]?.id;
      if (!targetId) {
        setCloudSubs([]);
        return;
      }
      if (!selectedSubTenantId) setSelectedSubTenantId(targetId);
      listTenantSubscriptions(targetId)
        .then(setCloudSubs)
        .catch(() => setCloudSubs([]));
    }
  }, [cloudTenants, selectedSubTenantId, tab, usingCloud]);

  const activeTenantsList = usingCloud ? cloudTenants : db.tenants;
  const activePlansList = usingCloud ? cloudPlans : db.plans;
  const activeLogsList = usingCloud ? cloudLogs : db.auditLogs;

  const expiringSoonCount = useMemo(() => {
    const now = Date.now();
    const twoWeeks = 14 * 24 * 60 * 60 * 1000;
    return activeTenantsList.filter((t) => {
      if (!t.subscriptionEnd) return false;
      const end = new Date(t.subscriptionEnd).getTime();
      return t.status === 'active' && end > now && end - now <= twoWeeks;
    }).length;
  }, [activeTenantsList]);

  const totalCounts = useMemo(() => {
    if (usingCloud) {
      return cloudTenants.reduce(
        (acc, t) => ({
          networks: acc.networks + (t.counts?.networks || 0),
          routers: acc.routers + (t.counts?.routers || 0),
          cards: acc.cards + (t.counts?.cards || 0),
        }),
        { networks: 0, routers: 0, cards: 0 }
      );
    }
    return {
      networks: db.networks.length,
      routers: db.routers.length,
      cards: db.hotspotCards.length,
    };
  }, [cloudTenants, db.hotspotCards.length, db.networks.length, db.routers.length, usingCloud]);

  const filteredTenants = useMemo(() => {
    return activeTenantsList.filter((t) => {
      const matchesStatus = statusFilter === 'all' || t.status === statusFilter;
      const q = search.trim().toLowerCase();
      const matchesQuery =
        !q ||
        t.name.toLowerCase().includes(q) ||
        t.brandName.toLowerCase().includes(q) ||
        (t.contactEmail || '').toLowerCase().includes(q);
      return matchesStatus && matchesQuery;
    });
  }, [activeTenantsList, search, statusFilter]);

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTenant.name.trim()) return;

    if (usingCloud && user) {
      setCloudBusy(true);
      try {
        await createCloudTenantAsSuperAdmin(user, newTenant);
        await loadCloudData();
        notify('تم إنشاء العميل الجديد وحفظه فعلياً في Cloud Firestore.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'فشل إنشاء العميل في Firestore.', 'error');
      } finally {
        setCloudBusy(false);
      }
    } else {
      addTenant(newTenant);
    }

    setNewTenant({
      ...newTenant,
      name: '',
      brandName: '',
      contactEmail: '',
      contactPhone: '',
      notes: '',
    });
    setShowAddTenant(false);
  };

  const handleToggleTenantStatus = async (tenantId: string, nextStatus: TenantStatus) => {
    if (usingCloud && user) {
      setCloudBusy(true);
      try {
        await updateCloudTenantStatus(user, tenantId, nextStatus);
        await loadCloudData();
        notify('تم تحديث حالة العميل في Cloud Firestore.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'فشل تحديث حالة العميل.', 'error');
      } finally {
        setCloudBusy(false);
      }
    } else {
      updateTenantStatus(tenantId, nextStatus);
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlan.nameAr.trim()) return;
    if (usingCloud && user) {
      setCloudBusy(true);
      try {
        await createCloudPlan(user, {
          nameAr: newPlan.nameAr.trim(),
          targetAudience: newPlan.targetAudience.trim() || 'للشبكات التجارية المتوسطة',
          monthlyPriceUsd: Number(newPlan.monthlyPriceUsd) || 0,
          durationMonths: Number(newPlan.durationMonths) || 1,
          maxNetworks: Number(newPlan.maxNetworks) || 1,
          maxRouters: Number(newPlan.maxRouters) || 1,
          maxStaff: Number(newPlan.maxStaff) || 1,
          maxCardsPerMonth: Number(newPlan.maxCardsPerMonth) || 1000,
        });
        await loadCloudData();
        notify(`تمت إضافة الخطة "${newPlan.nameAr}" إلى Cloud Firestore.`, 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'فشل إضافة الخطة.', 'error');
      } finally {
        setCloudBusy(false);
      }
    } else {
      addPlan({
        nameAr: newPlan.nameAr.trim(),
        targetAudience: newPlan.targetAudience.trim() || 'للشبكات التجارية المتوسطة',
        monthlyPriceUsd: Number(newPlan.monthlyPriceUsd) || 0,
        durationMonths: Number(newPlan.durationMonths) || 1,
        maxNetworks: Number(newPlan.maxNetworks) || 1,
        maxRouters: Number(newPlan.maxRouters) || 1,
        maxStaff: Number(newPlan.maxStaff) || 1,
        maxCardsPerMonth: Number(newPlan.maxCardsPerMonth) || 1000,
        features: newPlan.featuresText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        active: true,
      });
    }
    setNewPlan({ ...newPlan, nameAr: '', targetAudience: '' });
  };

  const handleSaveSystemSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (usingCloud && user) {
      setCloudBusy(true);
      try {
        await saveCloudSystemSettings(user, sysForm);
        await loadCloudData();
        notify('تم حفظ إعدادات المنصة العامة في Cloud Firestore.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'فشل حفظ إعدادات المنصة.', 'error');
      } finally {
        setCloudBusy(false);
      }
    } else {
      updateSystemSettings(sysForm);
    }
  };

  const handleReviewTransfer = async (subId: string, tenantId: string, status: 'verified' | 'rejected') => {
    if (usingCloud && user) {
      setCloudBusy(true);
      try {
        await reviewCloudSubscriptionTransfer(user, tenantId, subId, status);
        const refreshed = await listTenantSubscriptions(tenantId);
        setCloudSubs(refreshed);
        await loadCloudData();
        notify(status === 'verified' ? 'تم اعتماد التحويل اليدوي في Firestore.' : 'تم رفض التحويل.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'فشل مراجعة التحويل.', 'error');
      } finally {
        setCloudBusy(false);
      }
    } else {
      verifySubscriptionTransfer(subId, status);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="لوحة مالك النظام (Super Admin)"
        subtitle="إدارة العملاء والاشتراكات والخطط وسجلات العمليات الإدارية. لا يُسمح لمالك المنصة بالاطلاع على كلمات مرور أجهزة العملاء أو المشتركين."
        action={
          <div className="flex flex-wrap items-center gap-2">
            {usingCloud ? (
              <button
                type="button"
                disabled={cloudBusy}
                onClick={loadCloudData}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#272730] text-xs text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer whitespace-nowrap"
              >
                <RefreshCw size={14} className={cloudBusy ? 'animate-spin' : ''} />
                تحديث السحابة
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setShowAddTenant((v) => !v)}
              className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Plus size={15} />
              إضافة عميل جديد
            </button>
          </div>
        }
      />

      {/* Source Switcher: Live Cloud Firestore vs Demo Mode */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#272730] bg-[#111115] px-4 py-3 text-xs">
        <div className="flex items-center gap-2 text-[#D4D4D8]">
          <Cloud size={15} className="text-[#D4AF37]" />
          <span>
            مصدر البيانات الحالي:{' '}
            <strong className={usingCloud ? 'text-emerald-400' : 'text-[#E5C558]'}>
              {usingCloud ? 'Cloud Firestore الحقيقي (Super Admin موثّق)' : 'البيانات التجريبية (DEMO MODE)'}
            </strong>
          </span>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#16161C] border border-[#272730] rounded-lg">
          <button
            type="button"
            disabled={!user || !isCloudSuperAdmin}
            onClick={() => setSourceMode('cloud')}
            className={`px-3 py-1 rounded cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              usingCloud ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold' : 'text-[#A1A1AA]'
            }`}
          >
            Cloud Firestore
          </button>
          <button
            type="button"
            onClick={() => setSourceMode('demo')}
            className={`px-3 py-1 rounded cursor-pointer ${
              !usingCloud ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold' : 'text-[#A1A1AA]'
            }`}
          >
            Demo Mode
          </button>
        </div>
      </div>

      {!usingCloud ? (
        <DemoNoticeStrip text="سجّل الدخول بحساب مالك النظام عبر Google من صفحة (الربط السحابي) لتفعيل إدارة العملاء والخطط والسجلات الحقيقية على Cloud Firestore." />
      ) : null}

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricTile
          label="إجمالي العملاء"
          value={activeTenantsList.length}
          detail={usingCloud ? 'محفوظون في Firestore' : 'بيانات تجريبية'}
          accent
        />
        <MetricTile
          label="العملاء النشطون"
          value={activeTenantsList.filter((t) => t.status === 'active').length}
          detail={`موقوفون: ${activeTenantsList.filter((t) => t.status === 'suspended').length}`}
        />
        <MetricTile
          label="قريبة من الانتهاء (14 يوماً)"
          value={expiringSoonCount}
          detail={`منتهية: ${activeTenantsList.filter((t) => t.status === 'expired').length}`}
        />
        <MetricTile
          label="الشبكات / الأجهزة / الكروت"
          value={`${totalCounts.networks} / ${totalCounts.routers} / ${totalCounts.cards}`}
          detail="إحصائيات استخدام عامة بدون أسرار"
        />
      </div>

      {showAddTenant ? (
        <form
          onSubmit={handleCreateTenant}
          className="rounded-xl border border-[#D4AF37]/30 bg-[#111115] p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#F4F4F5]">
              {usingCloud ? 'إنشاء عميل جديد في Cloud Firestore' : 'إنشاء عميل تجريبي بمساحة عمل معزولة'}
            </h2>
            <button
              type="button"
              onClick={() => setShowAddTenant(false)}
              className="text-xs text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
            >
              إلغاء
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="space-y-1.5 text-xs">
              <span className="text-[#A1A1AA]">اسم العميل / المنشأة</span>
              <input
                required
                value={newTenant.name}
                onChange={(e) => setNewTenant({ ...newTenant, name: e.target.value })}
                placeholder="مثال: شبكة الواحة"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[#A1A1AA]">الاسم التجاري للشبكة</span>
              <input
                required
                value={newTenant.brandName}
                onChange={(e) => setNewTenant({ ...newTenant, brandName: e.target.value })}
                placeholder="الواحة نت"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[#A1A1AA]">نوع الترخيص</span>
              <select
                value={newTenant.licenseType}
                onChange={(e) => setNewTenant({ ...newTenant, licenseType: e.target.value as LicenseType })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              >
                <option value="saas_cloud">منصة SaaS سحابية</option>
                <option value="standalone_license">نسخة مستقلة للعميل</option>
              </select>
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[#A1A1AA]">الخطة</span>
              <select
                value={newTenant.planId}
                onChange={(e) => setNewTenant({ ...newTenant, planId: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              >
                <option value="plan_starter">خطة البداية (plan_starter)</option>
                {activePlansList
                  .filter((p) => p.id !== 'plan_starter')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.nameAr} — {formatCurrency(p.monthlyPriceUsd)}
                    </option>
                  ))}
              </select>
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[#A1A1AA]">بداية الاشتراك</span>
              <input
                type="date"
                value={newTenant.subscriptionStart}
                onChange={(e) => setNewTenant({ ...newTenant, subscriptionStart: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[#A1A1AA]">نهاية الاشتراك</span>
              <input
                type="date"
                value={newTenant.subscriptionEnd}
                onChange={(e) => setNewTenant({ ...newTenant, subscriptionEnd: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[#A1A1AA]">بريد المدير</span>
              <input
                type="email"
                value={newTenant.contactEmail}
                onChange={(e) => setNewTenant({ ...newTenant, contactEmail: e.target.value })}
                placeholder="admin@demo.example"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[#A1A1AA]">رقم التواصل</span>
              <input
                value={newTenant.contactPhone}
                onChange={(e) => setNewTenant({ ...newTenant, contactPhone: e.target.value })}
                placeholder="+000 000 000"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1.5 text-xs">
              <span className="text-[#A1A1AA]">ملاحظات إدارية</span>
              <input
                value={newTenant.notes}
                onChange={(e) => setNewTenant({ ...newTenant, notes: e.target.value })}
                placeholder="تفاصيل التعاقد أو التخصيص"
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={cloudBusy}
              className="px-5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {usingCloud ? 'حفظ وإنشاء في Cloud Firestore' : 'حفظ وإنشاء مساحة العمل'}
            </button>
          </div>
        </form>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-[#111115] border border-[#272730] rounded-lg w-fit">
        {[
          { id: 'tenants', label: 'العملاء' },
          { id: 'plans', label: 'الخطط والأسعار' },
          { id: 'transfers', label: 'التحويلات اليدوية' },
          { id: 'logs', label: 'سجل العمليات' },
          { id: 'system', label: 'إعدادات النظام' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id as typeof tab)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              tab === item.id ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'tenants' ? (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-sm">
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#71717A]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث باسم العميل أو البريد..."
                className="w-full rounded-lg bg-[#111115] border border-[#272730] pr-9 pl-3 py-2 text-sm text-[#F4F4F5]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | TenantStatus)}
              className="rounded-lg bg-[#111115] border border-[#272730] px-3 py-2 text-xs text-[#F4F4F5]"
            >
              <option value="all">جميع الحالات</option>
              <option value="active">نشط</option>
              <option value="suspended">موقوف</option>
              <option value="expired">منتهي الاشتراك</option>
            </select>
          </div>

          <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="border-b border-[#272730] text-xs text-[#71717A]">
                <tr>
                  <th className="py-3 px-4 font-medium">العميل / الشبكة</th>
                  <th className="py-3 px-4 font-medium">نوع الترخيص</th>
                  <th className="py-3 px-4 font-medium">الخطة</th>
                  <th className="py-3 px-4 font-medium">نهاية الاشتراك</th>
                  <th className="py-3 px-4 font-medium">الحالة</th>
                  <th className="py-3 px-4 font-medium">إجراءات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#272730]/70">
                {filteredTenants.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-xs text-[#71717A]">
                      لا توجد سجلات عملاء مطابقة.
                    </td>
                  </tr>
                ) : (
                  filteredTenants.map((tenant) => {
                    const plan = activePlansList.find((p) => p.id === tenant.planId);
                    const st = TENANT_STATUS_LABELS[tenant.status];
                    return (
                      <tr key={tenant.id} className="hover:bg-[#16161C]">
                        <td className="py-3.5 px-4">
                          <div className="font-medium text-[#F4F4F5]">{tenant.name}</div>
                          <div className="text-xs text-[#71717A] font-mono">{tenant.id}</div>
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#D4D4D8]">
                          {LICENSE_TYPE_LABELS[tenant.licenseType]}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-[#D4D4D8]">
                          {plan?.nameAr || tenant.planId}
                        </td>
                        <td className="py-3.5 px-4 text-xs font-mono tabular-nums text-[#D4D4D8]">
                          {formatDateAr(tenant.subscriptionEnd || null)}
                        </td>
                        <td className={`py-3.5 px-4 text-xs font-medium ${st.colorClass}`}>
                          {st.label}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-2 text-xs whitespace-nowrap">
                            {tenant.status === 'active' ? (
                              <button
                                type="button"
                                disabled={cloudBusy}
                                onClick={() => handleToggleTenantStatus(tenant.id, 'suspended')}
                                className="px-2.5 py-1 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                              >
                                إيقاف
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={cloudBusy}
                                onClick={() => handleToggleTenantStatus(tenant.id, 'active')}
                                className="px-2.5 py-1 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
                              >
                                تفعيل
                              </button>
                            )}
                            {!usingCloud ? (
                              <button
                                type="button"
                                onClick={() => switchRoleDemo('tenant_admin', tenant.id)}
                                className="px-2.5 py-1 rounded border border-[#272730] text-[#E5C558] hover:border-[#D4AF37]/50 cursor-pointer"
                              >
                                معاينة كمدير
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'plans' ? (
        <div className="space-y-6">
          {activePlansList.length === 0 ? (
            <div className="rounded-xl border border-[#272730] bg-[#111115] p-8 text-center text-xs text-[#A1A1AA]">
              لا توجد خطط مسجّلة في قاعدة البيانات بعد. أضف أول خطة من النموذج أدناه.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              {activePlansList.map((plan) => (
                <div key={plan.id} className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
                  <div className="space-y-1">
                    <h3 className="text-lg font-semibold text-[#F4F4F5]">{plan.nameAr}</h3>
                    <p className="text-xs text-[#A1A1AA]">{plan.targetAudience}</p>
                  </div>
                  <div className="text-2xl font-semibold font-mono tabular-nums text-[#E5C558]">
                    {formatCurrency(plan.monthlyPriceUsd)}
                    <span className="text-xs font-sans font-normal text-[#71717A] mr-1">
                      / {plan.durationMonths} شهر
                    </span>
                  </div>
                  <div className="text-xs text-[#D4D4D8] space-y-1.5 border-t border-[#272730] pt-4 tabular-nums">
                    <div>الشبكات المسموحة: {plan.maxNetworks}</div>
                    <div>أجهزة MikroTik: {plan.maxRouters}</div>
                    <div>الموظفون: {plan.maxStaff}</div>
                    <div>الكروت شهرياً: {plan.maxCardsPerMonth.toLocaleString('en-US')}</div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <form
            onSubmit={handleCreatePlan}
            className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-[#F4F4F5]">
              {usingCloud ? 'إضافة خطة اشتراك في Cloud Firestore' : 'إضافة خطة اشتراك جديدة'}
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">اسم الخطة</span>
                <input
                  required
                  value={newPlan.nameAr}
                  onChange={(e) => setNewPlan({ ...newPlan, nameAr: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">السعر (USD)</span>
                <input
                  type="number"
                  min={0}
                  value={newPlan.monthlyPriceUsd}
                  onChange={(e) => setNewPlan({ ...newPlan, monthlyPriceUsd: Number(e.target.value) })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">المدة (شهور)</span>
                <input
                  type="number"
                  min={1}
                  value={newPlan.durationMonths}
                  onChange={(e) => setNewPlan({ ...newPlan, durationMonths: Number(e.target.value) })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">الحد الأقصى للشبكات</span>
                <input
                  type="number"
                  min={1}
                  value={newPlan.maxNetworks}
                  onChange={(e) => setNewPlan({ ...newPlan, maxNetworks: Number(e.target.value) })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={cloudBusy}
              className="px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {usingCloud ? 'حفظ الخطة في Firestore' : 'إضافة الخطة'}
            </button>
          </form>
        </div>
      ) : null}

      {tab === 'transfers' ? (
        <div className="space-y-4">
          {usingCloud && cloudTenants.length > 0 ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-[#A1A1AA]">اختر العميل:</span>
              <select
                value={selectedSubTenantId}
                onChange={(e) => setSelectedSubTenantId(e.target.value)}
                className="rounded-lg bg-[#111115] border border-[#272730] px-3 py-1.5 text-xs text-[#F4F4F5]"
              >
                {cloudTenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="border-b border-[#272730] text-xs text-[#71717A]">
                <tr>
                  <th className="py-3 px-4 font-medium">رقم المرجع</th>
                  <th className="py-3 px-4 font-medium">العميل</th>
                  <th className="py-3 px-4 font-medium">المبلغ</th>
                  <th className="py-3 px-4 font-medium">الحالة</th>
                  <th className="py-3 px-4 font-medium">المراجعة اليدوية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#272730]/70">
                {(usingCloud ? cloudSubs : db.subscriptions).length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-xs text-[#71717A]">
                      لا توجد تحويلات يدوية مسجلة بعد.
                    </td>
                  </tr>
                ) : (
                  (usingCloud ? cloudSubs : db.subscriptions).map((sub) => {
                    const tenant = activeTenantsList.find((t) => t.id === sub.tenantId);
                    return (
                      <tr key={sub.id}>
                        <td className="py-3.5 px-4 font-mono text-xs text-[#F4F4F5]">{sub.transferReference}</td>
                        <td className="py-3.5 px-4 text-xs text-[#D4D4D8]">{tenant?.name || sub.tenantId}</td>
                        <td className="py-3.5 px-4 font-mono tabular-nums text-xs text-[#E5C558]">
                          {formatCurrency(sub.amountUsd)}
                        </td>
                        <td className="py-3.5 px-4 text-xs">
                          {sub.verificationStatus === 'verified'
                            ? 'معتمد'
                            : sub.verificationStatus === 'rejected'
                            ? 'مرفوض'
                            : 'بانتظار المراجعة'}
                        </td>
                        <td className="py-3.5 px-4">
                          {sub.verificationStatus === 'pending_review' ? (
                            <div className="flex items-center gap-2 text-xs">
                              <button
                                type="button"
                                disabled={cloudBusy}
                                onClick={() => handleReviewTransfer(sub.id, sub.tenantId, 'verified')}
                                className="px-2.5 py-1 rounded border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 cursor-pointer"
                              >
                                اعتماد
                              </button>
                              <button
                                type="button"
                                disabled={cloudBusy}
                                onClick={() => handleReviewTransfer(sub.id, sub.tenantId, 'rejected')}
                                className="px-2.5 py-1 rounded border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                              >
                                رفض
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-[#71717A]">تمت المراجعة</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {tab === 'logs' ? (
        <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="border-b border-[#272730] text-xs text-[#71717A]">
              <tr>
                <th className="py-3 px-4 font-medium">الوقت</th>
                <th className="py-3 px-4 font-medium">المنفّذ</th>
                <th className="py-3 px-4 font-medium">العملية</th>
                <th className="py-3 px-4 font-medium">الهدف</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#272730]/70">
              {activeLogsList.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-xs text-[#71717A]">
                    لا توجد عمليات مسجلة بعد.
                  </td>
                </tr>
              ) : (
                activeLogsList.map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 px-4 text-xs text-[#71717A] whitespace-nowrap">
                      {formatDateTimeAr(log.createdAt || null)}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#D4D4D8]">{log.actorName}</td>
                    <td className="py-3 px-4 text-xs text-[#F4F4F5]">{log.action}</td>
                    <td className="py-3 px-4 text-xs font-mono text-[#E5C558]">{log.targetLabel}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'system' ? (
        <form
          onSubmit={handleSaveSystemSettings}
          className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4 max-w-2xl"
        >
          <h3 className="text-base font-semibold text-[#F4F4F5]">
            {usingCloud ? 'إعدادات المنصة العامة (Cloud Firestore)' : 'إعدادات المنصة العامة'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">اسم المنتج</span>
              <input
                value={sysForm.productName}
                onChange={(e) => setSysForm({ ...sysForm, productName: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1">
              <span className="text-[#A1A1AA]">بريد الدعم</span>
              <input
                value={sysForm.supportEmail}
                onChange={(e) => setSysForm({ ...sysForm, supportEmail: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[#A1A1AA]">هاتف الدعم</span>
              <input
                value={sysForm.supportPhone}
                onChange={(e) => setSysForm({ ...sysForm, supportPhone: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
              />
            </label>
            <label className="space-y-1 sm:col-span-2">
              <span className="text-[#A1A1AA]">ملاحظة الترخيص والدفع اليدوي</span>
              <textarea
                rows={3}
                value={sysForm.defaultLicenseNote}
                onChange={(e) => setSysForm({ ...sysForm, defaultLicenseNote: e.target.value })}
                className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={cloudBusy}
            className="px-5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
          >
            {usingCloud ? 'حفظ في Firestore' : 'حفظ الإعدادات'}
          </button>
        </form>
      ) : null}
    </div>
  );
};

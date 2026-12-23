import React, { useState } from 'react';
import {
  Activity,
  BarChart3,
  Cloud,
  CreditCard,
  Database,
  Gauge,
  HelpCircle,
  Home,
  Layers,
  Menu,
  Network,
  Palette,
  Receipt,
  Router,
  Settings,
  Shield,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAppState } from '../context/AppStateContext';
import { useFirebase } from '../context/FirebaseContext';
import type { AppRoute, UserRole } from '../types/domain';
import { BrandEmblem } from './ui/SectionPrimitives';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
}

const TENANT_NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'الرئيسية', icon: Home },
  { id: 'cloud', label: 'الربط السحابي (Firebase)', icon: Cloud },
  { id: 'networks', label: 'شبكات الإنترنت', icon: Network },
  { id: 'routers', label: 'أجهزة MikroTik', icon: Router },
  { id: 'wireguard', label: 'إدارة أنفاق WireGuard', icon: Shield },
  { id: 'cards', label: 'كروت الإنترنت', icon: CreditCard },
  { id: 'packages', label: 'الباقات والسرعات', icon: Gauge },
  { id: 'subscribers', label: 'المشتركين', icon: Users },
  { id: 'sessions', label: 'الجلسات والاتصالات', icon: Activity },
  { id: 'sales', label: 'المبيعات', icon: Receipt },
  { id: 'reports', label: 'التقارير', icon: BarChart3 },
  { id: 'staff', label: 'الموظفون والصلاحيات', icon: ShieldCheck },
  { id: 'portal', label: 'تخصيص بوابة الدخول', icon: Palette },
  { id: 'settings', label: 'الإعدادات', icon: Settings },
  { id: 'backups', label: 'النسخ الاحتياطي', icon: Database },
  { id: 'help', label: 'المساعدة', icon: HelpCircle },
];

const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'مالك النظام (Super Admin)',
  tenant_admin: 'مدير العميل',
  operator: 'موظف تشغيل',
  subscriber: 'مشترك (البوابة فقط)',
};

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    db,
    session,
    activeRoute,
    setActiveRoute,
    switchRoleDemo,
    switchActiveNetwork,
    scopedNetworks,
    activeTenant,
    toast,
    dismissToast,
  } = useAppState();
  const { user: cloudUser } = useFirebase();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const isSuper = session.role === 'super_admin';
  const isSubscriber = session.role === 'subscriber';

  const handleNav = (route: AppRoute) => {
    setActiveRoute(route);
    setDrawerOpen(false);
  };

  const navItems: NavItem[] = isSuper
    ? [
        { id: 'super_admin', label: 'لوحة مالك النظام', icon: Layers },
        { id: 'wireguard', label: 'إدارة أنفاق WireGuard', icon: Shield },
        { id: 'cloud', label: 'الربط السحابي (Firebase)', icon: Cloud },
        { id: 'backups', label: 'النسخ الاحتياطي', icon: Database },
        { id: 'help', label: 'المساعدة والتوثيق', icon: HelpCircle },
      ]
    : isSubscriber
    ? [{ id: 'portal', label: 'بوابة تسجيل الدخول', icon: Palette }]
    : TENANT_NAV_ITEMS;

  const currentLabel = navItems.find((i) => i.id === activeRoute)?.label || 'SMART-HOTSPOT-PRO';

  return (
    <div className="min-h-screen bg-[#0A0A0C] text-[#F4F4F5] flex">
      {/* Sidebar backdrop on mobile */}
      {drawerOpen ? (
        <button
          type="button"
          aria-label="إغلاق القائمة"
          onClick={() => setDrawerOpen(false)}
          className="fixed inset-0 z-40 bg-black/70 lg:hidden no-print"
        />
      ) : null}

      {/* Sidebar */}
      <aside
        className={`no-print fixed lg:static inset-y-0 right-0 z-50 w-[264px] shrink-0 bg-[#111115] border-l border-[#272730] flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          drawerOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-[#272730]">
          <button
            type="button"
            onClick={() => handleNav(isSuper ? 'super_admin' : isSubscriber ? 'portal' : 'dashboard')}
            className="flex items-center gap-3 text-right whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BrandEmblem size={32} />
            <span className="text-sm font-semibold tracking-wide text-[#F4F4F5]">
              SMART-HOTSPOT-PRO
            </span>
          </button>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            className="lg:hidden p-1.5 text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
            aria-label="إغلاق"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3 space-y-0.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeRoute === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#D4AF37]/12 text-[#E5C558] border border-[#D4AF37]/30'
                    : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#1C1C24] border border-transparent'
                }`}
              >
                <Icon size={17} className="shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#272730] space-y-2 text-xs text-[#A1A1AA]">
          <div className="font-medium text-[#F4F4F5] truncate">{session.fullName}</div>
          <div className="flex items-center gap-1.5 text-[#71717A]">
            <span>{ROLE_LABELS[session.role]}</span>
            <span aria-hidden="true">·</span>
            <span>المرحلة 1</span>
          </div>
          {activeTenant ? (
            <div className="text-[#E5C558] truncate">{activeTenant.brandName}</div>
          ) : null}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (strict single-row minimal contract) */}
        <header className="no-print h-16 px-4 lg:px-8 border-b border-[#272730] bg-[#0E0E12] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-[#272730] text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
              aria-label="فتح القائمة"
            >
              <Menu size={18} />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-[#71717A] whitespace-nowrap hidden sm:inline">
                {activeTenant ? activeTenant.brandName : 'إدارة المنصة'}
              </span>
              <span className="text-[#3F3F4C] hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="font-medium text-[#F4F4F5] truncate">{currentLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs text-[#A1A1AA]">
            <button
              type="button"
              onClick={() => handleNav('cloud')}
              className="hidden md:inline whitespace-nowrap hover:text-[#E5C558] transition-colors cursor-pointer"
            >
              {cloudUser ? `Firebase: ${cloudUser.email}` : 'تسجيل الدخول بـ Google'}
            </button>
            {!isSuper && !isSubscriber ? (
              <button
                type="button"
                onClick={() => handleNav('cards')}
                className="px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                إصدار كروت
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleNav('help')}
                className="px-4 py-2 rounded-lg border border-[#272730] hover:border-[#D4AF37]/50 text-[#F4F4F5] text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                خارطة المراحل
              </button>
            )}
          </div>
        </header>

        {/* Workspace Mode / Tenant Switcher Toolbar (below header) */}
        <div className="no-print px-4 lg:px-8 py-3 border-b border-[#272730]/70 bg-[#111115]/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[#71717A] whitespace-nowrap">تبديل الدور (لاختبار الصلاحيات والعزل):</span>
            <button
              type="button"
              onClick={() => switchRoleDemo('super_admin')}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                session.role === 'super_admin'
                  ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold'
                  : 'bg-[#16161C] text-[#A1A1AA] hover:text-[#F4F4F5] border border-[#272730]'
              }`}
            >
              مالك النظام
            </button>
            <button
              type="button"
              onClick={() => switchRoleDemo('tenant_admin', 'tenant_alpha')}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                session.role === 'tenant_admin' && session.tenantId === 'tenant_alpha'
                  ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold'
                  : 'bg-[#16161C] text-[#A1A1AA] hover:text-[#F4F4F5] border border-[#272730]'
              }`}
            >
              مدير العميل A
            </button>
            <button
              type="button"
              onClick={() => switchRoleDemo('tenant_admin', 'tenant_beta')}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                session.role === 'tenant_admin' && session.tenantId === 'tenant_beta'
                  ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold'
                  : 'bg-[#16161C] text-[#A1A1AA] hover:text-[#F4F4F5] border border-[#272730]'
              }`}
            >
              مدير العميل B
            </button>
            <button
              type="button"
              onClick={() => switchRoleDemo('operator', session.tenantId || 'tenant_alpha')}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                session.role === 'operator'
                  ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold'
                  : 'bg-[#16161C] text-[#A1A1AA] hover:text-[#F4F4F5] border border-[#272730]'
              }`}
            >
              موظف
            </button>
            <button
              type="button"
              onClick={() => switchRoleDemo('subscriber', session.tenantId || 'tenant_alpha')}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                session.role === 'subscriber'
                  ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold'
                  : 'bg-[#16161C] text-[#A1A1AA] hover:text-[#F4F4F5] border border-[#272730]'
              }`}
            >
              مشترك (بوابة الدخول)
            </button>
          </div>

          {!isSuper && scopedNetworks.length > 0 ? (
            <div className="flex items-center gap-2 text-xs">
              <label htmlFor="active-net-select" className="text-[#71717A] whitespace-nowrap">
                الشبكة النشطة:
              </label>
              <select
                id="active-net-select"
                value={session.activeNetworkId || ''}
                onChange={(e) => switchActiveNetwork(e.target.value)}
                className="rounded-md bg-[#16161C] border border-[#272730] px-2.5 py-1.5 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
              >
                {scopedNetworks.map((net) => (
                  <option key={net.id} value={net.id}>
                    {net.name} ({net.code})
                  </option>
                ))}
              </select>
            </div>
          ) : isSuper ? (
            <span className="text-xs text-[#71717A] tabular-nums">
              عدد العملاء المسجلين: {db.tenants.length}
            </span>
          ) : null}
        </div>

        {/* Toast Notification */}
        {toast ? (
          <div className="no-print fixed bottom-5 left-5 z-50 max-w-md rounded-xl border border-[#272730] bg-[#16161C] px-4 py-3 shadow-2xl flex items-start justify-between gap-3">
            <span
              className={`text-xs leading-relaxed ${
                toast.tone === 'error'
                  ? 'text-rose-400'
                  : toast.tone === 'warning'
                  ? 'text-amber-300'
                  : toast.tone === 'success'
                  ? 'text-[#E5C558]'
                  : 'text-[#F4F4F5]'
              }`}
            >
              {toast.text}
            </span>
            <button
              type="button"
              onClick={dismissToast}
              className="text-[#71717A] hover:text-[#F4F4F5] cursor-pointer shrink-0"
              aria-label="إغلاق التنبيه"
            >
              <X size={14} />
            </button>
          </div>
        ) : null}

        {/* Content Viewport */}
        <main className="flex-1 p-4 lg:p-8 max-w-[1440px] w-full mx-auto space-y-6">
          {children}
        </main>
      </div>
    </div>
  );
};

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createInitialDemoDatabase } from '../data/demoStore';
import type {
  ActiveSessionContext,
  AppRoute,
  AuditLogEntry,
  CardStatus,
  ConnectionType,
  HotspotCard,
  LicenseType,
  Network,
  PackageProfile,
  PermissionKey,
  Plan,
  PlatformDatabase,
  PortalSettings,
  RouterDevice,
  Tenant,
  TenantStatus,
  TenantUser,
  UserRole,
} from '../types/domain';
import { generateRandomCode, makeId } from '../utils/formatters';

const STORAGE_KEY = 'smart_hotspot_pro_demo_db_v1';

interface ToastMessage {
  id: string;
  text: string;
  tone: 'success' | 'warning' | 'error' | 'info';
}

interface CreateCardBatchInput {
  networkId: string;
  packageId: string;
  count: number;
  prefix: string;
  codeLength: number;
  withPassword: boolean;
}

interface AppContextValue {
  db: PlatformDatabase;
  session: ActiveSessionContext;
  activeRoute: AppRoute;
  setActiveRoute: (route: AppRoute) => void;
  toast: ToastMessage | null;
  dismissToast: () => void;
  notify: (text: string, tone?: ToastMessage['tone']) => void;
  hasPermission: (permission: PermissionKey) => boolean;

  // تبديل الدور والعميل لأغراض اختبار الصلاحيات وعزل البيانات في المرحلة 1
  switchRoleDemo: (role: UserRole, tenantId?: string) => void;
  switchActiveNetwork: (networkId: string) => void;

  // قراءات معزولة تلقائياً حسب هوية العميل في الجلسة
  scopedNetworks: Network[];
  scopedRouters: RouterDevice[];
  scopedPackages: PackageProfile[];
  scopedCards: HotspotCard[];
  scopedSubscribers: PlatformDatabase['subscribers'];
  scopedSessions: PlatformDatabase['sessions'];
  scopedSales: PlatformDatabase['sales'];
  scopedUsers: TenantUser[];
  scopedAuditLogs: AuditLogEntry[];
  scopedBackups: PlatformDatabase['backups'];
  activeTenant: Tenant | null;
  activePortalSettings: PortalSettings | null;

  // عمليات مالك النظام Super Admin
  addTenant: (input: {
    name: string;
    brandName: string;
    licenseType: LicenseType;
    planId: string;
    subscriptionStart: string;
    subscriptionEnd: string;
    contactEmail: string;
    contactPhone: string;
    notes: string;
  }) => void;
  updateTenantStatus: (tenantId: string, status: TenantStatus) => void;
  updateTenantPlan: (tenantId: string, planId: string, licenseType: LicenseType, endDate: string) => void;
  addPlan: (plan: Omit<Plan, 'id'>) => void;
  verifySubscriptionTransfer: (subscriptionId: string, status: 'verified' | 'rejected') => void;
  updateSystemSettings: (patch: Partial<PlatformDatabase['systemSettings']>) => void;

  // عمليات مدير العميل Tenant Admin / Operator
  addNetwork: (input: Omit<Network, 'id' | 'tenantId' | 'createdAt' | 'routerId'>) => void;
  updateNetworkStatus: (networkId: string, status: Network['status']) => void;
  addRouter: (input: {
    networkId: string;
    name: string;
    host: string;
    port: number;
    connectionType: ConnectionType;
    usernameMasked: string;
    encryptedHint: string;
  }) => void;
  recordRouterTestResult: (routerId: string, message: string) => void;
  addPackage: (input: Omit<PackageProfile, 'id' | 'tenantId'>) => void;
  togglePackageStatus: (packageId: string) => void;
  generateCardBatch: (input: CreateCardBatchInput) => HotspotCard[];
  updateCardStatus: (cardId: string, status: CardStatus) => void;
  recordCardSale: (cardId: string, paymentType: 'cash' | 'manual_transfer') => void;
  disconnectSession: (sessionId: string) => void;
  toggleSubscriberStatus: (subscriberId: string) => void;
  addStaffMember: (input: { fullName: string; email: string; role: 'operator' | 'tenant_admin'; permissions: PermissionKey[] }) => void;
  updateStaffPermissions: (userId: string, permissions: PermissionKey[]) => void;
  toggleStaffStatus: (userId: string) => void;
  updatePortalSettings: (patch: Partial<PortalSettings>) => void;
  updateTenantBranding: (patch: Partial<Pick<Tenant, 'brandName' | 'primaryColor' | 'contactPhone' | 'contactEmail'>>) => void;

  // النسخ الاحتياطي والاستعادة
  createBackupSnapshot: (label: string) => string;
  restoreBackupJson: (rawJson: string) => { ok: boolean; message: string };
  resetDemoDatabase: () => void;
}

const AppStateContext = createContext<AppContextValue | null>(null);

function loadInitialDb(): PlatformDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialDemoDatabase();
    const parsed = JSON.parse(raw) as PlatformDatabase;
    if (parsed && Array.isArray(parsed.tenants) && Array.isArray(parsed.hotspotCards)) {
      return parsed;
    }
  } catch {
    // تجاهل أي بيانات تالفة والعودة إلى القيم التجريبية الآمنة
  }
  return createInitialDemoDatabase();
}

export const AppStateProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [db, setDb] = useState<PlatformDatabase>(() => loadInitialDb());
  const [activeRoute, setActiveRoute] = useState<AppRoute>('dashboard');
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [session, setSession] = useState<ActiveSessionContext>(() => {
    const initial = loadInitialDb();
    const alphaAdmin = initial.tenantUsers.find((u) => u.id === 'usr_alpha_admin');
    return {
      userId: alphaAdmin?.id || 'usr_alpha_admin',
      fullName: alphaAdmin?.fullName || 'مدير شبكة الأفق (تجريبي)',
      role: 'tenant_admin',
      tenantId: 'tenant_alpha',
      activeNetworkId: 'net_alpha_1',
      permissions: alphaAdmin?.permissions || [],
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch {
      // في حال امتلاء سعة التخزين المحلي نستمر بالعمل في الذاكرة
    }
  }, [db]);

  const dismissToast = useCallback(() => setToast(null), []);

  const notify = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = makeId('tst');
    setToast({ id, text, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 4200);
  }, []);

  const appendLog = useCallback(
    (
      currentDb: PlatformDatabase,
      entry: Omit<AuditLogEntry, 'id' | 'createdAt' | 'actorName' | 'actorRole'>
    ): AuditLogEntry[] => {
      const next: AuditLogEntry = {
        ...entry,
        id: makeId('log'),
        actorName: session.fullName,
        actorRole: session.role,
        createdAt: new Date().toISOString(),
      };
      return [next, ...currentDb.auditLogs].slice(0, 120);
    },
    [session.fullName, session.role]
  );

  const hasPermission = useCallback(
    (permission: PermissionKey): boolean => {
      if (session.role === 'tenant_admin') return true;
      if (session.role === 'super_admin') return permission === 'reports:view' || permission === 'settings:sensitive';
      if (session.role === 'subscriber') return false;
      return session.permissions.includes(permission);
    },
    [session.permissions, session.role]
  );

  const switchRoleDemo = useCallback(
    (role: UserRole, tenantId?: string) => {
      if (role === 'super_admin') {
        const superUser = db.tenantUsers.find((u) => u.role === 'super_admin');
        setSession({
          userId: superUser?.id || 'usr_super',
          fullName: superUser?.fullName || 'مدير المنصة (تجريبي)',
          role: 'super_admin',
          tenantId: null,
          activeNetworkId: null,
          permissions: superUser?.permissions || ['reports:view', 'settings:sensitive'],
        });
        setActiveRoute('super_admin');
        notify('تم التبديل إلى حساب مالك النظام (Super Admin) — عرض تجريبي.', 'info');
        return;
      }

      const targetTenantId = tenantId || session.tenantId || 'tenant_alpha';
      const firstNet = db.networks.find((n) => n.tenantId === targetTenantId);

      if (role === 'subscriber') {
        setSession({
          userId: `sub_demo_${targetTenantId}`,
          fullName: 'مشترك تجريبي (بوابة الدخول)',
          role: 'subscriber',
          tenantId: targetTenantId,
          activeNetworkId: firstNet?.id || null,
          permissions: [],
        });
        setActiveRoute('portal');
        notify('أنت الآن في وضع معاينة المشترك (محصور ببوابة تسجيل الدخول فقط).', 'info');
        return;
      }

      const matchedUser =
        db.tenantUsers.find((u) => u.tenantId === targetTenantId && u.role === role) ||
        db.tenantUsers.find((u) => u.tenantId === targetTenantId);

      const fallbackPerms: PermissionKey[] =
        role === 'operator'
          ? ['cards:create', 'cards:sell', 'subscribers:view', 'reports:view']
          : db.roles.find((r) => r.id === 'tenant_admin')?.defaultPermissions || [];

      setSession({
        userId: matchedUser?.id || makeId('usr'),
        fullName:
          matchedUser?.fullName ||
          (role === 'operator' ? 'موظف تشغيل (تجريبي)' : 'مدير العميل (تجريبي)'),
        role,
        tenantId: targetTenantId,
        activeNetworkId: firstNet?.id || null,
        permissions: role === 'operator' ? matchedUser?.permissions || fallbackPerms : fallbackPerms,
      });
      setActiveRoute('dashboard');
      const tenantName = db.tenants.find((t) => t.id === targetTenantId)?.brandName || targetTenantId;
      notify(`تم التبديل إلى ${tenantName} (${role === 'operator' ? 'موظف' : 'مدير العميل'}).`, 'success');
    },
    [db.networks, db.roles, db.tenantUsers, db.tenants, notify, session.tenantId]
  );

  const switchActiveNetwork = useCallback(
    (networkId: string) => {
      const target = db.networks.find((n) => n.id === networkId);
      if (!target) return;
      if (session.role !== 'super_admin' && target.tenantId !== session.tenantId) {
        notify('مرفوض أمنياً: لا يمكنك الوصول إلى شبكة تابعة لعميل آخر.', 'error');
        return;
      }
      setSession((prev) => ({ ...prev, activeNetworkId: networkId }));
    },
    [db.networks, notify, session.role, session.tenantId]
  );

  // عزل البيانات الصارم على مستوى الاستعلامات
  const activeTenant = useMemo(
    () => (session.tenantId ? db.tenants.find((t) => t.id === session.tenantId) || null : null),
    [db.tenants, session.tenantId]
  );

  const scopedNetworks = useMemo(() => {
    if (session.role === 'super_admin') return db.networks;
    if (!session.tenantId) return [];
    return db.networks.filter((n) => n.tenantId === session.tenantId);
  }, [db.networks, session.role, session.tenantId]);

  const scopedRouters = useMemo(() => {
    if (session.role === 'super_admin') return db.routers;
    if (!session.tenantId) return [];
    return db.routers.filter((r) => r.tenantId === session.tenantId);
  }, [db.routers, session.role, session.tenantId]);

  const scopedPackages = useMemo(() => {
    if (!session.tenantId) return [];
    return db.packages.filter((p) => p.tenantId === session.tenantId);
  }, [db.packages, session.tenantId]);

  const scopedCards = useMemo(() => {
    if (!session.tenantId) return [];
    return db.hotspotCards.filter((c) => c.tenantId === session.tenantId);
  }, [db.hotspotCards, session.tenantId]);

  const scopedSubscribers = useMemo(() => {
    if (!session.tenantId) return [];
    return db.subscribers.filter((s) => s.tenantId === session.tenantId);
  }, [db.subscribers, session.tenantId]);

  const scopedSessions = useMemo(() => {
    if (!session.tenantId) return [];
    return db.sessions.filter((s) => s.tenantId === session.tenantId);
  }, [db.sessions, session.tenantId]);

  const scopedSales = useMemo(() => {
    if (!session.tenantId) return [];
    return db.sales.filter((s) => s.tenantId === session.tenantId);
  }, [db.sales, session.tenantId]);

  const scopedUsers = useMemo(() => {
    if (session.role === 'super_admin') return db.tenantUsers;
    if (!session.tenantId) return [];
    return db.tenantUsers.filter((u) => u.tenantId === session.tenantId);
  }, [db.tenantUsers, session.role, session.tenantId]);

  const scopedAuditLogs = useMemo(() => {
    if (session.role === 'super_admin') return db.auditLogs;
    if (!session.tenantId) return [];
    return db.auditLogs.filter((l) => l.tenantId === session.tenantId);
  }, [db.auditLogs, session.role, session.tenantId]);

  const scopedBackups = useMemo(() => {
    if (session.role === 'super_admin') return db.backups;
    if (!session.tenantId) return [];
    return db.backups.filter((b) => b.tenantId === session.tenantId);
  }, [db.backups, session.role, session.tenantId]);

  const activePortalSettings = useMemo(() => {
    if (!session.tenantId) return null;
    return (
      db.portalSettings.find(
        (p) => p.tenantId === session.tenantId && p.networkId === session.activeNetworkId
      ) ||
      db.portalSettings.find((p) => p.tenantId === session.tenantId) ||
      null
    );
  }, [db.portalSettings, session.activeNetworkId, session.tenantId]);

  // إجراءات مالك النظام Super Admin
  const addTenant: AppContextValue['addTenant'] = useCallback(
    (input) => {
      if (session.role !== 'super_admin') {
        notify('مرفوض: هذه العملية محصورة بمالك النظام فقط.', 'error');
        return;
      }
      const id = makeId('tenant');
      const netId = makeId('net');
      const newTenant: Tenant = {
        id,
        name: input.name.trim(),
        brandName: input.brandName.trim() || input.name.trim(),
        licenseType: input.licenseType,
        planId: input.planId,
        status: 'active',
        subscriptionStart: input.subscriptionStart,
        subscriptionEnd: input.subscriptionEnd,
        primaryColor: '#D4AF37',
        contactPhone: input.contactPhone.trim(),
        contactEmail: input.contactEmail.trim(),
        notes: input.notes.trim(),
        createdAt: new Date().toISOString(),
      };
      const defaultNetwork: Network = {
        id: netId,
        tenantId: id,
        name: `الشبكة الرئيسية - ${newTenant.brandName}`,
        code: `N-${Math.floor(100 + Math.random() * 900)}`,
        description: 'شبكة افتراضية أُنشئت تلقائياً للعميل الجديد.',
        location: 'الموقع الرئيسي',
        routerId: null,
        status: 'active',
        connectionInstructions: `اتصل بشبكة ${newTenant.brandName} وأدخل رقم الكرت.`,
        createdAt: new Date().toISOString(),
      };
      const defaultPortal: PortalSettings = {
        id: makeId('prt'),
        tenantId: id,
        networkId: netId,
        displayName: newTenant.brandName,
        welcomeTitle: `مرحباً بك في ${newTenant.brandName}`,
        subtitle: 'أدخل رقم الكرت للاتصال بالشبكة',
        primaryColor: '#D4AF37',
        backgroundStyle: 'obsidian_gold',
        requirePasswordField: false,
        contactPhone: newTenant.contactPhone,
        supportUrl: 'https://example.com/support',
        termsText: 'الاستخدام مخصص لجهاز واحد فقط.',
        instructionsText: 'عند انتهاء الكرت، تواصل مع الإدارة لتجديد الاشتراك.',
        socialLink: 'https://example.com',
      };
      const adminUser: TenantUser = {
        id: makeId('usr'),
        tenantId: id,
        fullName: `مدير ${newTenant.brandName}`,
        email: newTenant.contactEmail || `admin-${id.slice(-4)}@demo.example`,
        role: 'tenant_admin',
        permissions: db.roles.find((r) => r.id === 'tenant_admin')?.defaultPermissions || [],
        status: 'active',
        lastActiveAt: new Date().toISOString(),
      };

      setDb((prev) => ({
        ...prev,
        tenants: [newTenant, ...prev.tenants],
        networks: [defaultNetwork, ...prev.networks],
        portalSettings: [defaultPortal, ...prev.portalSettings],
        tenantUsers: [adminUser, ...prev.tenantUsers],
        auditLogs: appendLog(prev, {
          tenantId: null,
          action: 'إنشاء عميل جديد مع مساحة عمل معزولة',
          targetType: 'tenants',
          targetLabel: newTenant.name,
          severity: 'security',
        }),
      }));
      notify(`تم إنشاء العميل "${newTenant.brandName}" بمساحة عمل مستقلة.`, 'success');
    },
    [appendLog, db.roles, notify, session.role]
  );

  const updateTenantStatus = useCallback(
    (tenantId: string, status: TenantStatus) => {
      if (session.role !== 'super_admin') return;
      const target = db.tenants.find((t) => t.id === tenantId);
      if (!target) return;
      setDb((prev) => ({
        ...prev,
        tenants: prev.tenants.map((t) => (t.id === tenantId ? { ...t, status } : t)),
        auditLogs: appendLog(prev, {
          tenantId: null,
          action: `تغيير حالة العميل إلى ${status === 'active' ? 'نشط' : status === 'suspended' ? 'موقوف' : 'منتهي'}`,
          targetType: 'tenants',
          targetLabel: target.name,
          severity: 'security',
        }),
      }));
      notify('تم تحديث حالة اشتراك العميل بنجاح.', 'success');
    },
    [appendLog, db.tenants, notify, session.role]
  );

  const updateTenantPlan = useCallback(
    (tenantId: string, planId: string, licenseType: LicenseType, endDate: string) => {
      if (session.role !== 'super_admin') return;
      setDb((prev) => ({
        ...prev,
        tenants: prev.tenants.map((t) =>
          t.id === tenantId ? { ...t, planId, licenseType, subscriptionEnd: endDate } : t
        ),
        auditLogs: appendLog(prev, {
          tenantId: null,
          action: 'تحديث خطة وترخيص العميل',
          targetType: 'subscriptions',
          targetLabel: tenantId,
          severity: 'info',
        }),
      }));
      notify('تم تحديث الترخيص وتاريخ الانتهاء.', 'success');
    },
    [appendLog, notify, session.role]
  );

  const addPlan = useCallback(
    (plan: Omit<Plan, 'id'>) => {
      if (session.role !== 'super_admin') return;
      const newPlan: Plan = { ...plan, id: makeId('plan') };
      setDb((prev) => ({
        ...prev,
        plans: [...prev.plans, newPlan],
        auditLogs: appendLog(prev, {
          tenantId: null,
          action: 'إضافة خطة اشتراك جديدة',
          targetType: 'plans',
          targetLabel: newPlan.nameAr,
          severity: 'info',
        }),
      }));
      notify(`تمت إضافة الخطة "${newPlan.nameAr}".`, 'success');
    },
    [appendLog, notify, session.role]
  );

  const verifySubscriptionTransfer = useCallback(
    (subscriptionId: string, status: 'verified' | 'rejected') => {
      if (session.role !== 'super_admin') return;
      setDb((prev) => ({
        ...prev,
        subscriptions: prev.subscriptions.map((s) =>
          s.id === subscriptionId ? { ...s, verificationStatus: status, updatedAt: new Date().toISOString() } : s
        ),
        auditLogs: appendLog(prev, {
          tenantId: null,
          action: status === 'verified' ? 'اعتماد إثبات تحويل يدوي' : 'رفض إثبات تحويل يدوي',
          targetType: 'subscriptions',
          targetLabel: subscriptionId,
          severity: 'security',
        }),
      }));
      notify(status === 'verified' ? 'تم اعتماد التحويل اليدوي.' : 'تم رفض إثبات التحويل.', 'success');
    },
    [appendLog, notify, session.role]
  );

  const updateSystemSettings = useCallback(
    (patch: Partial<PlatformDatabase['systemSettings']>) => {
      if (session.role !== 'super_admin') return;
      setDb((prev) => ({
        ...prev,
        systemSettings: { ...prev.systemSettings, ...patch },
        auditLogs: appendLog(prev, {
          tenantId: null,
          action: 'تحديث إعدادات النظام العامة',
          targetType: 'systemSettings',
          targetLabel: patch.productName || prev.systemSettings.productName,
          severity: 'info',
        }),
      }));
      notify('تم حفظ إعدادات المنصة.', 'success');
    },
    [appendLog, notify, session.role]
  );

  // إجراءات العميل Tenant
  const addNetwork: AppContextValue['addNetwork'] = useCallback(
    (input) => {
      if (!session.tenantId || !hasPermission('networks:manage')) {
        notify('مرفوض: لا تملك صلاحية إضافة شبكات.', 'error');
        return;
      }
      const id = makeId('net');
      const net: Network = {
        ...input,
        id,
        tenantId: session.tenantId,
        routerId: null,
        createdAt: new Date().toISOString(),
      };
      const portal: PortalSettings = {
        id: makeId('prt'),
        tenantId: session.tenantId,
        networkId: id,
        displayName: input.name,
        welcomeTitle: `مرحباً بك في ${input.name}`,
        subtitle: 'أدخل رقم الكرت للاتصال بالإنترنت',
        primaryColor: activeTenant?.primaryColor || '#D4AF37',
        backgroundStyle: 'obsidian_gold',
        requirePasswordField: false,
        contactPhone: activeTenant?.contactPhone || '+000 000 000',
        supportUrl: 'https://example.com/support',
        termsText: 'الاستخدام مخصص لجهاز واحد وفق شروط الشبكة.',
        instructionsText: input.connectionInstructions,
        socialLink: 'https://example.com',
      };
      setDb((prev) => ({
        ...prev,
        networks: [net, ...prev.networks],
        portalSettings: [portal, ...prev.portalSettings],
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: 'إضافة شبكة إنترنت جديدة',
          targetType: 'networks',
          targetLabel: net.name,
          severity: 'info',
        }),
      }));
      setSession((prev) => ({ ...prev, activeNetworkId: id }));
      notify(`تمت إضافة الشبكة "${net.name}" بنجاح.`, 'success');
    },
    [activeTenant?.contactPhone, activeTenant?.primaryColor, appendLog, hasPermission, notify, session.tenantId]
  );

  const updateNetworkStatus = useCallback(
    (networkId: string, status: Network['status']) => {
      if (!session.tenantId || !hasPermission('networks:manage')) return;
      setDb((prev) => ({
        ...prev,
        networks: prev.networks.map((n) =>
          n.id === networkId && n.tenantId === session.tenantId ? { ...n, status } : n
        ),
      }));
      notify('تم تحديث حالة الشبكة.', 'success');
    },
    [hasPermission, notify, session.tenantId]
  );

  const addRouter: AppContextValue['addRouter'] = useCallback(
    (input) => {
      if (!session.tenantId || !hasPermission('routers:manage')) {
        notify('مرفوض: لا تملك صلاحية إضافة أجهزة MikroTik.', 'error');
        return;
      }
      const routerId = makeId('rtr');
      const secretRefId = makeId('sec');
      const newRouter: RouterDevice = {
        id: routerId,
        tenantId: session.tenantId,
        networkId: input.networkId,
        name: input.name.trim(),
        host: input.host.trim(),
        port: input.port,
        connectionType: input.connectionType,
        status: 'demo_simulated',
        hardwareModel: 'بانتظار القراءة الفعلية',
        routerOsVersion: 'DEMO MODE',
        lastCheckedAt: null,
        lastMessage: 'تم حفظ بيانات الاعتماد مشفرةً (لن تُعرض كلمة المرور بعد الحفظ).',
        secretRefId,
      };
      setDb((prev) => ({
        ...prev,
        routers: [newRouter, ...prev.routers],
        routerSecrets: [
          {
            id: secretRefId,
            tenantId: session.tenantId!,
            routerId,
            usernameMasked: input.usernameMasked,
            algorithm: 'AES-256-GCM',
            encryptedHint: input.encryptedHint,
            updatedAt: new Date().toISOString(),
          },
          ...prev.routerSecrets,
        ],
        networks: prev.networks.map((n) =>
          n.id === input.networkId && n.tenantId === session.tenantId ? { ...n, routerId } : n
        ),
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: 'إضافة جهاز MikroTik جديد (كلمة المرور مشفرة)',
          targetType: 'routers',
          targetLabel: newRouter.name,
          severity: 'security',
        }),
      }));
      notify(`تم حفظ الجهاز "${newRouter.name}" بدون تخزين كلمة المرور كنص عادي.`, 'success');
    },
    [appendLog, hasPermission, notify, session.tenantId]
  );

  const recordRouterTestResult = useCallback(
    (routerId: string, message: string) => {
      if (!session.tenantId) return;
      setDb((prev) => ({
        ...prev,
        routers: prev.routers.map((r) =>
          r.id === routerId && r.tenantId === session.tenantId
            ? { ...r, lastCheckedAt: new Date().toISOString(), lastMessage: message }
            : r
        ),
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: 'تنفيذ اختبار اتصال MikroTik (وضع تجريبي)',
          targetType: 'routers',
          targetLabel: routerId,
          severity: 'info',
        }),
      }));
    },
    [appendLog, session.tenantId]
  );

  const addPackage: AppContextValue['addPackage'] = useCallback(
    (input) => {
      if (!session.tenantId || !hasPermission('packages:manage')) {
        notify('مرفوض: لا تملك صلاحية إدارة الباقات.', 'error');
        return;
      }
      const pkg: PackageProfile = { ...input, id: makeId('pkg'), tenantId: session.tenantId };
      setDb((prev) => ({
        ...prev,
        packages: [pkg, ...prev.packages],
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: 'إنشاء باقة سرعة جديدة',
          targetType: 'packages',
          targetLabel: `${pkg.name} (${pkg.rateLimit})`,
          severity: 'info',
        }),
      }));
      notify(`تمت إضافة الباقة "${pkg.name}".`, 'success');
    },
    [appendLog, hasPermission, notify, session.tenantId]
  );

  const togglePackageStatus = useCallback(
    (packageId: string) => {
      if (!session.tenantId || !hasPermission('packages:manage')) return;
      setDb((prev) => ({
        ...prev,
        packages: prev.packages.map((p) =>
          p.id === packageId && p.tenantId === session.tenantId
            ? { ...p, status: p.status === 'active' ? 'inactive' : 'active' }
            : p
        ),
      }));
    },
    [hasPermission, session.tenantId]
  );

  const generateCardBatch: AppContextValue['generateCardBatch'] = useCallback(
    (input) => {
      if (!session.tenantId || !hasPermission('cards:create')) {
        notify('مرفوض: لا تملك صلاحية إنشاء الكروت.', 'error');
        return [];
      }
      const pkg = db.packages.find((p) => p.id === input.packageId && p.tenantId === session.tenantId);
      if (!pkg) {
        notify('الباقة المحددة غير موجودة ضمن حسابك.', 'error');
        return [];
      }
      const count = Math.max(1, Math.min(200, input.count));
      const batchId = `BATCH-${Math.floor(100 + Math.random() * 900)}`;
      const existingCodes = new Set(db.hotspotCards.map((c) => c.code));
      const created: HotspotCard[] = [];

      let attempts = 0;
      while (created.length < count && attempts < count * 5) {
        attempts += 1;
        const code = generateRandomCode(input.prefix, input.codeLength);
        if (existingCodes.has(code)) continue;
        existingCodes.add(code);
        created.push({
          id: makeId('crd'),
          tenantId: session.tenantId,
          networkId: input.networkId,
          packageId: pkg.id,
          code,
          hasPassword: input.withPassword,
          passwordHintMasked: input.withPassword ? '••••••' : 'بدون كلمة مرور',
          priceUsd: pkg.priceUsd,
          rateLimit: pkg.rateLimit,
          durationHours: pkg.durationHours,
          dataLimitMb: pkg.dataLimitMb,
          status: 'new',
          syncStatus: 'pending_demo',
          createdAt: new Date().toISOString(),
          firstUsedAt: null,
          expiresAt: null,
          batchId,
        });
      }

      setDb((prev) => ({
        ...prev,
        hotspotCards: [...created, ...prev.hotspotCards],
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: `إنشاء ${created.length} كرت (${batchId}) — بانتظار المزامنة مع MikroTik`,
          targetType: 'hotspotCards',
          targetLabel: batchId,
          severity: 'info',
        }),
      }));

      notify(`تم إنشاء ${created.length} كرت جديد بنجاح (حالة المزامنة: بانتظار الربط الفعلي).`, 'success');
      return created;
    },
    [appendLog, db.hotspotCards, db.packages, hasPermission, notify, session.tenantId]
  );

  const updateCardStatus = useCallback(
    (cardId: string, status: CardStatus) => {
      if (!session.tenantId || !hasPermission('cards:suspend')) {
        notify('مرفوض: لا تملك صلاحية تعديل حالة الكرت.', 'error');
        return;
      }
      const target = db.hotspotCards.find((c) => c.id === cardId && c.tenantId === session.tenantId);
      if (!target) {
        notify('مرفوض أمنياً: الكرت غير موجود ضمن حساب العميل الحالي.', 'error');
        return;
      }
      setDb((prev) => ({
        ...prev,
        hotspotCards: prev.hotspotCards.map((c) => (c.id === cardId ? { ...c, status } : c)),
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: `تغيير حالة الكرت إلى ${status}`,
          targetType: 'hotspotCards',
          targetLabel: target.code,
          severity: 'info',
        }),
      }));
      notify(`تم تحديث حالة الكرت ${target.code}.`, 'success');
    },
    [appendLog, db.hotspotCards, hasPermission, notify, session.tenantId]
  );

  const recordCardSale = useCallback(
    (cardId: string, paymentType: 'cash' | 'manual_transfer') => {
      if (!session.tenantId || !hasPermission('cards:sell')) {
        notify('مرفوض: لا تملك صلاحية بيع الكروت.', 'error');
        return;
      }
      const card = db.hotspotCards.find((c) => c.id === cardId && c.tenantId === session.tenantId);
      if (!card) return;
      if (card.status !== 'new') {
        notify('لا يمكن بيع كرت مستخدم أو موقوف.', 'warning');
        return;
      }
      const pkg = db.packages.find((p) => p.id === card.packageId);
      const sale = {
        id: makeId('sal'),
        tenantId: session.tenantId,
        networkId: card.networkId,
        cardId: card.id,
        cardCode: card.code,
        packageName: pkg?.name || 'باقة غير محددة',
        amountUsd: card.priceUsd,
        soldByUserId: session.userId,
        soldByName: session.fullName,
        paymentType,
        createdAt: new Date().toISOString(),
        isDemoData: true,
      };
      setDb((prev) => ({
        ...prev,
        hotspotCards: prev.hotspotCards.map((c) =>
          c.id === cardId ? { ...c, status: 'used', firstUsedAt: new Date().toISOString() } : c
        ),
        sales: [sale, ...prev.sales],
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: 'تسجيل بيع كرت تجريبي',
          targetType: 'sales',
          targetLabel: `${card.code} ($${card.priceUsd})`,
          severity: 'info',
        }),
      }));
      notify(`تم تسجيل بيع الكرت ${card.code} في سجل المبيعات التجريبي.`, 'success');
    },
    [appendLog, db.hotspotCards, db.packages, hasPermission, notify, session.fullName, session.tenantId, session.userId]
  );

  const disconnectSession = useCallback(
    (sessionId: string) => {
      if (!session.tenantId || !hasPermission('sessions:disconnect')) {
        notify('مرفوض: لا تملك صلاحية فصل الجلسات.', 'error');
        return;
      }
      const target = db.sessions.find((s) => s.id === sessionId && s.tenantId === session.tenantId);
      if (!target) return;
      setDb((prev) => ({
        ...prev,
        sessions: prev.sessions.map((s) =>
          s.id === sessionId ? { ...s, status: 'disconnected' } : s
        ),
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: 'فصل جلسة مشترك (محاكاة تجريبية)',
          targetType: 'sessions',
          targetLabel: target.username,
          severity: 'warning',
        }),
      }));
      notify(`تم فصل الجلسة التجريبية للمشترك ${target.username}.`, 'warning');
    },
    [appendLog, db.sessions, hasPermission, notify, session.tenantId]
  );

  const toggleSubscriberStatus = useCallback(
    (subscriberId: string) => {
      if (!session.tenantId || !hasPermission('cards:suspend')) {
        notify('مرفوض: لا تملك صلاحية إيقاف المشتركين.', 'error');
        return;
      }
      const target = db.subscribers.find((s) => s.id === subscriberId && s.tenantId === session.tenantId);
      if (!target) return;
      const nextStatus = target.status === 'active' ? 'suspended' : 'active';
      setDb((prev) => ({
        ...prev,
        subscribers: prev.subscribers.map((s) =>
          s.id === subscriberId ? { ...s, status: nextStatus } : s
        ),
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: nextStatus === 'suspended' ? 'إيقاف مشترك' : 'إعادة تفعيل مشترك',
          targetType: 'subscribers',
          targetLabel: target.username,
          severity: 'warning',
        }),
      }));
      notify(`تم تحديث حالة المشترك ${target.username}.`, 'success');
    },
    [appendLog, db.subscribers, hasPermission, notify, session.tenantId]
  );

  const addStaffMember: AppContextValue['addStaffMember'] = useCallback(
    (input) => {
      if (!session.tenantId || !hasPermission('staff:manage')) {
        notify('مرفوض: لا تملك صلاحية إدارة الموظفين.', 'error');
        return;
      }
      const member: TenantUser = {
        id: makeId('usr'),
        tenantId: session.tenantId,
        fullName: input.fullName.trim(),
        email: input.email.trim(),
        role: input.role,
        permissions: input.permissions,
        status: 'active',
        lastActiveAt: new Date().toISOString(),
      };
      setDb((prev) => ({
        ...prev,
        tenantUsers: [member, ...prev.tenantUsers],
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: 'إضافة موظف جديد',
          targetType: 'tenantUsers',
          targetLabel: member.fullName,
          severity: 'security',
        }),
      }));
      notify(`تمت إضافة الموظف "${member.fullName}".`, 'success');
    },
    [appendLog, hasPermission, notify, session.tenantId]
  );

  const updateStaffPermissions = useCallback(
    (userId: string, permissions: PermissionKey[]) => {
      if (!session.tenantId || !hasPermission('staff:manage')) return;
      setDb((prev) => ({
        ...prev,
        tenantUsers: prev.tenantUsers.map((u) =>
          u.id === userId && u.tenantId === session.tenantId ? { ...u, permissions } : u
        ),
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: 'تحديث صلاحيات موظف',
          targetType: 'tenantUsers',
          targetLabel: userId,
          severity: 'security',
        }),
      }));
      notify('تم تحديث صلاحيات الموظف بنجاح.', 'success');
    },
    [appendLog, hasPermission, notify, session.tenantId]
  );

  const toggleStaffStatus = useCallback(
    (userId: string) => {
      if (!session.tenantId || !hasPermission('staff:manage')) return;
      setDb((prev) => ({
        ...prev,
        tenantUsers: prev.tenantUsers.map((u) =>
          u.id === userId && u.tenantId === session.tenantId
            ? { ...u, status: u.status === 'active' ? 'suspended' : 'active' }
            : u
        ),
      }));
      notify('تم تغيير حالة حساب الموظف.', 'success');
    },
    [hasPermission, notify, session.tenantId]
  );

  const updatePortalSettings = useCallback(
    (patch: Partial<PortalSettings>) => {
      if (!session.tenantId || !hasPermission('portal:customize')) {
        notify('مرفوض: لا تملك صلاحية تعديل بوابة الدخول.', 'error');
        return;
      }
      const targetNetId = patch.networkId || session.activeNetworkId || scopedNetworks[0]?.id;
      if (!targetNetId) return;
      setDb((prev) => {
        const exists = prev.portalSettings.some(
          (p) => p.tenantId === session.tenantId && p.networkId === targetNetId
        );
        const updatedList: PortalSettings[] = exists
          ? prev.portalSettings.map((p) =>
              p.tenantId === session.tenantId && p.networkId === targetNetId ? { ...p, ...patch } : p
            )
          : [
              {
                id: makeId('prt'),
                tenantId: session.tenantId!,
                networkId: targetNetId,
                displayName: activeTenant?.brandName || 'شبكتي',
                welcomeTitle: 'مرحباً بك',
                subtitle: 'أدخل رقم الكرت للاتصال',
                primaryColor: '#D4AF37',
                backgroundStyle: 'obsidian_gold' as const,
                requirePasswordField: false,
                contactPhone: '',
                supportUrl: 'https://example.com',
                termsText: '',
                instructionsText: '',
                socialLink: '',
                ...patch,
              },
              ...prev.portalSettings,
            ];
        return {
          ...prev,
          portalSettings: updatedList,
          auditLogs: appendLog(prev, {
            tenantId: session.tenantId,
            action: 'تحديث إعدادات بوابة تسجيل الدخول Captive Portal',
            targetType: 'portalSettings',
            targetLabel: targetNetId,
            severity: 'info',
          }),
        };
      });
      notify('تم حفظ تخصيصات بوابة المشترك.', 'success');
    },
    [activeTenant?.brandName, appendLog, hasPermission, notify, scopedNetworks, session.activeNetworkId, session.tenantId]
  );

  const updateTenantBranding = useCallback(
    (patch: Partial<Pick<Tenant, 'brandName' | 'primaryColor' | 'contactPhone' | 'contactEmail'>>) => {
      if (!session.tenantId || !hasPermission('settings:sensitive')) {
        notify('مرفوض: لا تملك صلاحية تعديل الهوية التجارية.', 'error');
        return;
      }
      const tenantId = session.tenantId;
      setDb((prev) => ({
        ...prev,
        tenants: prev.tenants.map((t) =>
          t.id === tenantId ? { ...t, ...patch } : t
        ),
        auditLogs: appendLog(prev, {
          tenantId,
          action: 'تحديث الهوية التجارية وبيانات التواصل',
          targetType: 'tenants',
          targetLabel: tenantId,
          severity: 'info',
        }),
      }));
      notify('تم حفظ إعدادات الهوية التجارية.', 'success');
    },
    [appendLog, hasPermission, notify, session.tenantId]
  );

  const createBackupSnapshot = useCallback(
    (label: string) => {
      const payload =
        session.role === 'super_admin'
          ? { exportedAt: new Date().toISOString(), scope: 'platform_snapshot', data: db }
          : {
              exportedAt: new Date().toISOString(),
              scope: 'tenant_only',
              tenantId: session.tenantId,
              data: {
                networks: db.networks.filter((x) => x.tenantId === session.tenantId),
                packages: db.packages.filter((x) => x.tenantId === session.tenantId),
                hotspotCards: db.hotspotCards.filter((x) => x.tenantId === session.tenantId),
                subscribers: db.subscribers.filter((x) => x.tenantId === session.tenantId),
                sales: db.sales.filter((x) => x.tenantId === session.tenantId),
                portalSettings: db.portalSettings.filter((x) => x.tenantId === session.tenantId),
              },
            };
      const jsonString = JSON.stringify(payload, null, 2);
      const recordCount =
        session.role === 'super_admin'
          ? db.tenants.length + db.networks.length + db.hotspotCards.length
          : scopedNetworks.length + scopedPackages.length + scopedCards.length + scopedSubscribers.length;

      const record = {
        id: makeId('bkp'),
        tenantId: session.tenantId,
        label: label.trim() || `نسخة احتياطية ${new Date().toLocaleDateString('ar-EG')}`,
        scope: session.role === 'super_admin' ? ('platform_snapshot' as const) : ('tenant_only' as const),
        recordCount,
        sizeKb: Math.max(1, Math.round(jsonString.length / 1024)),
        createdBy: session.fullName,
        createdAt: new Date().toISOString(),
      };

      setDb((prev) => ({
        ...prev,
        backups: [record, ...prev.backups],
        auditLogs: appendLog(prev, {
          tenantId: session.tenantId,
          action: 'إنشاء وتصدير نسخة احتياطية JSON',
          targetType: 'backups',
          targetLabel: record.label,
          severity: 'security',
        }),
      }));
      notify('تم إنشاء النسخة الاحتياطية وتجهيزها للتحميل.', 'success');
      return jsonString;
    },
    [appendLog, db, notify, scopedCards.length, scopedNetworks.length, scopedPackages.length, scopedSubscribers.length, session.fullName, session.role, session.tenantId]
  );

  const restoreBackupJson = useCallback(
    (rawJson: string): { ok: boolean; message: string } => {
      try {
        const parsed = JSON.parse(rawJson);
        if (!parsed || typeof parsed !== 'object' || !parsed.data) {
          return { ok: false, message: 'صيغة ملف النسخة الاحتياطية غير صالحة.' };
        }
        if (parsed.scope === 'platform_snapshot' && session.role === 'super_admin') {
          if (!Array.isArray(parsed.data.tenants)) {
            return { ok: false, message: 'ملف المنصة يفتقد إلى جدول العملاء.' };
          }
          setDb(parsed.data as PlatformDatabase);
          notify('تمت استعادة نسخة المنصة بنجاح.', 'success');
          return { ok: true, message: 'تمت استعادة بيانات المنصة بنجاح.' };
        }
        if (parsed.scope === 'tenant_only' && session.tenantId && parsed.tenantId === session.tenantId) {
          const tenantId = session.tenantId;
          setDb((prev) => ({
            ...prev,
            networks: [
              ...prev.networks.filter((x) => x.tenantId !== tenantId),
              ...(Array.isArray(parsed.data.networks) ? parsed.data.networks : []),
            ],
            packages: [
              ...prev.packages.filter((x) => x.tenantId !== tenantId),
              ...(Array.isArray(parsed.data.packages) ? parsed.data.packages : []),
            ],
            hotspotCards: [
              ...prev.hotspotCards.filter((x) => x.tenantId !== tenantId),
              ...(Array.isArray(parsed.data.hotspotCards) ? parsed.data.hotspotCards : []),
            ],
            auditLogs: appendLog(prev, {
              tenantId,
              action: 'استعادة نسخة احتياطية لنطاق العميل',
              targetType: 'backups',
              targetLabel: tenantId,
              severity: 'security',
            }),
          }));
          notify('تمت استعادة نسخة العميل بنجاح دون المساس ببيانات العملاء الآخرين.', 'success');
          return { ok: true, message: 'تمت الاستعادة بنجاح داخل نطاق العميل فقط.' };
        }
        return {
          ok: false,
          message: 'مرفوض أمنياً: النسخة الاحتياطية تخص عميلاً مختلفاً ولا يمكن استعادتها هنا.',
        };
      } catch {
        return { ok: false, message: 'تعذّر قراءة ملف JSON.' };
      }
    },
    [appendLog, notify, session.role, session.tenantId]
  );

  const resetDemoDatabase = useCallback(() => {
    const fresh = createInitialDemoDatabase();
    setDb(fresh);
    localStorage.removeItem(STORAGE_KEY);
    notify('تمت إعادة ضبط البيانات التجريبية إلى الحالة الافتراضية.', 'info');
  }, [notify]);

  const value: AppContextValue = {
    db,
    session,
    activeRoute,
    setActiveRoute,
    toast,
    dismissToast,
    notify,
    hasPermission,
    switchRoleDemo,
    switchActiveNetwork,
    scopedNetworks,
    scopedRouters,
    scopedPackages,
    scopedCards,
    scopedSubscribers,
    scopedSessions,
    scopedSales,
    scopedUsers,
    scopedAuditLogs,
    scopedBackups,
    activeTenant,
    activePortalSettings,
    addTenant,
    updateTenantStatus,
    updateTenantPlan,
    addPlan,
    verifySubscriptionTransfer,
    updateSystemSettings,
    addNetwork,
    updateNetworkStatus,
    addRouter,
    recordRouterTestResult,
    addPackage,
    togglePackageStatus,
    generateCardBatch,
    updateCardStatus,
    recordCardSale,
    disconnectSession,
    toggleSubscriberStatus,
    addStaffMember,
    updateStaffPermissions,
    toggleStaffStatus,
    updatePortalSettings,
    updateTenantBranding,
    createBackupSnapshot,
    restoreBackupJson,
    resetDemoDatabase,
  };

  return <AppStateContext.Provider value={value}>{children}</AppStateContext.Provider>;
};

export function useAppState(): AppContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) {
    throw new Error('useAppState must be used inside AppStateProvider');
  }
  return ctx;
}

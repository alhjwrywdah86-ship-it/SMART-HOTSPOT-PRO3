/**
 * مخطط البيانات الكامل لمنصة SMART-HOTSPOT-PRO.
 * يمثل كافة المجموعات الـ 19 المطلوبة في بنية Multi-Tenant SaaS:
 * tenants, tenantUsers, roles, permissions, subscriptions, plans, networks,
 * routers, routerSecrets, hotspotCards, packages, subscribers, sessions,
 * sales, reports, portalSettings, auditLogs, backups, systemSettings
 */

export type UserRole = 'super_admin' | 'tenant_admin' | 'operator' | 'subscriber';

export type LicenseType = 'saas_cloud' | 'standalone_license';

export type TenantStatus = 'active' | 'suspended' | 'expired';

export type ConnectionType = 'wireguard_api_ssl' | 'api_ssl' | 'rest_api' | 'api';

export type CardStatus = 'new' | 'used' | 'active' | 'expired' | 'suspended' | 'cancelled';

export type SyncStatus = 'pending_demo' | 'synced_live' | 'failed';

export type PermissionKey =
  | 'cards:create'
  | 'cards:sell'
  | 'cards:suspend'
  | 'subscribers:view'
  | 'sessions:disconnect'
  | 'reports:view'
  | 'networks:manage'
  | 'routers:manage'
  | 'packages:manage'
  | 'portal:customize'
  | 'staff:manage'
  | 'settings:sensitive';

export interface RoleDefinition {
  id: UserRole;
  labelAr: string;
  descriptionAr: string;
  defaultPermissions: PermissionKey[];
}

export interface Plan {
  id: string;
  nameAr: string;
  targetAudience: string;
  monthlyPriceUsd: number;
  durationMonths: number;
  maxNetworks: number;
  maxRouters: number;
  maxStaff: number;
  maxCardsPerMonth: number;
  features: string[];
  active: boolean;
}

export interface Tenant {
  id: string;
  name: string;
  brandName: string;
  licenseType: LicenseType;
  planId: string;
  status: TenantStatus;
  subscriptionStart: string;
  subscriptionEnd: string;
  primaryColor: string;
  contactPhone: string;
  contactEmail: string;
  notes: string;
  createdAt: string;
}

export interface SubscriptionRecord {
  id: string;
  tenantId: string;
  planId: string;
  licenseType: LicenseType;
  startDate: string;
  endDate: string;
  amountUsd: number;
  paymentMethod: 'manual_transfer';
  transferReference: string;
  verificationStatus: 'verified' | 'pending_review' | 'rejected';
  updatedAt: string;
}

export interface TenantUser {
  id: string;
  tenantId: string | null; // null فقط لمالك المنصة super_admin
  fullName: string;
  email: string;
  role: UserRole;
  permissions: PermissionKey[];
  status: 'active' | 'suspended';
  lastActiveAt: string;
}

export interface Network {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  description: string;
  location: string;
  routerId: string | null;
  status: 'active' | 'maintenance' | 'offline';
  connectionInstructions: string;
  createdAt: string;
}

export interface RouterDevice {
  id: string;
  tenantId: string;
  networkId: string;
  name: string;
  host: string;
  port: number;
  connectionType: ConnectionType;
  status: 'demo_simulated' | 'disconnected' | 'connected_live';
  hardwareModel: string;
  routerOsVersion: string;
  lastCheckedAt: string | null;
  lastMessage: string;
  // لا نخزن كلمة المرور هنا أبداً — مرجع مشفّر فقط
  secretRefId: string;
}

/**
 * سجل منفصل ومحمي لبيانات اعتماد الأجهزة (لا يُعاد أبداً إلى Super Admin أو إلى المتصفح كنص واضح)
 */
export interface RouterSecretMeta {
  id: string;
  tenantId: string;
  routerId: string;
  usernameMasked: string;
  algorithm: 'AES-256-GCM';
  encryptedHint: string;
  updatedAt: string;
}

export interface PackageProfile {
  id: string;
  tenantId: string;
  networkId: string;
  name: string;
  priceUsd: number;
  downloadLimit: string; // مثال: 4M
  uploadLimit: string;   // مثال: 2M
  rateLimit: string;     // مثال: 2M/4M (تنسيق MikroTik rx/tx)
  userProfileName: string;
  validityLabel: string;
  durationHours: number;
  dataLimitMb: number; // 0 = غير محدود
  sharedUsers: number;
  status: 'active' | 'inactive';
}

export interface HotspotCard {
  id: string;
  tenantId: string;
  networkId: string;
  packageId: string;
  code: string;
  hasPassword: boolean;
  passwordHintMasked: string; // لا نحتفظ بكلمات مرور مشتركين مكشوفة في الواجهة
  priceUsd: number;
  rateLimit: string;
  durationHours: number;
  dataLimitMb: number;
  status: CardStatus;
  syncStatus: SyncStatus;
  createdAt: string;
  firstUsedAt: string | null;
  expiresAt: string | null;
  batchId: string | null;
}

export interface Subscriber {
  id: string;
  tenantId: string;
  networkId: string;
  username: string;
  cardCode: string;
  packageId: string;
  subscribedAt: string;
  status: 'active' | 'suspended' | 'expired';
  lastSeenAt: string;
  consumedMb: number;
}

export interface HotspotSession {
  id: string;
  tenantId: string;
  networkId: string;
  subscriberId: string;
  username: string;
  ipAddress: string;
  macAddress: string;
  startedAt: string;
  uptimeLabel: string;
  rxMb: number;
  txMb: number;
  status: 'active_demo' | 'disconnected';
}

export interface SaleRecord {
  id: string;
  tenantId: string;
  networkId: string;
  cardId: string;
  cardCode: string;
  packageName: string;
  amountUsd: number;
  soldByUserId: string;
  soldByName: string;
  paymentType: 'cash' | 'manual_transfer';
  createdAt: string;
  isDemoData: boolean;
}

export interface ReportSnapshot {
  id: string;
  tenantId: string;
  label: string;
  periodStart: string;
  periodEnd: string;
  totalSalesUsd: number;
  cardsSold: number;
  totalDataGb: number;
  generatedAt: string;
}

export interface PortalSettings {
  id: string;
  tenantId: string;
  networkId: string;
  displayName: string;
  welcomeTitle: string;
  subtitle: string;
  primaryColor: string;
  backgroundStyle: 'obsidian_gold' | 'carbon_matte' | 'minimal_dark';
  requirePasswordField: boolean;
  contactPhone: string;
  supportUrl: string;
  termsText: string;
  instructionsText: string;
  socialLink: string;
}

export interface AuditLogEntry {
  id: string;
  tenantId: string | null;
  actorName: string;
  actorRole: UserRole;
  action: string;
  targetType: string;
  targetLabel: string;
  severity: 'info' | 'warning' | 'security';
  createdAt: string;
}

export interface BackupRecord {
  id: string;
  tenantId: string | null;
  label: string;
  scope: 'tenant_only' | 'platform_snapshot';
  recordCount: number;
  sizeKb: number;
  createdBy: string;
  createdAt: string;
}

export interface SystemSettings {
  productName: string;
  supportEmail: string;
  supportPhone: string;
  defaultLicenseNote: string;
  allowManualTransferProof: boolean;
  runtimeMode: 'DEMO_MODE';
  phase: number;
}

export interface PlatformDatabase {
  tenants: Tenant[];
  tenantUsers: TenantUser[];
  roles: RoleDefinition[];
  plans: Plan[];
  subscriptions: SubscriptionRecord[];
  networks: Network[];
  routers: RouterDevice[];
  routerSecrets: RouterSecretMeta[];
  packages: PackageProfile[];
  hotspotCards: HotspotCard[];
  subscribers: Subscriber[];
  sessions: HotspotSession[];
  sales: SaleRecord[];
  reports: ReportSnapshot[];
  portalSettings: PortalSettings[];
  auditLogs: AuditLogEntry[];
  backups: BackupRecord[];
  systemSettings: SystemSettings;
}

export interface ActiveSessionContext {
  userId: string;
  fullName: string;
  role: UserRole;
  tenantId: string | null; // يحدد نطاق العزل عندما لا يكون super_admin
  activeNetworkId: string | null;
  permissions: PermissionKey[];
}

export type AppRoute =
  | 'dashboard'
  | 'super_admin'
  | 'cloud'
  | 'networks'
  | 'routers'
  | 'wireguard'
  | 'cards'
  | 'packages'
  | 'subscribers'
  | 'sessions'
  | 'sales'
  | 'reports'
  | 'staff'
  | 'portal'
  | 'settings'
  | 'backups'
  | 'help';

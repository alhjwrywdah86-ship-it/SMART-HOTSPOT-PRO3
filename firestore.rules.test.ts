/**
 * Security Rules Specification Verification Tests (Dirty Dozen Scenarios)
 * Run with Firebase Emulator Suite when installed locally:
 *   npx firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */

export interface DirtyDozenScenario {
  id: number;
  name: string;
  actor: 'unverified_admin' | 'tenant_a_admin' | 'tenant_a_operator' | 'super_admin' | 'subscriber' | 'new_user';
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_TESTS: DirtyDozenScenario[] = [
  {
    id: 1,
    name: 'Unverified Email Admin Spoof',
    actor: 'unverified_admin',
    operation: 'create',
    path: '/plans/plan_spoof',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-Tenant Card Read (A -> B)',
    actor: 'tenant_a_admin',
    operation: 'get',
    path: '/tenants/tenant_beta/hotspotCards/crd_b1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-Tenant Card List (A -> B)',
    actor: 'tenant_a_admin',
    operation: 'list',
    path: '/tenants/tenant_beta/hotspotCards',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Tenant ID Forgery on Card Create',
    actor: 'tenant_a_admin',
    operation: 'create',
    path: '/tenants/tenant_alpha/hotspotCards/crd_forgery',
    payload: { tenantId: 'tenant_beta' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Super Admin Reading Router Secrets',
    actor: 'super_admin',
    operation: 'get',
    path: '/tenants/tenant_alpha/routerSecrets/sec_alpha_1',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Operator Modifying Routers',
    actor: 'tenant_a_operator',
    operation: 'update',
    path: '/tenants/tenant_alpha/routers/rtr_alpha_1',
    payload: { host: '1.2.3.4' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Shadow Field Injection on Card Create',
    actor: 'tenant_a_admin',
    operation: 'create',
    path: '/tenants/tenant_alpha/hotspotCards/crd_shadow',
    payload: { tenantId: 'tenant_alpha', isSuperAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Self-Assigned Super Admin Role on Signup',
    actor: 'new_user',
    operation: 'create',
    path: '/userProfiles/new_uid',
    payload: { role: 'super_admin' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'ID Poisoning (>128 chars or invalid chars)',
    actor: 'tenant_a_admin',
    operation: 'create',
    path: '/tenants/tenant_alpha/networks/bad$id',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'PII Blanket Read on userPrivate',
    actor: 'tenant_a_admin',
    operation: 'get',
    path: '/userPrivate/other_user_uid',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Client Timestamp Forgery on Create',
    actor: 'tenant_a_admin',
    operation: 'create',
    path: '/tenants/tenant_alpha/networks/net_ts',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Audit Log Tampering (Delete)',
    actor: 'tenant_a_admin',
    operation: 'delete',
    path: '/tenants/tenant_alpha/auditLogs/log_1',
    expected: 'PERMISSION_DENIED',
  },
];

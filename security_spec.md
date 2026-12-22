# Security Specification — SMART-HOTSPOT-PRO (Phase 2)

## 1. Data Invariants
1. **Default Deny:** Any Firestore path not explicitly matched is denied for both read and write.
2. **Master Gate Multi-Tenant Isolation:** Every subcollection document under `/tenants/{tenantId}/...` derives authorization strictly from the authenticated user's verified UID and the parent `/tenants/{tenantId}` document (plus `/tenants/{tenantId}/members/{uid}`).
3. **Zero Cross-Tenant Access:** Tenant A (`tenant_alpha`) can never `get`, `list`, `create`, `update`, or `delete` any document under Tenant B (`tenant_beta`).
4. **Super Admin Secret Isolation:** Even `Super Admin` cannot read or list `/tenants/{tenantId}/routerSecrets/{secretId}`. Only the tenant owner (`ownerUid == request.auth.uid`) can update encrypted secret metadata.
5. **PII Split:** User emails and phone numbers reside strictly in `/userPrivate/{uid}` and are readable/writable only by the owning user or `Super Admin`.
6. **Immutability & Temporal Integrity:** `createdAt` must equal `request.time` on `create` and stay immutable on `update`. `updatedAt` must equal `request.time`. `ownerUid`, `tenantId`, and `actorUid` are immutable after creation.
7. **Verified Identity:** Standard write operations require `request.auth != null && request.auth.token.email_verified == true`.
8. **Audit Log Integrity:** Audit logs are append-only (`update` and `delete` are forbidden).

## 2. The "Dirty Dozen" Attack Payloads (Expected: `PERMISSION_DENIED`)
1. **Unverified Email Admin Spoof:** Token has `email: "alhjwrywdah86@gmail.com"`, `email_verified: false`, attempts write to `/plans/p1`.
2. **Cross-Tenant Card Read:** User of `tenant_alpha` calls `get` on `/tenants/tenant_beta/hotspotCards/crd_b1`.
3. **Cross-Tenant Card List:** User of `tenant_alpha` calls `list` on `/tenants/tenant_beta/hotspotCards`.
4. **Tenant ID Forgery on Create:** User of `tenant_alpha` creates `/tenants/tenant_alpha/hotspotCards/c1` with body `tenantId: "tenant_beta"`.
5. **Super Admin Reading Router Secrets:** `Super Admin` calls `get` on `/tenants/tenant_alpha/routerSecrets/sec_alpha_1`.
6. **Operator Modifying Routers:** Operator without `routers:manage` attempts `update` on `/tenants/tenant_alpha/routers/rtr_alpha_1`.
7. **Shadow Field Injection:** Tenant Admin sends `isSuperAdmin: true` ghost field on `/tenants/tenant_alpha/hotspotCards/c1`.
8. **Self-Assigned Privilege Escalation:** New user creates `/userProfiles/{uid}` with `role: "super_admin"`.
9. **ID Poisoning:** Attacker writes document ID longer than 128 chars or containing invalid characters (`../bad$id`).
10. **PII Blanket Read:** Authenticated non-owner reads `/userPrivate/other_user_uid`.
11. **Timestamp Forgery:** User writes `createdAt` set to a past client Date instead of `request.time`.
12. **Audit Log Tampering:** Tenant Admin attempts `delete` or `update` on `/tenants/tenant_alpha/auditLogs/log_1`.

import { z } from 'zod';

/**
 * مخططات التحقق من المدخلات على الخادم باستخدام Zod.
 * متزامنة مع قواعد Firestore Security Rules.
 */

export const connectionTypeSchema = z.enum(['wireguard_api_ssl', 'api_ssl', 'rest_api', 'api']);

export const testConnectionSchema = z.object({
  tenantId: z.string().min(3).max(80).regex(/^[a-zA-Z0-9_-]+$/),
  routerId: z.string().min(2).max(80).regex(/^[a-zA-Z0-9_-]+$/),
  routerName: z.string().min(2).max(120),
  host: z
    .string()
    .min(3)
    .max(255)
    .refine((val) => !/[\s;|&$`<>]/.test(val), 'عنوان الجهاز يحتوي على رموز غير مسموح بها'),
  port: z.number().int().min(1).max(65535),
  connectionType: connectionTypeSchema,
  attemptLiveProbe: z.boolean().optional(),
  username: z.string().min(1).max(100).optional(),
  password: z.string().min(1).max(200).optional(),
});

export const wireguardTemplateSchema = z.object({
  routerName: z.string().min(2).max(120),
  tunnelSubnet: z.string().min(7).max(40).regex(/^[0-9./]+$/).optional(),
  routerTunnelIp: z.string().min(7).max(40).regex(/^[0-9.]+$/).optional(),
});

export const encryptPreviewSchema = z.object({
  username: z.string().min(1).max(100),
  password: z.string().min(4).max(200),
});

export const isolationCheckSchema = z.object({
  actorTenantId: z.string().min(3).max(80),
  targetTenantId: z.string().min(3).max(80),
  actorRole: z.enum(['super_admin', 'tenant_admin', 'operator', 'subscriber']),
  resourceType: z.enum(['tenants', 'networks', 'routers', 'routerSecrets', 'hotspotCards', 'sales', 'subscribers']),
});

export const rateLimitRegex = /^[0-9]+([kKmMgG])?\/[0-9]+([kKmMgG])?$/;

export function isValidMikroTikHost(host: string): { valid: boolean; reason?: string; isPrivate?: boolean } {
  const trimmed = host.trim().toLowerCase();
  if (!trimmed || /[\s;|&$`<>]/.test(trimmed)) {
    return { valid: false, reason: 'تنسيق العنوان غير صالح.' };
  }
  // حظر عنوان metadata السحابي وعناوين loopback الحساسة لمنع SSRF
  if (
    trimmed === '169.254.169.254' ||
    trimmed === 'metadata.google.internal' ||
    trimmed === 'localhost' ||
    trimmed === '127.0.0.1' ||
    trimmed === '::1' ||
    trimmed === '0.0.0.0'
  ) {
    return { valid: false, reason: 'لا يُسمح بالاتصال بعناوين الخادم الداخلية أو بيانات الميتاداتا.' };
  }
  const isPrivate =
    /^10\./.test(trimmed) ||
    /^192\.168\./.test(trimmed) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(trimmed);

  return { valid: true, isPrivate };
}

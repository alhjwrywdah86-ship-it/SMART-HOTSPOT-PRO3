/**
 * طبقة تكامل مستقلة وقابلة للتوسع مع أجهزة MikroTik RouterOS.
 * تفصل منطق الأعمال عن بروتوكول الاتصال الفعلي (REST API v7 / API-SSL / WireGuard VPN / RADIUS).
 *
 * سياسة الأمان الصارمة:
 * - لا تُخزّن أو تُطبع أو تُعاد كلمات المرور كنص صريح أبداً.
 * - عند فشل الوصول للجهاز الحقيقي يُعاد قرار connected: false بوضوح دون ادعاء نجاح كاذب.
 */

export interface RouterIdentityInfo {
  mode: 'DEMO_MODE' | 'LIVE';
  connected: boolean;
  hardwareModel?: string;
  routerOsVersion?: string;
  uptime?: string;
  cpuLoadPercent?: number;
  memoryUsedMb?: number;
  memoryTotalMb?: number;
  activeHotspotSessions?: number;
  message: string;
  recommendation?: string;
  checkedAt: string;
}

export interface RouterConnectionTarget {
  tenantId: string;
  routerId: string;
  routerName: string;
  host: string;
  port: number;
  connectionType: 'wireguard_api_ssl' | 'api_ssl' | 'rest_api' | 'api';
  attemptLiveProbe?: boolean;
  username?: string;
  password?: string;
}

export interface RouterOsAdapter {
  readonly mode: 'DEMO_MODE' | 'LIVE';
  testConnection(target: RouterConnectionTarget): Promise<RouterIdentityInfo>;
}

export class DemoRouterOsAdapter implements RouterOsAdapter {
  readonly mode = 'DEMO_MODE' as const;

  async testConnection(target: RouterConnectionTarget): Promise<RouterIdentityInfo> {
    const isUnencryptedApi = target.connectionType === 'api' && target.port === 8728;
    const warning = isUnencryptedApi
      ? 'تنبيه أمني: المنفذ 8728 غير مشفر. يُفضّل استخدام WireGuard VPN مع API-SSL (8729) أو RouterOS v7 REST HTTPS (443).'
      : 'للاختبار الحي عبر RouterOS v7 REST API اختر نوع الاتصال (REST API HTTPS) وأدخل بيانات الاعتماد المؤقتة داخل نموذج الفحص.';

    return {
      mode: 'DEMO_MODE',
      connected: false,
      message:
        'فحص الإعداد اكتمل في الوضع التجريبي (DEMO MODE): لم يتم فتح اتصال فعلي بجهاز MikroTik. بيانات الجهاز متوافقة مع توصيات الخادم الخلفي.',
      recommendation: warning,
      checkedAt: new Date().toISOString(),
    };
  }
}

/**
 * محوّل RouterOS v7 REST API الحقيقي (HTTPS فقط).
 * يعمل حصرياً من الخادم الخلفي مع مهلة صارمة 4.5 ثوانٍ لمنع تعليق الخادم.
 */
export class LiveRouterOsRestAdapter implements RouterOsAdapter {
  readonly mode = 'LIVE' as const;

  async testConnection(target: RouterConnectionTarget): Promise<RouterIdentityInfo> {
    const checkedAt = new Date().toISOString();
    if (!target.username || !target.password) {
      return {
        mode: 'LIVE',
        connected: false,
        message: 'تعذّر تنفيذ الفحص الحي: يجب تمرير اسم مستخدم وكلمة مرور API مؤقتاً لهذا الاختبار (لا تُحفظ في الخادم).',
        checkedAt,
      };
    }

    const baseUrl = `https://${target.host}:${target.port}/rest`;
    const authHeader = `Basic ${Buffer.from(`${target.username}:${target.password}`).toString('base64')}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    try {
      const res = await fetch(`${baseUrl}/system/resource`, {
        method: 'GET',
        headers: {
          Authorization: authHeader,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });

      if (!res.ok) {
        return {
          mode: 'LIVE',
          connected: false,
          message: `استجاب الجهاز برمز HTTP ${res.status} — تحقق من صلاحية حساب REST API أو إعدادات www-ssl على RouterOS.`,
          checkedAt,
        };
      }

      const resource = (await res.json()) as Record<string, unknown>;
      const totalMem = Number(resource['total-memory'] || 0);
      const freeMem = Number(resource['free-memory'] || 0);

      return {
        mode: 'LIVE',
        connected: true,
        hardwareModel: String(resource['board-name'] || resource.platform || 'MikroTik'),
        routerOsVersion: String(resource.version || 'RouterOS v7'),
        uptime: String(resource.uptime || ''),
        cpuLoadPercent: Number(resource['cpu-load'] || 0),
        memoryTotalMb: totalMem ? Math.round(totalMem / (1024 * 1024)) : undefined,
        memoryUsedMb: totalMem && freeMem ? Math.round((totalMem - freeMem) / (1024 * 1024)) : undefined,
        message: 'نجح الاتصال الحي الآمن بجهاز MikroTik عبر RouterOS v7 REST API (HTTPS).',
        recommendation: 'يوصى بقصر وصول خدمة www-ssl على شبكة نفق WireGuard VPN فقط.',
        checkedAt,
      };
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      return {
        mode: 'LIVE',
        connected: false,
        message: isTimeout
          ? `انتهت مهلة الاتصال (4.5s) مع ${target.host}:${target.port}. إذا كان الجهاز على شبكة خاصة (10.x / 192.168.x) فيجب ربطه عبر نفق WireGuard VPN أولاً.`
          : `تعذّر الوصول الحي إلى ${target.host}:${target.port} عبر REST HTTPS. تأكد من شهادة TLS وجدار الحماية ونفق WireGuard.`,
        recommendation: 'لم يتم تسجيل أي اتصال كاذب؛ بقيت حالة الجهاز غير متصلة لحين توفر نفق وصول حقيقي.',
        checkedAt,
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

export function getRouterOsAdapter(target?: RouterConnectionTarget): RouterOsAdapter {
  if (target?.attemptLiveProbe && target.connectionType === 'rest_api') {
    return new LiveRouterOsRestAdapter();
  }
  return new DemoRouterOsAdapter();
}

/**
 * توليد قالب إرشادي آمن لتهيئة نفق WireGuard على RouterOS v7 (دون مفاتيح خاصة حقيقية).
 */
export function buildWireGuardRouterOsTemplate(params: {
  routerName: string;
  tunnelSubnet?: string;
  routerTunnelIp?: string;
}): string {
  const safeName = params.routerName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || 'SMART_WG';
  const routerIp = params.routerTunnelIp || '10.200.1.10';
  const subnet = params.tunnelSubnet || '10.200.1.0/24';

  return `# قالب تهيئة آمن لنفق WireGuard على MikroTik RouterOS v7 (${safeName})
# استبدل القيم بين <...> بمفاتيحك الحقيقية على الجهاز فقط — لا ترفع المفاتيح إلى GitHub.

/interface wireguard add name=wg-hotspot listen-port=13231
/ip address add address=${routerIp}/24 interface=wg-hotspot
/interface wireguard peers add interface=wg-hotspot \\
  public-key="<SERVER_PUBLIC_KEY>" \\
  endpoint-address="<BACKEND_PUBLIC_IP>" \\
  endpoint-port=51820 \\
  allowed-address=${subnet} \\
  persistent-keepalive=25

# حصر خدمة REST API (HTTPS) على نفق WireGuard فقط
/ip service set www-ssl disabled=no port=443 address=${subnet}
/ip service set api disabled=yes
/ip service set api-ssl disabled=no port=8729 address=${subnet}

# إنشاء مجموعة ومستخدم بصلاحيات محدودة لـ Hotspot فقط
/user group add name=hotspot-api policy=read,write,api,rest-api
/user add name=smart_hotspot_api group=hotspot-api password="<STRONG_UNIQUE_PASSWORD>"`;
}

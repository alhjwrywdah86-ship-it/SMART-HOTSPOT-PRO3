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
 * توليد قالب إرشادي محصّن لنفق WireGuard على MikroTik RouterOS v7 (بدون مفاتيح خاصة).
 * - يترك للراوتر توليد مفتاحه الخاص داخلياً (دون private-key في السكربت).
 * - يضبط allowed-address على عنوان الخادم المركزي /32 فقط لمنع وصول أي راوتر إلى آخر.
 * - يربط شهادات TLS على www-ssl و api-ssl ويضيف قواعد جدار حماية صارمة على واجهة النفق.
 */
export function buildWireGuardRouterOsTemplate(params: {
  routerName: string;
  tunnelSubnet?: string;
  routerTunnelIp?: string;
  hubTunnelIp?: string;
  serverPublicKey?: string;
  endpointAddress?: string;
  endpointPort?: number;
  interfaceName?: string;
  tlsCertName?: string;
  persistentKeepalive?: number;
  enableApiSsl?: boolean;
  enableRestApi?: boolean;
}): string {
  const safeName = params.routerName.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || 'SMART_WG';
  const iface = (params.interfaceName || 'wg-hotspot').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 32) || 'wg-hotspot';
  const routerIp = params.routerTunnelIp || '10.200.1.10';
  const hubIp = params.hubTunnelIp || '10.200.1.1';
  const subnet = params.tunnelSubnet || '10.200.1.0/24';
  const prefixMatch = subnet.match(/\/([0-9]{1,2})$/);
  const maskPrefix = prefixMatch ? prefixMatch[1] : '24';
  const serverPubKey = params.serverPublicKey?.trim() || '<SERVER_PUBLIC_KEY>';
  const endpointHost = params.endpointAddress?.trim() || '<WIREGUARD_VPS_HOST_OR_IP>';
  const endpointPort = params.endpointPort && params.endpointPort >= 1 && params.endpointPort <= 65535 ? params.endpointPort : 51820;
  const keepalive = params.persistentKeepalive && params.persistentKeepalive >= 10 && params.persistentKeepalive <= 300 ? params.persistentKeepalive : 25;
  const tlsCert = (params.tlsCertName || 'wg-rest-tls').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 80) || 'wg-rest-tls';
  const enableRest = params.enableRestApi !== false;
  const enableApiSsl = params.enableApiSsl !== false;

  const serviceLines: string[] = [
    '# تعطيل الواجهات غير المشفرة',
    '/ip service set api disabled=yes',
    '/ip service set www disabled=yes',
    '/ip service set telnet disabled=yes',
    '/ip service set ftp disabled=yes',
  ];

  if (enableRest) {
    serviceLines.push(
      `# تفعيل REST API (HTTPS) على نفق WireGuard وحصره على الخادم المركزي فقط`,
      `/ip service set www-ssl disabled=no port=443 certificate=${tlsCert} address=${hubIp}/32`
    );
  }
  if (enableApiSsl) {
    serviceLines.push(
      `# تفعيل API-SSL (8729) على نفق WireGuard وحصره على الخادم المركزي فقط`,
      `/ip service set api-ssl disabled=no port=8729 certificate=${tlsCert} address=${hubIp}/32`
    );
  }

  return `# =====================================================================
# قالب تهيئة WireGuard المحصّن — MikroTik RouterOS v7 (${safeName})
# SMART-HOTSPOT-PRO | العزل التام: allowed-address=${hubIp}/32
# مهم: لا تُضف private-key يدوياً في السكربت ولا ترفعه إلى Firestore أو GitHub.
# سيولّد RouterOS v7 المفتاح الخاص داخلياً على الجهاز بشكل آمن.
# =====================================================================

# 1) إنشاء واجهة WireGuard (يُولّد المفتاح الخاص تلقائياً على الراوتر)
/interface wireguard add name=${iface} listen-port=13231 comment="SMART-HOTSPOT-PRO:${safeName}"
/ip address add address=${routerIp}/${maskPrefix} interface=${iface} comment="Tunnel-IP:${safeName}"

# استخراج المفتاح العام للراوتر لتسجيله في لوحة التحكم (إدارة أنفاق WireGuard)
/interface wireguard print where name=${iface}

# 2) ربط الراوتر بالخادم المركزي فقط (عزل كامل يمنع وصول راوتر لآخر)
/interface wireguard peers add interface=${iface} \\
  public-key="${serverPubKey}" \\
  endpoint-address="${endpointHost}" \\
  endpoint-port=${endpointPort} \\
  allowed-address=${hubIp}/32 \\
  persistent-keepalive=${keepalive} \\
  comment="SMART-HOTSPOT-PRO-HUB"

# 3) شهادة TLS لخدمات REST API / API-SSL (RouterOS v7 يتطلب certificate=)
# استبدل <COMMON_NAME> بعنوان النفق ${routerIp} أو أنشئها موقعة من CA داخلية موثوقة بالخادم:
# /certificate add name=${tlsCert} common-name=${routerIp} key-size=2048 days-valid=730 key-usage=tls-server
# /certificate sign ${tlsCert}
# ثم صدّر شهادة الـ CA فقط (بدون المفتاح الخاص) لاعتمادها على خادم التطبيق.

${serviceLines.join('\n')}

# 4) قواعد جدار الحماية (السماح للإدارة فقط من الخادم المركزي داخل النفق)
/ip firewall filter add chain=input in-interface=${iface} src-address=${hubIp}/32 protocol=tcp dst-port=443,8729 action=accept place-before=0 comment="ALLOW-SMART-HUB-MGMT"
/ip firewall filter add chain=input in-interface=${iface} action=drop place-before=1 comment="DROP-OTHER-WG-INPUT"
/ip firewall filter add chain=forward in-interface=${iface} out-interface=${iface} action=drop comment="ISOLATE-WG-PEERS"

# 5) إنشاء حساب API محدود الصلاحيات لإدارة Hotspot فقط
/user group add name=hotspot-api policy=read,write,api,rest-api comment="SMART-HOTSPOT-PRO-API"
/user add name=smart_hotspot_api group=hotspot-api password="<STRONG_UNIQUE_PASSWORD>" comment="Replace with strong random password"

# للتحقق من حالة النفق وآخر Handshake على الراوتر:
# /interface wireguard peers print detail where interface=${iface}`;
}

/**
 * طبقة تكامل خادم WireGuard المركزي (WireGuard Hub Adapter)
 *
 * مبادئ الأمان:
 * - لا يُقبل أو يُرسل أو يُخزن أي مفتاح خاص (Private Key) على الإطلاق.
 * - عندما لا تكون متغيرات WIREGUARD_HUB_URL و WIREGUARD_HUB_API_TOKEN مضبوطة،
 *   تعمل الوحدة بصيغة NOT_CONFIGURED وتعيد استجابة صادقة دون أي Handshake أو أرقام وهمية.
 * - الاتصال بخادم VPS مستقبلاً يتم عبر HTTPS فقط مع Authorization: Bearer ومهلة 4.5 ثوانٍ وحماية SSRF.
 */

export type HubConnectionState = 'NOT_CONFIGURED' | 'REACHABLE' | 'UNREACHABLE';

export interface WireGuardHubStatusReport {
  hubStatus: HubConnectionState;
  configured: boolean;
  protocol: 'https_relay_v1' | 'none';
  interfaceName: string;
  endpointHost?: string;
  endpointPort?: number;
  serverPublicKey?: string;
  message: string;
  missingRequirements: string[];
  checkedAt: string;
}

export interface WireGuardPeerSyncPayload {
  tenantId: string;
  peerId: string;
  routerName: string;
  publicKey: string;
  tunnelIp: string;
  allowedAddress: string; // دائماً /32 لعزل الأجهزة
  enabled: boolean;
  persistentKeepalive?: number;
}

export interface WireGuardPeerTelemetry {
  publicKey: string;
  tunnelIp: string;
  lastHandshakeAt: string | null;
  rxBytes: number;
  txBytes: number;
  endpointSeen?: string;
  connected: boolean;
}

export interface WireGuardHubActionResult {
  ok: boolean;
  hubStatus: HubConnectionState;
  action: 'sync_peer' | 'remove_peer' | 'toggle_peer' | 'telemetry';
  message: string;
  telemetry?: WireGuardPeerTelemetry[];
  checkedAt: string;
}

export interface WireGuardHubAdapter {
  readonly configured: boolean;
  getStatus(): Promise<WireGuardHubStatusReport>;
  syncPeer(peer: WireGuardPeerSyncPayload): Promise<WireGuardHubActionResult>;
  togglePeer(peer: WireGuardPeerSyncPayload): Promise<WireGuardHubActionResult>;
  removePeer(publicKey: string, tunnelIp: string): Promise<WireGuardHubActionResult>;
  getTelemetry(tenantId: string, publicKeys: string[]): Promise<WireGuardHubActionResult>;
}

const MISSING_VPS_REQUIREMENTS = [
  'توفير خادم Linux VPS بعنوان IP عام ثابت وتشغيل واجهة WireGuard (UDP 51820).',
  'ضبط خدمة وسيطة مؤمنة بـ HTTPS على الخادم لإضافة وحذف Peers وقراءة wg show dump.',
  'إضافة متغيرات البيئة على الخادم: WIREGUARD_HUB_URL و WIREGUARD_HUB_API_TOKEN (دون حفظها في Firestore أو GitHub).',
  'تفعيل قواعد جدار الحماية لعزل كل راوتر (/32) ومنع الاتصال بين الأجهزة.',
];

function isSafeHttpsRelayUrl(rawUrl: string): { valid: boolean; reason?: string; normalized?: string } {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') {
      return { valid: false, reason: 'يجب أن يستخدم WIREGUARD_HUB_URL بروتوكول HTTPS المشفر فقط.' };
    }
    const host = parsed.hostname.toLowerCase();
    const isBlockedHost =
      host === 'localhost' ||
      host === '::1' ||
      host === '[::1]' ||
      host === '0.0.0.0' ||
      host === 'metadata.google.internal' ||
      host === 'example.com' ||
      host === 'example.org' ||
      host === 'example.net' ||
      host.endsWith('.local') ||
      host.endsWith('.test') ||
      host.endsWith('.invalid') ||
      host.endsWith('.example') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      /^169\.254\./.test(host);

    if (isBlockedHost) {
      return {
        valid: false,
        reason:
          'تم رفض WIREGUARD_HUB_URL لأن العنوان محلي أو خاص أو تجريبي. الحالة الحالية: NOT_CONFIGURED لحين ربط خادم WireGuard VPS خارجي حقيقي.',
      };
    }
    return { valid: true, normalized: parsed.toString().replace(/\/+$/, '') };
  } catch {
    return { valid: false, reason: 'صيغة WIREGUARD_HUB_URL غير صالحة.' };
  }
}

export class UnconfiguredWireGuardHubAdapter implements WireGuardHubAdapter {
  readonly configured = false;
  private readonly reason: string;

  constructor(reason?: string) {
    this.reason =
      reason ||
      'لم يتم ربط خادم WireGuard خارجي (VPS) بعد. الحالة الحالية: NOT_CONFIGURED. يمكنك إدارة الأجهزة وتخصيص عناوين IP وتوليد قوالب RouterOS v7 بأمان، ولن تُسجّل أي اتصالات حقيقية إلا بعد ربط الخادم الخارجي.';
  }

  async getStatus(): Promise<WireGuardHubStatusReport> {
    return {
      hubStatus: 'NOT_CONFIGURED',
      configured: false,
      protocol: 'none',
      interfaceName: 'wg-hotspot',
      message: this.reason,
      missingRequirements: MISSING_VPS_REQUIREMENTS,
      checkedAt: new Date().toISOString(),
    };
  }

  private notConfiguredResult(
    action: WireGuardHubActionResult['action']
  ): WireGuardHubActionResult {
    return {
      ok: false,
      hubStatus: 'NOT_CONFIGURED',
      action,
      message: this.reason,
      checkedAt: new Date().toISOString(),
    };
  }

  async syncPeer(): Promise<WireGuardHubActionResult> {
    return this.notConfiguredResult('sync_peer');
  }

  async togglePeer(): Promise<WireGuardHubActionResult> {
    return this.notConfiguredResult('toggle_peer');
  }

  async removePeer(): Promise<WireGuardHubActionResult> {
    return this.notConfiguredResult('remove_peer');
  }

  async getTelemetry(): Promise<WireGuardHubActionResult> {
    return this.notConfiguredResult('telemetry');
  }
}

/**
 * محوّل الاتصال الفعلي بخادم WireGuard VPS خارجي (يعمل فور ضبط متغيرات البيئة).
 * يتواصل مع وكيل REST/HTTPS موثق بـ Bearer Token ومهلة 4.5 ثوانٍ.
 */
export class RemoteRelayWireGuardHubAdapter implements WireGuardHubAdapter {
  readonly configured = true;
  private readonly baseUrl: string;
  private readonly apiToken: string;

  constructor(baseUrl: string, apiToken: string) {
    this.baseUrl = baseUrl;
    this.apiToken = apiToken;
  }

  private async relayFetch(
    endpointPath: string,
    options: { method: 'GET' | 'POST' | 'DELETE'; body?: unknown }
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null; timedOut?: boolean }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4500);
    try {
      const res = await fetch(`${this.baseUrl}${endpointPath}`, {
        method: options.method,
        headers: {
          Authorization: `Bearer ${this.apiToken}`,
          Accept: 'application/json',
          ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      });
      let data: Record<string, unknown> | null = null;
      try {
        data = (await res.json()) as Record<string, unknown>;
      } catch {
        data = null;
      }
      return { ok: res.ok, status: res.status, data };
    } catch (err) {
      const timedOut = err instanceof Error && err.name === 'AbortError';
      return { ok: false, status: 0, data: null, timedOut };
    } finally {
      clearTimeout(timer);
    }
  }

  async getStatus(): Promise<WireGuardHubStatusReport> {
    const checkedAt = new Date().toISOString();
    const resp = await this.relayFetch('/status', { method: 'GET' });
    if (!resp.ok || !resp.data) {
      return {
        hubStatus: 'UNREACHABLE',
        configured: true,
        protocol: 'https_relay_v1',
        interfaceName: 'wg-hotspot',
        message: resp.timedOut
          ? 'انتهت مهلة الاتصال (4.5s) مع خادم WireGuard الوسيط.'
          : `تعذّر التحقق من حالة خادم WireGuard الوسيط (HTTP ${resp.status || 'ERR'}).`,
        missingRequirements: [],
        checkedAt,
      };
    }

    return {
      hubStatus: 'REACHABLE',
      configured: true,
      protocol: 'https_relay_v1',
      interfaceName: String(resp.data.interfaceName || 'wg-hotspot'),
      endpointHost: typeof resp.data.endpointHost === 'string' ? resp.data.endpointHost : undefined,
      endpointPort: Number(resp.data.endpointPort) || undefined,
      serverPublicKey:
        typeof resp.data.serverPublicKey === 'string' ? resp.data.serverPublicKey : undefined,
      message: 'تم التحقق من استجابة خادم WireGuard الوسيط بنجاح عبر HTTPS.',
      missingRequirements: [],
      checkedAt,
    };
  }

  async syncPeer(peer: WireGuardPeerSyncPayload): Promise<WireGuardHubActionResult> {
    const resp = await this.relayFetch('/peers/sync', {
      method: 'POST',
      body: {
        tenantId: peer.tenantId,
        peerId: peer.peerId,
        routerName: peer.routerName,
        publicKey: peer.publicKey,
        allowedIps: `${peer.tunnelIp}/32`,
        enabled: peer.enabled,
        persistentKeepalive: peer.persistentKeepalive ?? 25,
      },
    });
    return {
      ok: resp.ok,
      hubStatus: resp.ok ? 'REACHABLE' : 'UNREACHABLE',
      action: 'sync_peer',
      message: resp.ok
        ? 'تمت مزامنة Peer مع خادم WireGuard بنجاح.'
        : `تعذّرت مزامنة Peer مع خادم WireGuard (HTTP ${resp.status || 'TIMEOUT'}).`,
      checkedAt: new Date().toISOString(),
    };
  }

  async togglePeer(peer: WireGuardPeerSyncPayload): Promise<WireGuardHubActionResult> {
    const resp = await this.relayFetch('/peers/toggle', {
      method: 'POST',
      body: {
        tenantId: peer.tenantId,
        publicKey: peer.publicKey,
        allowedIps: `${peer.tunnelIp}/32`,
        enabled: peer.enabled,
      },
    });
    return {
      ok: resp.ok,
      hubStatus: resp.ok ? 'REACHABLE' : 'UNREACHABLE',
      action: 'toggle_peer',
      message: resp.ok
        ? peer.enabled
          ? 'تم تفعيل Peer على خادم WireGuard.'
          : 'تم تعطيل Peer على خادم WireGuard.'
        : `تعذّر تحديث حالة Peer على الخادم (HTTP ${resp.status || 'TIMEOUT'}).`,
      checkedAt: new Date().toISOString(),
    };
  }

  async removePeer(publicKey: string, tunnelIp: string): Promise<WireGuardHubActionResult> {
    const resp = await this.relayFetch('/peers/remove', {
      method: 'POST',
      body: { publicKey, allowedIps: `${tunnelIp}/32` },
    });
    return {
      ok: resp.ok,
      hubStatus: resp.ok ? 'REACHABLE' : 'UNREACHABLE',
      action: 'remove_peer',
      message: resp.ok
        ? 'تم حذف Peer من خادم WireGuard.'
        : `تعذّر حذف Peer من الخادم (HTTP ${resp.status || 'TIMEOUT'}).`,
      checkedAt: new Date().toISOString(),
    };
  }

  async getTelemetry(tenantId: string, publicKeys: string[]): Promise<WireGuardHubActionResult> {
    const resp = await this.relayFetch('/peers/telemetry', {
      method: 'POST',
      body: { tenantId, publicKeys },
    });
    if (!resp.ok || !resp.data) {
      return {
        ok: false,
        hubStatus: 'UNREACHABLE',
        action: 'telemetry',
        message: resp.timedOut
          ? 'انتهت مهلة قراءة بيانات الأنفاق (4.5s).'
          : 'تعذّرت قراءة بيانات handshake من خادم WireGuard.',
        checkedAt: new Date().toISOString(),
      };
    }

    const rawList = Array.isArray(resp.data.peers) ? resp.data.peers : [];
    const telemetry: WireGuardPeerTelemetry[] = rawList.map((entry: unknown) => {
      const rec = (entry || {}) as Record<string, unknown>;
      const lastHandshakeAt =
        typeof rec.lastHandshakeAt === 'string' ? rec.lastHandshakeAt : null;
      const ageSec = lastHandshakeAt ? (Date.now() - Date.parse(lastHandshakeAt)) / 1000 : Infinity;
      return {
        publicKey: String(rec.publicKey || ''),
        tunnelIp: String(rec.tunnelIp || ''),
        lastHandshakeAt,
        rxBytes: Math.max(0, Math.floor(Number(rec.rxBytes) || 0)),
        txBytes: Math.max(0, Math.floor(Number(rec.txBytes) || 0)),
        endpointSeen: typeof rec.endpointSeen === 'string' ? rec.endpointSeen : undefined,
        connected: Number.isFinite(ageSec) && ageSec <= 180,
      };
    });

    return {
      ok: true,
      hubStatus: 'REACHABLE',
      action: 'telemetry',
      message: `تم تحديث بيانات ${telemetry.length} نفق من خادم WireGuard.`,
      telemetry,
      checkedAt: new Date().toISOString(),
    };
  }
}

export function getWireGuardHubAdapter(): WireGuardHubAdapter {
  const rawUrl = process.env.WIREGUARD_HUB_URL?.trim();
  const apiToken = process.env.WIREGUARD_HUB_API_TOKEN?.trim();

  if (!rawUrl || !apiToken || apiToken.length < 16) {
    return new UnconfiguredWireGuardHubAdapter();
  }

  const check = isSafeHttpsRelayUrl(rawUrl);
  if (!check.valid || !check.normalized) {
    return new UnconfiguredWireGuardHubAdapter(check.reason);
  }

  return new RemoteRelayWireGuardHubAdapter(check.normalized, apiToken);
}

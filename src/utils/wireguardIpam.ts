/**
 * وحدة إدارة وتخصيص عناوين IP لأنفاق WireGuard (IPAM)
 * تدعم نطاقات كبيرة مثل /16 (أكثر من 65,000 جهاز) و /24 (253 جهاز)
 * مع منع تكرار عناوين النفق أو استخدام عنوان الشبكة أو البث أو الخادم المركزي.
 */

export interface CidrInfo {
  cidr: string;
  networkAddress: string;
  broadcastAddress: string;
  prefix: number;
  networkInt: number;
  broadcastInt: number;
  totalAddresses: number;
  usableCount: number;
}

const IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

const WG_PUBLIC_KEY_REGEX = /^[A-Za-z0-9+/]{43}=$/;

export function isValidIpv4(ip: string): boolean {
  return IPV4_REGEX.test(ip.trim());
}

export function isValidWireGuardPublicKey(key: string): boolean {
  return WG_PUBLIC_KEY_REGEX.test(key.trim());
}

export function ipv4ToInt(ip: string): number {
  const parts = ip.trim().split('.').map(Number);
  return (
    (((parts[0] << 24) >>> 0) +
      ((parts[1] << 16) >>> 0) +
      ((parts[2] << 8) >>> 0) +
      (parts[3] >>> 0)) >>>
    0
  );
}

export function intToIpv4(num: number): string {
  const u = num >>> 0;
  return [
    (u >>> 24) & 255,
    (u >>> 16) & 255,
    (u >>> 8) & 255,
    u & 255,
  ].join('.');
}

export function parseCidr(cidr: string): CidrInfo | null {
  const trimmed = cidr.trim();
  const parts = trimmed.split('/');
  if (parts.length !== 2) return null;
  const [ipPart, prefixPart] = parts;
  if (!isValidIpv4(ipPart)) return null;
  if (!/^\d{1,2}$/.test(prefixPart)) return null;
  const prefix = Number(prefixPart);
  if (prefix < 8 || prefix > 30) return null;

  const ipInt = ipv4ToInt(ipPart);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  const networkInt = (ipInt & mask) >>> 0;
  const totalAddresses = Math.pow(2, 32 - prefix);
  const broadcastInt = (networkInt + totalAddresses - 1) >>> 0;
  // استثناء عنوان الشبكة + البث + عنوان الخادم المركزي (Hub)
  const usableCount = Math.max(0, totalAddresses - 3);

  return {
    cidr: `${intToIpv4(networkInt)}/${prefix}`,
    networkAddress: intToIpv4(networkInt),
    broadcastAddress: intToIpv4(broadcastInt),
    prefix,
    networkInt,
    broadcastInt,
    totalAddresses,
    usableCount,
  };
}

export function isIpInCidr(ip: string, cidr: string): boolean {
  if (!isValidIpv4(ip)) return false;
  const info = parseCidr(cidr);
  if (!info) return false;
  const ipInt = ipv4ToInt(ip);
  return ipInt > info.networkInt && ipInt < info.broadcastInt;
}

/**
 * اقتراح عنوان IP فريد وغير مستخدم داخل نطاق النفق.
 * يبدأ التخصيص من العنوان +10 (إذا سمح النطاق) أو +2، ويتخطى عنوان Hub وأي عناوين محجوزة.
 */
export function allocateNextTunnelIp(
  cidr: string,
  hubIp: string,
  usedIps: string[]
): string | null {
  const info = parseCidr(cidr);
  if (!info) return null;

  const usedSet = new Set(usedIps.map((i) => i.trim()));
  if (isValidIpv4(hubIp)) {
    usedSet.add(hubIp.trim());
  }

  const preferredStartOffset = info.totalAddresses >= 32 ? 10 : 2;
  const start = Math.min(info.networkInt + preferredStartOffset, info.broadcastInt - 1);

  for (let current = start; current < info.broadcastInt; current++) {
    const candidate = intToIpv4(current);
    if (!usedSet.has(candidate)) {
      return candidate;
    }
  }

  // مسح العناوين الأولى بين +1 و preferredStartOffset إن امتلأت العناوين اللاحقة
  for (let current = info.networkInt + 1; current < start; current++) {
    const candidate = intToIpv4(current);
    if (!usedSet.has(candidate)) {
      return candidate;
    }
  }

  return null;
}

export function validateCustomTunnelIp(
  candidateIp: string,
  cidr: string,
  hubIp: string,
  usedIps: string[]
): { valid: boolean; reason?: string } {
  const ip = candidateIp.trim();
  if (!isValidIpv4(ip)) {
    return { valid: false, reason: 'صيغة عنوان IPv4 غير صالحة.' };
  }
  const info = parseCidr(cidr);
  if (!info) {
    return { valid: false, reason: 'نطاق النفق (CIDR) غير صالح.' };
  }
  const ipInt = ipv4ToInt(ip);
  if (ipInt <= info.networkInt || ipInt >= info.broadcastInt) {
    return {
      valid: false,
      reason: `يجب أن يقع العنوان داخل النطاق ${info.cidr} (باستثناء عنوان الشبكة والبث).`,
    };
  }
  if (ip === hubIp.trim()) {
    return { valid: false, reason: 'هذا العنوان محجوز للخادم المركزي (WireGuard Hub).' };
  }
  if (usedIps.map((u) => u.trim()).includes(ip)) {
    return { valid: false, reason: `العنوان ${ip} مخصص بالفعل لجهاز آخر داخل النفق.` };
  }
  return { valid: true };
}

export function maskPublicKey(pubKey: string): string {
  const clean = pubKey.trim();
  if (clean.length < 12) return '—';
  return `${clean.slice(0, 8)}…${clean.slice(-6)}`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx++;
  }
  return `${val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatHandshakeAgeAr(iso: string | null | undefined): string {
  if (!iso) return 'لم يتم بعد';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'غير معروف';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return `منذ ${diffSec} ث`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `منذ ${diffMin} د`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `منذ ${diffHr} س`;
  const diffDays = Math.floor(diffHr / 24);
  return `منذ ${diffDays} يوم`;
}

/**
 * تصنيف صادق لحالة النفق استناداً إلى زمن آخر Handshake.
 * بدون Handshake حقيقي لا يُصنّف الجهاز كـ connected أبداً.
 */
export function classifyHandshakeStatus(
  enabled: boolean,
  hubConfigured: boolean,
  lastHandshakeIso: string | null | undefined
): 'disabled' | 'pending_hub' | 'active_no_handshake' | 'connected' | 'stale' | 'disconnected' {
  if (!enabled) return 'disabled';
  if (!hubConfigured) return 'pending_hub';
  if (!lastHandshakeIso) return 'active_no_handshake';
  const ts = Date.parse(lastHandshakeIso);
  if (!Number.isFinite(ts)) return 'disconnected';
  const ageSec = (Date.now() - ts) / 1000;
  if (ageSec <= 180) return 'connected';
  if (ageSec <= 600) return 'stale';
  return 'disconnected';
}

import type { CardStatus, ConnectionType, LicenseType, TenantStatus } from '../types/domain';

export function formatCurrency(amount: number): string {
  return `$${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDataMb(mb: number): string {
  if (mb <= 0) return 'غير محدود';
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2)} GB`;
  }
  return `${Math.round(mb)} MB`;
}

export function formatDateTimeAr(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateAr(iso: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString('ar-EG', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function sanitizeExternalUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '#';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return '#';
  } catch {
    return '#';
  }
}

export function isValidRateLimit(value: string): boolean {
  return /^[0-9]+([kKmMgG])?\/[0-9]+([kKmMgG])?$/.test(value.trim());
}

export function generateRandomCode(prefix: string, length: number): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let result = '';
  const safeLen = Math.max(4, Math.min(16, length));
  const randomBuffer = new Uint32Array(safeLen);
  crypto.getRandomValues(randomBuffer);
  for (let i = 0; i < safeLen; i += 1) {
    result += alphabet[randomBuffer[i] % alphabet.length];
  }
  const cleanPrefix = prefix.trim().replace(/[^a-zA-Z0-9-]/g, '').toUpperCase();
  return cleanPrefix ? `${cleanPrefix}-${result}` : result;
}

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number | null | undefined)[][]): void {
  const escapeCell = (val: string | number | null | undefined) => {
    const str = val === null || val === undefined ? '' : String(val);
    const safe = str.replace(/"/g, '""');
    // حماية من حقن الصيغ في جداول Excel
    const neutralized = /^[=+\-@\t\r]/.test(safe) ? `'${safe}` : safe;
    return `"${neutralized}"`;
  };

  const lines = [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ];

  // إضافة UTF-8 BOM لدعم اللغة العربية داخل Excel
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const CARD_STATUS_LABELS: Record<CardStatus, { label: string; colorClass: string }> = {
  new: { label: 'جديد', colorClass: 'text-[#E5C558]' },
  active: { label: 'نشط', colorClass: 'text-emerald-400' },
  used: { label: 'مستخدم', colorClass: 'text-sky-400' },
  expired: { label: 'منتهي', colorClass: 'text-zinc-400' },
  suspended: { label: 'موقوف', colorClass: 'text-amber-400' },
  cancelled: { label: 'ملغى', colorClass: 'text-rose-400' },
};

export const TENANT_STATUS_LABELS: Record<TenantStatus, { label: string; colorClass: string }> = {
  active: { label: 'نشط', colorClass: 'text-emerald-400' },
  suspended: { label: 'موقوف', colorClass: 'text-rose-400' },
  expired: { label: 'منتهي الاشتراك', colorClass: 'text-amber-400' },
};

export const LICENSE_TYPE_LABELS: Record<LicenseType, string> = {
  saas_cloud: 'منصة SaaS سحابية',
  standalone_license: 'نسخة مستقلة للعميل',
};

export const CONNECTION_TYPE_LABELS: Record<ConnectionType, string> = {
  wireguard_api_ssl: 'WireGuard VPN + API-SSL (موصى به)',
  api_ssl: 'RouterOS API-SSL (مشفّر)',
  rest_api: 'RouterOS REST API (HTTPS)',
  api: 'RouterOS API التقليدي (غير مشفّر)',
};

export function makeId(prefix: string): string {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${Date.now().toString(36)}_${hex}`;
}

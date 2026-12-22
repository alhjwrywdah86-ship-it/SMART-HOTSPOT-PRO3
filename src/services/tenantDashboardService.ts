import {
  collection,
  getDocs,
  limit,
  query,
  where,
  type QuerySnapshot,
  type DocumentData,
} from 'firebase/firestore';
import { db } from '../lib/firebase';

export interface LiveRouterItem {
  id: string;
  name: string;
  host: string;
  port: number;
  connectionType: string;
  status: string;
  routerOsVersion: string;
  hardwareModel: string;
}

export interface LiveAuditLogItem {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  targetType: string;
  targetLabel: string;
  severity: 'info' | 'warning' | 'security';
  createdAt: string;
}

export interface LiveSalesDayPoint {
  day: string;
  amount: number;
  count: number;
}

export interface LiveCardBreakdownItem {
  name: string;
  key: 'new' | 'active' | 'used' | 'expired' | 'other';
  value: number;
  color: string;
}

export interface LiveTenantDashboardData {
  tenantId: string;
  fetchedAt: string;
  metrics: {
    networksCount: number;
    routersCount: number;
    routersLiveCount: number;
    routersDemoCount: number;
    packagesCount: number;
    cardsCount: number;
    activeOrNewCards: number;
    usedCards: number;
    expiredCards: number;
    subscribersCount: number;
    onlineSessionsCount: number;
    totalConsumedMb: number;
    totalSalesUsd: number;
    dailySalesUsd: number;
    salesCount: number;
    demoSalesCount: number;
    realSalesCount: number;
  };
  salesByDay: LiveSalesDayPoint[];
  cardBreakdown: LiveCardBreakdownItem[];
  routers: LiveRouterItem[];
  recentLogs: LiveAuditLogItem[];
  restrictedCollections: string[];
  errors: string[];
}

function toIsoString(value: unknown): string {
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return typeof value === 'string' ? value : '';
}

function isPermissionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  return lower.includes('permission') || lower.includes('insufficient') || lower.includes('missing or insufficient');
}

function safeDocs(
  result: PromiseSettledResult<QuerySnapshot<DocumentData>>,
  collectionKey: string,
  restricted: string[],
  errors: string[]
): DocumentData[] {
  if (result.status === 'fulfilled') {
    return result.value.docs.map((d) => ({ id: d.id, ...d.data() }));
  }
  if (isPermissionError(result.reason)) {
    restricted.push(collectionKey);
  } else {
    errors.push(
      `${collectionKey}: ${result.reason instanceof Error ? result.reason.message : String(result.reason)}`
    );
  }
  return [];
}

/**
 * تحميل مؤشرات لوحة العميل الحية مباشرة من Cloud Firestore.
 * جميع الاستعلامات مقيّدة بـ where('tenantId', '==', tenantId) وحدود limit واضحة
 * للتوافق الكامل مع قواعد العزل في firestore.rules.
 */
export async function loadLiveTenantDashboard(tenantId: string): Promise<LiveTenantDashboardData> {
  const scope = (sub: string, maxDocs: number) =>
    query(collection(db, 'tenants', tenantId, sub), where('tenantId', '==', tenantId), limit(maxDocs));

  const [
    networksRes,
    routersRes,
    packagesRes,
    cardsRes,
    subscribersRes,
    sessionsRes,
    salesRes,
    logsRes,
  ] = await Promise.allSettled([
    getDocs(scope('networks', 50)),
    getDocs(scope('routers', 50)),
    getDocs(scope('packages', 50)),
    getDocs(scope('hotspotCards', 200)),
    getDocs(scope('subscribers', 200)),
    getDocs(scope('sessions', 100)),
    getDocs(scope('sales', 200)),
    getDocs(scope('auditLogs', 25)),
  ]);

  const restrictedCollections: string[] = [];
  const errors: string[] = [];

  const networks = safeDocs(networksRes, 'networks', restrictedCollections, errors);
  const routersRaw = safeDocs(routersRes, 'routers', restrictedCollections, errors);
  const packages = safeDocs(packagesRes, 'packages', restrictedCollections, errors);
  const cards = safeDocs(cardsRes, 'hotspotCards', restrictedCollections, errors);
  const subscribers = safeDocs(subscribersRes, 'subscribers', restrictedCollections, errors);
  const sessions = safeDocs(sessionsRes, 'sessions', restrictedCollections, errors);
  const sales = safeDocs(salesRes, 'sales', restrictedCollections, errors);
  const logsRaw = safeDocs(logsRes, 'auditLogs', restrictedCollections, errors);

  // Routers (metadata only — routerSecrets is never read)
  const routers: LiveRouterItem[] = routersRaw.map((r) => ({
    id: String(r.id || ''),
    name: String(r.name || 'جهاز غير مسمى'),
    host: String(r.host || '-'),
    port: Number(r.port || 0),
    connectionType: String(r.connectionType || ''),
    status: String(r.status || 'disconnected'),
    routerOsVersion: String(r.routerOsVersion || 'RouterOS'),
    hardwareModel: String(r.hardwareModel || ''),
  }));

  const routersLiveCount = routers.filter((r) => r.status === 'connected_live').length;
  const routersDemoCount = routers.filter((r) => r.status === 'demo_simulated').length;

  // Cards breakdown
  let newCards = 0;
  let activeCards = 0;
  let usedCards = 0;
  let expiredCards = 0;
  let otherCards = 0;

  for (const c of cards) {
    const st = String(c.status || '');
    if (st === 'new') newCards += 1;
    else if (st === 'active') activeCards += 1;
    else if (st === 'used') usedCards += 1;
    else if (st === 'expired') expiredCards += 1;
    else otherCards += 1;
  }

  const rawBreakdown: LiveCardBreakdownItem[] = [
    { name: 'جديدة', key: 'new', value: newCards, color: '#E5C558' },
    { name: 'نشطة', key: 'active', value: activeCards, color: '#34D399' },
    { name: 'مستخدمة', key: 'used', value: usedCards, color: '#60A5FA' },
    { name: 'منتهية', key: 'expired', value: expiredCards, color: '#71717A' },
    { name: 'أخرى', key: 'other', value: otherCards, color: '#F59E0B' },
  ];
  const cardBreakdown: LiveCardBreakdownItem[] = rawBreakdown.filter((item) => item.value > 0);

  // Subscribers & Sessions
  const totalConsumedMb = subscribers.reduce((acc, s) => acc + (Number(s.consumedMb) || 0), 0);
  const onlineSessionsCount = sessions.filter((s) => s.status === 'active_demo' || s.status === 'active').length;

  // Sales ledger (real vs demo flagged explicitly via isDemoData)
  const todayKey = new Date().toISOString().slice(0, 10);
  const groupedSales = new Map<string, { amount: number; count: number }>();
  let totalSalesUsd = 0;
  let dailySalesUsd = 0;
  let demoSalesCount = 0;
  let realSalesCount = 0;

  for (const s of sales) {
    const amount = Number(s.amountUsd) || 0;
    const iso = toIsoString(s.createdAt);
    totalSalesUsd += amount;
    if (s.isDemoData === true) demoSalesCount += 1;
    else realSalesCount += 1;
    if (iso && iso.slice(0, 10) === todayKey) {
      dailySalesUsd += amount;
    }
    if (iso.length >= 10) {
      const dayKey = iso.slice(5, 10);
      const prev = groupedSales.get(dayKey) || { amount: 0, count: 0 };
      groupedSales.set(dayKey, {
        amount: Number((prev.amount + amount).toFixed(2)),
        count: prev.count + 1,
      });
    }
  }

  const salesByDay: LiveSalesDayPoint[] = Array.from(groupedSales.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, val]) => ({ day, amount: val.amount, count: val.count }));

  // Audit logs
  const recentLogs: LiveAuditLogItem[] = logsRaw
    .map((l) => ({
      id: String(l.id || ''),
      actorName: String(l.actorName || 'مستخدم'),
      actorRole: String(l.actorRole || ''),
      action: String(l.action || ''),
      targetType: String(l.targetType || ''),
      targetLabel: String(l.targetLabel || '-'),
      severity:
        l.severity === 'warning' || l.severity === 'security' ? l.severity : ('info' as const),
      createdAt: toIsoString(l.createdAt),
    }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 8);

  return {
    tenantId,
    fetchedAt: new Date().toISOString(),
    metrics: {
      networksCount: networks.length,
      routersCount: routers.length,
      routersLiveCount,
      routersDemoCount,
      packagesCount: packages.length,
      cardsCount: cards.length,
      activeOrNewCards: newCards + activeCards,
      usedCards,
      expiredCards,
      subscribersCount: subscribers.length,
      onlineSessionsCount,
      totalConsumedMb,
      totalSalesUsd: Number(totalSalesUsd.toFixed(2)),
      dailySalesUsd: Number(dailySalesUsd.toFixed(2)),
      salesCount: sales.length,
      demoSalesCount,
      realSalesCount,
    },
    salesByDay,
    cardBreakdown,
    routers,
    recentLogs,
    restrictedCollections,
    errors,
  };
}

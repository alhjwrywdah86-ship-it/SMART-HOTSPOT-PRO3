import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  Plus,
  Power,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { useFirebase } from '../../context/FirebaseContext';
import { listCloudRouters, type CloudRouter } from '../../services/tenantNetworkRouterService';
import {
  createCloudWireGuardPeer,
  DEFAULT_HUB_CONFIG,
  deleteCloudWireGuardPeer,
  getCloudWireGuardHubConfig,
  listCloudWireGuardPeers,
  saveCloudWireGuardHubConfig,
  toggleCloudWireGuardPeer,
  updateCloudWireGuardPeerTelemetry,
  type CloudWireGuardHubConfig,
  type CloudWireGuardPeer,
  type WireGuardPeerStatus,
} from '../../services/wireguardService';
import {
  allocateNextTunnelIp,
  classifyHandshakeStatus,
  formatBytes,
  formatHandshakeAgeAr,
  isValidWireGuardPublicKey,
  maskPublicKey,
  parseCidr,
  validateCustomTunnelIp,
} from '../../utils/wireguardIpam';
import { CloudModeBar, type ViewDataMode } from '../ui/CloudModeBar';
import { EmptyBlock, MetricTile, PageHeading } from '../ui/SectionPrimitives';

type ActiveTab = 'peers' | 'hub' | 'template';

interface ServerHubStatus {
  hubStatus: 'NOT_CONFIGURED' | 'REACHABLE' | 'UNREACHABLE';
  configured: boolean;
  runtimeMode: string;
  message: string;
  missingRequirements: string[];
  checkedAt?: string;
}

const DEMO_PEERS_STORAGE_KEY = 'smart_hotspot_pro_wg_demo_peers_v1';
const DEMO_HUB_STORAGE_KEY = 'smart_hotspot_pro_wg_demo_hub_v1';

const STATUS_META: Record<WireGuardPeerStatus, { label: string; className: string }> = {
  connected: { label: 'متصل فعلياً', className: 'text-emerald-400' },
  stale: { label: 'اتصال قديم (Stale)', className: 'text-amber-300' },
  active_no_handshake: { label: 'بانتظار Handshake', className: 'text-[#E5C558]' },
  pending_hub: { label: 'بانتظار ربط VPS', className: 'text-[#A1A1AA]' },
  disconnected: { label: 'غير متصل', className: 'text-rose-400' },
  disabled: { label: 'معطّل', className: 'text-[#71717A]' },
};

function loadDemoPeers(): CloudWireGuardPeer[] {
  try {
    const raw = localStorage.getItem(DEMO_PEERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveDemoPeers(peers: CloudWireGuardPeer[]): void {
  try {
    localStorage.setItem(DEMO_PEERS_STORAGE_KEY, JSON.stringify(peers));
  } catch {
    // ignore quota errors in demo storage
  }
}

function loadDemoHub(): CloudWireGuardHubConfig {
  try {
    const raw = localStorage.getItem(DEMO_HUB_STORAGE_KEY);
    if (!raw) return DEFAULT_HUB_CONFIG;
    return { ...DEFAULT_HUB_CONFIG, ...JSON.parse(raw), hubStatus: 'NOT_CONFIGURED' };
  } catch {
    return DEFAULT_HUB_CONFIG;
  }
}

function downloadTextFile(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const WireGuardView: React.FC = () => {
  const { session, scopedRouters, hasPermission, setActiveRoute, notify } = useAppState();
  const { user, authReady, isSuperAdmin, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [activeTab, setActiveTab] = useState<ActiveTab>('peers');

  const [cloudRouters, setCloudRouters] = useState<CloudRouter[]>([]);
  const [peers, setPeers] = useState<CloudWireGuardPeer[]>([]);
  const [hubConfig, setHubConfig] = useState<CloudWireGuardHubConfig>(DEFAULT_HUB_CONFIG);
  const [hubDraft, setHubDraft] = useState<CloudWireGuardHubConfig>(DEFAULT_HUB_CONFIG);
  const [serverHubStatus, setServerHubStatus] = useState<ServerHubStatus | null>(null);

  const [loading, setLoading] = useState(false);
  const [checkingHub, setCheckingHub] = useState(false);
  const [savingPeer, setSavingPeer] = useState(false);
  const [busyPeerId, setBusyPeerId] = useState<string | null>(null);
  const [savingHub, setSavingHub] = useState(false);
  const [syncingTelemetry, setSyncingTelemetry] = useState(false);
  const [showAddForm, setShowAddForm] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // نافذة ومحتوى قالب RouterOS v7
  const [templateScript, setTemplateScript] = useState('');
  const [templatePeerId, setTemplatePeerId] = useState('');
  const [templateOpts, setTemplateOpts] = useState({
    routerName: 'Core-Router-01',
    routerTunnelIp: '10.200.1.10',
    enableRestApi: true,
    enableApiSsl: true,
  });
  const [wgModal, setWgModal] = useState<{ title: string; filename: string; script: string } | null>(null);

  // نموذج إضافة Peer
  const [peerForm, setPeerForm] = useState({
    routerId: '',
    routerName: '',
    publicKey: '',
    tunnelIp: '',
    persistentKeepalive: 25,
    notes: '',
  });

  useEffect(() => {
    if (!picked && authReady) {
      setMode(user && cloudTenants.length > 0 ? 'cloud' : 'demo');
    }
  }, [authReady, cloudTenants.length, picked, user]);

  useEffect(() => {
    if (cloudTenants.length === 0) {
      setSelectedTenantId('');
      setCloudRouters([]);
      return;
    }
    if (!selectedTenantId || !cloudTenants.some((t) => t.id === selectedTenantId)) {
      setSelectedTenantId(cloudTenants[0].id);
    }
  }, [cloudTenants, selectedTenantId]);

  const checkServerHubStatus = useCallback(async () => {
    setCheckingHub(true);
    try {
      const res = await fetch('/api/wireguard/hub-status');
      const data = await res.json();
      if (res.ok && data.ok) {
        setServerHubStatus({
          hubStatus: data.hubStatus || 'NOT_CONFIGURED',
          configured: Boolean(data.configured),
          runtimeMode: data.runtimeMode || 'DEMO_MODE',
          message: data.message || '',
          missingRequirements: Array.isArray(data.missingRequirements) ? data.missingRequirements : [],
          checkedAt: data.checkedAt,
        });
      }
    } catch {
      setServerHubStatus({
        hubStatus: 'NOT_CONFIGURED',
        configured: false,
        runtimeMode: 'DEMO_MODE',
        message: 'تعذّر قراءة حالة خادم WireGuard من الخادم الخلفي.',
        missingRequirements: [],
      });
    } finally {
      setCheckingHub(false);
    }
  }, []);

  useEffect(() => {
    checkServerHubStatus();
  }, [checkServerHubStatus]);

  const fetchCloudData = useCallback(
    async (tenantId: string) => {
      if (!tenantId) return;
      setLoading(true);
      try {
        const [hub, peerList, routerList] = await Promise.all([
          getCloudWireGuardHubConfig(),
          listCloudWireGuardPeers(tenantId),
          listCloudRouters(tenantId),
        ]);
        const resolvedHub = hub || DEFAULT_HUB_CONFIG;
        setHubConfig(resolvedHub);
        setHubDraft(resolvedHub);
        setPeers(peerList);
        setCloudRouters(routerList);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر تحميل بيانات أنفاق WireGuard.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    if (mode === 'cloud') {
      if (user && selectedTenantId) {
        fetchCloudData(selectedTenantId);
      } else {
        setPeers([]);
        setCloudRouters([]);
      }
    } else {
      const demoHub = loadDemoHub();
      setHubConfig(demoHub);
      setHubDraft(demoHub);
      setPeers(loadDemoPeers());
    }
  }, [fetchCloudData, mode, selectedTenantId, user]);

  const tenantPeers = useMemo(() => {
    if (mode === 'cloud') return peers;
    const scopeId = session.tenantId || 'tenant_alpha';
    return peers.filter((p) => p.tenantId === scopeId);
  }, [mode, peers, session.tenantId]);

  const filteredPeers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return tenantPeers;
    return tenantPeers.filter(
      (p) =>
        p.routerName.toLowerCase().includes(q) ||
        p.tunnelIp.includes(q) ||
        p.publicKey.toLowerCase().includes(q) ||
        p.notes.toLowerCase().includes(q)
    );
  }, [searchQuery, tenantPeers]);

  const cidrInfo = useMemo(() => parseCidr(hubConfig.tunnelCidr), [hubConfig.tunnelCidr]);
  const hubConfiguredLive = Boolean(serverHubStatus?.configured && serverHubStatus.hubStatus === 'REACHABLE');

  const stats = useMemo(() => {
    const total = tenantPeers.length;
    const connected = tenantPeers.filter(
      (p) =>
        p.enabled &&
        classifyHandshakeStatus(p.enabled, hubConfiguredLive, p.lastHandshakeAt) === 'connected'
    ).length;
    const disconnected = Math.max(0, total - connected);
    const usable = cidrInfo?.usableCount ?? 0;
    const availableIps = Math.max(0, usable - total);
    return { total, connected, disconnected, usable, availableIps };
  }, [cidrInfo, hubConfiguredLive, tenantPeers]);

  const suggestedNextIp = useMemo(
    () =>
      allocateNextTunnelIp(
        hubConfig.tunnelCidr,
        hubConfig.hubIp,
        tenantPeers.map((p) => p.tunnelIp)
      ) || '',
    [hubConfig.hubIp, hubConfig.tunnelCidr, tenantPeers]
  );

  useEffect(() => {
    if (showAddForm && !peerForm.tunnelIp && suggestedNextIp) {
      setPeerForm((prev) => ({ ...prev, tunnelIp: suggestedNextIp }));
    }
  }, [peerForm.tunnelIp, showAddForm, suggestedNextIp]);

  const availableRouters = useMemo(
    () =>
      mode === 'cloud'
        ? cloudRouters.map((r) => ({ id: r.id, name: r.name }))
        : scopedRouters.map((r) => ({ id: r.id, name: r.name })),
    [cloudRouters, mode, scopedRouters]
  );

  const realMutationsBlocked = mode === 'cloud' && !hubConfiguredLive;

  const canManagePeers =
    mode === 'cloud'
      ? Boolean(user && selectedTenantId && hubConfiguredLive)
      : session.role === 'super_admin' || session.role === 'tenant_admin' || hasPermission('routers:manage');

  const canEditHub = mode === 'cloud' ? Boolean(user && isSuperAdmin) : session.role === 'super_admin';

  const generateTemplate = useCallback(
    async (params: {
      routerName: string;
      routerTunnelIp: string;
      enableRestApi?: boolean;
      enableApiSsl?: boolean;
    }): Promise<string | null> => {
      try {
        const res = await fetch('/api/mikrotik/wireguard-template', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            routerName: params.routerName,
            tunnelSubnet: hubConfig.tunnelCidr,
            routerTunnelIp: params.routerTunnelIp,
            hubTunnelIp: hubConfig.hubIp,
            serverPublicKey: hubConfig.serverPublicKey,
            endpointAddress: hubConfig.endpointHost,
            endpointPort: hubConfig.endpointPort,
            interfaceName: hubConfig.interfaceName,
            tlsCertName: hubConfig.tlsCertName,
            persistentKeepalive: 25,
            enableRestApi: params.enableRestApi ?? true,
            enableApiSsl: params.enableApiSsl ?? true,
          }),
        });
        const data = await res.json();
        if (res.ok && data.ok) {
          return data.script;
        }
        notify(data.error || 'تعذّر توليد قالب RouterOS v7.', 'error');
        return null;
      } catch {
        notify('تعذّر التواصل مع الخادم لتوليد قالب WireGuard.', 'error');
        return null;
      }
    },
    [hubConfig, notify]
  );

  const handleOpenPeerTemplate = async (peer: CloudWireGuardPeer) => {
    const script = await generateTemplate({
      routerName: peer.routerName,
      routerTunnelIp: peer.tunnelIp,
    });
    if (script) {
      const safeName = peer.routerName.replace(/[^a-zA-Z0-9_-]/g, '_');
      setWgModal({
        title: `سكربت RouterOS v7 — ${peer.routerName} (${peer.tunnelIp})`,
        filename: `wg-${safeName}.rsc`,
        script,
      });
    }
  };

  const handleBuildPreviewTemplate = async () => {
    const script = await generateTemplate(templateOpts);
    if (script) setTemplateScript(script);
  };

  useEffect(() => {
    if (activeTab === 'template' && !templateScript) {
      const first = tenantPeers[0];
      if (first) {
        setTemplatePeerId(first.id);
        setTemplateOpts((prev) => ({
          ...prev,
          routerName: first.routerName,
          routerTunnelIp: first.tunnelIp,
        }));
      }
      void generateTemplate({
        routerName: first?.routerName || templateOpts.routerName,
        routerTunnelIp: first?.tunnelIp || suggestedNextIp || templateOpts.routerTunnelIp,
      }).then((s) => {
        if (s) setTemplateScript(s);
      });
    }
  }, [activeTab, generateTemplate, suggestedNextIp, templateOpts.routerName, templateOpts.routerTunnelIp, templateScript, tenantPeers]);

  const callWireGuardHubAction = useCallback(
    async (payload: Record<string, unknown>): Promise<{
      confirmed: boolean;
      status: number;
      hubStatus?: string;
      message: string;
      telemetry?: Array<{
        publicKey?: string;
        lastHandshakeAt?: string | null;
        rxBytes?: number;
        txBytes?: number;
        endpointSeen?: string;
      }>;
    }> => {
      if (!user) {
        return {
          confirmed: false,
          status: 401,
          message: 'يجب تسجيل الدخول بحساب Google أولاً لتنفيذ عمليات خادم WireGuard.',
        };
      }
      const idToken = await user.getIdToken();
      const res = await fetch('/api/wireguard/hub-action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify(payload),
      });
      let data: Record<string, unknown> = {};
      try {
        data = (await res.json()) as Record<string, unknown>;
      } catch {
        data = {};
      }
      const hubStatus = typeof data.hubStatus === 'string' ? data.hubStatus : undefined;
      const msg =
        typeof data.message === 'string'
          ? data.message
          : typeof data.error === 'string'
          ? data.error
          : 'تعذّر تنفيذ الطلب على خادم WireGuard.';

      if (res.status === 503 || hubStatus === 'NOT_CONFIGURED') {
        return {
          confirmed: false,
          status: 503,
          hubStatus: 'NOT_CONFIGURED',
          message: msg || 'خادم WireGuard الخارجي غير مهيأ بعد (NOT_CONFIGURED).',
        };
      }

      if (!res.ok || data.ok !== true || hubStatus !== 'REACHABLE') {
        return {
          confirmed: false,
          status: res.status,
          hubStatus,
          message: msg,
        };
      }

      return {
        confirmed: true,
        status: res.status,
        hubStatus,
        message: msg,
        telemetry: Array.isArray(data.telemetry) ? data.telemetry : undefined,
      };
    },
    [user]
  );

  const handleAddPeer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPeer) return;

    const targetIp = peerForm.tunnelIp.trim() || suggestedNextIp;
    const cleanPubKey = peerForm.publicKey.trim();
    const cleanName = peerForm.routerName.trim();

    if (cleanName.length < 2) {
      notify('يرجى إدخال اسم الراوتر (حرفين على الأقل).', 'warning');
      return;
    }
    if (!isValidWireGuardPublicKey(cleanPubKey)) {
      notify('المفتاح العام (Public Key) غير صالح: يجب أن يكون 44 محرف Base64 ينتهي بـ =.', 'error');
      return;
    }
    const ipCheck = validateCustomTunnelIp(
      targetIp,
      hubConfig.tunnelCidr,
      hubConfig.hubIp,
      tenantPeers.map((p) => p.tunnelIp)
    );
    if (!ipCheck.valid) {
      notify(ipCheck.reason || 'عنوان النفق غير صالح.', 'error');
      return;
    }

    if (mode === 'cloud') {
      if (!user || !selectedTenantId) {
        notify('يرجى تسجيل الدخول واختيار المستأجر أولاً.', 'warning');
        return;
      }
      if (!hubConfiguredLive) {
        notify(
          'تم منع الإضافة الحقيقية: إعداد خادم WireGuard الخارجي (VPS) مطلوب أولاً عبر WIREGUARD_HUB_URL و WIREGUARD_HUB_API_TOKEN (503 · NOT_CONFIGURED).',
          'warning'
        );
        return;
      }

      setSavingPeer(true);
      try {
        const peerId = `wg_${Date.now().toString(36)}`;
        // 1. إرسال sync_peer إلى الخادم الوسيط أولاً — لا يُحفظ في Firestore ولا تُحدّث الواجهة قبل التأكيد
        const syncRes = await callWireGuardHubAction({
          action: 'sync_peer',
          tenantId: selectedTenantId,
          peerId,
          routerName: cleanName,
          publicKey: cleanPubKey,
          tunnelIp: targetIp,
          enabled: true,
          persistentKeepalive: peerForm.persistentKeepalive,
        });

        if (!syncRes.confirmed) {
          notify(syncRes.message, syncRes.status === 503 ? 'warning' : 'error');
          return;
        }

        // 2. بعد تأكيد نجاح الخادم الوسيط فقط، نحفظ السجل في Firestore ونحدّث الواجهة
        const created = await createCloudWireGuardPeer(
          user,
          isSuperAdmin ? 'super_admin' : 'tenant_admin',
          selectedTenantId,
          hubConfig,
          peers,
          {
            peerId,
            initialStatus: 'active_no_handshake',
            routerId: peerForm.routerId || null,
            routerName: cleanName,
            publicKey: cleanPubKey,
            tunnelIp: targetIp,
            persistentKeepalive: peerForm.persistentKeepalive,
            notes: peerForm.notes,
          }
        );
        setPeers((prev) => [created, ...prev]);
        notify('تمت مزامنة وإضافة WireGuard Peer بنجاح بعد تأكيد الخادم الوسيط.', 'success');
        setPeerForm({
          routerId: '',
          routerName: '',
          publicKey: '',
          tunnelIp: '',
          persistentKeepalive: 25,
          notes: '',
        });
        setShowAddForm(false);
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر إضافة WireGuard Peer.', 'error');
      } finally {
        setSavingPeer(false);
      }
      return;
    }

    // وضع المعاينة المحلية (DEMO MODE) — معزول محلياً ولا يدّعي أي عملية حقيقية
    setSavingPeer(true);
    try {
      const scopeId = session.tenantId || 'tenant_alpha';
      if (peers.some((p) => p.tenantId === scopeId && p.publicKey === cleanPubKey)) {
        notify('هذا المفتاح العام مسجل بالفعل لجهاز آخر في الوضع التجريبي.', 'error');
        return;
      }
      const nowIso = new Date().toISOString();
      const created: CloudWireGuardPeer = {
        id: `wg_demo_${Date.now().toString(36)}`,
        tenantId: scopeId,
        routerId: peerForm.routerId || null,
        routerName: cleanName,
        publicKey: cleanPubKey,
        tunnelIp: targetIp,
        allowedAddress: `${targetIp}/32`,
        hubIp: hubConfig.hubIp,
        persistentKeepalive: peerForm.persistentKeepalive,
        enabled: true,
        status: 'pending_hub',
        lastHandshakeAt: null,
        rxBytes: 0,
        txBytes: 0,
        endpointSeen: '',
        notes: peerForm.notes.trim(),
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      const updated = [created, ...peers];
      setPeers(updated);
      saveDemoPeers(updated);
      notify('معاينة محلية (DEMO MODE): تم تسجيل سجل تجريبي فقط دون أي اتصال بخادم WireGuard.', 'success');
      setPeerForm({
        routerId: '',
        routerName: '',
        publicKey: '',
        tunnelIp: '',
        persistentKeepalive: 25,
        notes: '',
      });
      setShowAddForm(false);
    } finally {
      setSavingPeer(false);
    }
  };

  const handleTogglePeer = async (peer: CloudWireGuardPeer) => {
    if (busyPeerId) return;
    const nextEnabled = !peer.enabled;

    if (mode === 'cloud') {
      if (!user || !selectedTenantId) {
        notify('يرجى تسجيل الدخول واختيار المستأجر أولاً.', 'warning');
        return;
      }
      if (!hubConfiguredLive) {
        notify(
          'تم منع التعديل الحقيقي: يجب ربط خادم WireGuard الخارجي (VPS) أولاً (503 · NOT_CONFIGURED).',
          'warning'
        );
        return;
      }

      setBusyPeerId(peer.id);
      try {
        // 1. استدعاء toggle_peer على الخادم الوسيط أولاً
        const toggleRes = await callWireGuardHubAction({
          action: 'toggle_peer',
          tenantId: selectedTenantId,
          peerId: peer.id,
          routerName: peer.routerName,
          publicKey: peer.publicKey,
          tunnelIp: peer.tunnelIp,
          enabled: nextEnabled,
        });

        if (!toggleRes.confirmed) {
          notify(toggleRes.message, toggleRes.status === 503 ? 'warning' : 'error');
          return;
        }

        // 2. بعد تأكيد الخادم الوسيط فقط، نحدّث Firestore ثم الواجهة
        const nextStatus = await toggleCloudWireGuardPeer(
          user,
          isSuperAdmin ? 'super_admin' : 'tenant_admin',
          selectedTenantId,
          peer,
          nextEnabled
        );
        setPeers((prev) =>
          prev.map((p) => (p.id === peer.id ? { ...p, enabled: nextEnabled, status: nextStatus } : p))
        );
        notify(
          nextEnabled
            ? `تم تفعيل Peer (${peer.routerName}) بعد تأكيد الخادم الوسيط.`
            : `تم تعطيل Peer (${peer.routerName}) بعد تأكيد الخادم الوسيط.`,
          'success'
        );
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر تحديث حالة Peer.', 'error');
      } finally {
        setBusyPeerId(null);
      }
      return;
    }

    // وضع المعاينة المحلية (DEMO MODE)
    const updated = peers.map((p) =>
      p.id === peer.id
        ? {
            ...p,
            enabled: nextEnabled,
            status: (nextEnabled ? 'pending_hub' : 'disabled') as WireGuardPeerStatus,
          }
        : p
    );
    setPeers(updated);
    saveDemoPeers(updated);
    notify(
      nextEnabled
        ? `معاينة محلية (DEMO MODE): تم تفعيل السجل التجريبي ${peer.routerName}.`
        : `معاينة محلية (DEMO MODE): تم تعطيل السجل التجريبي ${peer.routerName}.`,
      'success'
    );
  };

  const handleDeletePeer = async (peer: CloudWireGuardPeer) => {
    if (busyPeerId) return;

    if (mode === 'cloud') {
      if (!user || !selectedTenantId) {
        setConfirmDeleteId(null);
        notify('يرجى تسجيل الدخول واختيار المستأجر أولاً.', 'warning');
        return;
      }
      if (!hubConfiguredLive) {
        setConfirmDeleteId(null);
        notify(
          'تم منع الحذف الحقيقي: يجب ربط خادم WireGuard الخارجي (VPS) أولاً (503 · NOT_CONFIGURED).',
          'warning'
        );
        return;
      }

      setBusyPeerId(peer.id);
      try {
        // 1. استدعاء remove_peer على الخادم الوسيط أولاً
        const removeRes = await callWireGuardHubAction({
          action: 'remove_peer',
          tenantId: selectedTenantId,
          peerId: peer.id,
          routerName: peer.routerName,
          publicKey: peer.publicKey,
          tunnelIp: peer.tunnelIp,
        });

        if (!removeRes.confirmed) {
          setConfirmDeleteId(null);
          notify(removeRes.message, removeRes.status === 503 ? 'warning' : 'error');
          return;
        }

        // 2. بعد تأكيد الحذف على الخادم الوسيط فقط، نحذف من Firestore ونحدّث الواجهة
        await deleteCloudWireGuardPeer(
          user,
          isSuperAdmin ? 'super_admin' : 'tenant_admin',
          selectedTenantId,
          peer
        );
        setPeers((prev) => prev.filter((p) => p.id !== peer.id));
        setConfirmDeleteId(null);
        notify(`تم حذف WireGuard Peer (${peer.routerName}) بعد تأكيد الخادم الوسيط.`, 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر حذف Peer.', 'error');
      } finally {
        setBusyPeerId(null);
      }
      return;
    }

    // وضع المعاينة المحلية (DEMO MODE)
    const updated = peers.filter((p) => p.id !== peer.id);
    setPeers(updated);
    saveDemoPeers(updated);
    setConfirmDeleteId(null);
    notify(`معاينة محلية (DEMO MODE): تم حذف السجل التجريبي ${peer.routerName}.`, 'success');
  };

  const handleRefreshTelemetry = async () => {
    if (syncingTelemetry) return;
    if (mode !== 'cloud') {
      notify('وضع المعاينة المحلية (DEMO MODE): لا توجد قراءات Handshake حقيقية بدون خادم WireGuard VPS.', 'warning');
      return;
    }
    if (!user || !selectedTenantId) {
      notify('يجب تسجيل الدخول بحساب Google لقراءة بيانات حالة الأنفاق من الخادم.', 'warning');
      return;
    }

    setSyncingTelemetry(true);
    try {
      const res = await callWireGuardHubAction({
        action: 'telemetry',
        tenantId: selectedTenantId,
        publicKeys: tenantPeers.map((p) => p.publicKey),
      });
      if (!res.confirmed || !Array.isArray(res.telemetry)) {
        notify(res.message, res.status === 503 ? 'warning' : 'error');
        return;
      }

      const telemetryMap = new Map<
        string,
        { lastHandshakeAt: string | null; rxBytes: number; txBytes: number; endpointSeen?: string }
      >();
      for (const item of res.telemetry) {
        if (item.publicKey) {
          telemetryMap.set(item.publicKey, {
            lastHandshakeAt: item.lastHandshakeAt || null,
            rxBytes: Number(item.rxBytes) || 0,
            txBytes: Number(item.txBytes) || 0,
            endpointSeen: item.endpointSeen || '',
          });
        }
      }

      const nextPeers: CloudWireGuardPeer[] = [];
      for (const p of peers) {
        const t = telemetryMap.get(p.publicKey);
        if (!t) {
          nextPeers.push(p);
          continue;
        }
        const status = classifyHandshakeStatus(p.enabled, true, t.lastHandshakeAt);
        await updateCloudWireGuardPeerTelemetry(selectedTenantId, p.id, {
          status,
          ...t,
        });
        nextPeers.push({
          ...p,
          status,
          lastHandshakeAt: t.lastHandshakeAt,
          rxBytes: t.rxBytes,
          txBytes: t.txBytes,
          endpointSeen: t.endpointSeen || '',
        });
      }
      setPeers(nextPeers);
      notify(res.message || 'تم تحديث حالة الأنفاق من خادم WireGuard.', 'success');
    } catch {
      notify('تعذّر التواصل مع نقطة قراءة حالة الأنفاق.', 'error');
    } finally {
      setSyncingTelemetry(false);
    }
  };

  const handleSaveHub = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingHub(true);
    try {
      if (mode === 'cloud' && user && isSuperAdmin) {
        const saved = await saveCloudWireGuardHubConfig(user, hubDraft);
        setHubConfig(saved);
        setHubDraft(saved);
        notify('تم حفظ الإعدادات غير السرية لخادم WireGuard Hub في Firestore.', 'success');
      } else {
        const cidrCheck = parseCidr(hubDraft.tunnelCidr);
        if (!cidrCheck) {
          notify('نطاق النفق (CIDR) غير صالح.', 'error');
          return;
        }
        if (hubDraft.serverPublicKey.trim() && !isValidWireGuardPublicKey(hubDraft.serverPublicKey)) {
          notify('المفتاح العام للخادم غير صالح.', 'error');
          return;
        }
        const saved: CloudWireGuardHubConfig = {
          ...hubDraft,
          tunnelCidr: cidrCheck.cidr,
          hubStatus: 'NOT_CONFIGURED',
          updatedAt: new Date().toISOString(),
        };
        setHubConfig(saved);
        setHubDraft(saved);
        localStorage.setItem(DEMO_HUB_STORAGE_KEY, JSON.stringify(saved));
        notify('تم حفظ إعدادات Hub في الوضع التجريبي (تبقى الحالة NOT_CONFIGURED لحين ربط VPS فعلي).', 'success');
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر حفظ إعدادات الخادم المركزي.', 'error');
    } finally {
      setSavingHub(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeading
        title="إدارة أنفاق WireGuard"
        subtitle="إدارة مركزية لأجهزة MikroTik RouterOS v7 عبر أنفاق WireGuard مع عزل /32، وتخصيص IPAM مانع للتكرار، ومراقبة صادقة لحالة Handshake."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveRoute('routers')}
              className="px-3.5 py-2 rounded-lg border border-[#272730] text-[#D4D4D8] hover:border-[#D4AF37]/40 text-xs cursor-pointer"
            >
              العودة لأجهزة MikroTik
            </button>
            {canManagePeers && activeTab === 'peers' ? (
              <button
                type="button"
                onClick={() => setShowAddForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
              >
                <Plus size={15} />
                إضافة Peer جديد
              </button>
            ) : null}
          </div>
        }
      />

      <CloudModeBar
        mode={mode}
        onModeChange={(next) => {
          setPicked(true);
          setMode(next);
        }}
        cloudTenants={cloudTenants}
        selectedTenantId={selectedTenantId}
        onSelectTenant={setSelectedTenantId}
        loading={loading}
        onRefresh={() => {
          void checkServerHubStatus();
          if (mode === 'cloud' && selectedTenantId) void fetchCloudData(selectedTenantId);
        }}
        signedIn={Boolean(user)}
        onSignIn={signInWithGoogle}
        onOpenCloudSetup={() => setActiveRoute('cloud')}
      />

      {/* Honest Hub Status Banner */}
      <div
        className={`rounded-xl border px-5 py-4 text-xs leading-relaxed flex flex-col md:flex-row md:items-center md:justify-between gap-3 ${
          hubConfiguredLive
            ? 'border-emerald-500/30 bg-[#0F1713]'
            : 'border-[#D4AF37]/30 bg-[#16140F]'
        }`}
      >
        <div className="flex items-start gap-2.5">
          <ShieldCheck
            size={16}
            className={`shrink-0 mt-0.5 ${hubConfiguredLive ? 'text-emerald-400' : 'text-[#E5C558]'}`}
          />
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 font-medium text-[#F4F4F5]">
              <span>حالة خادم WireGuard المركزي:</span>
              <span
                className={`font-mono ${
                  hubConfiguredLive ? 'text-emerald-400' : 'text-[#E5C558]'
                }`}
              >
                {serverHubStatus?.hubStatus || 'NOT_CONFIGURED'}
              </span>
              <span aria-hidden="true" className="text-[#52525B]">·</span>
              <span className="font-mono text-[#A1A1AA]">
                {serverHubStatus?.runtimeMode || 'DEMO_MODE'}
              </span>
            </div>
            <p className="text-[#D4D4D8]">
              {serverHubStatus?.message ||
                'لا يوجد خادم WireGuard VPS مرتبط حالياً. لا تُخزّن أي مفاتيح خاصة في Firestore أو المتصفح، ولا يعرض النظام اتصالات وهمية.'}
            </p>
            {realMutationsBlocked ? (
              <p className="text-[#E5C558]">
                تم تعطيل عمليات إضافة وحذف وتعديل WireGuard Peers الحقيقية مؤقتاً حتى ضبط{' '}
                <span className="font-mono">WIREGUARD_HUB_URL</span> و{' '}
                <span className="font-mono">WIREGUARD_HUB_API_TOKEN</span> لخادم VPS خارجي فعلي. يبقى الوضع التجريبي (Demo Mode) متاحاً للمعاينة دون تأثير حقيقي.
              </p>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          disabled={checkingHub}
          onClick={checkServerHubStatus}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#272730] bg-[#111115] text-[#F4F4F5] hover:border-[#D4AF37]/40 text-xs shrink-0 cursor-pointer disabled:opacity-60"
        >
          <RefreshCw size={13} className={checkingHub ? 'animate-spin' : ''} />
          فحص حالة Hub
        </button>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricTile
          label="إجمالي الأنفاق (Peers)"
          value={stats.total}
          detail={`ضمن نطاق ${hubConfig.tunnelCidr}`}
        />
        <MetricTile
          label="الأجهزة المتصلة فعلياً"
          value={stats.connected}
          detail={hubConfiguredLive ? 'Handshake خلال آخر 3 دقائق' : 'يتطلب ربط VPS خارجي'}
          accent={stats.connected > 0}
        />
        <MetricTile
          label="الأجهزة غير المتصلة"
          value={stats.disconnected}
          detail="تشمل بانتظار Hub والمعطّلة"
        />
        <MetricTile
          label="العناوين المتاحة (IPAM)"
          value={stats.availableIps.toLocaleString('en-US')}
          detail={`من أصل ${stats.usable.toLocaleString('en-US')} عنوان متاح`}
        />
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[#272730]">
        <button
          type="button"
          onClick={() => setActiveTab('peers')}
          className={`px-4 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
            activeTab === 'peers'
              ? 'border-[#D4AF37] text-[#E5C558]'
              : 'border-transparent text-[#A1A1AA] hover:text-[#F4F4F5]'
          }`}
        >
          الأنفاق والأجهزة ({tenantPeers.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('hub')}
          className={`px-4 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
            activeTab === 'hub'
              ? 'border-[#D4AF37] text-[#E5C558]'
              : 'border-transparent text-[#A1A1AA] hover:text-[#F4F4F5]'
          }`}
        >
          إعدادات الخادم المركزي (Hub)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('template')}
          className={`px-4 py-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
            activeTab === 'template'
              ? 'border-[#D4AF37] text-[#E5C558]'
              : 'border-transparent text-[#A1A1AA] hover:text-[#F4F4F5]'
          }`}
        >
          قالب RouterOS v7 المحصّن
        </button>
      </div>

      {/* TAB 1: Peers */}
      {activeTab === 'peers' ? (
        <div className="space-y-4">
          {showAddForm && canManagePeers ? (
            <form
              onSubmit={handleAddPeer}
              className="rounded-xl border border-[#D4AF37]/30 bg-[#111115] p-6 space-y-4"
            >
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[#F4F4F5]">تسجيل WireGuard Peer جديد</h2>
                <p className="text-xs text-[#A1A1AA]">
                  أدخل المفتاح العام فقط (Public Key) الناتج عن أمر{' '}
                  <span className="font-mono text-[#E5C558]">/interface wireguard print</span> في RouterOS v7. لا تُدخل أي مفتاح خاص هنا أبداً.
                </p>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <label className="space-y-1">
                  <span className="text-[#A1A1AA]">ربط بجهاز MikroTik حالي (اختياري)</span>
                  <select
                    value={peerForm.routerId}
                    onChange={(e) => {
                      const rid = e.target.value;
                      const found = availableRouters.find((r) => r.id === rid);
                      setPeerForm((prev) => ({
                        ...prev,
                        routerId: rid,
                        routerName: found ? found.name : prev.routerName,
                      }));
                    }}
                    className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                  >
                    <option value="">— تسجيل مستقل بدون ربط —</option>
                    {availableRouters.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1">
                  <span className="text-[#A1A1AA]">اسم الجهاز</span>
                  <input
                    required
                    value={peerForm.routerName}
                    onChange={(e) => setPeerForm({ ...peerForm, routerName: e.target.value })}
                    placeholder="مثال: Core-Branch-01"
                    className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#A1A1AA]">
                    عنوان النفق الفريد (مقترح تلقائياً: {suggestedNextIp || 'ممتلئ'})
                  </span>
                  <input
                    required
                    dir="ltr"
                    value={peerForm.tunnelIp}
                    onChange={(e) => setPeerForm({ ...peerForm, tunnelIp: e.target.value })}
                    placeholder={suggestedNextIp || '10.200.1.10'}
                    className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono tabular-nums"
                  />
                </label>

                <label className="space-y-1 md:col-span-2">
                  <span className="text-[#A1A1AA]">المفتاح العام للراوتر (Public Key — 44 محرف Base64)</span>
                  <input
                    required
                    dir="ltr"
                    value={peerForm.publicKey}
                    onChange={(e) => setPeerForm({ ...peerForm, publicKey: e.target.value })}
                    placeholder="مثال: aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789+/abcde="
                    autoComplete="off"
                    className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
                  />
                </label>

                <label className="space-y-1">
                  <span className="text-[#A1A1AA]">Keepalive (بالثواني)</span>
                  <input
                    type="number"
                    min={10}
                    max={300}
                    value={peerForm.persistentKeepalive}
                    onChange={(e) =>
                      setPeerForm({ ...peerForm, persistentKeepalive: Number(e.target.value) || 25 })
                    }
                    className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono tabular-nums"
                  />
                </label>

                <label className="space-y-1 md:col-span-3">
                  <span className="text-[#A1A1AA]">ملاحظات (اختياري)</span>
                  <input
                    value={peerForm.notes}
                    onChange={(e) => setPeerForm({ ...peerForm, notes: e.target.value })}
                    placeholder="مثال: فرع المدينة — خط فايبر رئيسي"
                    className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                  />
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-4 py-2 rounded-lg border border-[#272730] text-xs text-[#A1A1AA] cursor-pointer"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={savingPeer}
                  className="px-5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingPeer ? 'جاري التحقق والحفظ...' : 'حفظ Peer مع عزل /32'}
                </button>
              </div>
            </form>
          ) : null}

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <Search size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-[#71717A]" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="بحث بالاسم أو عنوان IP أو المفتاح..."
                className="w-full rounded-lg bg-[#111115] border border-[#272730] pr-9 pl-3 py-2 text-xs text-[#F4F4F5]"
              />
            </div>
            <button
              type="button"
              disabled={syncingTelemetry}
              onClick={handleRefreshTelemetry}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#D4AF37]/40 text-[#E5C558] hover:bg-[#D4AF37]/10 text-xs cursor-pointer disabled:opacity-60"
            >
              <RefreshCw size={13} className={syncingTelemetry ? 'animate-spin' : ''} />
              تحديث حالة Handshake والنقل
            </button>
          </div>

          {mode === 'cloud' && !user ? (
            <EmptyBlock
              title="سجّل دخولك لإدارة أنفاق WireGuard السحابية"
              description="يتم عزل سجلات WireGuard Peers لكل عميل في Cloud Firestore دون تخزين أي مفاتيح خاصة."
            />
          ) : filteredPeers.length === 0 ? (
            <EmptyBlock
              title="لا توجد أنفاق WireGuard مسجلة بعد"
              description="أضف جهاز MikroTik جديداً مع مفتاحه العام ليقوم نظام IPAM بتخصيص عنوان IP فريد (/32) وتوليد سكربت RouterOS v7 المحصّن."
              action={
                canManagePeers ? (
                  <button
                    type="button"
                    onClick={() => setShowAddForm(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
                  >
                    <Plus size={14} />
                    تسجيل أول Peer
                  </button>
                ) : null
              }
            />
          ) : (
            <div className="rounded-xl border border-[#272730] bg-[#111115] overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-right">
                  <thead>
                    <tr className="border-b border-[#272730] text-[#71717A] bg-[#16161C]/60">
                      <th className="py-3 px-4 font-medium">الجهاز</th>
                      <th className="py-3 px-4 font-medium">عنوان النفق (IP /32)</th>
                      <th className="py-3 px-4 font-medium">المفتاح العام</th>
                      <th className="py-3 px-4 font-medium">آخر Handshake</th>
                      <th className="py-3 px-4 font-medium">الاستهلاك (RX / TX)</th>
                      <th className="py-3 px-4 font-medium">الحالة</th>
                      <th className="py-3 px-4 font-medium">إجراءات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#272730]/80">
                    {filteredPeers.map((peer) => {
                      const effectiveStatus = classifyHandshakeStatus(
                        peer.enabled,
                        hubConfiguredLive,
                        peer.lastHandshakeAt
                      );
                      const statusMeta = STATUS_META[effectiveStatus];
                      return (
                        <tr key={peer.id} className="hover:bg-[#16161C]/50">
                          <td className="py-3.5 px-4">
                            <div className="font-medium text-[#F4F4F5]">{peer.routerName}</div>
                            {peer.notes ? (
                              <div className="text-[11px] text-[#71717A] mt-0.5 truncate max-w-[220px]">
                                {peer.notes}
                              </div>
                            ) : null}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-[#E5C558]" dir="ltr">
                            {peer.allowedAddress || `${peer.tunnelIp}/32`}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-[#A1A1AA]" dir="ltr">
                            {maskPublicKey(peer.publicKey)}
                          </td>
                          <td className="py-3.5 px-4 text-[#D4D4D8]">
                            {formatHandshakeAgeAr(peer.lastHandshakeAt)}
                          </td>
                          <td className="py-3.5 px-4 font-mono tabular-nums text-[#A1A1AA]" dir="ltr">
                            {formatBytes(peer.rxBytes)} / {formatBytes(peer.txBytes)}
                          </td>
                          <td className={`py-3.5 px-4 font-medium ${statusMeta.className}`}>
                            {statusMeta.label}
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenPeerTemplate(peer)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#272730] text-[#D4D4D8] hover:border-[#D4AF37]/40 cursor-pointer"
                                title="سكربت RouterOS v7"
                              >
                                <Terminal size={12} />
                                سكربت
                              </button>
                              {canManagePeers ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyPeerId === peer.id}
                                    onClick={() => handleTogglePeer(peer)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#272730] text-[#D4D4D8] hover:border-[#D4AF37]/40 cursor-pointer disabled:opacity-50"
                                    title={peer.enabled ? 'تعطيل Peer' : 'تفعيل Peer'}
                                  >
                                    <Power size={12} />
                                    {busyPeerId === peer.id ? '...' : peer.enabled ? 'تعطيل' : 'تفعيل'}
                                  </button>
                                  {confirmDeleteId === peer.id ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={busyPeerId === peer.id}
                                        onClick={() => handleDeletePeer(peer)}
                                        className="px-2.5 py-1.5 rounded-md bg-rose-600 text-white font-medium cursor-pointer disabled:opacity-50"
                                      >
                                        {busyPeerId === peer.id ? 'جاري...' : 'تأكيد الحذف'}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyPeerId === peer.id}
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="px-2 py-1.5 rounded-md border border-[#272730] text-[#A1A1AA] cursor-pointer disabled:opacity-50"
                                      >
                                        إلغاء
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={busyPeerId === peer.id}
                                      onClick={() => setConfirmDeleteId(peer.id)}
                                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-md border border-[#272730] text-rose-400 hover:border-rose-500/40 cursor-pointer disabled:opacity-50"
                                      title="حذف Peer"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  )}
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 2: Central Hub Settings */}
      {activeTab === 'hub' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleSaveHub}
            className="lg:col-span-2 rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-5"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[#F4F4F5] flex items-center gap-2">
                  <Server size={16} className="text-[#D4AF37]" />
                  إعدادات خادم WireGuard المركزي (VPS Hub)
                </h2>
                <p className="text-xs text-[#A1A1AA]">
                  بيانات الربط غير السرية فقط. يُضبط رمز المصادقة{' '}
                  <span className="font-mono text-[#E5C558]">WIREGUARD_HUB_API_TOKEN</span> حصرياً في متغيرات بيئة الخادم.
                </p>
              </div>
              <span className="font-mono text-xs text-[#E5C558] shrink-0">{hubConfig.hubStatus}</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">اسم الخادم المركزي</span>
                <input
                  disabled={!canEditHub}
                  value={hubDraft.hubName}
                  onChange={(e) => setHubDraft({ ...hubDraft, hubName: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] disabled:opacity-60"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#A1A1AA]">اسم واجهة WireGuard</span>
                <input
                  disabled={!canEditHub}
                  dir="ltr"
                  value={hubDraft.interfaceName}
                  onChange={(e) => setHubDraft({ ...hubDraft, interfaceName: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono disabled:opacity-60"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#A1A1AA]">عنوان الخادم العام (Endpoint Domain / IP)</span>
                <input
                  disabled={!canEditHub}
                  dir="ltr"
                  value={hubDraft.endpointHost}
                  onChange={(e) => setHubDraft({ ...hubDraft, endpointHost: e.target.value })}
                  placeholder="مثال: wg.example.com"
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono disabled:opacity-60"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#A1A1AA]">منفذ UDP</span>
                <input
                  disabled={!canEditHub}
                  type="number"
                  min={1}
                  max={65535}
                  value={hubDraft.endpointPort}
                  onChange={(e) =>
                    setHubDraft({ ...hubDraft, endpointPort: Number(e.target.value) || 51820 })
                  }
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono tabular-nums disabled:opacity-60"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#A1A1AA]">نطاق النفق الخاص (CIDR) — يدعم /24 أو /16</span>
                <input
                  disabled={!canEditHub}
                  dir="ltr"
                  value={hubDraft.tunnelCidr}
                  onChange={(e) => setHubDraft({ ...hubDraft, tunnelCidr: e.target.value })}
                  placeholder="10.200.1.0/24"
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono tabular-nums disabled:opacity-60"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#A1A1AA]">عنوان الخادم داخل النفق (Hub IP)</span>
                <input
                  disabled={!canEditHub}
                  dir="ltr"
                  value={hubDraft.hubIp}
                  onChange={(e) => setHubDraft({ ...hubDraft, hubIp: e.target.value })}
                  placeholder="10.200.1.1"
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono tabular-nums disabled:opacity-60"
                />
              </label>

              <label className="space-y-1 md:col-span-2">
                <span className="text-[#A1A1AA]">المفتاح العام لخادم WireGuard (Public Key فقط)</span>
                <input
                  disabled={!canEditHub}
                  dir="ltr"
                  value={hubDraft.serverPublicKey}
                  onChange={(e) => setHubDraft({ ...hubDraft, serverPublicKey: e.target.value })}
                  placeholder="يُضاف بعد إعداد خادم VPS الخارجي"
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono disabled:opacity-60"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#A1A1AA]">اسم شهادة TLS في RouterOS v7</span>
                <input
                  disabled={!canEditHub}
                  dir="ltr"
                  value={hubDraft.tlsCertName}
                  onChange={(e) => setHubDraft({ ...hubDraft, tlsCertName: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono disabled:opacity-60"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#A1A1AA]">ملاحظات</span>
                <input
                  disabled={!canEditHub}
                  value={hubDraft.notes}
                  onChange={(e) => setHubDraft({ ...hubDraft, notes: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] disabled:opacity-60"
                />
              </label>
            </div>

            {canEditHub ? (
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingHub}
                  className="px-5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  {savingHub ? 'جاري الحفظ...' : 'حفظ إعدادات الخادم المركزي'}
                </button>
              </div>
            ) : (
              <div className="text-xs text-[#71717A]">
                تعديل إعدادات الخادم المركزي محصور بمالك النظام (Super Admin) فقط.
              </div>
            )}
          </form>

          <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4 text-xs">
            <h3 className="text-sm font-semibold text-[#F4F4F5]">متطلبات ربط خادم VPS الخارجي</h3>
            <ul className="space-y-2.5 text-[#A1A1AA] leading-relaxed list-disc pr-4">
              {(serverHubStatus?.missingRequirements.length
                ? serverHubStatus.missingRequirements
                : [
                    'خادم Linux VPS بعنوان IP عام ثابت وتشغيل WireGuard على UDP 51820.',
                    'وكيل HTTPS آمن لإضافة/حذف Peers وقراءة wg show dump.',
                    'ضبط WIREGUARD_HUB_URL و WIREGUARD_HUB_API_TOKEN في بيئة الخادم.',
                    'تفعيل عزل /32 لمنع اتصال أي راوتر بآخر.',
                  ]
              ).map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
            <div className="pt-3 border-t border-[#272730] space-y-1.5 text-[#71717A]">
              <div>
                المتغيرات المطلوبة على الخادم (بدون <span className="font-mono">VITE_</span>):
              </div>
              <div dir="ltr" className="font-mono text-[11px] text-[#E5C558] bg-[#0A0A0C] border border-[#272730] rounded-lg p-3 space-y-1">
                <div>WIREGUARD_HUB_URL=https://wg-api.yourdomain.com</div>
                <div>WIREGUARD_HUB_API_TOKEN=&lt;strong-random-token&gt;</div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* TAB 3: RouterOS v7 Hardened Template */}
      {activeTab === 'template' ? (
        <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 flex-1 text-xs">
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">اختيار جهاز مسجل</span>
                <select
                  value={templatePeerId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setTemplatePeerId(pid);
                    const found = tenantPeers.find((p) => p.id === pid);
                    if (found) {
                      setTemplateOpts((prev) => ({
                        ...prev,
                        routerName: found.routerName,
                        routerTunnelIp: found.tunnelIp,
                      }));
                    }
                  }}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-xs text-[#F4F4F5]"
                >
                  <option value="">— تخصيص يدوي —</option>
                  {tenantPeers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.routerName} ({p.tunnelIp})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[#A1A1AA]">اسم الجهاز</span>
                <input
                  value={templateOpts.routerName}
                  onChange={(e) => setTemplateOpts({ ...templateOpts, routerName: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-xs text-[#F4F4F5]"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[#A1A1AA]">عنوان النفق IP</span>
                <input
                  dir="ltr"
                  value={templateOpts.routerTunnelIp}
                  onChange={(e) => setTemplateOpts({ ...templateOpts, routerTunnelIp: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-xs text-[#F4F4F5] font-mono"
                />
              </label>

              <div className="flex items-end gap-3 pb-1.5 text-xs text-[#D4D4D8]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={templateOpts.enableRestApi}
                    onChange={(e) =>
                      setTemplateOpts({ ...templateOpts, enableRestApi: e.target.checked })
                    }
                  />
                  REST 443
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={templateOpts.enableApiSsl}
                    onChange={(e) =>
                      setTemplateOpts({ ...templateOpts, enableApiSsl: e.target.checked })
                    }
                  />
                  API-SSL 8729
                </label>
              </div>
            </div>

            <button
              type="button"
              onClick={handleBuildPreviewTemplate}
              className="px-4 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer shrink-0"
            >
              تحديث القالب
            </button>
          </div>

          <pre
            dir="ltr"
            className="rounded-lg bg-[#0A0A0C] border border-[#272730] p-4 text-[11px] text-emerald-300 overflow-x-auto leading-relaxed font-mono max-h-[460px]"
          >
            {templateScript || '# اضغط "تحديث القالب" لتوليد سكربت RouterOS v7 المحصّن.'}
          </pre>

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              disabled={!templateScript}
              onClick={() => {
                downloadTextFile(
                  `wg-${templateOpts.routerName.replace(/[^a-zA-Z0-9_-]/g, '_')}.rsc`,
                  templateScript
                );
                notify('تم تنزيل ملف السكربت (.rsc).', 'success');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#272730] text-[#F4F4F5] hover:border-[#D4AF37]/40 text-xs cursor-pointer disabled:opacity-50"
            >
              <Download size={13} />
              تنزيل ملف .rsc
            </button>
            <button
              type="button"
              disabled={!templateScript}
              onClick={() => {
                navigator.clipboard?.writeText(templateScript);
                notify('تم نسخ قالب RouterOS v7 المحصّن.', 'success');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Copy size={13} />
              نسخ القالب
            </button>
          </div>
        </div>
      ) : null}

      {/* Modal: Per-Peer RouterOS v7 Script */}
      {wgModal ? (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="bg-[#111115] border border-[#272730] rounded-xl max-w-2xl w-full p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-base font-semibold text-[#F4F4F5]">{wgModal.title}</h3>
              <button
                type="button"
                onClick={() => setWgModal(null)}
                className="text-xs text-[#A1A1AA] hover:text-[#F4F4F5] cursor-pointer"
              >
                إغلاق
              </button>
            </div>
            <pre
              dir="ltr"
              className="rounded-lg bg-[#0A0A0C] border border-[#272730] p-4 text-[11px] text-emerald-300 overflow-x-auto leading-relaxed font-mono max-h-[420px]"
            >
              {wgModal.script}
            </pre>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  downloadTextFile(wgModal.filename, wgModal.script);
                  notify('تم تنزيل ملف السكربت (.rsc).', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-[#272730] text-[#F4F4F5] hover:border-[#D4AF37]/40 text-xs cursor-pointer"
              >
                <Download size={13} />
                تنزيل .rsc
              </button>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(wgModal.script);
                  notify('تم نسخ السكربت إلى الحافظة.', 'success');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#D4AF37] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
              >
                <Copy size={13} />
                نسخ السكربت
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { useAppState } from '../../context/AppStateContext';
import { useFirebase } from '../../context/FirebaseContext';
import { PORTAL_BG_OBSIDIAN_URL } from '../../data/demoStore';
import {
  generateMikroTikExternalLoginHtml,
  listCloudPortalSettings,
  saveCloudPortalSettings,
  type CloudPortalSettings,
} from '../../services/tenantPortalService';
import { sanitizeExternalUrl } from '../../utils/formatters';
import { CloudModeBar, type ViewDataMode } from '../ui/CloudModeBar';
import { BrandEmblem, PageHeading } from '../ui/SectionPrimitives';

export const CaptivePortalView: React.FC = () => {
  const {
    session,
    activePortalSettings,
    scopedNetworks,
    scopedCards,
    updatePortalSettings,
    switchActiveNetwork,
    hasPermission,
    setActiveRoute,
    notify,
  } = useAppState();
  const { user, authReady, cloudTenants, signInWithGoogle } = useFirebase();

  const [mode, setMode] = useState<ViewDataMode>('demo');
  const [picked, setPicked] = useState(false);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [cloudPortalId, setCloudPortalId] = useState<string | null>(null);
  const [cloudNetworkId, setCloudNetworkId] = useState('net_main');
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [saving, setSaving] = useState(false);
  const [externalUrl, setExternalUrl] = useState(() =>
    typeof window !== 'undefined' ? `${window.location.origin}/portal` : 'https://your-domain.example/portal'
  );

  const isSubscriber = session.role === 'subscriber';
  const canCustomize = mode === 'cloud' ? Boolean(user && selectedTenantId) : hasPermission('portal:customize') && !isSubscriber;

  const [form, setForm] = useState({
    displayName: activePortalSettings?.displayName || 'SMART-HOTSPOT-PRO',
    welcomeTitle: activePortalSettings?.welcomeTitle || 'مرحباً بك في الشبكة',
    subtitle: activePortalSettings?.subtitle || 'أدخل رقم الكرت للاتصال بالإنترنت',
    primaryColor: activePortalSettings?.primaryColor || '#D4AF37',
    backgroundStyle: activePortalSettings?.backgroundStyle || ('obsidian_gold' as 'obsidian_gold' | 'carbon_matte' | 'minimal_dark'),
    requirePasswordField: Boolean(activePortalSettings?.requirePasswordField),
    contactPhone: activePortalSettings?.contactPhone || '+000 000 000',
    supportUrl: activePortalSettings?.supportUrl || 'https://example.com/support',
    termsText: activePortalSettings?.termsText || 'الاستخدام مخصص لجهاز واحد وفق شروط الشبكة.',
    instructionsText: activePortalSettings?.instructionsText || 'أدخل رقم الكرت المطبوع واضغط تسجيل الدخول.',
    socialLink: activePortalSettings?.socialLink || 'https://example.com',
  });

  useEffect(() => {
    if (!picked && authReady) {
      setMode(user && cloudTenants.length > 0 ? 'cloud' : 'demo');
    }
  }, [authReady, cloudTenants.length, picked, user]);

  useEffect(() => {
    if (cloudTenants.length > 0 && (!selectedTenantId || !cloudTenants.some((t) => t.id === selectedTenantId))) {
      setSelectedTenantId(cloudTenants[0].id);
    }
  }, [cloudTenants, selectedTenantId]);

  const fetchCloudPortal = useCallback(async (tenantId: string) => {
    if (!tenantId) return;
    setLoadingCloud(true);
    try {
      const list = await listCloudPortalSettings(tenantId);
      if (list.length > 0) {
        const p: CloudPortalSettings = list[0];
        setCloudPortalId(p.id);
        setCloudNetworkId(p.networkId);
        setForm({
          displayName: p.displayName,
          welcomeTitle: p.welcomeTitle,
          subtitle: p.subtitle,
          primaryColor: p.primaryColor,
          backgroundStyle: p.backgroundStyle,
          requirePasswordField: p.requirePasswordField,
          contactPhone: p.contactPhone,
          supportUrl: p.supportUrl,
          termsText: p.termsText,
          instructionsText: p.instructionsText,
          socialLink: p.socialLink,
        });
      } else {
        setCloudPortalId(null);
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'تعذّر قراءة إعدادات البوابة من Firestore.', 'error');
    } finally {
      setLoadingCloud(false);
    }
  }, [notify]);

  useEffect(() => {
    if (mode === 'cloud' && user && selectedTenantId) {
      fetchCloudPortal(selectedTenantId);
    }
  }, [fetchCloudPortal, mode, selectedTenantId, user]);

  useEffect(() => {
    if (mode === 'demo' && activePortalSettings) {
      setForm({
        displayName: activePortalSettings.displayName,
        welcomeTitle: activePortalSettings.welcomeTitle,
        subtitle: activePortalSettings.subtitle,
        primaryColor: activePortalSettings.primaryColor,
        backgroundStyle: activePortalSettings.backgroundStyle,
        requirePasswordField: activePortalSettings.requirePasswordField,
        contactPhone: activePortalSettings.contactPhone,
        supportUrl: activePortalSettings.supportUrl,
        termsText: activePortalSettings.termsText,
        instructionsText: activePortalSettings.instructionsText,
        socialLink: activePortalSettings.socialLink,
      });
    }
  }, [activePortalSettings, mode]);

  const [cardInput, setCardInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [demoSignedIn, setDemoSignedIn] = useState(false);
  const [portalMsg, setPortalMsg] = useState<string | null>(null);

  const handleDemoLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cardInput.trim()) {
      setPortalMsg('يرجى إدخال رقم الكرت للمعاينة.');
      return;
    }
    setDemoSignedIn(true);
    setPortalMsg(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'cloud' && user && selectedTenantId) {
      setSaving(true);
      try {
        const saved = await saveCloudPortalSettings(user, selectedTenantId, cloudPortalId, {
          networkId: cloudNetworkId,
          ...form,
        });
        setCloudPortalId(saved.id);
        notify('تم حفظ إعدادات بوابة الدخول في Cloud Firestore بنجاح.', 'success');
      } catch (err) {
        notify(err instanceof Error ? err.message : 'تعذّر حفظ إعدادات البوابة.', 'error');
      } finally {
        setSaving(false);
      }
      return;
    }
    updatePortalSettings(form);
  };

  const loginHtmlSnippet = generateMikroTikExternalLoginHtml({
    externalPortalUrl: externalUrl,
    tenantId: mode === 'cloud' ? selectedTenantId || 'tenant_main' : session.tenantId || 'tenant_alpha',
    networkId: mode === 'cloud' ? cloudNetworkId : session.activeNetworkId || 'net_main',
    brandName: form.displayName,
  });

  const handleDownloadLoginHtml = () => {
    const blob = new Blob([loginHtmlSnippet], { type: 'text/html;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'login.html';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    notify('تم تنزيل ملف login.html الجاهز للرفع إلى مجلد hotspot في MikroTik.', 'success');
  };

  const sampleCard = scopedCards[0]?.code || 'OFQ-482910';

  return (
    <div className="space-y-6">
      <PageHeading
        title={isSubscriber ? 'بوابة تسجيل الدخول للشبكة' : 'بوابة الدخول (Captive Portal) و External Login'}
        subtitle="واجهة متجاوبة للمشترك قبل الاتصال بالإنترنت، محفوظة في Firestore ومجهزة للتكامل الرسمي مع MikroTik External Login."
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
        loading={loadingCloud}
        onRefresh={() => fetchCloudPortal(selectedTenantId)}
        signedIn={Boolean(user)}
        onSignIn={signInWithGoogle}
        onOpenCloudSetup={() => setActiveRoute('cloud')}
      />

      <div className={`grid grid-cols-1 ${canCustomize ? 'lg:grid-cols-12' : ''} gap-8 items-start`}>
        {canCustomize ? (
          <form
            onSubmit={handleSave}
            className="lg:col-span-6 rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-[#F4F4F5]">
              إعدادات هوية البوابة {mode === 'cloud' ? '(Cloud Firestore)' : '(Demo Mode)'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#A1A1AA]">اسم الشبكة الظاهر للمشترك</span>
                <input
                  value={form.displayName}
                  onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#A1A1AA]">العنوان الترحيبي</span>
                <input
                  value={form.welcomeTitle}
                  onChange={(e) => setForm({ ...form, welcomeTitle: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#A1A1AA]">النص الفرعي</span>
                <input
                  value={form.subtitle}
                  onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">اللون المميز</span>
                <input
                  type="color"
                  value={form.primaryColor}
                  onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                  className="w-full h-10 rounded-lg bg-[#16161C] border border-[#272730] p-1 cursor-pointer"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">خلفية البوابة</span>
                <select
                  value={form.backgroundStyle}
                  onChange={(e) =>
                    setForm({ ...form, backgroundStyle: e.target.value as typeof form.backgroundStyle })
                  }
                  className="w-full h-10 rounded-lg bg-[#16161C] border border-[#272730] px-3 text-xs text-[#F4F4F5]"
                >
                  <option value="obsidian_gold">أسود وألياف ذهبية</option>
                  <option value="carbon_matte">رمادي داكن هادئ</option>
                  <option value="minimal_dark">أسود صافي بسيط</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">رقم التواصل للدعم</span>
                <input
                  value={form.contactPhone}
                  onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5] font-mono"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#A1A1AA]">رابط الدعم</span>
                <input
                  value={form.supportUrl}
                  onChange={(e) => setForm({ ...form, supportUrl: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#A1A1AA]">تعليمات الاتصال</span>
                <textarea
                  rows={2}
                  value={form.instructionsText}
                  onChange={(e) => setForm({ ...form, instructionsText: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="text-[#A1A1AA]">شروط الاستخدام</span>
                <textarea
                  rows={2}
                  value={form.termsText}
                  onChange={(e) => setForm({ ...form, termsText: e.target.value })}
                  className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-sm text-[#F4F4F5]"
                />
              </label>
              <label className="flex items-center gap-2 sm:col-span-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.requirePasswordField}
                  onChange={(e) => setForm({ ...form, requirePasswordField: e.target.checked })}
                  className="accent-[#D4AF37]"
                />
                <span className="text-[#D4D4D8]">إظهار خانة كلمة المرور بجانب رقم الكرت</span>
              </label>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {saving ? 'جاري الحفظ...' : 'حفظ تخصيصات البوابة'}
            </button>
          </form>
        ) : null}

        <div className={`${canCustomize ? 'lg:col-span-6' : 'max-w-md mx-auto w-full'} flex justify-center`}>
          <div className="w-full max-w-[400px] rounded-[28px] border border-[#272730] bg-[#0A0A0C] p-2.5 shadow-2xl">
            <div className="relative rounded-[20px] overflow-hidden min-h-[560px] flex flex-col justify-between p-6 bg-[#0E0E12]">
              {form.backgroundStyle === 'obsidian_gold' ? (
                <>
                  <img
                    src={PORTAL_BG_OBSIDIAN_URL}
                    alt=""
                    aria-hidden="true"
                    referrerPolicy="no-referrer"
                    className="absolute inset-0 w-full h-full object-cover opacity-65"
                  />
                  <div className="absolute inset-0 bg-gradient-to-b from-black/75 via-black/65 to-black/90" />
                </>
              ) : form.backgroundStyle === 'carbon_matte' ? (
                <div className="absolute inset-0 bg-gradient-to-b from-[#17171D] to-[#0A0A0C]" />
              ) : (
                <div className="absolute inset-0 bg-[#0A0A0C]" />
              )}

              <div className="relative z-10 space-y-5">
                <div className="flex items-center justify-between text-[11px] text-[#A1A1AA]">
                  <span>{form.displayName}</span>
                  <span>معاينة تجريبية</span>
                </div>
                <div className="text-center space-y-2 pt-2">
                  <div className="flex justify-center">
                    <BrandEmblem size={48} />
                  </div>
                  <h3 className="text-lg font-semibold text-[#F4F4F5]">{form.welcomeTitle}</h3>
                  <p className="text-xs text-[#D4D4D8] leading-relaxed">{form.subtitle}</p>
                </div>

                {!demoSignedIn ? (
                  <form onSubmit={handleDemoLogin} className="space-y-3 pt-2">
                    {mode === 'demo' && scopedNetworks.length > 1 ? (
                      <select
                        value={session.activeNetworkId || ''}
                        onChange={(e) => switchActiveNetwork(e.target.value)}
                        className="w-full rounded-lg bg-black/60 border border-[#272730] px-3 py-2.5 text-xs text-[#F4F4F5]"
                      >
                        {scopedNetworks.map((n) => (
                          <option key={n.id} value={n.id}>
                            {n.name}
                          </option>
                        ))}
                      </select>
                    ) : null}
                    <input
                      value={cardInput}
                      onChange={(e) => setCardInput(e.target.value)}
                      placeholder={`رقم الكرت (مثال للتجربة: ${sampleCard})`}
                      className="w-full rounded-lg bg-black/60 border border-[#272730] px-3.5 py-3 text-sm text-[#F4F4F5] font-mono text-center focus:outline-none focus:border-[#D4AF37]"
                    />
                    {form.requirePasswordField ? (
                      <input
                        type="password"
                        value={passwordInput}
                        onChange={(e) => setPasswordInput(e.target.value)}
                        placeholder="كلمة المرور"
                        className="w-full rounded-lg bg-black/60 border border-[#272730] px-3.5 py-3 text-sm text-[#F4F4F5] text-center focus:outline-none focus:border-[#D4AF37]"
                      />
                    ) : null}
                    {portalMsg ? <div className="text-xs text-amber-300 text-center">{portalMsg}</div> : null}
                    <button
                      type="submit"
                      style={{ backgroundColor: form.primaryColor }}
                      className="w-full py-3 rounded-lg text-[#0A0A0C] text-sm font-semibold cursor-pointer hover:opacity-90"
                    >
                      تسجيل الدخول (معاينة Demo)
                    </button>
                  </form>
                ) : (
                  <div className="rounded-xl bg-black/65 border border-[#272730] p-4 space-y-3 text-xs">
                    <div className="text-center font-semibold text-[#E5C558]">تمت المعاينة التجريبية بنجاح</div>
                    <div className="text-[11px] text-[#A1A1AA] text-center leading-relaxed">
                      تحاكي هذه البطاقة شاشة المشترك بعد مصادقة MikroTik الفعلية، ولا تتجاوز أمان الشبكة.
                    </div>
                    <div className="divide-y divide-[#272730] text-[#D4D4D8] font-mono tabular-nums">
                      <div className="py-2 flex justify-between">
                        <span className="font-sans text-[#71717A]">الكرت:</span>
                        <span>{cardInput}</span>
                      </div>
                      <div className="py-2 flex justify-between">
                        <span className="font-sans text-[#71717A]">الوقت المتبقي:</span>
                        <span>23:45:00</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDemoSignedIn(false);
                        setCardInput('');
                        setPasswordInput('');
                      }}
                      className="w-full py-2.5 rounded-lg border border-[#272730] text-[#F4F4F5] text-xs cursor-pointer"
                    >
                      تسجيل الخروج
                    </button>
                  </div>
                )}
              </div>

              <div className="relative z-10 space-y-2 pt-6 border-t border-[#272730]/70 text-[11px] text-[#A1A1AA] text-center">
                <p>{form.instructionsText}</p>
                <p className="text-[#71717A]">{form.termsText}</p>
                <div className="flex items-center justify-center gap-3 pt-1">
                  <span className="font-mono">{form.contactPhone}</span>
                  <span aria-hidden="true">·</span>
                  <a
                    href={sanitizeExternalUrl(form.supportUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[#E5C558] hover:underline"
                  >
                    الدعم الفني
                  </a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Phase 8: MikroTik External Login Package */}
      <div className="rounded-xl border border-[#272730] bg-[#111115] p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-[#F4F4F5]">
              ملف التكامل مع MikroTik External Login (`login.html`)
            </h2>
            <p className="text-xs text-[#A1A1AA] mt-0.5 leading-relaxed">
              ارفع هذا الملف إلى مجلد <span className="font-mono">hotspot/</span> داخل جهاز MikroTik وأضف نطاق الاستضافة في{' '}
              <span className="font-mono">Walled Garden</span> لتوجيه المشتركين بأمان مع تمرير معاملات RouterOS الرسمية.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(loginHtmlSnippet);
                notify('تم نسخ كود login.html إلى الحافظة.', 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#272730] hover:border-[#D4AF37]/50 text-xs text-[#F4F4F5] cursor-pointer"
            >
              <Copy size={13} />
              نسخ الكود
            </button>
            <button
              type="button"
              onClick={handleDownloadLoginHtml}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] text-xs font-semibold cursor-pointer"
            >
              <Download size={13} />
              تنزيل login.html
            </button>
          </div>
        </div>

        <label className="block space-y-1 text-xs max-w-lg">
          <span className="text-[#A1A1AA]">رابط بوابة الدخول الخارجية المستضافة (HTTPS)</span>
          <input
            value={externalUrl}
            onChange={(e) => setExternalUrl(e.target.value)}
            dir="ltr"
            className="w-full rounded-lg bg-[#16161C] border border-[#272730] px-3 py-2 text-xs text-[#F4F4F5] font-mono"
          />
        </label>

        <pre
          dir="ltr"
          className="rounded-lg bg-[#0A0A0C] border border-[#272730] p-4 text-[11px] text-[#D4D4D8] overflow-x-auto leading-relaxed font-mono max-h-[260px]"
        >
          {loginHtmlSnippet}
        </pre>
      </div>
    </div>
  );
};

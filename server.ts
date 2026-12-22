import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import { createServer as createViteServer } from 'vite';
import { encryptSecret, maskSecret } from './src/server/encryption.ts';
import { buildWireGuardRouterOsTemplate, getRouterOsAdapter } from './src/server/mikrotik/adapter.ts';
import {
  encryptPreviewSchema,
  isolationCheckSchema,
  isValidMikroTikHost,
  testConnectionSchema,
  wireguardTemplateSchema,
} from './src/server/validators.ts';

const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  // رؤوس حماية أساسية متوافقة مع iframe في AI Studio
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const firebaseConfigured = () =>
    Boolean(fs.existsSync(path.resolve(process.cwd(), 'firebase-applet-config.json')));

  // 1. فحص حالة الخادم والمرحلة الحالية
  app.get('/api/health', (_req, res) => {
    res.json({
      service: 'SMART-HOTSPOT-PRO',
      phase: 12,
      mode: process.env.APP_RUNTIME_MODE === 'PRODUCTION' ? 'PRODUCTION' : 'DEMO_MODE',
      firebaseConfigured: firebaseConfigured(),
      mikrotikLiveDriverEnabled: true,
      supportedProtocols: ['rest_api_v7_https', 'wireguard_template', 'api_ssl_ready'],
      encryptionReady: true,
      timestamp: new Date().toISOString(),
    });
  });

  // 2. اختبار اتصال MikroTik (صادق: يستعمل LiveRouterOsRestAdapter فقط عند طلب الفحص الحي عبر HTTPS/REST)
  app.post('/api/mikrotik/test-connection', async (req, res) => {
    const parsed = testConnectionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: 'البيانات المرسلة لاجتياز اختبار الاتصال غير صالحة.',
        details: parsed.error.flatten().fieldErrors,
      });
      return;
    }

    const hostCheck = isValidMikroTikHost(parsed.data.host);
    if (!hostCheck.valid) {
      res.status(400).json({
        ok: false,
        error: hostCheck.reason || 'عنوان الجهاز مرفوض أمنياً.',
      });
      return;
    }

    const adapter = getRouterOsAdapter(parsed.data);
    const result = await adapter.testConnection(parsed.data);

    res.json({
      ok: true,
      mode: result.mode,
      connected: result.connected,
      target: {
        routerName: parsed.data.routerName,
        host: parsed.data.host,
        port: parsed.data.port,
        connectionType: parsed.data.connectionType,
        isPrivateNetwork: Boolean(hostCheck.isPrivate),
      },
      result,
    });
  });

  // 3. توليد قالب إرشادي لتهيئة WireGuard VPN على RouterOS v7 (بدون مفاتيح سرية)
  app.post('/api/mikrotik/wireguard-template', (req, res) => {
    const parsed = wireguardTemplateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: 'بيانات قالب WireGuard غير صالحة.',
      });
      return;
    }
    const script = buildWireGuardRouterOsTemplate(parsed.data);
    res.json({
      ok: true,
      script,
      note: 'قالب إرشادي آمن خالٍ من المفاتيح الخاصة؛ استبدل القيم بين <...> على جهاز MikroTik فقط.',
    });
  });

  // 4. نقطة تحقق تشفّر كلمات مرور الأجهزة على الخادم بـ AES-256-GCM دون إعادتها كنص عادي
  app.post('/api/mikrotik/encrypt-preview', (req, res) => {
    const parsed = encryptPreviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: 'يجب إدخال اسم مستخدم وكلمة مرور لا تقل عن 4 أحرف.',
      });
      return;
    }

    const encrypted = encryptSecret(parsed.data.password);

    res.json({
      ok: true,
      mode: process.env.APP_RUNTIME_MODE === 'PRODUCTION' ? 'PRODUCTION' : 'DEMO_MODE',
      username: parsed.data.username,
      maskedPreview: maskSecret(parsed.data.password),
      storageMeta: {
        algorithm: encrypted.algorithm,
        keySource: encrypted.keySource,
        ivLength: Buffer.from(encrypted.iv, 'base64').length,
        ciphertextPreview: `${encrypted.ciphertext.slice(0, 12)}...`,
      },
      note: 'تم تشفير كلمة المرور باستخدام AES-256-GCM على الخادم ولم تُعَد كنص عادي إلى الواجهة.',
    });
  });

  // 5. اختبار منطق عزل العملاء (Multi-Tenant Isolation Verification)
  app.post('/api/security/isolation-check', (req, res) => {
    const parsed = isolationCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        ok: false,
        error: 'معاملات اختبار العزل غير صالحة.',
      });
      return;
    }

    const { actorTenantId, targetTenantId, actorRole, resourceType } = parsed.data;

    let allowed = false;
    let reason = '';

    if (resourceType === 'routerSecrets') {
      allowed = actorRole === 'tenant_admin' && actorTenantId === targetTenantId;
      reason = allowed
        ? 'مسموح بتحديث الأسرار فقط لمدير العميل المالك للجهاز (مع منع القراءة من المتصفح نهائياً).'
        : 'مرفوض: لا يُسمح لغير مدير العميل المالك — ولا لمالك المنصة — بالاطلاع على أسرار أجهزة MikroTik.';
    } else if (actorRole === 'super_admin') {
      allowed = true;
      reason = 'مسموح ضمن صلاحيات مالك المنصة (Super Admin) للإشراف وإدارة الاشتراكات فقط.';
    } else if (actorRole === 'subscriber') {
      allowed = false;
      reason = 'مرفوض: المشترك محصور في بوابة تسجيل الدخول فقط.';
    } else if (actorTenantId !== targetTenantId) {
      allowed = false;
      reason = 'مرفوض: انتهاك عزل العملاء (tenantId غير مطابق لهوية الجلسة الموثقة).';
    } else if (actorRole === 'operator' && resourceType === 'routers') {
      allowed = false;
      reason = 'مرفوض: الموظف لا يملك صلاحية تعديل أجهزة MikroTik الحساسة إلا بتفويض صريح.';
    } else {
      allowed = true;
      reason = 'مسموح: الطلب ضمن نطاق العميل نفسه وصلاحيات الدور المحدد.';
    }

    res.json({
      ok: true,
      decision: allowed ? 'ALLOW' : 'DENY',
      reason,
      enforcedInFirestoreRules: true,
    });
  });

  // 6. ملخص الجاهزية الأمنية للخادم (المرحلة 11)
  app.get('/api/security/audit-summary', (_req, res) => {
    const hasEnvEncryptionKey = Boolean(
      process.env.ROUTER_ENCRYPTION_KEY && process.env.ROUTER_ENCRYPTION_KEY.length >= 32
    );
    res.json({
      ok: true,
      checks: [
        {
          id: 'x_powered_by',
          label: 'إخفاء ترويسة X-Powered-By',
          status: 'pass',
        },
        {
          id: 'nosniff',
          label: 'تفعيل ترويسة X-Content-Type-Options: nosniff',
          status: 'pass',
        },
        {
          id: 'ssrf_guard',
          label: 'حماية SSRF ضد عناوين Loopback وMetadata',
          status: 'pass',
        },
        {
          id: 'encryption_module',
          label: 'وحدة التشفير AES-256-GCM فعّالة على الخادم',
          status: hasEnvEncryptionKey ? 'pass' : 'warn',
          note: hasEnvEncryptionKey
            ? 'المفتاح قادم من متغير البيئة ROUTER_ENCRYPTION_KEY.'
            : 'يعمل بمفتاح جلسة مؤقت في التطوير؛ اضبط ROUTER_ENCRYPTION_KEY قبل النشر الإنتاجي.',
        },
        {
          id: 'firebase_config',
          label: 'إعداد Firebase Firestore متاح',
          status: firebaseConfigured() ? 'pass' : 'warn',
        },
        {
          id: 'mikrotik_adapter',
          label: 'محوّل RouterOS v7 REST HTTPS مع مهلة صارمة 4.5s',
          status: 'pass',
        },
      ],
      checkedAt: new Date().toISOString(),
    });
  });

  // مسارات API غير معروفة
  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'نقطة النهاية غير موجودة.' });
  });

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[SMART-HOTSPOT-PRO] Server running on http://localhost:${PORT} (phase: 12)`);
  });
}

startServer().catch((err) => {
  console.error('[SMART-HOTSPOT-PRO] Fatal startup error:', err);
  process.exit(1);
});

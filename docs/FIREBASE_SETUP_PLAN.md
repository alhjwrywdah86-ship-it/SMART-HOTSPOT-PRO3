# خطة إعداد Firebase (المرحلة 2)

توضّح هذه الوثيقة كيفية الانتقال من الوضع التجريبي المحلي (`localStorage` + `DEMO MODE`) إلى قاعدة بيانات حقيقية **Firebase Cloud Firestore** ومصادقة **Firebase Authentication** مع **Firestore Security Rules**.

## 1. حدود الخطة المجانية (Spark / Free Tier)
- تُوفّر قاعدة بيانات Firestore المجانية حصصاً يومية محدودة (تتجدد يومياً عند منتصف الليل بتوقيت المحيط الهادئ)، وتشمل عادةً حدوداً يومية للقراءة والكتابة والتحديثات اللحظية.
- **مهم:** لا يتطلب البدء في بيئة التطوير تفعيل حساب فوترة أو بطاقة مصرفية طالما أن المشروع يعمل ضمن الحصص المجانية. في حال تجاوز الحصة المجانية في الإنتاج، ستحتاج إلى ترقية الخطة بموافقتك المسبقة فقط.

## 2. المجموعات المخططة في Firestore (19 مجموعة)
- `tenants`
- `tenantUsers`
- `roles`
- `permissions`
- `subscriptions`
- `plans`
- `networks`
- `routers`
- `routerSecrets` (معزولة ومشفّرة على الخادم فقط — محجوبة عن المتصفح وعن Super Admin)
- `hotspotCards`
- `packages`
- `subscribers`
- `sessions`
- `sales`
- `reports`
- `portalSettings`
- `auditLogs`
- `backups`
- `systemSettings`

## 3. قواعد الأمان الأساسية التي ستُطبّق في المرحلة 2
- كل مستند عميل يحمل `tenantId`.
- استخراج هوية العميل من الرمز الموثق (`request.auth.uid` -> `tenantUsers`) وليس من المتصفح وحده.
- منع العميل A من قراءة أو تعديل أو حذف بيانات العميل B.
- منع `Super Admin` من قراءة `routerSecrets` عشوائياً.
- منع `subscriber` من الوصول إلى أي مجموعة إدارية.

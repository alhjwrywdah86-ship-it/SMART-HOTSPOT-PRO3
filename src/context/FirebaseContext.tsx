import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import {
  auth,
  db,
  FIREBASE_META,
  signInWithGooglePopup,
  signOutFirebase,
  testConnection,
} from '../lib/firebase';
import {
  bootstrapCloudTenantWorkspace,
  type CloudTenantSummary,
  type CloudUserProfile,
  ensureCloudUserIdentity,
  listCloudTenants,
  loadCloudTenantSummaryData,
  SUPER_ADMIN_EMAIL,
} from '../services/firestoreService';
import type { LicenseType } from '../types/domain';

interface FirebaseContextValue {
  authReady: boolean;
  user: User | null;
  profile: CloudUserProfile | null;
  isSuperAdmin: boolean;
  connectionStatus: { online: boolean; message: string } | null;
  cloudTenants: CloudTenantSummary[];
  loadingTenants: boolean;
  authBusy: boolean;
  errorMessage: string | null;
  firebaseMeta: typeof FIREBASE_META;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshCloudTenants: () => Promise<void>;
  createMyCloudTenant: (input: { name: string; brandName: string; licenseType: LicenseType }) => Promise<CloudTenantSummary | null>;
  loadTenantDetails: (tenantId: string) => Promise<Awaited<ReturnType<typeof loadCloudTenantSummaryData>> | null>;
  runLiveSecretBlockTest: (tenantId: string) => Promise<{ blocked: boolean; detail: string }>;
  clearError: () => void;
}

const FirebaseContext = createContext<FirebaseContextValue | null>(null);

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<CloudUserProfile | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<{ online: boolean; message: string } | null>(null);
  const [cloudTenants, setCloudTenants] = useState<CloudTenantSummary[]>([]);
  const [loadingTenants, setLoadingTenants] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isSuperAdmin = Boolean(
    user?.emailVerified &&
      (user.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() || profile?.role === 'super_admin')
  );

  // اختبار الاتصال عند الإقلاع مرة واحدة فقط
  useEffect(() => {
    let mounted = true;
    testConnection().then((result) => {
      if (mounted) setConnectionStatus(result);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // الاستماع لحالة المصادقة (Auth Readiness Gate)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setErrorMessage(null);

      if (!nextUser) {
        setProfile(null);
        setCloudTenants([]);
        setAuthReady(true);
        return;
      }

      try {
        const ensured = await ensureCloudUserIdentity(nextUser);
        setProfile(ensured);
        const superFlag =
          nextUser.emailVerified &&
          (nextUser.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase() || ensured.role === 'super_admin');
        setLoadingTenants(true);
        const tenants = await listCloudTenants(nextUser, superFlag);
        setCloudTenants(tenants);
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'تعذّر تحميل بيانات الحساب السحابي.');
      } finally {
        setLoadingTenants(false);
        setAuthReady(true);
      }
    });

    return () => unsub();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthBusy(true);
    setErrorMessage(null);
    try {
      await signInWithGooglePopup();
    } catch (err) {
      const code = typeof err === 'object' && err && 'code' in err ? String((err as { code: string }).code) : '';
      if (code !== 'auth/popup-closed-by-user') {
        setErrorMessage(err instanceof Error ? err.message : 'تعذّر تسجيل الدخول بحساب Google.');
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    setAuthBusy(true);
    setErrorMessage(null);
    try {
      await signOutFirebase();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'تعذّر تسجيل الخروج.');
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const refreshCloudTenants = useCallback(async () => {
    if (!user) return;
    setLoadingTenants(true);
    setErrorMessage(null);
    try {
      const tenants = await listCloudTenants(user, isSuperAdmin);
      setCloudTenants(tenants);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'فشل تحديث قائمة العملاء من Firestore.');
    } finally {
      setLoadingTenants(false);
    }
  }, [isSuperAdmin, user]);

  const createMyCloudTenant = useCallback(
    async (input: { name: string; brandName: string; licenseType: LicenseType }) => {
      if (!user) return null;
      setLoadingTenants(true);
      setErrorMessage(null);
      try {
        const created = await bootstrapCloudTenantWorkspace(user, input);
        setCloudTenants((prev) => [created, ...prev]);
        return created;
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'فشل إنشاء مساحة العمل السحابية.');
        return null;
      } finally {
        setLoadingTenants(false);
      }
    },
    [user]
  );

  const loadTenantDetails = useCallback(
    async (tenantId: string) => {
      if (!user) return null;
      return loadCloudTenantSummaryData(tenantId);
    },
    [user]
  );

  // اختبار حيّ يثبت أن قواعد Firestore ترفض قراءة أسرار الأجهزة حتى من حساب المستخدم أو Super Admin
  const runLiveSecretBlockTest = useCallback(async (tenantId: string) => {
    try {
      await getDoc(doc(db, 'tenants', tenantId, 'routerSecrets', 'sec_probe'));
      return { blocked: false, detail: 'تحذير: سمحت القاعدة بالقراءة.' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isDenied = msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient');
      return {
        blocked: isDenied,
        detail: isDenied
          ? 'نجح الاختبار الحي: رفضت قاعدة Firestore قراءة routerSecrets (PERMISSION_DENIED).'
          : `نتيجة غير متوقعة: ${msg}`,
      };
    }
  }, []);

  const value: FirebaseContextValue = {
    authReady,
    user,
    profile,
    isSuperAdmin,
    connectionStatus,
    cloudTenants,
    loadingTenants,
    authBusy,
    errorMessage,
    firebaseMeta: FIREBASE_META,
    signInWithGoogle,
    signOut,
    refreshCloudTenants,
    createMyCloudTenant,
    loadTenantDetails,
    runLiveSecretBlockTest,
    clearError: () => setErrorMessage(null),
  };

  return <FirebaseContext.Provider value={value}>{children}</FirebaseContext.Provider>;
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) throw new Error('useFirebase must be used inside FirebaseProvider');
  return ctx;
}

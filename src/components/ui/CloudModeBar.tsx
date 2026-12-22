import React from 'react';
import { Cloud, Database, RefreshCw } from 'lucide-react';
import type { CloudTenantSummary } from '../../services/firestoreService';

export type ViewDataMode = 'cloud' | 'demo';

interface CloudModeBarProps {
  mode: ViewDataMode;
  onModeChange: (next: ViewDataMode) => void;
  cloudTenants: CloudTenantSummary[];
  selectedTenantId: string;
  onSelectTenant: (id: string) => void;
  loading?: boolean;
  onRefresh?: () => void;
  signedIn: boolean;
  onSignIn?: () => void;
  onOpenCloudSetup?: () => void;
}

export const CloudModeBar: React.FC<CloudModeBarProps> = ({
  mode,
  onModeChange,
  cloudTenants,
  selectedTenantId,
  onSelectTenant,
  loading = false,
  onRefresh,
  signedIn,
  onSignIn,
  onOpenCloudSetup,
}) => (
  <div className="rounded-xl border border-[#272730] bg-[#111115] px-4 py-3 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
    <div className="flex flex-wrap items-center gap-2">
      <div className="inline-flex items-center rounded-lg border border-[#272730] bg-[#0A0A0C] p-0.5 text-xs">
        <button
          type="button"
          onClick={() => onModeChange('cloud')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer whitespace-nowrap ${
            mode === 'cloud'
              ? 'bg-[#D4AF37] text-[#0A0A0C] font-semibold'
              : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
          }`}
        >
          <Cloud size={13} />
          بيانات حية (Firestore)
        </button>
        <button
          type="button"
          onClick={() => onModeChange('demo')}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md cursor-pointer whitespace-nowrap ${
            mode === 'demo'
              ? 'bg-[#272730] text-[#F4F4F5] font-semibold'
              : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
          }`}
        >
          <Database size={13} />
          وضع تجريبي (Demo)
        </button>
      </div>

      {mode === 'cloud' && signedIn && cloudTenants.length > 0 ? (
        <select
          value={selectedTenantId}
          onChange={(e) => onSelectTenant(e.target.value)}
          className="rounded-lg border border-[#272730] bg-[#0A0A0C] px-3 py-1.5 text-xs text-[#F4F4F5] focus:outline-none focus:border-[#D4AF37]"
        >
          {cloudTenants.map((t) => (
            <option key={t.id} value={t.id}>
              {t.brandName} ({t.name})
            </option>
          ))}
        </select>
      ) : null}
    </div>

    <div className="flex flex-wrap items-center gap-2 text-xs">
      {mode === 'cloud' && !signedIn && onSignIn ? (
        <button
          type="button"
          onClick={onSignIn}
          className="px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] font-semibold cursor-pointer"
        >
          تسجيل الدخول بحساب Google
        </button>
      ) : null}

      {mode === 'cloud' && signedIn && cloudTenants.length === 0 && onOpenCloudSetup ? (
        <button
          type="button"
          onClick={onOpenCloudSetup}
          className="px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#E5C558] text-[#0A0A0C] font-semibold cursor-pointer"
        >
          إنشاء مساحة عمل سحابية
        </button>
      ) : null}

      {mode === 'cloud' && signedIn && selectedTenantId && onRefresh ? (
        <button
          type="button"
          disabled={loading}
          onClick={onRefresh}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#272730] hover:border-[#D4AF37]/50 text-[#F4F4F5] cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          تحديث
        </button>
      ) : null}
    </div>
  </div>
);

import React, { useState } from 'react';
import { Wifi } from 'lucide-react';
import { BRAND_EMBLEM_URL } from '../../data/demoStore';

export const BrandEmblem: React.FC<{ size?: number; className?: string }> = ({ size = 36, className = '' }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`flex items-center justify-center rounded-lg border border-[#D4AF37]/40 bg-[#16161C] text-[#D4AF37] shrink-0 ${className}`}
      >
        <Wifi size={Math.round(size * 0.52)} />
      </div>
    );
  }

  return (
    <img
      src={BRAND_EMBLEM_URL}
      alt="شعار SMART-HOTSPOT-PRO"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={{ width: size, height: size }}
      className={`rounded-lg object-cover shrink-0 ${className}`}
    />
  );
};

export const PageHeading: React.FC<{
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}> = ({ title, subtitle, action }) => (
  <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between pb-6 border-b border-[#272730]">
    <div className="space-y-1">
      <h1 className="text-2xl font-semibold tracking-tight text-[#F4F4F5]">{title}</h1>
      <p className="text-sm text-[#A1A1AA] max-w-2xl leading-relaxed">{subtitle}</p>
    </div>
    {action ? <div className="flex items-center gap-2 shrink-0">{action}</div> : null}
  </div>
);

export const MetricTile: React.FC<{
  label: string;
  value: string | number;
  detail?: string;
  accent?: boolean;
}> = ({ label, value, detail, accent = false }) => (
  <div className="rounded-xl border border-[#272730] bg-[#111115] p-5 flex flex-col justify-between gap-3">
    <span className="text-xs font-medium text-[#A1A1AA]">{label}</span>
    <div
      className={`text-2xl font-semibold font-mono tabular-nums tracking-tight ${
        accent ? 'text-[#E5C558]' : 'text-[#F4F4F5]'
      }`}
    >
      {value}
    </div>
    {detail ? <span className="text-xs text-[#71717A]">{detail}</span> : null}
  </div>
);

export const EmptyBlock: React.FC<{
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ title, description, action }) => (
  <div className="rounded-xl border border-dashed border-[#272730] bg-[#111115] px-6 py-12 text-center space-y-3">
    <h3 className="text-base font-semibold text-[#F4F4F5]">{title}</h3>
    <p className="text-sm text-[#A1A1AA] max-w-md mx-auto leading-relaxed">{description}</p>
    {action ? <div className="pt-2">{action}</div> : null}
  </div>
);

export const DemoNoticeStrip: React.FC<{ text: string }> = ({ text }) => (
  <div className="rounded-lg border border-[#D4AF37]/30 bg-[#16140F] px-4 py-3 text-xs text-[#E5C558] leading-relaxed">
    <span className="font-semibold">وضع تجريبي (DEMO MODE): </span>
    <span className="text-[#D4D4D8]">{text}</span>
  </div>
);

import { AlertCircle, CheckCircle2, Clock, XCircle } from 'lucide-react';
import { getStatusLabel, getStatusTone } from '../i18n';
import type { Language } from '../types';

export function PortalEmblem({ className = 'w-9 h-9' }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" className={className} aria-hidden="true">
      <rect width="40" height="40" rx="8" fill="#0F2744" />
      <path d="M10 27V13.5C10 12.67 10.67 12 11.5 12H18.5C19.33 12 20 12.67 20 13.5V28.5C18.5 27.6 16.5 27 14 27H10Z" stroke="#E2E8F0" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M30 27V13.5C30 12.67 29.33 12 28.5 12H21.5C20.67 12 20 12.67 20 13.5V28.5C21.5 27.6 23.5 27 26 27H30Z" stroke="#E2E8F0" strokeWidth="1.75" strokeLinejoin="round" />
      <path d="M14 9L20 6L26 9" stroke="#F59E0B" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function StatusText({ status, lang }: { status: string; lang: Language }) {
  const tone = getStatusTone(status);
  const label = getStatusLabel(status, lang);

  if (tone === 'green') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (tone === 'red') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (tone === 'orange') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap">
      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}

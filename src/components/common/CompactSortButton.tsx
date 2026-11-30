import React from 'react';
import { ArrowDownAZ, ArrowUpDown, ArrowUpZA } from 'lucide-react';
import type { NameSortMode } from '../../utils/sortUtils';

interface CompactSortButtonProps {
  mode: NameSortMode;
  onChange: (nextMode: NameSortMode) => void;
  titlePrefix?: string;
  className?: string;
}

const NEXT_MODE_MAP: Record<NameSortMode, NameSortMode> = {
  default: 'name_asc',
  name_asc: 'name_desc',
  name_desc: 'default',
};

export const CompactSortButton: React.FC<CompactSortButtonProps> = ({
  mode,
  onChange,
  titlePrefix = 'Sắp xếp',
  className = '',
}) => {
  const isDefault = mode === 'default';
  const isAsc = mode === 'name_asc';

  const label = isDefault ? 'Tên' : isAsc ? 'A-Z' : 'Z-A';
  const title = isDefault
    ? `${titlePrefix}: Mặc định (nhấn để xếp A→Z)`
    : isAsc
      ? `${titlePrefix}: Đang xếp A→Z (nhấn để xếp Z→A)`
      : `${titlePrefix}: Đang xếp Z→A (nhấn để về mặc định)`;

  return (
    <button
      type="button"
      onClick={() => onChange(NEXT_MODE_MAP[mode])}
      title={title}
      aria-label={title}
      className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1 shadow-2xs transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
        isDefault
          ? 'bg-white hover:bg-slate-50 border-slate-200 text-slate-600'
          : 'bg-blue-600 hover:bg-blue-700 border-blue-600 text-white'
      } ${className}`}
    >
      {isDefault ? (
        <ArrowUpDown size={13} className="text-slate-500 shrink-0" />
      ) : isAsc ? (
        <ArrowDownAZ size={14} className="shrink-0" />
      ) : (
        <ArrowUpZA size={14} className="shrink-0" />
      )}
      <span>{label}</span>
    </button>
  );
};

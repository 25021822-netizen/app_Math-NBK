import React, { lazy, Suspense } from 'react';
import { InteractiveEmbedConfig } from '../../types/math';
import type { Shape3DType } from '../geometry/Geometry3DStudio';
import { Atom, Box, FlaskConical, Play, X } from 'lucide-react';

const Geometry3DStudio = lazy(() =>
  import('../geometry/Geometry3DStudio').then((m) => ({ default: m.Geometry3DStudio }))
);
const PhysicsSimulationLabView = lazy(() =>
  import('../physics/PhysicsSimulationLabView').then((m) => ({ default: m.PhysicsSimulationLabView }))
);
const ChemistryExperimentLabView = lazy(() =>
  import('../chemistry/ChemistryExperimentLabView').then((m) => ({ default: m.ChemistryExperimentLabView }))
);

export const INTERACTIVE_EMBED_PRESETS: Array<{
  kind: InteractiveEmbedConfig['kind'];
  groupLabel: string;
  options: Array<{ moduleId: string; label: string }>;
}> = [
  {
    kind: 'geometry3d',
    groupLabel: 'Toán Hình Học Không Gian 3D',
    options: [
      { moduleId: 'pyramid_quad', label: 'Hình chóp tứ giác S.ABCD (3D)' },
      { moduleId: 'pyramid_tri', label: 'Hình chóp tam giác S.ABC (3D)' },
      { moduleId: 'cube', label: 'Khối lập phương ABCD.A\'B\'C\'D\' (3D)' },
      { moduleId: 'prism', label: 'Lăng trụ tam giác (3D)' },
      { moduleId: 'cone', label: 'Khối nón tròn xoay (3D)' },
      { moduleId: 'cylinder', label: 'Khối trụ tròn xoay (3D)' },
    ],
  },
  {
    kind: 'physics',
    groupLabel: 'Phòng Thí Nghiệm Vật Lý Tương Tác',
    options: [
      { moduleId: 'oscillation', label: 'Dao động điều hòa & Bảo toàn cơ năng' },
      { moduleId: 'projectile', label: 'Chuyển động ném xiên' },
      { moduleId: 'waves', label: 'Giao thoa sóng nước 2 nguồn' },
      { moduleId: 'standingWave', label: 'Sóng dừng trên dây' },
      { moduleId: 'lightInterference', label: 'Giao thoa ánh sáng Y-âng' },
      { moduleId: 'optics', label: 'Thấu kính quang hình' },
      { moduleId: 'photoelectric', label: 'Hiệu ứng quang điện ngoài' },
      { moduleId: 'rlc', label: 'Mạch điện xoay chiều RLC' },
      { moduleId: 'electromagneticInduction', label: 'Cảm ứng điện từ Faraday-Lenz' },
      { moduleId: 'idealGas', label: 'Khí lý tưởng & Đẳng quá trình' },
      { moduleId: 'radioactiveDecay', label: 'Định luật phóng xạ & Bán rã' },
    ],
  },
  {
    kind: 'chemistry',
    groupLabel: 'Phòng Thí Nghiệm Hóa Học 2D/3D',
    options: [
      { moduleId: 'titration', label: 'Chuẩn độ Acid – Base (HCl / CH3COOH + NaOH)' },
      { moduleId: 'galvanic_cell', label: 'Pin Galvani & Thế điện cực chuẩn' },
      { moduleId: 'electrolysis', label: 'Điện phân & Mạ kim loại' },
      { moduleId: 'ester_lab', label: 'Điều chế Ester & Xà phòng hóa' },
      { moduleId: 'aluminum_prod', label: 'Điện phân nóng chảy Al2O3' },
      { moduleId: 'industrial_prod', label: 'Sản xuất công nghiệp (H2SO4, NH3, Xút-Clo)' },
      { moduleId: 'molecule_3d', label: 'Mô hình phản ứng phân tử 3D' },
    ],
  },
];

interface InteractiveEmbedPickerProps {
  value?: InteractiveEmbedConfig;
  onChange: (next?: InteractiveEmbedConfig) => void;
  compact?: boolean;
}

export const InteractiveEmbedPicker: React.FC<InteractiveEmbedPickerProps> = ({
  value,
  onChange,
  compact = false,
}) => {
  const currentKey = value ? `${value.kind}::${value.moduleId}` : '';

  const handleSelectChange = (encoded: string) => {
    if (!encoded) {
      onChange(undefined);
      return;
    }
    const [kind, moduleId] = encoded.split('::') as [InteractiveEmbedConfig['kind'], string];
    const group = INTERACTIVE_EMBED_PRESETS.find((g) => g.kind === kind);
    const opt = group?.options.find((o) => o.moduleId === moduleId);
    if (kind && moduleId && opt) {
      onChange({
        kind,
        moduleId,
        label: opt.label,
      });
    }
  };

  return (
    <div className={compact ? 'space-y-1' : 'space-y-1.5'}>
      <label className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
        <Box size={13} className="text-indigo-600" />
        <span>Đính kèm mô phỏng 3D / Thí nghiệm tương tác (Tùy chọn)</span>
      </label>
      <div className="flex items-center gap-2">
        <select
          value={currentKey}
          onChange={(e) => handleSelectChange(e.target.value)}
          className="flex-1 h-9 px-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
        >
          <option value="">-- Không nhúng mô phỏng --</option>
          {INTERACTIVE_EMBED_PRESETS.map((group) => (
            <optgroup key={group.kind} label={group.groupLabel}>
              {group.options.map((opt) => (
                <option key={`${group.kind}::${opt.moduleId}`} value={`${group.kind}::${opt.moduleId}`}>
                  {opt.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {value && (
          <button
            type="button"
            onClick={() => onChange(undefined)}
            className="px-2.5 h-9 rounded-xl bg-slate-100 hover:bg-rose-50 text-slate-600 hover:text-rose-600 text-xs font-bold cursor-pointer"
          >
            Bỏ gắn
          </button>
        )}
      </div>
    </div>
  );
};

interface InteractiveEmbedButtonProps {
  embed: InteractiveEmbedConfig;
  onOpen: (embed: InteractiveEmbedConfig) => void;
  size?: 'sm' | 'md';
}

export const InteractiveEmbedButton: React.FC<InteractiveEmbedButtonProps> = ({
  embed,
  onOpen,
  size = 'sm',
}) => {
  const IconComp = embed.kind === 'geometry3d' ? Box : embed.kind === 'physics' ? Atom : FlaskConical;
  const colorClasses =
    embed.kind === 'geometry3d'
      ? 'bg-indigo-50 hover:bg-indigo-100 border-indigo-200 text-indigo-800'
      : embed.kind === 'physics'
      ? 'bg-sky-50 hover:bg-sky-100 border-sky-200 text-sky-800'
      : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-200 text-emerald-800';

  return (
    <button
      type="button"
      onClick={() => onOpen(embed)}
      className={`inline-flex items-center gap-2 rounded-xl border font-bold transition-colors cursor-pointer ${colorClasses} ${
        size === 'md' ? 'px-3.5 py-2 text-xs' : 'px-3 py-1.5 text-[11px]'
      }`}
    >
      <IconComp size={14} className="shrink-0" />
      <span>Mở mô phỏng: {embed.label || embed.moduleId}</span>
      <Play size={12} className="shrink-0" />
    </button>
  );
};

interface InteractiveEmbedModalProps {
  embed: InteractiveEmbedConfig | null;
  onClose: () => void;
}

export const InteractiveEmbedModal: React.FC<InteractiveEmbedModalProps> = ({ embed, onClose }) => {
  if (!embed) return null;

  return (
    <div className="fixed inset-0 z-[100] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4">
      <div className="bg-slate-100 rounded-3xl w-full max-w-6xl max-h-[94vh] flex flex-col overflow-hidden border border-slate-300 shadow-2xl">
        <div className="bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              {embed.kind === 'geometry3d' ? (
                <Box size={18} />
              ) : embed.kind === 'physics' ? (
                <Atom size={18} />
              ) : (
                <FlaskConical size={18} />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">
                {embed.label || embed.moduleId}
              </h3>
              <p className="text-[11px] text-slate-500">
                {embed.kind === 'geometry3d'
                  ? 'Mô phỏng Hình học không gian 3D tương tác'
                  : embed.kind === 'physics'
                  ? 'Phòng thí nghiệm Vật Lý tương tác'
                  : 'Phòng thí nghiệm Hóa Học tương tác'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <X size={15} />
            <span>Đóng mô phỏng</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-3 sm:p-4">
          <Suspense
            fallback={
              <div className="py-16 text-center text-xs font-semibold text-slate-600">
                Đang khởi tạo mô phỏng tương tác...
              </div>
            }
          >
            {embed.kind === 'geometry3d' && (
              <Geometry3DStudio initialShape={embed.moduleId as Shape3DType} />
            )}
            {embed.kind === 'physics' && (
              <PhysicsSimulationLabView initialModule={embed.moduleId as any} />
            )}
            {embed.kind === 'chemistry' && (
              <ChemistryExperimentLabView initialModule={embed.moduleId as any} />
            )}
          </Suspense>
        </div>
      </div>
    </div>
  );
};

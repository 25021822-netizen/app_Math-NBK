import React, { useEffect, useRef, useState } from 'react';
import { Flag, Footprints, Trophy } from 'lucide-react';

export interface RaceStudentEntry {
  id: string;
  label: string;
}

interface LuckyStudentRaceStageProps {
  students: RaceStudentEntry[];
  isBusy: boolean;
  hasWinner: boolean;
  raceNonce: number;
  onRequestRace: () => void;
  onRacingStateChange: (racing: boolean) => void;
  onStartWhistleSound: () => void;
  onSprintStepSound: () => void;
  onStumbleSound?: () => void;
  onRaceComplete: (winner: RaceStudentEntry) => void;
}

interface StudentRunner {
  id: string;
  name: string;
  jerseyColor: string;
  shortsColor: string;
  hairColor: string;
  headbandColor: string;
  skinColor: string;
  laneIndex: number;
  progress: number; // 0 -> 100
  speed: number;
  stridePhase: number;
  boostTimer: number;
  stumbleTimer: number;
  stumbleCooldown: number;
  stumbleCount: number;
  finishedOrder: number | null;
}

const RUNNER_PALETTES = [
  { jersey: '#2563EB', shorts: '#1E293B', hair: '#1E293B', headband: '#FACC15', skin: '#FDBA74' },
  { jersey: '#10B981', shorts: '#0F172A', hair: '#451A03', headband: '#FFFFFF', skin: '#FED7AA' },
  { jersey: '#F59E0B', shorts: '#1E293B', hair: '#0F172A', headband: '#EF4444', skin: '#FDBA74' },
  { jersey: '#EC4899', shorts: '#312E81', hair: '#27272A', headband: '#38BDF8', skin: '#FED7AA' },
  { jersey: '#7C3AED', shorts: '#1E293B', hair: '#431407', headband: '#A3E635', skin: '#FDBA74' },
  { jersey: '#06B6D4', shorts: '#0F172A', hair: '#18181B', headband: '#FB923C', skin: '#FED7AA' },
  { jersey: '#EF4444', shorts: '#1E293B', hair: '#292524', headband: '#FDE047', skin: '#FDBA74' },
  { jersey: '#84CC16', shorts: '#0F172A', hair: '#3F271E', headband: '#2563EB', skin: '#FED7AA' },
];

const RunningStudentSvg: React.FC<{
  jerseyColor: string;
  shortsColor: string;
  hairColor: string;
  headbandColor: string;
  skinColor: string;
  number: number;
  stridePhase: number;
  isMoving: boolean;
  isBoosting: boolean;
  isStumbling: boolean;
}> = ({
  jerseyColor,
  shortsColor,
  hairColor,
  headbandColor,
  skinColor,
  number,
  stridePhase,
  isMoving,
  isBoosting,
  isStumbling,
}) => {
  const swing = isMoving ? Math.sin(stridePhase) : 0;
  const frontLegDeg = isStumbling ? -42 : swing * 34;
  const backLegDeg = isStumbling ? 46 : -swing * 34;
  const frontArmDeg = isStumbling ? -68 : -swing * 32;
  const backArmDeg = isStumbling ? 52 : swing * 32;

  return (
    <svg width="42" height="38" viewBox="0 0 46 42" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      {/* Ground shadow */}
      <ellipse
        cx={isStumbling ? 23 : 22}
        cy="39"
        rx={isStumbling ? 13 : 10.5}
        ry="2.2"
        fill="#7C2D12"
        opacity="0.42"
      />

      {/* Sprint wind streaks & dust puffs when boosting */}
      {isBoosting && !isStumbling && (
        <g opacity="0.95">
          <path d="M1 16 L8 16 M0 22 L7 22 M2 28 L9 28" stroke="#FEF08A" strokeWidth="1.8" strokeLinecap="round" />
          <circle cx="6" cy="36" r="2.2" fill="#FDE68A" opacity="0.85" />
          <circle cx="10" cy="37.5" r="1.5" fill="#FFFFFF" opacity="0.8" />
        </g>
      )}

      {/* Cartoon impact dust puffs & spinning stars when stumbling */}
      {isStumbling && (
        <g>
          <circle cx="11" cy="36" r="3.4" fill="#FEF3C7" opacity="0.9" />
          <circle cx="16.5" cy="37" r="2.6" fill="#FFFFFF" opacity="0.85" />
          <circle cx="30" cy="36.5" r="3" fill="#FDE68A" opacity="0.88" />
          {/* Dizzy stars */}
          <path
            d="M34 9 L35 11.4 L37.5 11.6 L35.6 13.2 L36.2 15.6 L34 14.3 L31.8 15.6 L32.4 13.2 L30.5 11.6 L33 11.4 Z"
            fill="#FACC15"
            stroke="#9A3412"
            strokeWidth="0.6"
          />
          <circle cx="27.5" cy="7.5" r="1.5" fill="#FEF08A" />
        </g>
      )}

      {/* Character group (falls forward when stumbling) */}
      <g transform={isStumbling ? 'translate(22, 32) rotate(62) translate(-22, -32)' : undefined}>
        {/* Back arm */}
        <g transform={`translate(21, 18) rotate(${backArmDeg})`}>
          <path d="M0 0 L-5 5.5 L-1 9" stroke={skinColor} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
        </g>

        {/* Back leg */}
        <g transform={`translate(20, 26) rotate(${backLegDeg})`}>
          <path d="M0 0 L-2 7 L-6 10.5" stroke={skinColor} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M-7 10.5 L-2.5 10.5" stroke="#F8FAFC" strokeWidth="2.8" strokeLinecap="round" />
        </g>

        {/* Shorts */}
        <path d="M16 24.5 H26 L27 29.5 H15.5 Z" fill={shortsColor} stroke="#0F172A" strokeWidth="0.9" strokeLinejoin="round" />

        {/* Torso / Sports Jersey */}
        <path
          d="M16 15.5 C16 14 18 13.5 21 13.5 C24.5 13.5 26 14.5 26 16.5 L26 25 H16 Z"
          fill={jerseyColor}
          stroke="#0F172A"
          strokeWidth="1"
          strokeLinejoin="round"
        />

        {/* Bib number on jersey */}
        <rect x="17.8" y="16.2" width="6.8" height="6.2" rx="1.4" fill="#FFFFFF" fillOpacity="0.92" />
        <text x="21.2" y="21.1" textAnchor="middle" fill="#0F172A" fontSize="5.4" fontWeight="900">
          {number}
        </text>

        {/* Front leg */}
        <g transform={`translate(22, 26) rotate(${frontLegDeg})`}>
          <path d="M0 0 L2.5 6.8 L6.2 10.5" stroke={skinColor} strokeWidth="3.1" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M4.8 10.5 L9.5 10.5" stroke="#FFFFFF" strokeWidth="2.9" strokeLinecap="round" />
          <path d="M5.2 11.4 L9.5 11.4" stroke={jerseyColor} strokeWidth="1.2" strokeLinecap="round" />
        </g>

        {/* Front arm */}
        <g transform={`translate(22.5, 17.5) rotate(${frontArmDeg})`}>
          <path d="M0 0 L5 4.8 L8.2 2" stroke={skinColor} strokeWidth="2.9" strokeLinecap="round" strokeLinejoin="round" />
        </g>

        {/* Head */}
        <circle cx="23.5" cy="8.8" r="5.2" fill={skinColor} stroke="#7C2D12" strokeWidth="0.9" />
        {/* Hair */}
        <path
          d="M18.2 8.2 C18.2 4.3, 22 3.2, 26.2 4.2 C28.2 4.8, 28.8 6.4, 28.6 7.4 C26.2 6.2, 22.8 6.3, 20.5 7.4 Z"
          fill={hairColor}
        />
        {/* Sports headband */}
        <rect x="18.3" y="5.6" width="10.2" height="1.9" rx="0.9" fill={headbandColor} />
        <path d="M18.3 6.5 L15 5.4 M18.3 7 L15.2 8" stroke={headbandColor} strokeWidth="1.3" strokeLinecap="round" />
        {/* Eye & Mouth (surprised O-mouth when stumbling) */}
        {isStumbling ? (
          <>
            <path d="M25.2 8.1 L26.9 9.5 M26.9 8.1 L25.2 9.5" stroke="#0F172A" strokeWidth="0.9" strokeLinecap="round" />
            <circle cx="26.4" cy="11.3" r="1.15" fill="#9A3412" />
          </>
        ) : (
          <>
            <circle cx="26" cy="8.9" r="0.95" fill="#0F172A" />
            <path d="M25.4 11.1 Q26.9 11.9 27.8 11" stroke="#9A3412" strokeWidth="0.9" strokeLinecap="round" fill="none" />
          </>
        )}
      </g>
    </svg>
  );
};

function createIdleRunners(students: RaceStudentEntry[]): StudentRunner[] {
  return students.map((stu, idx) => {
    const pal = RUNNER_PALETTES[idx % RUNNER_PALETTES.length];
    return {
      id: stu.id,
      name: stu.label,
      jerseyColor: pal.jersey,
      shortsColor: pal.shorts,
      hairColor: pal.hair,
      headbandColor: pal.headband,
      skinColor: pal.skin,
      laneIndex: idx,
      progress: 0,
      speed: 0,
      stridePhase: idx * 0.7,
      boostTimer: 0,
      stumbleTimer: 0,
      stumbleCooldown: 0,
      stumbleCount: 0,
      finishedOrder: null,
    };
  });
}

export const LuckyStudentRaceStage: React.FC<LuckyStudentRaceStageProps> = ({
  students,
  isBusy,
  hasWinner,
  raceNonce,
  onRequestRace,
  onRacingStateChange,
  onStartWhistleSound,
  onSprintStepSound,
  onStumbleSound,
  onRaceComplete,
}) => {
  const [runners, setRunners] = useState<StudentRunner[]>(() => createIdleRunners(students));
  const [isRacing, setIsRacing] = useState(false);
  const [podium, setPodium] = useState<{ id: string; name: string; rank: number }[]>([]);

  const raceRafRef = useRef<number | null>(null);
  const lastNonceRef = useRef<number>(raceNonce);
  const callbacksRef = useRef({
    onRacingStateChange,
    onStartWhistleSound,
    onSprintStepSound,
    onStumbleSound,
    onRaceComplete,
  });
  callbacksRef.current = {
    onRacingStateChange,
    onStartWhistleSound,
    onSprintStepSound,
    onStumbleSound,
    onRaceComplete,
  };

  // Sync runners when students change while not racing or after winner cleared
  useEffect(() => {
    if (isRacing) return;
    if (!hasWinner) {
      setPodium([]);
      setRunners(createIdleRunners(students));
    }
  }, [students, isRacing, hasWinner]);

  // Trigger a new sprint race when raceNonce increments
  useEffect(() => {
    if (raceNonce === lastNonceRef.current) return;
    lastNonceRef.current = raceNonce;
    if (students.length === 0) return;

    if (raceRafRef.current) {
      window.cancelAnimationFrame(raceRafRef.current);
      raceRafRef.current = null;
    }

    setIsRacing(true);
    setPodium([]);
    callbacksRef.current.onRacingStateChange(true);
    callbacksRef.current.onStartWhistleSound();

    const activeRunners: StudentRunner[] = students.map((stu, idx) => {
      const pal = RUNNER_PALETTES[idx % RUNNER_PALETTES.length];
      return {
        id: stu.id,
        name: stu.label,
        jerseyColor: pal.jersey,
        shortsColor: pal.shorts,
        hairColor: pal.hair,
        headbandColor: pal.headband,
        skinColor: pal.skin,
        laneIndex: idx,
        progress: 0,
        speed: 14 + Math.random() * 6,
        stridePhase: idx * 0.8,
        boostTimer: 0,
        stumbleTimer: 0,
        stumbleCooldown: 0.7,
        stumbleCount: 0,
        finishedOrder: null,
      };
    });
    setRunners(activeRunners);

    let lastTs = performance.now();
    let lastStepSoundAt = lastTs;
    let finishCounter = 0;
    const podiumList: { id: string; name: string; rank: number }[] = [];

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.008, (now - lastTs) / 1000));
      lastTs = now;

      if (now - lastStepSoundAt > 260 && finishCounter === 0) {
        lastStepSoundAt = now;
        callbacksRef.current.onSprintStepSound();
      }

      let allDone = true;

      for (let i = 0; i < activeRunners.length; i++) {
        const r = activeRunners[i];
        if (r.finishedOrder !== null) continue;

        allDone = false;

        if (r.stumbleCooldown > 0) {
          r.stumbleCooldown = Math.max(0, r.stumbleCooldown - dt);
        }

        // Handle active stumble / fall recovery
        if (r.stumbleTimer > 0) {
          r.stumbleTimer = Math.max(0, r.stumbleTimer - dt);
          // Slight slide at start of fall, then scramble back up
          const crawlFactor = r.stumbleTimer > 0.35 ? 0.06 : 0.25;
          r.progress = Math.min(100, r.progress + r.speed * crawlFactor * dt);
          if (r.stumbleTimer === 0) {
            // Post-fall adrenaline recovery boost!
            r.boostTimer = 0.55;
            r.stumbleCooldown = 2.0;
          }
          continue;
        }

        r.stridePhase += dt * (r.boostTimer > 0 ? 22 : 16);

        // Random trip / stumble between 14% and 86% progress (up to 2 times per race)
        if (
          r.stumbleCooldown <= 0 &&
          r.stumbleCount < 2 &&
          r.progress >= 14 &&
          r.progress <= 86 &&
          r.boostTimer <= 0 &&
          Math.random() < 0.015
        ) {
          r.stumbleTimer = 0.85 + Math.random() * 0.25;
          r.stumbleCount += 1;
          callbacksRef.current.onStumbleSound?.();
          continue;
        }

        if (r.boostTimer > 0) {
          r.boostTimer = Math.max(0, r.boostTimer - dt);
        } else if (Math.random() < 0.038) {
          r.boostTimer = 0.45 + Math.random() * 0.5;
        }

        const drift = (Math.random() - 0.48) * 14;
        r.speed = Math.max(10.5, Math.min(26, r.speed + drift * dt * 5));
        const effectiveSpeed = r.boostTimer > 0 ? r.speed * 1.48 : r.speed;
        r.progress = Math.min(100, r.progress + effectiveSpeed * dt);

        if (r.progress >= 100) {
          finishCounter += 1;
          r.finishedOrder = finishCounter;
          podiumList.push({ id: r.id, name: r.name, rank: finishCounter });
        }
      }

      setRunners(activeRunners.map((item) => ({ ...item })));
      if (podiumList.length > 0) {
        setPodium([...podiumList]);
      }

      if (!allDone) {
        raceRafRef.current = window.requestAnimationFrame(step);
      } else {
        raceRafRef.current = null;
        setIsRacing(false);
        callbacksRef.current.onRacingStateChange(false);
        const firstWinner = podiumList[0];
        if (firstWinner) {
          callbacksRef.current.onRaceComplete({ id: firstWinner.id, label: firstWinner.name });
        }
      }
    };

    raceRafRef.current = window.requestAnimationFrame(step);
  }, [raceNonce, students]);

  // Cleanup animation on unmount
  useEffect(() => {
    return () => {
      if (raceRafRef.current) window.cancelAnimationFrame(raceRafRef.current);
      callbacksRef.current.onRacingStateChange(false);
    };
  }, []);

  const sortedLiveRunners = [...runners].sort((a, b) => {
    if (a.finishedOrder !== null && b.finishedOrder !== null) return a.finishedOrder - b.finishedOrder;
    if (a.finishedOrder !== null) return -1;
    if (b.finishedOrder !== null) return 1;
    return b.progress - a.progress;
  });
  const leaderId =
    sortedLiveRunners[0]?.progress && sortedLiveRunners[0].progress > 0 ? sortedLiveRunners[0].id : null;

  return (
    <div className="w-full space-y-3">
      {/* Athletics Stadium Track */}
      <div className="rounded-2xl border border-emerald-700/30 bg-emerald-600 p-2 shadow-inner">
        <div className="rounded-xl border border-white/30 bg-gradient-to-b from-[#C84B31] via-[#D95338] to-[#C2410C] p-3 overflow-hidden">
          {/* Track Header */}
          <div className="flex items-center justify-between text-[10px] font-extrabold uppercase tracking-wider text-amber-50 pb-2 border-b border-white/30">
            <span className="inline-flex items-center gap-1">
              <Footprints size={11} />
              <span>Vạch xuất phát</span>
            </span>
            <span className="hidden sm:inline text-white/80 font-mono">Đường chạy 100m</span>
            <span className="inline-flex items-center gap-1">
              <Flag size={11} />
              <span>Vạch đích</span>
            </span>
          </div>

          {runners.length === 0 ? (
            <div className="py-12 text-center text-xs font-bold text-white/90">
              Chưa có học sinh nào trên đường chạy.
            </div>
          ) : (
            <div className="relative divide-y divide-white/35 max-h-[300px] overflow-y-auto pr-1 mt-1">
              {/* Track distance lines (25m / 50m / 75m) */}
              <div className="pointer-events-none absolute inset-y-0 left-[23%] border-l border-dashed border-white/20" aria-hidden="true" />
              <div className="pointer-events-none absolute inset-y-0 left-[46%] border-l border-dashed border-white/25" aria-hidden="true" />
              <div className="pointer-events-none absolute inset-y-0 left-[69%] border-l border-dashed border-white/20" aria-hidden="true" />

              {/* Starting line */}
              <div className="pointer-events-none absolute top-0 bottom-0 left-9 w-0.5 bg-white/60" aria-hidden="true" />

              {/* Finish Checkered Line */}
              <div
                className="pointer-events-none absolute top-0 bottom-0 right-5 w-2 opacity-90"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(0deg, #FFFFFF 0px, #FFFFFF 6px, #0F172A 6px, #0F172A 12px)',
                }}
                aria-hidden="true"
              />

              {runners.map((runner, idx) => {
                const isLeader = leaderId === runner.id;
                const isStumbling = isRacing && runner.stumbleTimer > 0 && runner.finishedOrder === null;
                const isMoving = isRacing && !isStumbling && runner.finishedOrder === null;
                const bounceY = isStumbling
                  ? 5
                  : isMoving
                  ? -Math.abs(Math.sin(runner.stridePhase)) * 2.5
                  : 0;
                const leanDeg = isStumbling ? 0 : isMoving ? (runner.boostTimer > 0 ? 8 : 4) : 0;

                return (
                  <div key={runner.id} className="relative h-11 flex items-center">
                    {/* Lane Number & Student Name Watermark */}
                    <div className="flex items-center gap-1.5 z-0 pointer-events-none pl-1">
                      <span className="w-5 h-5 rounded-md bg-slate-900/45 text-white font-mono font-bold text-[10px] flex items-center justify-center tabular-nums">
                        {idx + 1}
                      </span>
                      <span className="text-[11px] font-bold text-white/95 drop-shadow-xs truncate max-w-[140px]">
                        {runner.name}
                      </span>
                      {isStumbling ? (
                        <span className="px-1.5 py-0.5 rounded bg-amber-300 text-amber-950 text-[9px] font-black shadow-2xs">
                          Vấp ngã!
                        </span>
                      ) : isLeader ? (
                        <span className="text-[10px] font-black text-amber-200 drop-shadow-xs">
                          · Dẫn đầu
                        </span>
                      ) : null}
                    </div>

                    {/* Running Student Sprite */}
                    <div
                      className="absolute top-1/2 z-10 flex items-center"
                      style={{
                        left: `calc(${runner.progress * 0.83}% + 4px)`,
                        transform: `translateY(calc(-50% + ${bounceY}px)) rotate(${leanDeg}deg)`,
                      }}
                    >
                      <RunningStudentSvg
                        jerseyColor={runner.jerseyColor}
                        shortsColor={runner.shortsColor}
                        hairColor={runner.hairColor}
                        headbandColor={runner.headbandColor}
                        skinColor={runner.skinColor}
                        number={idx + 1}
                        stridePhase={runner.stridePhase}
                        isMoving={isMoving}
                        isBoosting={runner.boostTimer > 0 && runner.finishedOrder === null}
                        isStumbling={isStumbling}
                      />
                    </div>

                    {/* Finish Rank Badge */}
                    {runner.finishedOrder !== null && runner.finishedOrder <= 3 && (
                      <span
                        className={`ml-auto mr-7 z-10 px-1.5 py-0.5 rounded font-mono font-black text-[10px] ${
                          runner.finishedOrder === 1
                            ? 'bg-amber-300 text-amber-950'
                            : runner.finishedOrder === 2
                            ? 'bg-slate-100 text-slate-800'
                            : 'bg-orange-200 text-orange-950'
                        }`}
                      >
                        #{runner.finishedOrder}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Live Podium during/after race */}
      {podium.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {podium.slice(0, 3).map((p) => (
            <span
              key={p.id}
              className={`px-2.5 py-1 rounded-lg font-bold inline-flex items-center gap-1 border ${
                p.rank === 1
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-slate-50 border-slate-200 text-slate-700'
              }`}
            >
              <Trophy size={12} className={p.rank === 1 ? 'text-amber-500' : 'text-slate-400'} />
              <span>
                Hạng {p.rank}: {p.name}
              </span>
            </span>
          ))}
        </div>
      )}

      {/* Primary Action Button */}
      {!hasWinner && (
        <button
          type="button"
          onClick={onRequestRace}
          disabled={isBusy || students.length === 0}
          className="w-full py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-xs transition-colors cursor-pointer whitespace-nowrap"
        >
          <Footprints size={14} />
          <span>{isRacing ? 'Các bạn học sinh đang bứt tốc...' : 'Xuất Phát Chạy Đua'}</span>
        </button>
      )}
    </div>
  );
};

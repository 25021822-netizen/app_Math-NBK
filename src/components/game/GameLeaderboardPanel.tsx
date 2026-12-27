import React, { useMemo, useState } from 'react';
import { GamePlayerStats, UserProfile } from '../../types/math';
import { safeGamePlayerKey } from '../../services/dbSyncService';
import { Award, Medal, Search, Trophy, User, Users } from 'lucide-react';

interface GameLeaderboardPanelProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  gameLeaderboard: Record<string, GamePlayerStats>;
}

type GradeFilter = 'all' | 10 | 11 | 12;
type SortBy = 'totalAnswered' | 'totalCorrect' | 'totalScore' | 'bestStreak';

interface RankedStudentRow {
  studentId: string;
  studentName: string;
  grade: 10 | 11 | 12;
  avatar?: string;
  schoolName?: string;
  totalAnswered: number;
  totalCorrect: number;
  totalScore: number;
  bestStreak: number;
  gamesPlayed: number;
  accuracy: number;
  lastPlayedAt?: string;
  rank: number;
  isMe: boolean;
}

function normalizeGrade(val: unknown): 10 | 11 | 12 {
  const num = Number(val);
  if (num === 10) return 10;
  if (num === 11) return 11;
  return 12;
}

export const GameLeaderboardPanel: React.FC<GameLeaderboardPanelProps> = ({
  currentUser,
  allUsers,
  gameLeaderboard,
}) => {
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>('all');
  const [sortBy, setSortBy] = useState<SortBy>('totalAnswered');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const myKey = safeGamePlayerKey(currentUser.id);

  // Hợp nhất toàn bộ học sinh trên toàn server với dữ liệu bảng xếp hạng trò chơi
  const allServerStudents = useMemo<RankedStudentRow[]>(() => {
    const merged = new Map<
      string,
      Omit<RankedStudentRow, 'rank' | 'accuracy' | 'isMe'>
    >();

    // 1. Nạp trước toàn bộ tài khoản học sinh đang có trên server (kể cả chưa chơi -> 0 câu)
    (allUsers || []).forEach((u) => {
      if (!u || !u.id || u.role !== 'student' || u.status === 'rejected') return;
      const key = safeGamePlayerKey(u.id);
      const stats = gameLeaderboard[key];
      merged.set(key, {
        studentId: u.id,
        studentName: u.name || stats?.studentName || 'Học sinh',
        grade: normalizeGrade(u.grade ?? stats?.grade),
        avatar: u.avatar || stats?.avatar,
        schoolName: u.schoolName || stats?.schoolName,
        totalAnswered: Math.max(0, Number(stats?.totalAnswered) || 0),
        totalCorrect: Math.max(0, Number(stats?.totalCorrect) || 0),
        totalScore: Math.max(0, Number(stats?.totalScore) || 0),
        bestStreak: Math.max(0, Number(stats?.bestStreak) || 0),
        gamesPlayed: Math.max(0, Number(stats?.gamesPlayed) || 0),
        lastPlayedAt: stats?.lastPlayedAt,
      });
    });

    // 2. Bổ sung các bản ghi leaderboard đã lưu nếu tài khoản chưa kịp có trong danh sách users
    Object.entries(gameLeaderboard || {}).forEach(([k, stats]) => {
      if (!stats || !stats.studentId) return;
      const key = safeGamePlayerKey(stats.studentId || k);
      if (merged.has(key)) return;
      const matchedUser = (allUsers || []).find(
        (u) => u && safeGamePlayerKey(u.id) === key
      );
      if (matchedUser && matchedUser.role !== 'student') return;
      merged.set(key, {
        studentId: stats.studentId,
        studentName: stats.studentName || 'Học sinh',
        grade: normalizeGrade(stats.grade),
        avatar: stats.avatar,
        schoolName: stats.schoolName,
        totalAnswered: Math.max(0, Number(stats.totalAnswered) || 0),
        totalCorrect: Math.max(0, Number(stats.totalCorrect) || 0),
        totalScore: Math.max(0, Number(stats.totalScore) || 0),
        bestStreak: Math.max(0, Number(stats.bestStreak) || 0),
        gamesPlayed: Math.max(0, Number(stats.gamesPlayed) || 0),
        lastPlayedAt: stats.lastPlayedAt,
      });
    });

    const list = Array.from(merged.values()).map((row) => ({
      ...row,
      accuracy:
        row.totalAnswered > 0 ? Math.round((row.totalCorrect / row.totalAnswered) * 100) : 0,
      isMe: safeGamePlayerKey(row.studentId) === myKey,
    }));

    // Sắp xếp theo tiêu chí chính + tiêu chí phụ ổn định
    list.sort((a, b) => {
      if (b[sortBy] !== a[sortBy]) return b[sortBy] - a[sortBy];
      if (b.totalAnswered !== a.totalAnswered) return b.totalAnswered - a.totalAnswered;
      if (b.totalCorrect !== a.totalCorrect) return b.totalCorrect - a.totalCorrect;
      if (b.totalScore !== a.totalScore) return b.totalScore - a.totalScore;
      return a.studentName.localeCompare(b.studentName, 'vi');
    });

    return list.map((row, idx) => ({ ...row, rank: idx + 1 }));
  }, [allUsers, gameLeaderboard, myKey, sortBy]);

  const gradeCounts = useMemo(() => {
    const c = { all: allServerStudents.length, 10: 0, 11: 0, 12: 0 };
    allServerStudents.forEach((r) => {
      c[r.grade] += 1;
    });
    return c;
  }, [allServerStudents]);

  const gradeRankedRows = useMemo(() => {
    const filtered =
      gradeFilter === 'all'
        ? allServerStudents
        : allServerStudents.filter((r) => r.grade === gradeFilter);
    return filtered.map((r, idx) => ({ ...r, rank: idx + 1 }));
  }, [allServerStudents, gradeFilter]);

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return gradeRankedRows;
    return gradeRankedRows.filter(
      (r) =>
        r.studentName.toLowerCase().includes(q) ||
        (r.schoolName || '').toLowerCase().includes(q)
    );
  }, [gradeRankedRows, searchQuery]);

  const activePlayersCount = useMemo(
    () => gradeRankedRows.filter((r) => r.totalAnswered > 0).length,
    [gradeRankedRows]
  );

  const totalQuestionsSolved = useMemo(
    () => gradeRankedRows.reduce((sum, r) => sum + r.totalAnswered, 0),
    [gradeRankedRows]
  );

  const top3 = useMemo(
    () => gradeRankedRows.filter((r) => r.totalAnswered > 0).slice(0, 3),
    [gradeRankedRows]
  );

  const myGlobalRow = allServerStudents.find((r) => r.isMe) || null;
  const myGradeRank = useMemo(() => {
    if (!myGlobalRow) return null;
    const sameGrade = allServerStudents.filter((r) => r.grade === myGlobalRow.grade);
    const idx = sameGrade.findIndex((r) => r.isMe);
    return idx >= 0 ? { rank: idx + 1, total: sameGrade.length } : null;
  }, [allServerStudents, myGlobalRow]);

  return (
    <div className="space-y-5">
      {/* Thống kê cá nhân nhanh (nếu là học sinh) */}
      {myGlobalRow && (
        <div className="p-4 sm:p-5 rounded-2xl bg-slate-900 text-white flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <div className="text-xs text-slate-300">Thứ hạng hiện tại của bạn</div>
            <div className="text-lg font-extrabold flex items-center gap-2 flex-wrap tabular-nums">
              <span>Hạng #{myGlobalRow.rank} / {allServerStudents.length} toàn server</span>
              {myGradeRank && (
                <>
                  <span className="text-slate-500">·</span>
                  <span className="text-amber-300">
                    #{myGradeRank.rank} / {myGradeRank.total} Khối {myGlobalRow.grade}
                  </span>
                </>
              )}
            </div>
          </div>
          <div className="flex items-center gap-5 text-xs tabular-nums flex-wrap">
            <div>
              <div className="text-slate-400">Tổng câu làm</div>
              <div className="text-base font-mono font-extrabold text-white">
                {myGlobalRow.totalAnswered}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Câu đúng</div>
              <div className="text-base font-mono font-extrabold text-emerald-400">
                {myGlobalRow.totalCorrect}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Tỉ lệ</div>
              <div className="text-base font-mono font-extrabold text-sky-300">
                {myGlobalRow.accuracy}%
              </div>
            </div>
            <div>
              <div className="text-slate-400">Điểm game</div>
              <div className="text-base font-mono font-extrabold text-amber-300">
                {myGlobalRow.totalScore}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bộ lọc khối lớp + Sắp xếp + Tìm kiếm */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100">
            {(
              [
                { id: 'all' as const, label: `Tất cả (${gradeCounts.all})` },
                { id: 10 as const, label: `Khối 10 (${gradeCounts[10]})` },
                { id: 11 as const, label: `Khối 11 (${gradeCounts[11]})` },
                { id: 12 as const, label: `Khối 12 (${gradeCounts[12]})` },
              ] as const
            ).map((g) => (
              <button
                key={String(g.id)}
                type="button"
                onClick={() => setGradeFilter(g.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer tabular-nums transition-colors ${
                  gradeFilter === g.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {g.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100">
            {(
              [
                { id: 'totalAnswered' as const, label: 'Tổng câu làm' },
                { id: 'totalCorrect' as const, label: 'Câu đúng' },
                { id: 'totalScore' as const, label: 'Điểm game' },
                { id: 'bestStreak' as const, label: 'Chuỗi đúng' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortBy(s.id)}
                className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  sortBy === s.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative min-w-[210px] flex-1 sm:flex-initial">
          <Search
            size={14}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm tên học sinh hoặc trường..."
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      {/* Tổng quan nhanh */}
      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 tabular-nums">
        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
          <Users size={14} className="text-slate-500" />
          {gradeRankedRows.length} học sinh{' '}
          {gradeFilter === 'all' ? 'trên toàn server' : `thuộc Khối ${gradeFilter}`}
        </span>
        <span aria-hidden="true">·</span>
        <span>{activePlayersCount} học sinh đã tham gia chơi</span>
        <span aria-hidden="true">·</span>
        <span>Tổng {totalQuestionsSolved.toLocaleString('vi-VN')} lượt câu hỏi đã hoàn thành</span>
      </div>

      {/* Top 3 Podium */}
      {top3.length > 0 && !searchQuery.trim() && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch">
          {top3.map((p, idx) => {
            const medalCfg =
              idx === 0
                ? {
                    wrap: 'bg-amber-50 border-amber-300',
                    icon: Trophy,
                    iconCls: 'bg-amber-500 text-white',
                    label: 'Hạng 1',
                  }
                : idx === 1
                  ? {
                      wrap: 'bg-slate-50 border-slate-300',
                      icon: Medal,
                      iconCls: 'bg-slate-500 text-white',
                      label: 'Hạng 2',
                    }
                  : {
                      wrap: 'bg-orange-50/70 border-orange-200',
                      icon: Award,
                      iconCls: 'bg-orange-600 text-white',
                      label: 'Hạng 3',
                    };
            const Icon = medalCfg.icon;
            return (
              <div
                key={p.studentId}
                className={`p-4 rounded-2xl border flex items-center justify-between gap-3 ${medalCfg.wrap}`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${medalCfg.iconCls}`}
                  >
                    <Icon size={20} />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-slate-500">
                      {medalCfg.label} · Khối {p.grade}
                    </div>
                    <div className="text-sm font-extrabold text-slate-900 truncate">
                      {p.studentName}
                    </div>
                    <div className="text-xs text-slate-600 tabular-nums">
                      {p.totalCorrect} đúng / {p.totalAnswered} câu ({p.accuracy}%)
                    </div>
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="font-mono font-extrabold text-base text-slate-900">
                    {sortBy === 'totalScore'
                      ? `${p.totalScore}đ`
                      : sortBy === 'bestStreak'
                        ? `${p.bestStreak}`
                        : sortBy === 'totalCorrect'
                          ? `${p.totalCorrect}`
                          : `${p.totalAnswered}`}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {sortBy === 'totalScore'
                      ? 'điểm'
                      : sortBy === 'bestStreak'
                        ? 'chuỗi'
                        : sortBy === 'totalCorrect'
                          ? 'câu đúng'
                          : 'câu làm'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Bảng đầy đủ toàn bộ học sinh trên toàn server */}
      <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-3 px-4 font-semibold w-16">Hạng</th>
                <th className="py-3 px-4 font-semibold">Học sinh</th>
                <th className="py-3 px-3 font-semibold text-center whitespace-nowrap">Khối</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Tổng câu làm</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Câu đúng</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Tỉ lệ</th>
                <th className="py-3 px-3 font-semibold text-right whitespace-nowrap">Chuỗi cao nhất</th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Điểm game</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 px-4 text-center text-slate-500">
                    Không tìm thấy học sinh nào khớp với bộ lọc hiện tại.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row) => (
                  <tr
                    key={row.studentId}
                    className={`transition-colors ${
                      row.isMe
                        ? 'bg-blue-50/75 font-semibold'
                        : 'hover:bg-slate-50/80'
                    }`}
                  >
                    <td className="py-3 px-4 font-mono tabular-nums font-bold text-slate-700">
                      #{row.rank}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                          {row.avatar ? (
                            <img
                              src={row.avatar}
                              alt={row.studentName}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <User size={14} className="text-slate-500" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-slate-900 font-semibold truncate">
                            {row.studentName}
                            {row.isMe ? ' (Bạn)' : ''}
                          </div>
                          {row.schoolName ? (
                            <div className="text-[11px] text-slate-500 truncate">
                              {row.schoolName}
                            </div>
                          ) : row.totalAnswered === 0 ? (
                            <div className="text-[11px] text-slate-400">Chưa tham gia chơi</div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-center whitespace-nowrap text-slate-700 font-semibold tabular-nums">
                      Khối {row.grade}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-slate-900">
                      {row.totalAnswered}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      {row.totalCorrect}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                      {row.totalAnswered > 0 ? `${row.accuracy}%` : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700">
                      {row.bestStreak}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-blue-700">
                      {row.totalScore.toLocaleString('vi-VN')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

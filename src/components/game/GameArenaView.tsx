import React, { useEffect, useMemo, useState } from 'react';
import {
  GAME_SUBJECTS,
  GamePlayerStats,
  GameQuestion,
  GameSubject,
  UserProfile,
} from '../../types/math';
import {
  dbClearAllGameQuestions,
  dbDeleteGameQuestion,
  dbFetchGameState,
  dbRecordGameStats,
  dbSaveGameQuestions,
  getCachedGameQuestions,
  safeGamePlayerKey,
} from '../../services/dbSyncService';
import { GamePlayPanel } from './GamePlayPanel';
import { GameLeaderboardPanel } from './GameLeaderboardPanel';
import { GameQuestionManagerPanel } from './GameQuestionManagerPanel';
import {
  DEFAULT_GAME_TIMER_SETTINGS,
  GameSettingsPanel,
  GameTimerSettings,
} from './GameSettingsPanel';
import { buildSharedGamePool } from './gamePool';
import { ArrowLeft, Loader2, RefreshCw } from 'lucide-react';

interface GameArenaViewProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  gameQuestions: GameQuestion[];
  gameLeaderboard: Record<string, GamePlayerStats>;
}

type ArenaTab = 'play' | 'leaderboard' | 'manage';

const SOUND_STORAGE_KEY = 'math_liki_game_sound';
const SUBJECT_PREFS_STORAGE_KEY = 'math_liki_game_subjects';
const TIMER_PREFS_STORAGE_KEY = 'math_liki_game_timer';

function clampTimerSeconds(raw: unknown, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(10, Math.min(600, Math.round(num)));
}

export const GameArenaView: React.FC<GameArenaViewProps> = ({
  currentUser,
  allUsers,
  gameQuestions,
  gameLeaderboard,
}) => {
  const isAdmin = currentUser.role === 'admin';
  const [activeTab, setActiveTab] = useState<ArenaTab>('play');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SOUND_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });

  // Rỗng = luyện tất cả 10 môn
  const [selectedSubjects, setSelectedSubjects] = useState<GameSubject[]>(() => {
    try {
      const raw = window.localStorage.getItem(SUBJECT_PREFS_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const validSet = new Set<string>(GAME_SUBJECTS);
      return parsed.filter(
        (item): item is GameSubject => typeof item === 'string' && validSet.has(item)
      );
    } catch {
      return [];
    }
  });

  const [timerSettings, setTimerSettings] = useState<GameTimerSettings>(() => {
    try {
      const raw = window.localStorage.getItem(TIMER_PREFS_STORAGE_KEY);
      if (!raw) return DEFAULT_GAME_TIMER_SETTINGS;
      const parsed = JSON.parse(raw);
      return {
        enabled: Boolean(parsed?.enabled),
        mcqSeconds: clampTimerSeconds(parsed?.mcqSeconds, DEFAULT_GAME_TIMER_SETTINGS.mcqSeconds),
        trueFalseSeconds: clampTimerSeconds(
          parsed?.trueFalseSeconds,
          DEFAULT_GAME_TIMER_SETTINGS.trueFalseSeconds
        ),
        shortAnswerSeconds: clampTimerSeconds(
          parsed?.shortAnswerSeconds,
          DEFAULT_GAME_TIMER_SETTINGS.shortAnswerSeconds
        ),
      };
    } catch {
      return DEFAULT_GAME_TIMER_SETTINGS;
    }
  });

  const [localGameQuestions, setLocalGameQuestions] = useState<GameQuestion[]>(() =>
    gameQuestions.length > 0 ? gameQuestions : getCachedGameQuestions()
  );
  const effectiveGameQuestions = useMemo(
    () => (gameQuestions.length > 0 ? gameQuestions : localGameQuestions),
    [gameQuestions, localGameQuestions]
  );

  const [isLoadingGame, setIsLoadingGame] = useState<boolean>(
    () => effectiveGameQuestions.length === 0
  );
  const [gameLoadError, setGameLoadError] = useState<string>('');
  const [isHydratingGame, setIsHydratingGame] = useState<boolean>(false);

  useEffect(() => {
    if (gameQuestions.length > 0) {
      setLocalGameQuestions(gameQuestions);
      setGameLoadError('');
      setIsLoadingGame(false);
    }
  }, [gameQuestions]);

  const loadGameData = async (force = false) => {
    setIsLoadingGame(true);
    setGameLoadError('');
    try {
      const res = await dbFetchGameState(force);
      setIsHydratingGame(Boolean(res.hydrating));
      if (res.gameQuestions.length > 0) {
        setLocalGameQuestions(res.gameQuestions);
        setGameLoadError('');
      } else if (res.error) {
        setGameLoadError(res.error);
      }
      return res;
    } catch {
      setGameLoadError('Không thể kết nối máy chủ để tải câu hỏi.');
      return null;
    } finally {
      setIsLoadingGame(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const MAX_RETRIES = 6;

    const runFetch = async (force: boolean) => {
      if (cancelled) return;
      if (attempts === 0 && effectiveGameQuestions.length === 0) {
        setIsLoadingGame(true);
      }
      const res = await dbFetchGameState(force);
      if (cancelled) return;
      setIsHydratingGame(Boolean(res.hydrating));
      if (res.gameQuestions.length > 0) {
        setLocalGameQuestions(res.gameQuestions);
        setGameLoadError('');
        setIsLoadingGame(false);
        return;
      }
      if (res.hydrating && attempts < MAX_RETRIES) {
        attempts += 1;
        setIsLoadingGame(true);
        retryTimer = setTimeout(() => {
          void runFetch(true);
        }, 1500);
        return;
      }
      if (res.error) {
        setGameLoadError(res.error);
      }
      setIsLoadingGame(false);
    };

    void runFetch(false);

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, []);

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SOUND_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const handleChangeSubjects = (next: GameSubject[]) => {
    const normalized = next.length >= GAME_SUBJECTS.length ? [] : next;
    setSelectedSubjects(normalized);
    try {
      window.localStorage.setItem(SUBJECT_PREFS_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore
    }
  };

  const handleChangeTimerSettings = (next: GameTimerSettings) => {
    const sanitized: GameTimerSettings = {
      enabled: Boolean(next.enabled),
      mcqSeconds: clampTimerSeconds(next.mcqSeconds, DEFAULT_GAME_TIMER_SETTINGS.mcqSeconds),
      trueFalseSeconds: clampTimerSeconds(
        next.trueFalseSeconds,
        DEFAULT_GAME_TIMER_SETTINGS.trueFalseSeconds
      ),
      shortAnswerSeconds: clampTimerSeconds(
        next.shortAnswerSeconds,
        DEFAULT_GAME_TIMER_SETTINGS.shortAnswerSeconds
      ),
    };
    setTimerSettings(sanitized);
    try {
      window.localStorage.setItem(TIMER_PREFS_STORAGE_KEY, JSON.stringify(sanitized));
    } catch {
      // ignore
    }
  };

  const myKey = safeGamePlayerKey(currentUser.id);
  const myStats = gameLeaderboard[myKey] || null;

  const sharedPool = useMemo(
    () => buildSharedGamePool(effectiveGameQuestions),
    [effectiveGameQuestions]
  );

  const handleRecordAnswer = async (payload: {
    answeredDelta: number;
    correctDelta: number;
    scoreDelta: number;
    currentStreak: number;
    bestStreak: number;
    gamesPlayedDelta?: number;
    questionId?: string;
    isCorrect?: boolean;
  }) => {
    const userGrade: 10 | 11 | 12 =
      currentUser.grade === 10 || currentUser.grade === 11 ? currentUser.grade : 12;
    await dbRecordGameStats({
      studentId: currentUser.id,
      studentName: currentUser.name,
      grade: userGrade,
      avatar: currentUser.avatar,
      schoolName: currentUser.schoolName,
      ...payload,
    });
  };

  const handleSaveQuestions = async (items: GameQuestion[]) => {
    const ok = await dbSaveGameQuestions(items, currentUser.id);
    if (ok) {
      setLocalGameQuestions(getCachedGameQuestions());
    }
    return ok;
  };

  const handleDeleteQuestion = async (questionId: string) => {
    const ok = await dbDeleteGameQuestion(questionId, currentUser.id);
    if (ok) {
      setLocalGameQuestions((prev) => prev.filter((q) => q.id !== questionId));
    }
    return ok;
  };

  const handleClearAllQuestions = async () => {
    const res = await dbClearAllGameQuestions(currentUser.id);
    if (res.success) {
      setLocalGameQuestions([]);
    }
    return res;
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-5">
      {activeTab !== 'play' && (
        <div>
          <button
            type="button"
            onClick={() => setActiveTab('play')}
            className="h-9 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            <ArrowLeft size={14} />
            <span>Về sảnh luyện tập</span>
          </button>
        </div>
      )}

      {/* Nội dung từng mục */}
      {activeTab === 'play' && sharedPool.length === 0 && (isLoadingGame || isHydratingGame) ? (
        <div className="bg-white rounded-3xl border border-slate-200/80 shadow-xs p-8 sm:p-12 text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
            <Loader2 size={22} className="animate-spin" />
          </div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            Đang tải kho câu hỏi luyện tập...
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
            {isHydratingGame
              ? 'Hệ thống đang đồng bộ bộ câu hỏi mới nhất. Vui lòng đợi trong giây lát.'
              : 'Dữ liệu đang được tải từ máy chủ, học sinh không cần tài khoản quản trị để chơi.'}
          </p>
        </div>
      ) : activeTab === 'play' && sharedPool.length === 0 && gameLoadError ? (
        <div className="bg-white rounded-3xl border border-rose-200/80 shadow-xs p-8 sm:p-12 text-center space-y-4">
          <h2 className="text-base sm:text-lg font-bold text-slate-900">
            Chưa tải được kho câu hỏi
          </h2>
          <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">{gameLoadError}</p>
          <div className="flex items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => void loadGameData(true)}
              className="h-10 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors"
            >
              <RefreshCw size={15} />
              <span>Thử tải lại</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('manage')}
                className="h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer transition-colors"
              >
                Mở quản lý câu hỏi
              </button>
            )}
          </div>
        </div>
      ) : activeTab === 'play' ? (
        <GamePlayPanel
          currentUser={currentUser}
          sharedPool={sharedPool}
          myStats={myStats}
          isAdmin={isAdmin}
          selectedSubjects={selectedSubjects}
          timerSettings={timerSettings}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
          onOpenSettings={() => setSettingsOpen(true)}
          onResetAllSubjects={() => handleChangeSubjects([])}
          onRecordAnswer={handleRecordAnswer}
          onOpenLeaderboard={() => setActiveTab('leaderboard')}
          onOpenManageQuestions={() => {
            if (isAdmin) setActiveTab('manage');
          }}
          onRetryLoad={() => void loadGameData(true)}
        />
      ) : null}

      {activeTab === 'leaderboard' && (
        <GameLeaderboardPanel
          currentUser={currentUser}
          allUsers={allUsers}
          gameLeaderboard={gameLeaderboard}
        />
      )}

      {activeTab === 'manage' && isAdmin && (
        <GameQuestionManagerPanel
          currentUser={currentUser}
          gameQuestions={effectiveGameQuestions}
          onSaveQuestions={handleSaveQuestions}
          onDeleteQuestion={handleDeleteQuestion}
          onClearAllQuestions={handleClearAllQuestions}
        />
      )}

      {/* Modal cài đặt môn, đồng hồ đếm ngược & âm thanh */}
      <GameSettingsPanel
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        selectedSubjects={selectedSubjects}
        onChangeSubjects={handleChangeSubjects}
        timerSettings={timerSettings}
        onChangeTimerSettings={handleChangeTimerSettings}
        soundEnabled={soundEnabled}
        onToggleSound={handleToggleSound}
      />
    </div>
  );
};

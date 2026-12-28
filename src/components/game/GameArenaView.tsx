import React, { useEffect, useMemo, useState } from 'react';
import {
  Exam,
  GAME_SUBJECTS,
  GamePlayerStats,
  GameQuestion,
  GameSubject,
  QuestionBankItem,
  UserProfile,
} from '../../types/math';
import {
  dbClearAllGameQuestions,
  dbDeleteGameQuestion,
  dbFetchGameState,
  dbRecordGameStats,
  dbSaveGameQuestions,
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
import { Gamepad2, RefreshCw, Settings, Trophy, Upload } from 'lucide-react';

interface GameArenaViewProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  examsList: Exam[];
  questionBank: QuestionBankItem[];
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
  examsList,
  questionBank,
  gameQuestions,
  gameLeaderboard,
}) => {
  const isTeacherOrAdmin = currentUser.role === 'teacher' || currentUser.role === 'admin';
  const [activeTab, setActiveTab] = useState<ArenaTab>('play');
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SOUND_STORAGE_KEY) !== '0';
    } catch {
      return true;
    }
  });

  // Rỗng = luyện tất cả 9 môn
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

  useEffect(() => {
    void dbFetchGameState(false);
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
    () => buildSharedGamePool(gameQuestions, questionBank, examsList),
    [gameQuestions, questionBank, examsList]
  );

  const totalServerStudents = useMemo(
    () => (allUsers || []).filter((u) => u && u.role === 'student' && u.status !== 'rejected').length,
    [allUsers]
  );

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await dbFetchGameState(true);
    } finally {
      window.setTimeout(() => setIsRefreshing(false), 300);
    }
  };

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

  const handleClearAllQuestions = async () => {
    return dbClearAllGameQuestions(currentUser.id);
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
      {/* Header gọn với nút bánh răng Cài đặt đặt ở góc phải */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-slate-200">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900">
            Trò Chơi Luyện Tập
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 tabular-nums">
            {myStats?.totalScore || 0} điểm tích lũy
            {' · '}Mỗi câu đúng +1 điểm
            {' · '}{totalServerStudents} học sinh trên toàn server
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 overflow-x-auto no-scrollbar max-w-full">
            <button
              type="button"
              onClick={() => setActiveTab('play')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeTab === 'play'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Gamepad2 size={14} />
              <span>Luyện tập</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('leaderboard')}
              className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeTab === 'leaderboard'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Trophy size={14} />
              <span>Bảng xếp hạng</span>
            </button>
            {isTeacherOrAdmin && (
              <button
                type="button"
                onClick={() => setActiveTab('manage')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  activeTab === 'manage'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Upload size={14} />
                <span>Tải câu hỏi</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            title="Làm mới dữ liệu trò chơi"
            aria-label="Làm mới dữ liệu trò chơi"
            className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <RefreshCw size={15} className={isRefreshing ? 'animate-spin' : ''} />
          </button>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Cài đặt môn học & đồng hồ đếm ngược"
            aria-label="Cài đặt môn học & đồng hồ đếm ngược"
            className="h-9 w-9 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center cursor-pointer shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            <Settings size={16} />
          </button>
        </div>
      </div>

      {/* Nội dung từng mục */}
      {activeTab === 'play' && (
        <GamePlayPanel
          currentUser={currentUser}
          sharedPool={sharedPool}
          myStats={myStats}
          isTeacherOrAdmin={isTeacherOrAdmin}
          selectedSubjects={selectedSubjects}
          timerSettings={timerSettings}
          soundEnabled={soundEnabled}
          onToggleSound={handleToggleSound}
          onOpenSettings={() => setSettingsOpen(true)}
          onResetAllSubjects={() => handleChangeSubjects([])}
          onRecordAnswer={handleRecordAnswer}
          onOpenLeaderboard={() => setActiveTab('leaderboard')}
          onOpenManageQuestions={() => setActiveTab('manage')}
        />
      )}

      {activeTab === 'leaderboard' && (
        <GameLeaderboardPanel
          currentUser={currentUser}
          allUsers={allUsers}
          gameLeaderboard={gameLeaderboard}
        />
      )}

      {activeTab === 'manage' && isTeacherOrAdmin && (
        <GameQuestionManagerPanel
          currentUser={currentUser}
          gameQuestions={gameQuestions}
          examsList={examsList}
          questionBank={questionBank}
          onSaveQuestions={dbSaveGameQuestions}
          onDeleteQuestion={dbDeleteGameQuestion}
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

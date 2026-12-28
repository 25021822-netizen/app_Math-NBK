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
import { ArrowLeft } from 'lucide-react';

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
    () => buildSharedGamePool(gameQuestions),
    [gameQuestions]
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
    return dbSaveGameQuestions(items, currentUser.id);
  };

  const handleDeleteQuestion = async (questionId: string) => {
    return dbDeleteGameQuestion(questionId, currentUser.id);
  };

  const handleClearAllQuestions = async () => {
    return dbClearAllGameQuestions(currentUser.id);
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
      {activeTab === 'play' && (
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
        />
      )}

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
          gameQuestions={gameQuestions}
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

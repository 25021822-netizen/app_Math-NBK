import React, { useEffect, useMemo, useState } from 'react';
import {
  Exam,
  GamePlayerStats,
  GameQuestion,
  QuestionBankItem,
  UserProfile,
} from '../../types/math';
import {
  dbDeleteGameQuestion,
  dbFetchGameState,
  dbRecordGameStats,
  dbSaveGameQuestions,
  safeGamePlayerKey,
} from '../../services/dbSyncService';
import { GamePlayPanel } from './GamePlayPanel';
import { GameLeaderboardPanel } from './GameLeaderboardPanel';
import { GameQuestionManagerPanel } from './GameQuestionManagerPanel';
import { buildSharedGamePool } from './gamePool';
import { Gamepad2, RefreshCw, Trophy, Upload } from 'lucide-react';

interface GameArenaViewProps {
  currentUser: UserProfile;
  allUsers: UserProfile[];
  examsList: Exam[];
  questionBank: QuestionBankItem[];
  gameQuestions: GameQuestion[];
  gameLeaderboard: Record<string, GamePlayerStats>;
}

type ArenaTab = 'play' | 'leaderboard' | 'manage';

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
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);

  useEffect(() => {
    void dbFetchGameState();
  }, []);

  const myKey = safeGamePlayerKey(currentUser.id);
  const myStats = gameLeaderboard[myKey] || null;

  const sharedPool = useMemo(
    () => buildSharedGamePool(gameQuestions, questionBank, examsList),
    [gameQuestions, questionBank, examsList]
  );

  const mySolvedInPoolCount = useMemo(() => {
    const solvedSet = new Set(myStats?.answeredCorrectQuestionIds || []);
    return sharedPool.reduce((sum, q) => (solvedSet.has(q.id) ? sum + 1 : sum), 0);
  }, [myStats?.answeredCorrectQuestionIds, sharedPool]);

  const totalServerStudents = useMemo(
    () => (allUsers || []).filter((u) => u && u.role === 'student' && u.status !== 'rejected').length,
    [allUsers]
  );

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await dbFetchGameState();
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

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Gamepad2 size={20} />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900">
                Trò Chơi Luyện Tập & Đua Top Server
              </h1>
              <p className="text-xs text-slate-500 tabular-nums">
                Đã làm đúng {mySolvedInPoolCount}/{sharedPool.length} câu trong kho đề chung
                {' · '}Mỗi câu đúng +1 điểm
                {' · '}{totalServerStudents} học sinh trên toàn server
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100">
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
              <span>Chơi Ngay</span>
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
              <span>Bảng Xếp Hạng</span>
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
                <span>Tải Câu Hỏi</span>
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleRefresh}
            title="Làm mới câu hỏi và bảng xếp hạng mới nhất"
            className="h-9 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw size={13} className={isRefreshing ? 'animate-spin' : ''} />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      {activeTab === 'play' && (
        <GamePlayPanel
          currentUser={currentUser}
          sharedPool={sharedPool}
          myStats={myStats}
          isTeacherOrAdmin={isTeacherOrAdmin}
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
        />
      )}
    </div>
  );
};

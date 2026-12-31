import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Hand,
  Headphones,
  Heart,
  Link2,
  ListMusic,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MousePointerClick,
  Music,
  Palette,
  Send,
  SkipForward,
  Sparkles,
  Tv,
  Upload,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { UserProfile } from '../../types/math';
import {
  KARAOKE_AVATAR_COLORS,
  KARAOKE_SONGS,
  KaraokeEmote,
  KaraokeReactionEvent,
  KaraokeReactionType,
  KaraokeRoomSnapshot,
  extractYouTubeVideoId,
  getActiveLyricIndex,
  hashStringToColor,
  hashStringToHairStyle,
} from './karaokeTypes';
import {
  KaraokeBackingSynth,
  KaraokeMicController,
  KaraokeVoicePlayer,
  playKaraokeSfx,
} from './karaokeAudio';
import { KaraokeWorld3D } from './karaokeWorld3D';
import { buildServerAuthHeaders, getServerAuthToken } from '../../services/dbSyncService';

interface KaraokeRoomViewProps {
  currentUser: UserProfile;
}

type ConnectionMode = 'connecting' | 'ws' | 'http';

const COLOR_STORAGE_KEY_PREFIX = 'karaoke_avatar_color_';

function formatSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

export const KaraokeRoomView: React.FC<KaraokeRoomViewProps> = ({ currentUser }) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<KaraokeWorld3D | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const synthRef = useRef<KaraokeBackingSynth | null>(null);
  const micRef = useRef<KaraokeMicController | null>(null);
  const voicePlayerRef = useRef<KaraokeVoicePlayer | null>(null);
  const remoteVoiceTimerRef = useRef<number | null>(null);
  const customAudioRef = useRef<HTMLAudioElement | null>(null);
  const customAudioUrlRef = useRef<string | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const httpPollTimerRef = useRef<number | null>(null);
  const lastSeenSingerIdRef = useRef<string | null>(null);
  const lastMicSendRef = useRef<number>(0);
  const connModeRef = useRef<ConnectionMode>('connecting');
  const musicMutedRef = useRef<boolean>(false);
  const musicVolumeRef = useRef<number>(0.3);
  const voiceMutedRef = useRef<boolean>(false);
  const serverTimeOffsetRef = useRef<number>(0);
  const lastRoomVersionRef = useRef<number>(0);
  const lastServerTimeRef = useRef<number>(0);
  const lastAutoRejoinMsRef = useRef<number>(0);
  const currentSingerRef = useRef<KaraokeRoomSnapshot['currentSinger']>(null);
  const finishedQueueIdsRef = useRef<Set<string>>(new Set());
  const seenReactionIdsRef = useRef<Set<string>>(new Set());
  const reactionTimersRef = useRef<Set<number>>(new Set());
  const leftSentRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const userNameRef = useRef<string>(currentUser.name);
  const userRoleRef = useRef<UserProfile['role']>(currentUser.role);
  userNameRef.current = currentUser.name;
  userRoleRef.current = currentUser.role;

  const savedColor = useMemo(() => {
    try {
      const stored = window.localStorage.getItem(`${COLOR_STORAGE_KEY_PREFIX}${currentUser.id}`);
      if (stored && KARAOKE_AVATAR_COLORS.includes(stored)) return stored;
    } catch {
      // ignore storage errors
    }
    return hashStringToColor(currentUser.id);
  }, [currentUser.id]);

  const [avatarColor, setAvatarColor] = useState<string>(savedColor);
  const avatarColorRef = useRef<string>(savedColor);
  avatarColorRef.current = avatarColor;

  const hairStyle = useMemo(() => hashStringToHairStyle(currentUser.id), [currentUser.id]);

  const [snapshot, setSnapshot] = useState<KaraokeRoomSnapshot>({
    roomVersion: 0,
    players: [],
    queue: [],
    currentSinger: null,
    chat: [],
    serverTime: Date.now(),
  });
  const [connMode, setConnMode] = useState<ConnectionMode>('connecting');
  const [cameraMode, setCameraMode] = useState<'follow' | 'stage'>('follow');
  const [nearMic, setNearMic] = useState<boolean>(false);
  const [showColorMenu, setShowColorMenu] = useState<boolean>(false);
  const [activeDrawer, setActiveDrawer] = useState<'queue' | 'chat' | null>(null);
  const [showRegisterModal, setShowRegisterModal] = useState<boolean>(false);

  // Audio & mic state
  const [micOn, setMicOn] = useState<boolean>(false);
  const [micMonitor, setMicMonitor] = useState<boolean>(false);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [remoteMicLevel, setRemoteMicLevel] = useState<number>(0);
  const [micNotice, setMicNotice] = useState<string | null>(null);
  const [musicMuted, setMusicMuted] = useState<boolean>(false);
  const [musicVolume, setMusicVolume] = useState<number>(0.3);
  const [voiceMuted, setVoiceMuted] = useState<boolean>(false);
  const [voiceVolume, setVoiceVolume] = useState<number>(0.95);
  const [voiceBlocked, setVoiceBlocked] = useState<boolean>(false);
  const [remoteVoiceName, setRemoteVoiceName] = useState<string | null>(null);
  const [remoteVoiceLevel, setRemoteVoiceLevel] = useState<number>(0);
  const [customTrackName, setCustomTrackName] = useState<string | null>(null);
  const [lyricTick, setLyricTick] = useState<number>(0);
  const [reactionFeed, setReactionFeed] = useState<
    Array<{ id: string; userName: string; color: string; type: KaraokeReactionType }>
  >([]);

  // Register song modal form
  const [selectedSongId, setSelectedSongId] = useState<string>(KARAOKE_SONGS[0].id);
  const [customSongTitle, setCustomSongTitle] = useState<string>('');
  const [customLyricsText, setCustomLyricsText] = useState<string>('');
  const [queueYoutubeInput, setQueueYoutubeInput] = useState<string>('');
  const [queueYoutubeError, setQueueYoutubeError] = useState<string | null>(null);

  // Stage backdrop YouTube video state
  const [showYoutubeModal, setShowYoutubeModal] = useState<boolean>(false);
  const [youtubeUrlInput, setYoutubeUrlInput] = useState<string>('');
  const [youtubeTitleInput, setYoutubeTitleInput] = useState<string>('');
  const [youtubeError, setYoutubeError] = useState<string | null>(null);
  const [youtubeMuted, setYoutubeMuted] = useState<boolean>(true);
  const [youtubeInteractive, setYoutubeInteractive] = useState<boolean>(false);

  // Chat form
  const [chatInput, setChatInput] = useState<string>('');

  // Sync refs
  musicMutedRef.current = musicMuted;
  musicVolumeRef.current = musicVolume;
  voiceMutedRef.current = voiceMuted;
  connModeRef.current = connMode;

  const showToast = useCallback((msg: string) => {
    setMicNotice(msg);
    window.setTimeout(() => {
      if (mountedRef.current) {
        setMicNotice((prev) => (prev === msg ? null : prev));
      }
    }, 4500);
  }, []);

  const handleIncomingReaction = useCallback(
    (ev: KaraokeReactionEvent | undefined, singerPos?: { x: number; y: number; z: number } | null) => {
      if (!ev || !ev.id || seenReactionIdsRef.current.has(ev.id)) return;
      seenReactionIdsRef.current.add(ev.id);
      if (seenReactionIdsRef.current.size > 200) {
        const first = seenReactionIdsRef.current.values().next().value;
        if (first) seenReactionIdsRef.current.delete(first);
      }
      if (worldRef.current) {
        worldRef.current.spawnReactionBurst(ev.type, ev.x, ev.y, ev.z, 6);
        if (ev.type === 'heart' && singerPos) {
          const dist = Math.hypot(ev.x - singerPos.x, ev.z - singerPos.z);
          if (dist > 1.2) {
            worldRef.current.spawnReactionBurst('heart', singerPos.x, singerPos.y, singerPos.z, 5);
          }
        }
      }
      const senderName = (ev.userName || '').trim() || 'Thành viên';
      const item = {
        id: ev.id,
        userName: ev.userId === currentUser.id ? 'Bạn' : senderName,
        color: ev.color || '#38bdf8',
        type: ev.type,
      };
      setReactionFeed((prev) => [...prev.slice(-2), item]);
      const tid = window.setTimeout(() => {
        reactionTimersRef.current.delete(tid);
        if (mountedRef.current) {
          setReactionFeed((prev) => prev.filter((x) => x.id !== ev.id));
        }
      }, 3600);
      reactionTimersRef.current.add(tid);
    },
    [currentUser.id]
  );

  const applySnapshot = useCallback(
    (next: KaraokeRoomSnapshot, reaction?: KaraokeReactionEvent) => {
      if (!mountedRef.current || !next) return;
      // Bỏ qua các gói HTTP/WS phản hồi trễ để không làm nhân vật bị nhảy lùi hoặc biến mất
      const ver = Number(next.roomVersion || 0);
      const sTime = Number(next.serverTime || 0);
      if (
        lastRoomVersionRef.current > 0 &&
        ver < lastRoomVersionRef.current &&
        sTime <= lastServerTimeRef.current
      ) {
        return;
      }
      lastRoomVersionRef.current = Math.max(lastRoomVersionRef.current, ver);
      lastServerTimeRef.current = Math.max(lastServerTimeRef.current, sTime);
      if (typeof next.serverTime === 'number') {
        serverTimeOffsetRef.current = next.serverTime - Date.now();
      }
      setSnapshot(next);
      worldRef.current?.syncState(next.players, next.currentSinger, next.serverTime);
      const singerPlayer = next.currentSinger
        ? next.players.find((p) => p.userId === next.currentSinger?.userId)
        : null;
      const singerPos = singerPlayer
        ? { x: singerPlayer.x, y: singerPlayer.y, z: singerPlayer.z }
        : next.currentSinger
          ? { x: 0, y: 0.85, z: -5.1 }
          : null;
      if (reaction) {
        handleIncomingReaction(reaction, singerPos);
      }
      if (Array.isArray(next.recentReactions)) {
        const refNow = typeof next.serverTime === 'number' ? next.serverTime : Date.now();
        for (const r of next.recentReactions) {
          if (r && refNow - r.createdAt <= 6000) {
            handleIncomingReaction(r, singerPos);
          }
        }
      }
      // Nếu server chưa có nhân vật của mình (do vừa restart RAM hoặc rớt mạng ngắn), tự động join lại đúng vị trí hiện tại
      const hasMe = Array.isArray(next.players) && next.players.some((p) => p.userId === currentUser.id);
      if (!hasMe && Date.now() - lastAutoRejoinMsRef.current > 1500) {
        lastAutoRejoinMsRef.current = Date.now();
        const localPos = worldRef.current?.getLocalAvatarState();
        const ws = wsRef.current;
        const authToken = getServerAuthToken();
        const rejoinPayload = {
          type: 'join',
          userId: currentUser.id,
          userName: userNameRef.current,
          role: userRoleRef.current,
          color: avatarColorRef.current,
          hairStyle,
          ...(authToken ? { token: authToken } : {}),
          ...(localPos ? { x: localPos.x, z: localPos.z, rotY: localPos.rotY } : {}),
        };
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify(rejoinPayload));
          } catch {
            // ignore
          }
        } else {
          void fetch('/api/karaoke/action', {
            method: 'POST',
            credentials: 'include',
            headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify(rejoinPayload),
          }).catch(() => {});
        }
      }
    },
    [currentUser.id, hairStyle, handleIncomingReaction]
  );

  const sendAction = useCallback(
    async (payload: Record<string, unknown>) => {
      const fullPayload = {
        ...payload,
        userId: currentUser.id,
      };
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify(fullPayload));
          return;
        } catch {
          // fall through to HTTP fallback
        }
      }
      try {
        const res = await fetch('/api/karaoke/action', {
          method: 'POST',
          credentials: 'include',
          headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(fullPayload),
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) {
          if (data?.error) showToast(String(data.error));
          if (data?.snapshot) applySnapshot(data.snapshot);
          return;
        }
        if (data?.forcePos && data.forcePos.userId === currentUser.id) {
          worldRef.current?.setLocalAvatarPosition(
            data.forcePos.x,
            data.forcePos.z,
            data.forcePos.rotY,
            data.forcePos.onStage
          );
        }
        if (data?.snapshot) {
          applySnapshot(data.snapshot, data.reaction);
        }
      } catch {
        // silent network retry handled by poll/reconnect
      }
    },
    [applySnapshot, currentUser.id, showToast]
  );

  const sendJoin = useCallback(() => {
    const localPos = worldRef.current?.getLocalAvatarState();
    void sendAction({
      type: 'join',
      userName: userNameRef.current,
      role: userRoleRef.current,
      color: avatarColorRef.current,
      hairStyle,
      ...(localPos ? { x: localPos.x, z: localPos.z, rotY: localPos.rotY } : {}),
    });
  }, [hairStyle, sendAction]);

  // Mount 3D World & Audio engines
  useEffect(() => {
    mountedRef.current = true;
    lastRoomVersionRef.current = 0;
    lastServerTimeRef.current = 0;
    const container = mountRef.current;
    if (!container) return undefined;

    synthRef.current = new KaraokeBackingSynth();
    synthRef.current.setVolume(musicVolumeRef.current);
    micRef.current = new KaraokeMicController();
    const voicePlayer = new KaraokeVoicePlayer();
    voicePlayer.setMuted(voiceMutedRef.current);
    voicePlayerRef.current = voicePlayer;

    const unlockVoice = () => {
      const vp = voicePlayerRef.current;
      if (!vp) return;
      vp.unlock(() => {
        if (mountedRef.current) setVoiceBlocked(false);
      });
    };
    window.addEventListener('pointerdown', unlockVoice, { passive: true });
    window.addEventListener('keydown', unlockVoice, { passive: true });

    const world = new KaraokeWorld3D(container, currentUser.id, {
      onLocalMove: (st) => {
        void sendAction({
          type: 'move',
          userName: userNameRef.current,
          role: userRoleRef.current,
          color: avatarColorRef.current,
          hairStyle,
          x: st.x,
          y: st.y,
          z: st.z,
          rotY: st.rotY,
          emote: st.emote,
          onStage: st.onStage,
        });
      },
      onNearMicChange: (near) => {
        if (mountedRef.current) setNearMic(near);
      },
      onScreenVideoEnded: (endedVideoId) => {
        const singer = currentSingerRef.current;
        if (
          singer &&
          singer.userId === currentUser.id &&
          singer.youtubeVideoId === endedVideoId &&
          !finishedQueueIdsRef.current.has(singer.queueItemId)
        ) {
          finishedQueueIdsRef.current.add(singer.queueItemId);
          void sendAction({ type: 'stage_finish', queueItemId: singer.queueItemId });
        }
      },
    });
    // Hiển thị nhân vật của mình ngay lập tức trong khi chờ server đồng bộ
    world.ensureLocalAvatar({
      userId: currentUser.id,
      userName: userNameRef.current,
      role: userRoleRef.current,
      color: avatarColorRef.current,
      hairStyle,
      x: 0,
      y: 0,
      z: 2.2,
      rotY: Math.PI,
      emote: 'idle',
      micOn: false,
      micLevel: 0,
      onStage: false,
      lastActiveAt: Date.now(),
    });
    worldRef.current = world;

    // WebSocket with exponential reconnect + automatic HTTP fallback
    let attempt = 0;
    let disposed = false;

    const stopHttpFallback = () => {
      if (httpPollTimerRef.current !== null) {
        window.clearInterval(httpPollTimerRef.current);
        httpPollTimerRef.current = null;
      }
    };

    const startHttpFallback = () => {
      if (httpPollTimerRef.current !== null || disposed) return;
      setConnMode('http');
      const localPos = worldRef.current?.getLocalAvatarState();
      void sendAction({
        type: 'join',
        userName: userNameRef.current,
        role: userRoleRef.current,
        color: avatarColorRef.current,
        hairStyle,
        ...(localPos ? { x: localPos.x, z: localPos.z, rotY: localPos.rotY } : {}),
      });
      const poll = async () => {
        if (disposed) return;
        try {
          const res = await fetch('/api/karaoke/state');
          if (res.ok) {
            const data = await res.json();
            if (data?.snapshot) applySnapshot(data.snapshot);
          }
        } catch {
          // ignore transient poll error
        }
      };
      void poll();
      httpPollTimerRef.current = window.setInterval(poll, 1200);
    };

    const connectWs = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws/karaoke`;
      let opened = false;
      let ws: WebSocket;
      try {
        ws = new WebSocket(url);
      } catch {
        startHttpFallback();
        return;
      }
      wsRef.current = ws;

      ws.addEventListener('open', () => {
        if (disposed) {
          ws.close();
          return;
        }
        opened = true;
        attempt = 0;
        stopHttpFallback();
        setConnMode('ws');
        const localPos = worldRef.current?.getLocalAvatarState();
        const authToken = getServerAuthToken();
        ws.send(
          JSON.stringify({
            type: 'join',
            userId: currentUser.id,
            userName: userNameRef.current,
            role: userRoleRef.current,
            color: avatarColorRef.current,
            hairStyle,
            ...(authToken ? { token: authToken } : {}),
            ...(localPos ? { x: localPos.x, z: localPos.z, rotY: localPos.rotY } : {}),
          })
        );
      });

      ws.addEventListener('message', (evt) => {
        if (disposed) return;
        try {
          const data = JSON.parse(String(evt.data));
          if (data?.type === 'error' && typeof data.error === 'string') {
            showToast(data.error);
            return;
          }
          if (data?.type === 'player_move' && data.player?.userId) {
            if (typeof data.roomVersion === 'number') {
              lastRoomVersionRef.current = Math.max(lastRoomVersionRef.current, data.roomVersion);
            }
            if (typeof data.serverTime === 'number') {
              lastServerTimeRef.current = Math.max(lastServerTimeRef.current, data.serverTime);
            }
            worldRef.current?.applyRemotePlayerMove(data.player);
            return;
          }
          if (data?.type === 'reaction_event' && data.reaction) {
            if (typeof data.roomVersion === 'number') {
              lastRoomVersionRef.current = Math.max(lastRoomVersionRef.current, data.roomVersion);
            }
            if (typeof data.serverTime === 'number') {
              lastServerTimeRef.current = Math.max(lastServerTimeRef.current, data.serverTime);
            }
            const singer = currentSingerRef.current;
            const singerPos = singer ? { x: 0, y: 0.85, z: -5.1 } : null;
            handleIncomingReaction(data.reaction, singerPos);
            if (typeof data.likes === 'number') {
              setSnapshot((prev) =>
                prev.currentSinger && prev.currentSinger.likes !== data.likes
                  ? {
                      ...prev,
                      currentSinger: { ...prev.currentSinger, likes: data.likes },
                    }
                  : prev
              );
            }
            return;
          }
          if (data?.type === 'mic_level' && data.userId) {
            const lvl = typeof data.micLevel === 'number' && Number.isFinite(data.micLevel)
              ? Math.max(0, Math.min(1, data.micLevel))
              : 0;
            worldRef.current?.setRemoteMicLevel(String(data.userId), lvl);
            if (currentSingerRef.current?.userId === data.userId) {
              setRemoteMicLevel(lvl);
            }
            return;
          }
          if (data?.type === 'force_pos' && data.userId === currentUser.id) {
            worldRef.current?.setLocalAvatarPosition(data.x, data.z, data.rotY, data.onStage);
            return;
          }
          if (data?.type === 'voice_chunk') {
            if (
              typeof data.audio === 'string' &&
              data.userId !== currentUser.id &&
              !voiceMutedRef.current
            ) {
              const res = voicePlayerRef.current?.playChunk(data.audio, Number(data.sampleRate) || 16000);
              if (res) {
                if (res.blocked) {
                  setVoiceBlocked(true);
                } else {
                  setVoiceBlocked(false);
                  setRemoteVoiceName(String(data.userName || 'Ca sĩ'));
                  setRemoteVoiceLevel(res.rms);
                  if (remoteVoiceTimerRef.current !== null) {
                    window.clearTimeout(remoteVoiceTimerRef.current);
                  }
                  remoteVoiceTimerRef.current = window.setTimeout(() => {
                    remoteVoiceTimerRef.current = null;
                    if (mountedRef.current) {
                      setRemoteVoiceName(null);
                      setRemoteVoiceLevel(0);
                    }
                  }, 650);
                }
              }
            }
            return;
          }
          if (data?.forcePos && data.forcePos.userId === currentUser.id) {
            worldRef.current?.setLocalAvatarPosition(
              data.forcePos.x,
              data.forcePos.z,
              data.forcePos.rotY,
              data.forcePos.onStage
            );
          }
          if (data?.snapshot) {
            applySnapshot(data.snapshot, data.reaction);
          }
        } catch {
          // ignore malformed packet
        }
      });

      ws.addEventListener('close', () => {
        if (disposed) return;
        if (wsRef.current === ws) wsRef.current = null;
        startHttpFallback();
        const delay = Math.min(5000, 1000 * Math.pow(1.6, attempt));
        attempt += 1;
        reconnectTimerRef.current = window.setTimeout(connectWs, delay);
      });

      ws.addEventListener('error', () => {
        if (!opened && !disposed) {
          startHttpFallback();
        }
      });
    };

    connectWs();

    // Heartbeat nhẹ mỗi 8 giây để giữ phiên ổn định và giúp server dọn người đã thoát nhanh chóng
    const heartbeatTimer = window.setInterval(() => {
      if (disposed) return;
      void sendAction({ type: 'heartbeat' });
    }, 8_000);

    const handleVisibilityChange = () => {
      if (!disposed && document.visibilityState === 'visible') {
        void sendAction({ type: 'heartbeat' });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const sendExitLeave = () => {
      if (leftSentRef.current) return;
      leftSentRef.current = true;
      const ws = wsRef.current;
      let sentViaWs = false;
      try {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'leave', userId: currentUser.id }));
          ws.close(1000, 'page_exit');
          sentViaWs = true;
        }
      } catch {
        sentViaWs = false;
      }
      if (!sentViaWs) {
        try {
          void fetch('/api/karaoke/action', {
            method: 'POST',
            credentials: 'include',
            headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ type: 'leave', userId: currentUser.id }),
            keepalive: true,
          }).catch(() => {});
        } catch {
          // ignore cleanup errors
        }
      }
    };

    const handlePageExit = (ev?: PageTransitionEvent | BeforeUnloadEvent) => {
      // Không gửi leave khi trình duyệt chỉ tạm lưu BFCache (đổi app/tab tạm thời trên di động)
      if (ev && 'persisted' in ev && ev.persisted) return;
      sendExitLeave();
    };
    const handlePageShow = (ev: PageTransitionEvent) => {
      if (ev.persisted && !disposed) {
        leftSentRef.current = false;
        sendJoin();
      }
    };
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('beforeunload', handlePageExit);
    window.addEventListener('pageshow', handlePageShow);

    leftSentRef.current = false;

    return () => {
      disposed = true;
      mountedRef.current = false;
      window.clearInterval(heartbeatTimer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
      window.removeEventListener('pageshow', handlePageShow);
      reactionTimersRef.current.forEach((tid) => window.clearTimeout(tid));
      reactionTimersRef.current.clear();
      stopHttpFallback();
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      sendExitLeave();
      window.removeEventListener('pointerdown', unlockVoice);
      window.removeEventListener('keydown', unlockVoice);
      if (remoteVoiceTimerRef.current !== null) {
        window.clearTimeout(remoteVoiceTimerRef.current);
        remoteVoiceTimerRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
      synthRef.current?.dispose();
      synthRef.current = null;
      micRef.current?.disable();
      micRef.current = null;
      voicePlayerRef.current?.dispose();
      voicePlayerRef.current = null;
      if (customAudioRef.current) {
        customAudioRef.current.pause();
        customAudioRef.current.src = '';
      }
      if (customAudioUrlRef.current) {
        URL.revokeObjectURL(customAudioUrlRef.current);
        customAudioUrlRef.current = null;
      }
      world.dispose();
      worldRef.current = null;
    };
  }, [applySnapshot, currentUser.id, hairStyle, handleIncomingReaction, sendAction, sendJoin, showToast]);

  // Luôn giữ ref ca sĩ hiện tại mới nhất cho các callback sự kiện video/audio
  currentSingerRef.current = snapshot.currentSinger;

  // Khóa phụ thuộc bằng chuỗi nguyên thủy; khi CÓ ca sĩ đang hát chỉ hiện video của chính ca sĩ đó (tránh video nền chồng chéo)
  const activeVideoId = snapshot.currentSinger
    ? snapshot.currentSinger.youtubeVideoId || ''
    : snapshot.backdropVideo?.videoId || '';
  const activeVideoTitle = snapshot.currentSinger
    ? snapshot.currentSinger.youtubeVideoId
      ? snapshot.currentSinger.songTitle
      : ''
    : snapshot.backdropVideo?.title || '';
  const activeVideoStartedAt = snapshot.currentSinger
    ? snapshot.currentSinger.youtubeVideoId
      ? snapshot.currentSinger.startedAt
      : 0
    : snapshot.backdropVideo?.startedAt || 0;
  const activeVideoSource: 'singer' | 'backdrop' | null = snapshot.currentSinger
    ? snapshot.currentSinger.youtubeVideoId
      ? 'singer'
      : null
    : snapshot.backdropVideo?.videoId
      ? 'backdrop'
      : null;

  const activeScreenVideo = activeVideoId
    ? {
        videoId: activeVideoId,
        title: activeVideoTitle,
        startedAt: activeVideoStartedAt,
        source: activeVideoSource as 'singer' | 'backdrop',
      }
    : null;

  const currentSingerQueueId = snapshot.currentSinger?.queueItemId || '';
  const currentSingerUserId = snapshot.currentSinger?.userId || '';
  const currentSingerSongId = snapshot.currentSinger?.songId || '';
  const currentSingerStartedAt = snapshot.currentSinger?.startedAt || 0;
  const currentSingerDurationSec = snapshot.currentSinger?.durationSec || 0;
  const currentSingerHasYoutube = Boolean(snapshot.currentSinger?.youtubeVideoId);

  // Đồng bộ video YouTube vào khung LED 3D & tự tắt synth nền / MP3 nếu đang phát YouTube
  useEffect(() => {
    if (!activeVideoId) {
      worldRef.current?.setScreenVideo(null);
      setYoutubeInteractive(false);
      return;
    }
    const elapsedSec =
      activeVideoSource === 'singer'
        ? Math.max(
            0,
            Math.floor((Date.now() + serverTimeOffsetRef.current - activeVideoStartedAt) / 1000)
          )
        : 0;
    worldRef.current?.setScreenVideo(activeVideoId, elapsedSec, String(activeVideoStartedAt));
    synthRef.current?.stop();
    if (customAudioRef.current && !customAudioRef.current.paused) {
      customAudioRef.current.pause();
    }
  }, [activeVideoId, activeVideoStartedAt, activeVideoSource]);

  useEffect(() => {
    worldRef.current?.setScreenVideoMuted(youtubeMuted);
  }, [youtubeMuted]);

  useEffect(() => {
    worldRef.current?.setScreenVideoInteractive(youtubeInteractive);
  }, [youtubeInteractive]);

  useEffect(() => {
    voicePlayerRef.current?.setMuted(voiceMuted);
    if (voiceMuted) {
      setRemoteVoiceName(null);
      setRemoteVoiceLevel(0);
      setVoiceBlocked(false);
    }
  }, [voiceMuted]);

  useEffect(() => {
    voicePlayerRef.current?.setVolume(voiceVolume);
  }, [voiceVolume]);

  // Chuyển ca sĩ lên sân khấu & phát file MP3 riêng nếu có (synth nền do effect riêng quản lý duy nhất)
  useEffect(() => {
    const prevKey = lastSeenSingerIdRef.current;
    const singerKey = currentSingerQueueId || null;

    if (singerKey !== prevKey) {
      lastSeenSingerIdRef.current = singerKey;
      setRemoteMicLevel(0);

      if (singerKey) {
        const isMe = currentSingerUserId === currentUser.id;
        if (isMe) {
          worldRef.current?.teleportLocalToStage();
          playKaraokeSfx('stage_up');
        }
        const usingLocalMp3 = isMe && Boolean(customAudioUrlRef.current && customAudioRef.current);
        const hasStageYt = Boolean(currentSingerHasYoutube || activeVideoId);

        if (hasStageYt) {
          if (customAudioRef.current && !customAudioRef.current.paused) {
            customAudioRef.current.pause();
          }
        } else if (usingLocalMp3 && customAudioRef.current) {
          customAudioRef.current.currentTime = 0;
          customAudioRef.current.muted = musicMutedRef.current;
          customAudioRef.current.volume = musicVolumeRef.current;
          void customAudioRef.current.play().catch(() => {});
        }
      } else if (customAudioRef.current) {
        customAudioRef.current.pause();
      }
    }
  }, [
    currentSingerQueueId,
    currentSingerUserId,
    currentSingerHasYoutube,
    activeVideoId,
    currentUser.id,
  ]);

  // Chỉ cập nhật mức âm lượng / mute (TUYỆT ĐỐI không khởi động lại nhạc nền khi kéo thanh âm lượng)
  useEffect(() => {
    synthRef.current?.setVolume(musicMuted ? 0 : musicVolume);
    if (customAudioRef.current) {
      customAudioRef.current.muted = musicMuted;
      customAudioRef.current.volume = musicVolume;
    }
  }, [musicMuted, musicVolume]);

  // Bật/tắt synth nền khi trạng thái mute hoặc video YouTube thay đổi giữa bài
  useEffect(() => {
    if (!currentSingerQueueId) {
      synthRef.current?.stop();
      return;
    }
    const isMe = currentSingerUserId === currentUser.id;
    const usingLocalMp3 = isMe && Boolean(customAudioUrlRef.current && customAudioRef.current);
    if (musicMuted || activeVideoId || usingLocalMp3) {
      synthRef.current?.stop();
      return;
    }
    const song = KARAOKE_SONGS.find((s) => s.id === currentSingerSongId) || KARAOKE_SONGS[0];
    const elapsedSec = Math.max(
      0,
      (Date.now() + serverTimeOffsetRef.current - currentSingerStartedAt) / 1000
    );
    synthRef.current?.setVolume(musicVolumeRef.current);
    synthRef.current?.start(song, elapsedSec);
  }, [
    musicMuted,
    activeVideoId,
    currentSingerQueueId,
    currentSingerUserId,
    currentSingerSongId,
    currentSingerStartedAt,
    customTrackName,
    currentUser.id,
  ]);

  // Người hát trên sân khấu không bị giới hạn thời gian — chỉ dừng khi ấn "Dừng hát", rời phòng, hoặc khi video/file nhạc riêng chạy hết.

  // Keep synced lyric line fresh (~3x/sec)
  useEffect(() => {
    if (!currentSingerQueueId) return undefined;
    const id = window.setInterval(() => setLyricTick((t) => t + 1), 320);
    return () => window.clearInterval(id);
  }, [currentSingerQueueId]);

  // Tự động tắt micro ngay lập tức nếu người dùng không còn là ca sĩ trên sân khấu
  useEffect(() => {
    const canUseMic = Boolean(currentSingerUserId && currentSingerUserId === currentUser.id);
    if (micOn && !canUseMic) {
      micRef.current?.disable();
      setMicOn(false);
      setMicLevel(0);
      worldRef.current?.setLocalMicLevel(0);
      void sendAction({ type: 'mic', micOn: false, micLevel: 0 });
    }
  }, [micOn, currentSingerUserId, currentUser.id, sendAction]);

  // Poll real mic RMS level & throttle network sync (~250ms)
  useEffect(() => {
    const canUseMic = Boolean(currentSingerUserId && currentSingerUserId === currentUser.id);
    if (!micOn || !canUseMic) {
      setMicLevel(0);
      worldRef.current?.setLocalMicLevel(0);
      return undefined;
    }
    const id = window.setInterval(() => {
      const level = micRef.current?.getLevel() ?? 0;
      setMicLevel(level);
      worldRef.current?.setLocalMicLevel(level);
      const now = Date.now();
      if (now - lastMicSendRef.current >= 250) {
        lastMicSendRef.current = now;
        void sendAction({ type: 'mic', micOn: true, micLevel: Number(level.toFixed(2)) });
      }
    }, 90);
    return () => window.clearInterval(id);
  }, [micOn, currentSingerUserId, currentUser.id, sendAction]);

  // Keep chat scrolled to newest when drawer is open
  useEffect(() => {
    if (activeDrawer === 'chat') {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [snapshot.chat.length, activeDrawer]);

  const handleToggleMic = async () => {
    const mic = micRef.current;
    if (!mic) return;
    voicePlayerRef.current?.unlock();
    setVoiceBlocked(false);
    if (micOn) {
      mic.disable();
      setMicOn(false);
      setMicLevel(0);
      worldRef.current?.setLocalMicLevel(0);
      void sendAction({ type: 'mic', micOn: false, micLevel: 0 });
      return;
    }
    const activeSinger = currentSingerRef.current;
    if (!activeSinger || activeSinger.userId !== currentUser.id) {
      if (activeSinger) {
        showToast(`Chỉ ${activeSinger.userName} (đang trên sân khấu) mới có quyền mở micro.`);
      } else {
        showToast('Chỉ người đang hát trên sân khấu mới được mở micro. Hãy bấm Đăng ký hát để lên sân khấu!');
      }
      return;
    }
    const res = await mic.enable(
      micMonitor,
      (chunk) => {
        const singer = currentSingerRef.current;
        if (!singer || singer.userId !== currentUser.id) return;
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(
              JSON.stringify({
                type: 'voice_chunk',
                userId: currentUser.id,
                audio: chunk.pcm16Base64,
                sampleRate: chunk.sampleRate,
              })
            );
            return;
          } catch {
            // fall through to HTTP relay
          }
        }
        // Fallback khi WebSocket đang kết nối lại để không bị mất câu hát
        void fetch('/api/karaoke/voice', {
          method: 'POST',
          credentials: 'include',
          headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
          body: JSON.stringify({
            userId: currentUser.id,
            audio: chunk.pcm16Base64,
            sampleRate: chunk.sampleRate,
          }),
        }).catch(() => {});
      },
      () => {
        if (mountedRef.current) {
          setMicOn(false);
          setMicLevel(0);
          worldRef.current?.setLocalMicLevel(0);
          void sendAction({ type: 'mic', micOn: false, micLevel: 0 });
          showToast('Micro vừa bị ngắt kết nối. Bấm Mở Micro để bật lại.');
        }
      }
    );
    if (!res.ok) {
      showToast(res.error || 'Không thể mở micro.');
      return;
    }
    setMicOn(true);
    void sendAction({ type: 'mic', micOn: true, micLevel: 0 });
  };

  const handleToggleMicMonitor = () => {
    const next = !micMonitor;
    setMicMonitor(next);
    micRef.current?.setMonitor(next);
  };

  const handleToggleCameraMode = () => {
    const next = cameraMode === 'follow' ? 'stage' : 'follow';
    setCameraMode(next);
    worldRef.current?.setCameraMode(next);
  };

  const handlePickColor = (color: string) => {
    setAvatarColor(color);
    setShowColorMenu(false);
    try {
      window.localStorage.setItem(`${COLOR_STORAGE_KEY_PREFIX}${currentUser.id}`, color);
    } catch {
      // ignore
    }
    void sendAction({ type: 'color', color });
  };

  const handleEmote = (emote: KaraokeEmote, reactionType?: KaraokeReactionType) => {
    worldRef.current?.triggerLocalEmote(emote);
    if (reactionType) {
      const isMeSinging = currentSingerRef.current?.userId === currentUser.id;
      if (!isMeSinging) {
        if (reactionType === 'heart') playKaraokeSfx('heart');
        else if (reactionType === 'clap') playKaraokeSfx('clap');
        else playKaraokeSfx('cheer');
      }
      void sendAction({ type: 'reaction', reactionType });
    }
  };

  const handleReactionOnly = (reactionType: KaraokeReactionType) => {
    const isMeSinging = currentSingerRef.current?.userId === currentUser.id;
    if (!isMeSinging) {
      if (reactionType === 'heart') playKaraokeSfx('heart');
      else if (reactionType === 'clap') playKaraokeSfx('clap');
      else playKaraokeSfx('cheer');
    }
    void sendAction({ type: 'reaction', reactionType });
  };

  const handleSelectLocalAudio = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (customAudioUrlRef.current) {
      URL.revokeObjectURL(customAudioUrlRef.current);
      customAudioUrlRef.current = null;
    }
    const url = URL.createObjectURL(file);
    customAudioUrlRef.current = url;
    if (customAudioRef.current) {
      customAudioRef.current.src = url;
      customAudioRef.current.load();
    }
    setCustomTrackName(file.name);
    if (!customSongTitle.trim()) {
      setCustomSongTitle(file.name.replace(/\.[^.]+$/, ''));
    }
    e.target.value = '';
  };

  const handleClearLocalAudio = () => {
    if (customAudioRef.current) {
      customAudioRef.current.pause();
      customAudioRef.current.src = '';
    }
    if (customAudioUrlRef.current) {
      URL.revokeObjectURL(customAudioUrlRef.current);
      customAudioUrlRef.current = null;
    }
    setCustomTrackName(null);
  };

  const handleSubmitQueue = (e: React.FormEvent) => {
    e.preventDefault();
    const rawYt = queueYoutubeInput.trim();
    let youtubeVideoId: string | undefined;
    if (rawYt) {
      const parsed = extractYouTubeVideoId(rawYt);
      if (!parsed) {
        setQueueYoutubeError('Link YouTube chưa đúng định dạng (ví dụ youtube.com/watch?v=... hoặc youtu.be/...).');
        return;
      }
      youtubeVideoId = parsed;
    }
    setQueueYoutubeError(null);
    const song = KARAOKE_SONGS.find((s) => s.id === selectedSongId) || KARAOKE_SONGS[0];
    const cleanLyrics = customLyricsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 24);
    const defaultTitle = youtubeVideoId ? 'Karaoke YouTube' : song.title;
    void sendAction({
      type: 'queue_join',
      songId: song.id,
      songTitle: customSongTitle.trim() || defaultTitle,
      customLyrics: cleanLyrics.length > 0 ? cleanLyrics : undefined,
      youtubeVideoId,
    });
    if (snapshot.currentSinger && snapshot.currentSinger.userId !== currentUser.id) {
      const nextPos = snapshot.queue.length + 1;
      showToast(`Đã xếp hàng lượt #${nextPos}. Khi ${snapshot.currentSinger.userName} hát xong sẽ tự chuyển tới bài của bạn!`);
    }
    setShowRegisterModal(false);
    setCustomSongTitle('');
    setCustomLyricsText('');
    setQueueYoutubeInput('');
  };

  const handleSubmitBackdropYoutube = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = extractYouTubeVideoId(youtubeUrlInput);
    if (!parsed) {
      setYoutubeError('Link YouTube chưa hợp lệ. Hãy dán link watch?v=..., youtu.be/..., shorts/... hoặc mã video 11 ký tự.');
      return;
    }
    setYoutubeError(null);
    void sendAction({
      type: 'set_backdrop_video',
      videoId: parsed,
      title: youtubeTitleInput.trim() || 'Video YouTube trên sân khấu',
    });
    setShowYoutubeModal(false);
    setYoutubeUrlInput('');
    setYoutubeTitleInput('');
  };

  const handleClearBackdropYoutube = () => {
    void sendAction({ type: 'set_backdrop_video', videoId: '' });
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    const text = chatInput.trim();
    if (!text) return;
    void sendAction({ type: 'chat', text });
    setChatInput('');
  };

  // Derived stage & lyric state
  const currentSinger = snapshot.currentSinger;
  const isLocalSinging = Boolean(currentSinger && currentSinger.userId === currentUser.id);
  const myQueueIndex = snapshot.queue.findIndex((q) => q.userId === currentUser.id);
  const isQueued = myQueueIndex >= 0;
  const singerPlayer = currentSinger
    ? snapshot.players.find((p) => p.userId === currentSinger.userId)
    : undefined;
  const displayMicLevel = isLocalSinging ? micLevel : remoteMicLevel;

  const activeSongInfo = useMemo(() => {
    void lyricTick;
    if (!currentSinger) return null;
    const song = KARAOKE_SONGS.find((s) => s.id === currentSinger.songId);
    const elapsedSec = Math.max(
      0,
      (Date.now() + serverTimeOffsetRef.current - currentSinger.startedAt) / 1000
    );
    const { lines, activeIndex } = getActiveLyricIndex(
      song,
      currentSinger.customLyrics,
      elapsedSec,
      currentSinger.durationSec
    );
    return {
      elapsedSec,
      durationSec: currentSinger.durationSec,
      pct: Math.min(100, (elapsedSec / Math.max(1, currentSinger.durationSec)) * 100),
      currentLine: activeIndex >= 0 ? lines[activeIndex] : 'Đang cất tiếng hát...',
      nextLine: activeIndex >= 0 && activeIndex + 1 < lines.length ? lines[activeIndex + 1] : '',
    };
  }, [currentSinger, lyricTick]);

  // Touch D-Pad helpers
  const setPadDir = (x: number, z: number) => {
    worldRef.current?.setTouchMovement(x, z);
  };

  return (
    <div className="relative w-full h-[calc(100vh-88px)] min-h-[540px] rounded-2xl overflow-hidden bg-[#090d16] border border-slate-800/80 shadow-2xl select-none">
      {/* Hidden audio element for optional personal local MP3 backing track */}
      <audio
        ref={customAudioRef}
        className="hidden"
        onEnded={() => {
          const singer = currentSingerRef.current;
          if (
            singer &&
            singer.userId === currentUser.id &&
            !finishedQueueIdsRef.current.has(singer.queueItemId)
          ) {
            finishedQueueIdsRef.current.add(singer.queueItemId);
            void sendAction({ type: 'stage_finish', queueItemId: singer.queueItemId });
          }
        }}
      />

      {/* 3D World Canvas */}
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* UNIFIED NON-OVERLAPPING TOP OVERLAY (Top Bar + Centered Stack) */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-col gap-2">
        {/* ROW 1: Top-left title + Top-right toolbar */}
        <div className="flex items-start justify-between gap-2">
          {/* Left: Title, online count & connection mode */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="pointer-events-auto flex items-center gap-2.5 rounded-xl bg-slate-950/78 backdrop-blur-md border border-slate-700/70 px-3 py-2 text-slate-100 shadow-lg">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-rose-500/20 text-rose-400">
                <Music size={17} />
              </div>
              <div className="leading-tight">
                <div className="text-sm font-bold tracking-tight text-white">Phòng Hát 3D</div>
                <div className="flex items-center gap-2 text-[11px] text-slate-300">
                  <span className="inline-flex items-center gap-1 whitespace-nowrap">
                    <Users size={11} className="text-sky-400" />
                    {snapshot.players.length} trực tuyến
                  </span>
                  <span className="hidden sm:inline text-slate-600">•</span>
                  <span className="hidden sm:inline-flex items-center gap-1 whitespace-nowrap">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        connMode === 'ws'
                          ? 'bg-emerald-400'
                          : connMode === 'http'
                            ? 'bg-amber-400'
                            : 'bg-slate-400'
                      }`}
                    />
                    {connMode === 'ws'
                      ? 'Trực tiếp'
                      : connMode === 'http'
                        ? 'Dự phòng HTTP'
                        : 'Đang kết nối'}
                  </span>
                </div>
              </div>
            </div>
            {connMode === 'connecting' && (
              <button
                type="button"
                onClick={sendJoin}
                className="pointer-events-auto rounded-lg bg-slate-900/80 border border-slate-700 px-2.5 py-1.5 text-[11px] font-medium text-sky-300 hover:bg-slate-800 whitespace-nowrap"
              >
                Thử kết nối lại
              </button>
            )}
          </div>

          {/* Right: YouTube Screen, Camera, Outfit Color, Queue, Chat */}
          <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 flex-wrap justify-end">
            <button
              type="button"
              onClick={() => {
                setYoutubeError(null);
                setShowYoutubeModal(true);
              }}
              className={`flex items-center gap-1.5 rounded-xl backdrop-blur-md border px-2.5 sm:px-3 py-2 text-xs font-semibold transition whitespace-nowrap ${
                activeScreenVideo
                  ? 'bg-rose-600/90 text-white border-rose-400/60 hover:bg-rose-500'
                  : 'bg-slate-950/78 text-slate-200 border-slate-700/70 hover:bg-slate-800/90 hover:text-white'
              }`}
              title="Gắn link video YouTube lên màn hình LED sau sân khấu"
            >
              <Tv size={15} />
              <span className="hidden sm:inline">Video YT</span>
            </button>

            <button
              type="button"
              onClick={handleToggleCameraMode}
              className="flex items-center gap-1.5 rounded-xl bg-slate-950/78 backdrop-blur-md border border-slate-700/70 px-2.5 sm:px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800/90 hover:text-white transition whitespace-nowrap"
              title="Đổi góc quay camera"
            >
              <Camera size={15} className="text-sky-400" />
              <span className="hidden md:inline">
                {cameraMode === 'follow' ? 'Theo nhân vật' : 'Góc sân khấu'}
              </span>
            </button>

            {/* Avatar outfit color popover */}
            <div className="relative z-40">
              <button
                type="button"
                onClick={() => setShowColorMenu((v) => !v)}
                className="flex items-center gap-1.5 rounded-xl bg-slate-950/78 backdrop-blur-md border border-slate-700/70 px-2.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800/90 transition"
                title="Đổi màu áo nhân vật"
              >
                <span
                  className="h-4 w-4 rounded-full border border-white/40"
                  style={{ backgroundColor: avatarColor }}
                />
                <Palette size={14} className="hidden sm:inline text-slate-300" />
              </button>
              {showColorMenu && (
                <div className="absolute right-0 mt-2 w-48 rounded-xl bg-slate-950/95 backdrop-blur-md border border-slate-700 p-3 shadow-2xl">
                  <div className="mb-2 text-[11px] font-semibold text-slate-300">
                    Chọn màu trang phục
                  </div>
                  <div className="grid grid-cols-5 gap-2">
                    {KARAOKE_AVATAR_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => handlePickColor(c)}
                        className="flex h-7 w-7 items-center justify-center rounded-full border-2 transition hover:scale-110"
                        style={{
                          backgroundColor: c,
                          borderColor: avatarColor === c ? '#ffffff' : 'rgba(255,255,255,0.2)',
                        }}
                      >
                        {avatarColor === c && <Check size={12} className="text-slate-950" />}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'queue' ? null : 'queue'))}
              className={`flex items-center gap-1.5 rounded-xl backdrop-blur-md border px-2.5 sm:px-3 py-2 text-xs font-semibold transition whitespace-nowrap ${
                activeDrawer === 'queue'
                  ? 'bg-amber-500 text-slate-950 border-amber-300'
                  : 'bg-slate-950/78 text-slate-200 border-slate-700/70 hover:bg-slate-800/90'
              }`}
            >
              <ListMusic size={15} />
              <span className="hidden sm:inline">Hàng chờ</span>
              <span
                className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                  activeDrawer === 'queue' ? 'bg-slate-950/20 text-slate-950' : 'bg-slate-800 text-amber-300'
                }`}
              >
                {snapshot.queue.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveDrawer((d) => (d === 'chat' ? null : 'chat'))}
              className={`flex items-center gap-1.5 rounded-xl backdrop-blur-md border px-2.5 sm:px-3 py-2 text-xs font-semibold transition whitespace-nowrap ${
                activeDrawer === 'chat'
                  ? 'bg-sky-500 text-slate-950 border-sky-300'
                  : 'bg-slate-950/78 text-slate-200 border-slate-700/70 hover:bg-slate-800/90'
              }`}
            >
              <MessageSquare size={15} />
              <span className="hidden sm:inline">Trò chuyện</span>
            </button>
          </div>
        </div>

        {/* ROW 2: Centered non-overlapping stack (Now Singing -> YouTube Controls -> Toast) */}
        <div className="flex flex-col items-center gap-1.5">
          {currentSinger && activeSongInfo && (
            <div className="pointer-events-auto w-full max-w-[460px] rounded-xl bg-slate-950/82 backdrop-blur-md border border-amber-400/35 px-3.5 py-2 shadow-xl">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex items-center gap-1.5">
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: currentSinger.color }}
                  />
                  <span className="truncate text-xs font-bold text-amber-300">
                    {currentSinger.userName}
                  </span>
                  <span className="text-slate-500">•</span>
                  <span className="truncate text-xs font-medium text-slate-200">
                    {currentSinger.songTitle}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2 text-[11px] text-slate-300">
                  <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                    <Heart size={11} className="fill-rose-400" />
                    {currentSinger.likes}
                  </span>
                  <span className="font-mono text-slate-400">
                    {activeSongInfo.durationSec > 0
                      ? `${formatSec(activeSongInfo.elapsedSec)}/${formatSec(activeSongInfo.durationSec)}`
                      : formatSec(activeSongInfo.elapsedSec)}
                  </span>
                </div>
              </div>

              {activeSongInfo.durationSec > 0 && (
                <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-gradient-to-r from-sky-400 to-amber-400 transition-all duration-300"
                    style={{ width: `${activeSongInfo.pct}%` }}
                  />
                </div>
              )}
              <div className="mt-1 flex items-center justify-between gap-2">
                <p className="truncate text-xs font-semibold text-white">
                  {activeSongInfo.currentLine}
                </p>
                <div className="hidden sm:flex shrink-0 items-center gap-1" title="Cường độ micro">
                  <Mic size={11} className="text-sky-400" />
                  <div className="h-1.5 w-10 overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-emerald-400 transition-all duration-100"
                      style={{ width: `${Math.round(displayMicLevel * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeScreenVideo && (
            <div className="pointer-events-auto flex max-w-full items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-xl bg-slate-950/85 backdrop-blur-md border border-sky-400/35 px-2.5 py-1.5 shadow-xl">
              <span className="hidden sm:inline-flex items-center gap-1 max-w-[160px] truncate text-[11px] font-semibold text-sky-300 px-1">
                <Tv size={12} className="shrink-0" />
                <span className="truncate">{activeScreenVideo.title}</span>
              </span>
              <button
                type="button"
                onClick={() => setYoutubeMuted((m) => !m)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  youtubeMuted
                    ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                    : 'bg-slate-800 text-emerald-300 hover:bg-slate-700'
                }`}
              >
                {youtubeMuted ? <VolumeX size={12} /> : <Volume2 size={12} />}
                {youtubeMuted ? 'Bật tiếng YT' : 'Tắt tiếng YT'}
              </button>
              <button
                type="button"
                onClick={() => setYoutubeInteractive((v) => !v)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  youtubeInteractive
                    ? 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
                title="Bật để bấm trực tiếp vào nút Play/Tua/Phóng to trên video YouTube"
              >
                <MousePointerClick size={12} />
                {youtubeInteractive ? 'Xoay 3D' : 'Điều khiển YT'}
              </button>
              {activeScreenVideo.source === 'backdrop' &&
                (snapshot.backdropVideo?.setByUserId === currentUser.id ||
                  isLocalSinging ||
                  currentUser.role === 'admin' ||
                  currentUser.role === 'teacher') && (
                  <button
                    type="button"
                    onClick={handleClearBackdropYoutube}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-800 hover:bg-rose-600 px-2 py-1 text-[11px] font-semibold text-slate-200 hover:text-white transition"
                    title="Gỡ video khỏi màn hình sau sân khấu"
                  >
                    <X size={12} />
                    Gỡ
                  </button>
                )}
            </div>
          )}

          {micNotice && (
            <div className="pointer-events-none max-w-[90vw] rounded-xl bg-amber-500/95 px-4 py-2 text-center text-xs font-semibold text-slate-950 shadow-xl">
              {micNotice}
            </div>
          )}
        </div>
      </div>

      {/* Live voice unlock prompt or active speaker indicator */}
      {(voiceBlocked || (remoteVoiceName && !voiceMuted)) && (
        <div className="absolute bottom-20 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2">
          {voiceBlocked ? (
            <button
              type="button"
              onClick={() => {
                voicePlayerRef.current?.unlock();
                setVoiceBlocked(false);
              }}
              className="flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 shadow-xl transition"
            >
              <Headphones size={14} />
              Bật nghe giọng hát
            </button>
          ) : (
            remoteVoiceName && (
              <div className="pointer-events-none flex items-center gap-2 rounded-xl bg-slate-950/85 backdrop-blur-md border border-emerald-400/40 px-3 py-1.5 text-xs font-semibold text-emerald-300 shadow-lg">
                <Headphones size={13} className="shrink-0" />
                <span className="max-w-[140px] truncate">Đang nghe: {remoteVoiceName}</span>
                <div className="h-1.5 w-10 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-emerald-400 transition-all duration-75"
                    style={{ width: `${Math.round(Math.min(1, remoteVoiceLevel) * 100)}%` }}
                  />
                </div>
              </div>
            )
          )}
        </div>
      )}

      {/* Live reaction / emote feed on bottom-right (hidden when drawer is open) */}
      {reactionFeed.length > 0 && !activeDrawer && (
        <div className="pointer-events-none absolute bottom-20 right-3 z-20 flex flex-col items-end gap-1.5">
          {reactionFeed.map((ev) => {
            const label =
              ev.type === 'heart'
                ? 'thả tim'
                : ev.type === 'clap'
                  ? 'vỗ tay'
                  : ev.type === 'star'
                    ? 'hò reo'
                    : 'đang nhún nhảy';
            const badgeColor =
              ev.type === 'heart'
                ? 'text-rose-400'
                : ev.type === 'clap'
                  ? 'text-amber-400'
                  : ev.type === 'star'
                    ? 'text-emerald-400'
                    : 'text-sky-400';
            return (
              <div
                key={ev.id}
                className="flex items-center gap-1.5 rounded-xl bg-slate-950/82 backdrop-blur-md border border-slate-700/70 px-2.5 py-1.5 text-[11px] font-semibold text-slate-100 shadow-lg"
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: ev.color }}
                />
                <span className="max-w-[110px] truncate text-white">{ev.userName}</span>
                <span className={badgeColor}>{label}</span>
                {ev.type === 'heart' ? (
                  <Heart size={12} className="text-rose-400 fill-rose-400 shrink-0" />
                ) : ev.type === 'clap' ? (
                  <Hand size={12} className="text-amber-400 shrink-0" />
                ) : ev.type === 'star' ? (
                  <Sparkles size={12} className="text-emerald-400 shrink-0" />
                ) : (
                  <Music size={12} className="text-sky-400 shrink-0" />
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* RIGHT SLIDE-OVER DRAWER: Queue or Chat */}
      {activeDrawer === 'queue' && (
        <div className="absolute top-16 right-3 bottom-24 z-30 flex w-72 sm:w-80 flex-col rounded-2xl bg-slate-950/92 backdrop-blur-lg border border-slate-700/80 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <ListMusic size={16} className="text-amber-400" />
              Danh sách đăng ký hát
            </div>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-3">
            {/* Current Singer */}
            <div className="rounded-xl bg-slate-900/90 border border-amber-400/30 p-3">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-400 mb-1">
                Đang trên sân khấu
              </div>
              {currentSinger ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-white">
                        {currentSinger.userName}
                      </div>
                      <div className="truncate text-xs text-slate-300">
                        {currentSinger.songTitle}
                      </div>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-500/20 px-2 py-1 text-xs font-bold text-rose-300">
                      <Heart size={12} className="fill-rose-400 text-rose-400" />
                      {currentSinger.likes}
                    </span>
                  </div>
                  {isLocalSinging && (
                    <button
                      type="button"
                      onClick={() =>
                        void sendAction({
                          type: 'stage_finish',
                          queueItemId: currentSinger.queueItemId,
                        })
                      }
                      className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white transition"
                    >
                      <SkipForward size={13} />
                      Dừng hát & chuyển lượt tiếp
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-xs text-slate-400">
                  Sân khấu đang trống. Bấm Đăng ký hát để lên hát đầu tiên!
                </div>
              )}
            </div>

            {/* Upcoming queue */}
            <div className="space-y-2">
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
                Hàng chờ ({snapshot.queue.length})
              </div>
              {snapshot.queue.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
                  Chưa có ai chờ lượt tiếp theo.
                </div>
              ) : (
                snapshot.queue.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center gap-2.5 rounded-xl bg-slate-900/75 border border-slate-800 px-3 py-2"
                  >
                    <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-800 text-xs font-bold text-amber-300">
                      {idx + 1}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-xs font-bold text-white">{item.userName}</div>
                      <div className="truncate text-[11px] text-slate-400">{item.songTitle}</div>
                    </div>
                    {item.userId === currentUser.id && (
                      <button
                        type="button"
                        onClick={() => void sendAction({ type: 'queue_leave' })}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                        title="Rời hàng chờ"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="border-t border-slate-800 p-3">
            {isLocalSinging ? (
              <button
                type="button"
                onClick={() =>
                  void sendAction({
                    type: 'stage_finish',
                    queueItemId: currentSinger?.queueItemId,
                  })
                }
                className="w-full rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-bold text-white transition"
              >
                Dừng hát
              </button>
            ) : isQueued ? (
              <button
                type="button"
                onClick={() => void sendAction({ type: 'queue_leave' })}
                className="w-full rounded-xl bg-slate-800 hover:bg-slate-700 px-4 py-2 text-xs font-bold text-slate-200 transition"
              >
                Rời hàng chờ (#{myQueueIndex + 1})
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowRegisterModal(true)}
                className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition"
              >
                {currentSinger ? 'Xếp hàng hát (1 người/lượt)' : 'Đăng ký lên sân khấu'}
              </button>
            )}
          </div>
        </div>
      )}

      {activeDrawer === 'chat' && (
        <div className="absolute top-16 right-3 bottom-24 z-30 flex w-72 sm:w-80 flex-col rounded-2xl bg-slate-950/92 backdrop-blur-lg border border-slate-700/80 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <MessageSquare size={16} className="text-sky-400" />
              Trò chuyện phòng chung
            </div>
            <button
              type="button"
              onClick={() => setActiveDrawer(null)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
            >
              <X size={16} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2">
            {snapshot.chat.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Gửi lời chào hoặc cổ vũ người đang hát nhé!
              </div>
            ) : (
              snapshot.chat.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl bg-slate-900/80 border border-slate-800/80 px-3 py-2"
                >
                  <div className="flex items-center gap-1.5 mb-0.5">
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: m.color }}
                    />
                    <span className="text-[11px] font-bold text-slate-200">{m.userName}</span>
                    {m.role === 'admin' && (
                      <span className="rounded bg-rose-500/20 px-1 py-0.2 text-[9px] font-bold text-rose-300">
                        ADMIN
                      </span>
                    )}
                    {m.role === 'teacher' && (
                      <span className="rounded bg-sky-500/20 px-1 py-0.2 text-[9px] font-bold text-sky-300">
                        GV
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-100 break-words">{m.text}</p>
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={handleSendChat} className="border-t border-slate-800 p-2.5 flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              maxLength={180}
              placeholder="Nhắn tin trong phòng..."
              className="flex-1 rounded-xl bg-slate-900 border border-slate-700 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 transition"
              aria-label="Gửi tin nhắn"
            >
              <Send size={14} />
            </button>
          </form>
        </div>
      )}

      {/* BOTTOM-LEFT: Compact mobile D-Pad + desktop controls hint */}
      <div className="absolute bottom-3 left-3 z-20 flex flex-col gap-1.5">
        <div className="grid grid-cols-3 gap-1 w-[108px] md:hidden">
          <div />
          <button
            type="button"
            onPointerDown={() => setPadDir(0, -1)}
            onPointerUp={() => setPadDir(0, 0)}
            onPointerLeave={() => setPadDir(0, 0)}
            onPointerCancel={() => setPadDir(0, 0)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-950/75 border border-slate-700 text-slate-200 active:bg-sky-500 active:text-slate-950"
            aria-label="Đi tới"
          >
            <ChevronUp size={18} />
          </button>
          <div />
          <button
            type="button"
            onPointerDown={() => setPadDir(-1, 0)}
            onPointerUp={() => setPadDir(0, 0)}
            onPointerLeave={() => setPadDir(0, 0)}
            onPointerCancel={() => setPadDir(0, 0)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-950/75 border border-slate-700 text-slate-200 active:bg-sky-500 active:text-slate-950"
            aria-label="Sang trái"
          >
            <ChevronLeft size={18} />
          </button>
          <button
            type="button"
            onPointerDown={() => worldRef.current?.jumpLocal()}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-500/85 text-[10px] font-bold text-slate-950 active:bg-amber-400"
            aria-label="Nhảy"
          >
            ↑
          </button>
          <button
            type="button"
            onPointerDown={() => setPadDir(1, 0)}
            onPointerUp={() => setPadDir(0, 0)}
            onPointerLeave={() => setPadDir(0, 0)}
            onPointerCancel={() => setPadDir(0, 0)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-950/75 border border-slate-700 text-slate-200 active:bg-sky-500 active:text-slate-950"
            aria-label="Sang phải"
          >
            <ChevronRight size={18} />
          </button>
          <div />
          <button
            type="button"
            onPointerDown={() => setPadDir(0, 1)}
            onPointerUp={() => setPadDir(0, 0)}
            onPointerLeave={() => setPadDir(0, 0)}
            onPointerCancel={() => setPadDir(0, 0)}
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-950/75 border border-slate-700 text-slate-200 active:bg-sky-500 active:text-slate-950"
            aria-label="Đi lùi"
          >
            <ChevronDown size={18} />
          </button>
          <div />
        </div>
        <div className="hidden md:block rounded-lg bg-slate-950/65 backdrop-blur-sm border border-slate-800/80 px-2.5 py-1 text-[11px] text-slate-300">
          WASD / Mũi tên di chuyển · Kéo chuột xoay góc nhìn · Space nhảy
        </div>
      </div>

      {/* BOTTOM-CENTER: Floating Action Dock */}
      <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-1.5 max-w-[96vw] rounded-2xl bg-slate-950/82 backdrop-blur-md border border-slate-700/80 p-1.5 shadow-2xl">
        {/* Stage Queue / Sing Button */}
        {isLocalSinging ? (
          <button
            type="button"
            onClick={() =>
              void sendAction({
                type: 'stage_finish',
                queueItemId: currentSinger?.queueItemId,
              })
            }
            className="flex items-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 px-3.5 py-2 text-xs font-bold text-white transition"
          >
            <SkipForward size={14} />
            Dừng hát
          </button>
        ) : isQueued ? (
          <button
            type="button"
            onClick={() => void sendAction({ type: 'queue_leave' })}
            className="flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-bold text-amber-300 transition"
          >
            <ListMusic size={14} />
            Rời hàng chờ (#{myQueueIndex + 1})
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowRegisterModal(true)}
            className="flex items-center gap-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 px-3.5 py-2 text-xs font-bold text-slate-950 transition"
          >
            <Mic size={14} />
            {currentSinger ? 'Xếp hàng hát' : 'Đăng ký hát'}
          </button>
        )}

        {/* Quick teleport to center mic spot when near stage mic or singing */}
        {(nearMic || isLocalSinging) && (
          <button
            type="button"
            onClick={() => worldRef.current?.teleportLocalToStage()}
            className="hidden sm:flex items-center gap-1 rounded-xl bg-sky-500/20 border border-sky-400/40 hover:bg-sky-500/30 px-2.5 py-2 text-xs font-semibold text-sky-200 transition"
            title="Đứng ngay trước micro sân khấu"
          >
            Lên sân khấu
          </button>
        )}

        <div className="h-6 w-px bg-slate-800 mx-0.5 hidden sm:block" />

        {/* Real Mic Toggle + Volume bar + Self-monitor (chỉ mở cho người đang hát trên sân khấu) */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => void handleToggleMic()}
            aria-disabled={!isLocalSinging}
            title={
              isLocalSinging
                ? micOn
                  ? 'Tắt micro của bạn'
                  : 'Bật micro để hát trên sân khấu'
                : 'Chỉ người đang đứng hát trên sân khấu mới được mở micro'
            }
            className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold transition ${
              !isLocalSinging
                ? 'bg-slate-900/75 text-slate-500 border border-slate-800 cursor-not-allowed'
                : micOn
                  ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                  : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
            }`}
          >
            {!isLocalSinging ? (
              <Lock size={13} />
            ) : micOn ? (
              <Mic size={14} />
            ) : (
              <MicOff size={14} />
            )}
            <span className="hidden sm:inline">
              {!isLocalSinging ? 'Micro khóa' : micOn ? 'Micro Bật' : 'Mở Micro'}
            </span>
          </button>
          {micOn && (
            <>
              <div className="hidden md:flex h-2 w-10 overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full bg-emerald-400 transition-all duration-75"
                  style={{ width: `${Math.round(micLevel * 100)}%` }}
                />
              </div>
              <button
                type="button"
                onClick={handleToggleMicMonitor}
                className={`hidden md:inline-flex rounded-lg px-2 py-1.5 text-[10px] font-bold border transition ${
                  micMonitor
                    ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                    : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200'
                }`}
                title="Bật nếu dùng tai nghe để nghe lại giọng hát (mặc định tắt tránh hú loa)"
              >
                Nghe lại
              </button>
            </>
          )}
        </div>

        {/* Backing Music Mute & Volume */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setMusicMuted((m) => !m)}
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-slate-800 text-slate-200 hover:bg-slate-700 transition"
            title={musicMuted ? 'Bật nhạc nền' : 'Tắt nhạc nền'}
          >
            {musicMuted ? <VolumeX size={15} className="text-rose-400" /> : <Volume2 size={15} className="text-sky-400" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={musicMuted ? 0 : musicVolume}
            onChange={(e) => {
              const v = parseFloat(e.target.value);
              setMusicVolume(v);
              if (v > 0 && musicMuted) setMusicMuted(false);
            }}
            className="hidden lg:block w-16 accent-sky-400"
            aria-label="Âm lượng nhạc nền"
          />
          <button
            type="button"
            onClick={() => {
              voicePlayerRef.current?.unlock();
              setVoiceMuted((m) => !m);
            }}
            className={`flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-semibold transition ${
              voiceMuted
                ? 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                : 'bg-slate-800 text-emerald-300 hover:bg-slate-700'
            }`}
            title={voiceMuted ? 'Bật giọng ca sĩ' : 'Tắt giọng ca sĩ'}
          >
            <Headphones size={14} />
            <span className="hidden xl:inline">{voiceMuted ? 'Đã tắt giọng' : 'Giọng ca sĩ'}</span>
          </button>
          <input
            type="range"
            min={0}
            max={1.5}
            step={0.05}
            value={voiceMuted ? 0 : voiceVolume}
            onChange={(e) => {
              voicePlayerRef.current?.unlock();
              const v = parseFloat(e.target.value);
              setVoiceVolume(v);
              if (v > 0 && voiceMuted) setVoiceMuted(false);
            }}
            className="hidden xl:block w-14 accent-emerald-400"
            aria-label="Âm lượng giọng ca sĩ"
            title="Âm lượng giọng ca sĩ"
          />
        </div>

        <div className="h-6 w-px bg-slate-800 mx-0.5 hidden sm:block" />

        {/* Emotes & Reactions */}
        <button
          type="button"
          onClick={() => handleEmote('dance', 'note')}
          className="flex items-center gap-1 rounded-xl bg-slate-800 hover:bg-sky-500/25 px-2.5 py-2 text-xs font-semibold text-slate-100 transition"
          title="Nhảy theo nhạc"
        >
          <Music size={13} className="text-sky-400" />
          <span className="hidden sm:inline">Nhảy</span>
        </button>
        <button
          type="button"
          onClick={() => handleEmote('clap', 'clap')}
          className="flex items-center gap-1 rounded-xl bg-slate-800 hover:bg-amber-500/25 px-2.5 py-2 text-xs font-semibold text-slate-100 transition"
          title="Vỗ tay cổ vũ"
        >
          <Hand size={13} className="text-amber-400" />
          <span className="hidden sm:inline">Vỗ tay</span>
        </button>
        <button
          type="button"
          onClick={() => handleReactionOnly('heart')}
          className="flex items-center gap-1 rounded-xl bg-slate-800 hover:bg-rose-500/25 px-2.5 py-2 text-xs font-semibold text-slate-100 transition"
          title="Thả tim cho ca sĩ"
        >
          <Heart size={13} className="text-rose-400 fill-rose-400" />
          <span className="hidden sm:inline">Thả tim</span>
        </button>
        <button
          type="button"
          onClick={() => handleEmote('cheer', 'star')}
          className="flex items-center gap-1 rounded-xl bg-slate-800 hover:bg-emerald-500/25 px-2.5 py-2 text-xs font-semibold text-slate-100 transition"
          title="Hò reo cổ vũ"
        >
          <Sparkles size={13} className="text-emerald-400" />
          <span className="hidden sm:inline">Hò reo</span>
        </button>
      </div>

      {/* REGISTER TO SING MODAL */}
      {showRegisterModal && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSubmitQueue}
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Mic size={16} className="text-amber-400" />
                Đăng ký lên sân khấu hát
              </div>
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              <div>
                <label className="mb-2 block text-xs font-semibold text-slate-300">
                  Chọn bài hát & nhạc nền có sẵn
                </label>
                <div className="grid grid-cols-1 gap-2">
                  {KARAOKE_SONGS.map((song) => {
                    const active = selectedSongId === song.id;
                    return (
                      <button
                        key={song.id}
                        type="button"
                        onClick={() => setSelectedSongId(song.id)}
                        className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-left transition ${
                          active
                            ? 'bg-slate-800 border-amber-400 text-white'
                            : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-600'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-xs font-bold">{song.title}</div>
                          <div className="text-[11px] text-slate-400">
                            {song.genre} · {song.bpm} BPM · {formatSec(song.durationSec)}
                          </div>
                        </div>
                        <span
                          className="h-3 w-3 shrink-0 rounded-full"
                          style={{ backgroundColor: song.accentColor }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                  Tên bài hát hiển thị (tùy chọn)
                </label>
                <input
                  type="text"
                  value={customSongTitle}
                  onChange={(e) => setCustomSongTitle(e.target.value)}
                  maxLength={80}
                  placeholder="Để trống nếu dùng tên bài hát đã chọn"
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                  Lời bài hát chạy trên màn hình LED (tùy chọn, mỗi dòng 1 câu)
                </label>
                <textarea
                  rows={3}
                  value={customLyricsText}
                  onChange={(e) => setCustomLyricsText(e.target.value)}
                  placeholder="Nhập tối đa 24 dòng lời bài hát..."
                  className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none resize-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                  Link YouTube Karaoke phát ở màn hình sau sân khấu (tùy chọn)
                </label>
                <div className="relative">
                  <Link2 size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <input
                    type="text"
                    value={queueYoutubeInput}
                    onChange={(e) => {
                      setQueueYoutubeInput(e.target.value);
                      if (queueYoutubeError) setQueueYoutubeError(null);
                    }}
                    placeholder="Dán link youtube.com/watch?v=... hoặc youtu.be/..."
                    className="w-full rounded-xl bg-slate-950 border border-slate-700 pl-8 pr-3 py-2 text-xs text-white placeholder-slate-500 focus:border-amber-400 focus:outline-none"
                  />
                </div>
                {queueYoutubeError && (
                  <p className="mt-1 text-[11px] font-medium text-rose-400">{queueYoutubeError}</p>
                )}
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-200">
                      Beat MP3/WAV riêng từ máy (tùy chọn)
                    </div>
                    <div className="truncate text-[11px] text-slate-400">
                      {customTrackName || 'Chỉ phát trên máy của bạn khi bạn lên hát'}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {customTrackName && (
                      <button
                        type="button"
                        onClick={handleClearLocalAudio}
                        className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:text-rose-400"
                        title="Bỏ file beat"
                      >
                        <X size={14} />
                      </button>
                    )}
                    <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300">
                      <Upload size={13} />
                      Chọn file
                      <input
                        type="file"
                        accept="audio/*"
                        onChange={handleSelectLocalAudio}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3.5 bg-slate-950/60">
              <button
                type="button"
                onClick={() => setShowRegisterModal(false)}
                className="rounded-xl bg-slate-800 hover:bg-slate-700 px-4 py-2 text-xs font-semibold text-slate-200 transition"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="rounded-xl bg-amber-500 hover:bg-amber-400 px-4 py-2 text-xs font-bold text-slate-950 transition"
              >
                Vào hàng chờ hát
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BACKDROP YOUTUBE MODAL */}
      {showYoutubeModal && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
          <form
            onSubmit={handleSubmitBackdropYoutube}
            className="w-full max-w-md rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Tv size={16} className="text-rose-400" />
                Gắn video YouTube lên màn hình sân khấu
              </div>
              <button
                type="button"
                onClick={() => setShowYoutubeModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {currentSinger && !isLocalSinging && currentUser.role === 'student' ? (
                <div className="rounded-xl bg-amber-500/10 border border-amber-400/40 p-3.5 text-xs text-amber-200 space-y-2.5">
                  <p className="leading-relaxed">
                    Hiện đang đến lượt <span className="font-bold text-white">{currentSinger.userName}</span> hát trên sân khấu. Để mỗi người hát một bài gọn gàng không chồng chéo, bạn hãy <span className="font-bold">xếp hàng hát</span> kèm link YouTube của mình!
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setShowYoutubeModal(false);
                      setShowRegisterModal(true);
                    }}
                    className="w-full rounded-xl bg-amber-500 hover:bg-amber-400 px-3 py-2 text-xs font-bold text-slate-950 transition"
                  >
                    Xếp hàng hát với link YouTube
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Video sẽ hiện ngay trong khung màn hình LED 3D phía sau khi sân khấu trống (khi có ca sĩ hát, màn hình sẽ ưu tiên riêng bài hát của ca sĩ đó).
                  </p>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                      Link video YouTube
                    </label>
                    <input
                      type="text"
                      value={youtubeUrlInput}
                      onChange={(e) => {
                        setYoutubeUrlInput(e.target.value);
                        if (youtubeError) setYoutubeError(null);
                      }}
                      placeholder="https://www.youtube.com/watch?v=... hoặc https://youtu.be/..."
                      className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-rose-400 focus:outline-none"
                      autoFocus
                    />
                    {youtubeError && (
                      <p className="mt-1.5 text-[11px] font-medium text-rose-400">{youtubeError}</p>
                    )}
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-slate-300">
                      Tên hiển thị (tùy chọn)
                    </label>
                    <input
                      type="text"
                      value={youtubeTitleInput}
                      onChange={(e) => setYoutubeTitleInput(e.target.value)}
                      maxLength={80}
                      placeholder="Ví dụ: Karaoke Acoustic Chill..."
                      className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-xs text-white placeholder-slate-500 focus:border-rose-400 focus:outline-none"
                    />
                  </div>
                </>
              )}

              {snapshot.backdropVideo && (
                <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/75 border border-slate-800 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-semibold text-white">
                      Đang ghim: {snapshot.backdropVideo.title}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      Bởi {snapshot.backdropVideo.setByName}
                    </div>
                  </div>
                  {(snapshot.backdropVideo.setByUserId === currentUser.id ||
                    isLocalSinging ||
                    currentUser.role === 'admin' ||
                    currentUser.role === 'teacher') && (
                    <button
                      type="button"
                      onClick={() => {
                        handleClearBackdropYoutube();
                        setShowYoutubeModal(false);
                      }}
                      className="shrink-0 rounded-lg bg-slate-800 hover:bg-rose-600 px-2.5 py-1.5 text-[11px] font-semibold text-slate-200 hover:text-white transition"
                    >
                      Gỡ video
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-800 px-5 py-3.5 bg-slate-950/60">
              <button
                type="button"
                onClick={() => setShowYoutubeModal(false)}
                className="rounded-xl bg-slate-800 hover:bg-slate-700 px-4 py-2 text-xs font-semibold text-slate-200 transition"
              >
                Đóng
              </button>
              {(!currentSinger || isLocalSinging || currentUser.role === 'admin' || currentUser.role === 'teacher') && (
                <button
                  type="submit"
                  className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-xs font-bold text-white transition"
                >
                  Phát lên màn hình 3D
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export type KaraokeEmote = 'idle' | 'walk' | 'dance' | 'clap' | 'cheer' | 'sing';

export type KaraokeReactionType = 'heart' | 'clap' | 'star' | 'note';

export interface KaraokePlayer {
  userId: string;
  userName: string;
  role: 'student' | 'teacher' | 'admin';
  color: string;
  hairStyle: number;
  x: number;
  y: number;
  z: number;
  rotY: number;
  emote: KaraokeEmote;
  micOn: boolean;
  micLevel: number;
  onStage: boolean;
  lastActiveAt: number;
  chatText?: string;
  chatAt?: number;
}

export interface KaraokeBackdropVideo {
  videoId: string;
  title: string;
  startedAt: number;
  setByUserId: string;
  setByName: string;
}

export interface KaraokeQueueItem {
  id: string;
  userId: string;
  userName: string;
  role: 'student' | 'teacher' | 'admin';
  color: string;
  songId: string;
  songTitle: string;
  customLyrics?: string[];
  youtubeVideoId?: string;
  joinedAt: number;
}

export interface KaraokeStageSinger {
  queueItemId: string;
  userId: string;
  userName: string;
  role: 'student' | 'teacher' | 'admin';
  color: string;
  songId: string;
  songTitle: string;
  customLyrics?: string[];
  youtubeVideoId?: string;
  startedAt: number;
  durationSec: number;
  likes: number;
  isPlayingTrack: boolean;
}

export interface KaraokeChatMessage {
  id: string;
  userId: string;
  userName: string;
  role: 'student' | 'teacher' | 'admin';
  color: string;
  text: string;
  createdAt: number;
}

export interface KaraokeReactionEvent {
  id: string;
  userId: string;
  userName?: string;
  color?: string;
  type: KaraokeReactionType;
  x: number;
  y: number;
  z: number;
  createdAt: number;
}

export interface KaraokeRoomSnapshot {
  roomVersion: number;
  players: KaraokePlayer[];
  queue: KaraokeQueueItem[];
  currentSinger: KaraokeStageSinger | null;
  backdropVideo?: KaraokeBackdropVideo | null;
  chat: KaraokeChatMessage[];
  recentReactions?: KaraokeReactionEvent[];
  serverTime: number;
}

/**
 * Tách và kiểm tra hợp lệ mã video YouTube (11 ký tự) từ link watch/youtu.be/shorts/embed/live hoặc mã ID trực tiếp.
 */
export function extractYouTubeVideoId(input: string): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  try {
    const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const u = new URL(withProto);
    const host = u.hostname.replace(/^www\./i, '').toLowerCase();
    if (host === 'youtu.be') {
      const seg = u.pathname.split('/').filter(Boolean)[0] || '';
      return /^[a-zA-Z0-9_-]{11}$/.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com' || host === 'youtube-nocookie.com') {
      const v = u.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split('/').filter(Boolean);
      const markerIdx = parts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'live' || p === 'v');
      if (markerIdx >= 0 && parts[markerIdx + 1] && /^[a-zA-Z0-9_-]{11}$/.test(parts[markerIdx + 1])) {
        return parts[markerIdx + 1];
      }
    }
  } catch {
    return null;
  }
  return null;
}

export interface KaraokeSongLyricLine {
  timeSec: number;
  text: string;
}

export interface KaraokeSong {
  id: string;
  title: string;
  genre: string;
  bpm: number;
  durationSec: number;
  /** Root MIDI notes for 4-bar chord loop */
  chords: number[][];
  /** Optional simple guide melody MIDI note per beat (0 = rest) */
  melody: number[];
  lyrics: KaraokeSongLyricLine[];
  accentColor: string;
}

export const KARAOKE_AVATAR_COLORS = [
  '#38bdf8', // Sky
  '#f43f5e', // Rose
  '#f59e0b', // Amber
  '#10b981', // Emerald
  '#fb7185', // Coral
  '#22d3ee', // Cyan
  '#eab308', // Gold
  '#f97316', // Orange
  '#14b8a6', // Teal
  '#e2e8f0', // Pearl
];

export const KARAOKE_SONGS: KaraokeSong[] = [
  {
    id: 'dem_nhac_hoc_duong',
    title: 'Đêm Nhạc Học Đường',
    genre: 'Pop Sôi Động',
    bpm: 112,
    durationSec: 72,
    accentColor: '#38bdf8',
    chords: [
      [48, 55, 60, 64], // C
      [43, 50, 55, 59], // G
      [45, 52, 57, 60], // Am
      [41, 48, 53, 57], // F
    ],
    melody: [
      67, 0, 64, 67, 69, 0, 67, 0,
      62, 0, 64, 62, 60, 0, 0, 0,
      64, 0, 67, 69, 72, 0, 69, 0,
      67, 0, 65, 64, 62, 0, 60, 0,
    ],
    lyrics: [
      { timeSec: 0, text: 'Đèn sân khấu bật sáng lên rồi!' },
      { timeSec: 5, text: 'Cùng bạn bè hát vang thật vui!' },
      { timeSec: 10, text: 'Gác lại hết bài vở hôm nay' },
      { timeSec: 15, text: 'Đưa tay cao theo nhịp nhạc này' },
      { timeSec: 21, text: 'Một hai ba cùng đếm sao trời' },
      { timeSec: 26, text: 'Tuổi học trò rực rỡ khắp nơi' },
      { timeSec: 32, text: 'Tiếng cười vang qua từng giai điệu' },
      { timeSec: 38, text: 'Cả phòng hát hòa chung một nhịp!' },
      { timeSec: 44, text: 'Cảm ơn nhau những phút giây này' },
      { timeSec: 50, text: 'Ánh đèn lung linh thật đắm say' },
      { timeSec: 56, text: 'Hát thật to cho hết nỗi buồn' },
      { timeSec: 63, text: 'Đêm nhạc xanh mãi nhớ không quên!' },
    ],
  },
  {
    id: 'gio_chieu_ben_cua_so',
    title: 'Gió Chiều Bên Cửa Sổ',
    genre: 'Acoustic Ballad',
    bpm: 84,
    durationSec: 76,
    accentColor: '#f59e0b',
    chords: [
      [48, 55, 60, 64], // C
      [45, 52, 57, 60], // Am
      [41, 48, 53, 57], // F
      [43, 50, 55, 59], // G
    ],
    melody: [
      64, 0, 62, 60, 62, 0, 64, 0,
      69, 0, 67, 64, 60, 0, 0, 0,
      65, 0, 64, 62, 60, 0, 62, 0,
      67, 0, 64, 62, 60, 0, 0, 0,
    ],
    lyrics: [
      { timeSec: 0, text: 'Chiều buông nhẹ qua khung cửa nhỏ' },
      { timeSec: 6, text: 'Trang vở xanh khẽ lay trong gió' },
      { timeSec: 12, text: 'Ngân nga câu hát quen năm nào' },
      { timeSec: 19, text: 'Gửi mây trôi giấc mơ thật cao' },
      { timeSec: 26, text: 'Dù mai sau mỗi người một phương' },
      { timeSec: 33, text: 'Vẫn nhớ hoài góc lớp thân thương' },
      { timeSec: 40, text: 'Giọng hát êm như làn gió mát' },
      { timeSec: 47, text: 'Sưởi ấm tim sau giờ học mệt' },
      { timeSec: 54, text: 'Cùng lắng nghe điệu nhạc dịu dàng' },
      { timeSec: 61, text: 'Chúc mọi người một ngày bình an' },
      { timeSec: 68, text: 'Giai điệu nhỏ theo suốt đường dài...' },
    ],
  },
  {
    id: 'neon_thanh_pho_khuya',
    title: 'Neon Thành Phố Khuya',
    genre: 'Lo-Fi Chill',
    bpm: 92,
    durationSec: 70,
    accentColor: '#f43f5e',
    chords: [
      [45, 52, 57, 64], // Am7-ish
      [41, 48, 53, 60], // Fmaj7
      [48, 55, 60, 64], // C
      [43, 50, 55, 62], // G
    ],
    melody: [
      69, 0, 67, 64, 60, 0, 64, 0,
      65, 0, 64, 60, 57, 0, 0, 0,
      67, 0, 64, 60, 62, 0, 64, 0,
      62, 0, 60, 59, 57, 0, 0, 0,
    ],
    lyrics: [
      { timeSec: 0, text: 'Phố lên đèn lấp lánh sắc màu' },
      { timeSec: 6, text: 'Nhịp lo-fi trôi êm thật lâu' },
      { timeSec: 12, text: 'Uống ngụm trà nghe tiếng mưa rơi' },
      { timeSec: 18, text: 'Thả hồn bay giữa chốn thảnh thơi' },
      { timeSec: 25, text: 'Ánh đèn hồng soi nhẹ góc bàn' },
      { timeSec: 32, text: 'Bao lo âu chợt như tan biến' },
      { timeSec: 39, text: 'Cầm micro ngân một câu ca' },
      { timeSec: 46, text: 'Dành tặng nhau giây phút hiền hòa' },
      { timeSec: 53, text: 'Chậm lại thôi giữa đời vội vã' },
      { timeSec: 60, text: 'Một đêm chill thật nhẹ thật vui!' },
    ],
  },
  {
    id: 'freestyle_tu_do',
    title: 'Hát Tự Do (Beat Pop)',
    genre: 'Beat Nền Tự Do',
    bpm: 100,
    durationSec: 0,
    accentColor: '#10b981',
    chords: [
      [48, 55, 60, 64],
      [43, 50, 55, 59],
      [45, 52, 57, 60],
      [41, 48, 53, 57],
    ],
    melody: [],
    lyrics: [
      { timeSec: 0, text: 'Chế độ hát tự do — bật micro hoặc tự gõ lời bài hát!' },
      { timeSec: 15, text: 'Cả phòng đang cổ vũ bạn từ dưới sân khấu!' },
      { timeSec: 30, text: 'Bạn cũng có thể mở file beat MP3 riêng từ máy tính.' },
    ],
  },
];

// Không gian phòng Karaoke 3D (đơn vị: mét)
export const KARAOKE_ROOM_BOUNDS = {
  minX: -11.4,
  maxX: 11.4,
  minZ: -9.8,
  maxZ: 10.2,
};

export const KARAOKE_STAGE_BOUNDS = {
  minX: -5.4,
  maxX: 5.4,
  minZ: -9.1,
  maxZ: -3.5,
  height: 0.85,
};

export const KARAOKE_STAIRS_BOUNDS = {
  minX: -1.75,
  maxX: 1.75,
  minZ: -3.5,
  maxZ: -1.85,
};

export const KARAOKE_STAGE_MIC_SPOT = {
  x: 0,
  z: -5.1,
  rotY: 0,
};

/**
 * Độ cao mặt sàn tại vị trí (x, z) để nhân vật đi bộ mượt từ sàn khán giả lên bậc thang và sân khấu.
 */
export function getKaraokeGroundHeight(x: number, z: number): number {
  const s = KARAOKE_STAGE_BOUNDS;
  const st = KARAOKE_STAIRS_BOUNDS;
  if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) {
    return s.height;
  }
  if (x >= st.minX && x <= st.maxX && z > st.minZ && z <= st.maxZ) {
    const t = 1 - (z - st.minZ) / (st.maxZ - st.minZ);
    return Math.max(0, Math.min(s.height, t * s.height));
  }
  return 0;
}

export function isPositionOnStage(x: number, z: number): boolean {
  const s = KARAOKE_STAGE_BOUNDS;
  return x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ;
}

export function hashStringToColor(seed: string): string {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return KARAOKE_AVATAR_COLORS[Math.abs(h) % KARAOKE_AVATAR_COLORS.length];
}

export function hashStringToHairStyle(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % 3;
}

export function getActiveLyricIndex(
  song: KaraokeSong | undefined,
  customLyrics: string[] | undefined,
  elapsedSec: number,
  durationSec: number
): { lines: string[]; activeIndex: number } {
  if (Array.isArray(customLyrics) && customLyrics.length > 0) {
    const perLine =
      durationSec > 0
        ? Math.max(2.5, durationSec / Math.max(1, customLyrics.length))
        : 5.0;
    const idx = Math.min(customLyrics.length - 1, Math.max(0, Math.floor(elapsedSec / perLine)));
    return { lines: customLyrics, activeIndex: idx };
  }
  if (!song || song.lyrics.length === 0) {
    return { lines: [], activeIndex: -1 };
  }
  let idx = 0;
  for (let i = 0; i < song.lyrics.length; i += 1) {
    if (elapsedSec >= song.lyrics[i].timeSec) idx = i;
  }
  return { lines: song.lyrics.map((l) => l.text), activeIndex: idx };
}

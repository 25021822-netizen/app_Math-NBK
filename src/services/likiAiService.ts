import { buildServerAuthHeaders } from './dbSyncService';

export type LikiSubjectMode = 'auto' | 'math' | 'physics' | 'chemistry' | 'latex';

export interface LikiChatImage {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  data: string;
  previewUrl?: string;
}

export interface LikiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  image?: LikiChatImage;
  createdAt: string;
  isStreaming?: boolean;
  isError?: boolean;
}

export interface StreamLikiChatParams {
  userId: string;
  subject: LikiSubjectMode;
  messages: Array<{
    role: 'user' | 'assistant';
    text: string;
    image?: {
      mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
      data: string;
    };
  }>;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}

export async function streamLikiChat({
  userId,
  subject,
  messages,
  signal,
  onDelta,
}: StreamLikiChatParams): Promise<void> {
  const response = await fetch('/api/liki/chat', {
    method: 'POST',
    headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      userId,
      subject,
      messages,
    }),
    signal,
  });

  if (!response.ok) {
    let errMsg = `Không thể kết nối Trợ lý AI LIKI (HTTP ${response.status}).`;
    try {
      const json = await response.json();
      if (json?.error) errMsg = String(json.error);
    } catch {
      // ignore non-JSON error body
    }
    throw new Error(errMsg);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Trình duyệt không hỗ trợ đọc luồng phản hồi từ Trợ lý AI LIKI.');
  }

  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split('\n\n');
    buffer = parts.pop() || '';

    for (const part of parts) {
      const lines = part.split('\n');
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;
        const jsonStr = trimmed.slice(5).trim();
        if (!jsonStr) continue;

        let evt: any;
        try {
          evt = JSON.parse(jsonStr);
        } catch {
          continue;
        }

        if (evt?.type === 'delta' && typeof evt.text === 'string' && evt.text) {
          onDelta(evt.text);
        } else if (evt?.type === 'error') {
          throw new Error(evt?.message || 'Có lỗi xảy ra khi Trợ lý AI LIKI phản hồi.');
        } else if (evt?.type === 'done') {
          return;
        }
      }
    }
  }
}

export type AiExtractionProvider = 'auto' | 'liki' | 'gemini';

export interface LikiExtractedCropQuestion {
  part: 'part_1_mcq' | 'part_2_true_false' | 'part_3_short_answer' | 'part_4_essay';
  prompt: string;
  options?: Array<{ key: 'A' | 'B' | 'C' | 'D'; text: string }>;
  correctAnswer?: string;
  items?: Array<{ subKey: 'a' | 'b' | 'c' | 'd'; text: string; isCorrect: boolean }>;
  sampleAnswer?: string;
  explanation?: string;
}

export async function extractSingleQuestionWithLiki(params: {
  userId?: string;
  imageBase64?: string;
  rawText?: string;
  partHint?: string;
  aiProvider?: AiExtractionProvider;
}): Promise<{ question: LikiExtractedCropQuestion; engineUsed: 'liki' | 'gemini' }> {
  const response = await fetch('/api/liki/crop-extract-question', {
    method: 'POST',
    headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      userId: params.userId,
      imageBase64: params.imageBase64 || '',
      rawText: params.rawText || '',
      partHint: params.partHint || 'auto',
      aiProvider: params.aiProvider || 'liki',
    }),
  });

  const data: any = await response.json().catch(() => null);
  if (!response.ok || !data?.success || !data?.question) {
    throw new Error(data?.error || `AI LIKI không thể trích xuất câu hỏi (HTTP ${response.status}).`);
  }

  return {
    question: data.question as LikiExtractedCropQuestion,
    engineUsed: data.engineUsed === 'gemini' ? 'gemini' : 'liki',
  };
}

export interface Ai3DGeometryPlan {
  shape: 'pyramid_quad' | 'pyramid_tri' | 'cube' | 'prism' | 'cone' | 'cylinder';
  quadBaseType?: 'parallelogram' | 'trapezoid' | 'quadrilateral';
  trapezoidVariant?: 'normal' | 'isosceles' | 'right';
  apexAlignment?: 'center' | 'over_A' | 'over_B' | 'over_C' | 'over_D' | 'over_O';
  edgeLengths?: Array<{ p1: string; p2: string; value: number }>;
  points?: Array<{
    name: string;
    mode: 'midpoint' | 'ratio' | 'centroid' | 'intersect_segments' | 'intersect_line_plane';
    p1?: string;
    p2?: string;
    k?: number;
    a?: string;
    b?: string;
    c?: string;
    seg1A?: string;
    seg1B?: string;
    seg2A?: string;
    seg2B?: string;
    extend?: boolean;
    lineA?: string;
    lineB?: string;
    plane1?: string;
    plane2?: string;
    plane3?: string;
    restrictToSegment?: boolean;
  }>;
  lines?: Array<{
    type: 'segment' | 'line' | 'ray' | 'perpendicular';
    p1: string;
    p2?: string;
    style?: 'solid' | 'dashed';
    color?: string;
  }>;
  planes?: Array<{
    pointNames: string[];
    colorTheme?: 'amber' | 'violet' | 'emerald' | 'cyan';
    opacity?: number;
  }>;
  showDiagonals?: boolean;
  showCenterPoint?: boolean;
  extractedText?: string;
  summary: string;
}

export async function generate3DGeometryPlanWithLiki(params: {
  userId?: string;
  description?: string;
  imageBase64?: string;
  currentShape?: string;
}): Promise<{ plan: Ai3DGeometryPlan; engineUsed: 'liki' | 'gemini' | 'parser' }> {
  const response = await fetch('/api/liki/geometry-3d', {
    method: 'POST',
    headers: buildServerAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      userId: params.userId,
      description: params.description || '',
      imageBase64: params.imageBase64 || '',
      currentShape: params.currentShape || '',
    }),
  });

  const data: any = await response.json().catch(() => null);
  if (!response.ok || !data?.success || !data?.plan) {
    throw new Error(data?.error || `AI LIKI chưa thể dựng hình 3D (HTTP ${response.status}).`);
  }

  return {
    plan: data.plan as Ai3DGeometryPlan,
    engineUsed:
      data.engineUsed === 'gemini' ? 'gemini' : data.engineUsed === 'parser' ? 'parser' : 'liki',
  };
}


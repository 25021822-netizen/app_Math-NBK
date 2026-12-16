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

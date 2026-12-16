import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Check,
  Copy,
  ImagePlus,
  Maximize2,
  Minimize2,
  RotateCcw,
  SendHorizontal,
  Square,
  X,
} from 'lucide-react';
import { UserRole } from '../../types/math';
import {
  LikiChatImage,
  LikiChatMessage,
  streamLikiChat,
} from '../../services/likiAiService';
import { MathView } from '../MathView';

interface LikiAiAssistantWidgetProps {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
  userName: string;
  userRole: UserRole;
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export const LikiAiAssistantWidget: React.FC<LikiAiAssistantWidgetProps> = ({
  isOpen,
  onOpenChange,
  userId,
  userName,
}) => {
  const [messages, setMessages] = useState<LikiChatMessage[]>([]);
  const [inputText, setInputText] = useState<string>('');
  const [attachedImage, setAttachedImage] = useState<LikiChatImage | null>(null);
  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onOpenChange]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const readImageFile = (file: File) => {
    setAttachmentError(null);
    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      setAttachmentError('Chỉ hỗ trợ ảnh định dạng PNG, JPG hoặc WEBP.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setAttachmentError('Ảnh vượt quá 4MB. Vui lòng chọn ảnh gọn hơn.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.split(',')[1] || '';
      if (!base64) {
        setAttachmentError('Không đọc được dữ liệu ảnh. Vui lòng thử lại.');
        return;
      }
      setAttachedImage({
        mimeType: file.type as LikiChatImage['mimeType'],
        data: base64,
        previewUrl: result,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      readImageFile(file);
    }
    e.target.value = '';
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imgItem = items.find((item) => item.type.startsWith('image/'));
    if (imgItem) {
      const file = imgItem.getAsFile();
      if (file) {
        e.preventDefault();
        readImageFile(file);
      }
    }
  };

  const handleCopyMessage = async (msg: LikiChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.text);
      setCopiedMsgId(msg.id);
      window.setTimeout(() => {
        setCopiedMsgId((prev) => (prev === msg.id ? null : prev));
      }, 1800);
    } catch {
      // ignore clipboard denial
    }
  };

  const handleStopStreaming = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
    setMessages((prev) =>
      prev.map((m) => (m.isStreaming ? { ...m, isStreaming: false } : m))
    );
  };

  const handleResetChat = () => {
    handleStopStreaming();
    setMessages([]);
    setAttachedImage(null);
    setAttachmentError(null);
    setInputText('');
  };

  const sendMessage = async () => {
    const trimmed = inputText.trim();
    const pendingImage = attachedImage;
    if ((!trimmed && !pendingImage) || isStreaming) return;

    const userMsg: LikiChatMessage = {
      id: `liki_u_${Date.now()}`,
      role: 'user',
      text: trimmed || 'Hãy giúp tôi giải bài tập trong ảnh này.',
      image: pendingImage || undefined,
      createdAt: new Date().toISOString(),
    };

    const assistantMsgId = `liki_a_${Date.now() + 1}`;
    const assistantPlaceholder: LikiChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: '',
      createdAt: new Date().toISOString(),
      isStreaming: true,
    };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, assistantPlaceholder]);
    setInputText('');
    setAttachedImage(null);
    setAttachmentError(null);
    setIsStreaming(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      await streamLikiChat({
        userId,
        subject: 'auto',
        messages: nextHistory
          .filter((m) => !m.isError && (m.text.trim().length > 0 || Boolean(m.image)))
          .map((m) => ({
            role: m.role,
            text: m.text,
            image: m.image
              ? { mimeType: m.image.mimeType, data: m.image.data }
              : undefined,
          })),
        signal: controller.signal,
        onDelta: (chunk) => {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, text: m.text + chunk } : m
            )
          );
        },
      });

      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                isStreaming: false,
                text: m.text || 'Trợ lý AI LIKI chưa nhận được nội dung phản hồi. Bạn thử hỏi lại nhé.',
              }
            : m
        )
      );
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId ? { ...m, isStreaming: false } : m
          )
        );
        return;
      }
      const errMsg = err?.message || 'Không thể kết nối tới Trợ lý AI LIKI lúc này.';
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                isStreaming: false,
                isError: true,
                text: errMsg,
              }
            : m
        )
      );
    } finally {
      abortControllerRef.current = null;
      setIsStreaming(false);
    }
  };

  return (
    <>
      {/* Floating Launcher Button (Hidden while open) */}
      {!isOpen && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label="Mở Trợ lý LIKI"
          className="fixed bottom-5 right-5 z-40 px-4 py-3 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white border border-slate-700/80 shadow-xl shadow-slate-900/25 flex items-center gap-2.5 transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
        >
          <div className="w-7 h-7 rounded-xl bg-gradient-to-tr from-blue-600 to-cyan-400 flex items-center justify-center text-white shrink-0">
            <Bot size={16} />
          </div>
          <div className="text-left leading-tight">
            <div className="text-xs font-extrabold tracking-tight">Trợ lý LIKI</div>
          </div>
        </button>
      )}

      {/* Assistant Chat Panel */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Trợ lý LIKI"
          className={`fixed bottom-3 right-3 sm:bottom-5 sm:right-5 z-50 flex flex-col bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden transition-all duration-200 ${
            isExpanded
              ? 'w-[calc(100vw-1.5rem)] sm:w-[680px] h-[min(760px,calc(100dvh-5rem))]'
              : 'w-[calc(100vw-1.5rem)] sm:w-[440px] h-[min(600px,calc(100dvh-5rem))]'
          }`}
        >
          {/* Top Bar */}
          <div className="px-5 py-3.5 bg-white text-slate-900 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <h3 className="text-sm font-black tracking-tight text-slate-900 truncate">
              Trợ lý LIKI
            </h3>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setIsExpanded((v) => !v)}
                title={isExpanded ? 'Thu gọn khung chat' : 'Mở rộng khung chat'}
                aria-label={isExpanded ? 'Thu gọn khung chat' : 'Mở rộng khung chat'}
                className="hidden sm:flex p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                {isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
              <button
                type="button"
                onClick={handleResetChat}
                title="Cuộc trò chuyện mới"
                aria-label="Tạo cuộc trò chuyện mới"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <RotateCcw size={16} />
              </button>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                title="Đóng Trợ lý LIKI"
                aria-label="Đóng Trợ lý LIKI"
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>
          </div>

          {/* Message List */}
          <div
            className={`flex-1 overflow-y-auto px-5 py-4 bg-white ${
              messages.length === 0 ? 'flex flex-col items-center justify-center' : 'space-y-3.5 bg-slate-50/40'
            }`}
          >
            {messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center max-w-xs mx-auto select-none">
                <div className="flex flex-col items-center gap-2.5 mb-5">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-700 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-blue-500/20">
                    <BookOpen size={28} className="stroke-[2.5]" />
                  </div>
                  <div className="text-base font-extrabold tracking-tight text-slate-900">
                    Toán Học <span className="text-blue-600">LIKI</span>
                  </div>
                </div>
                <p className="text-base font-bold text-slate-900 leading-snug">
                  Xin chào {userName}
                </p>
                <p className="text-xs sm:text-sm font-medium text-slate-500 mt-1.5">
                  Chúng tôi có thể giúp gì cho bạn
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed shadow-2xs ${
                        isUser
                          ? 'bg-blue-600 text-white rounded-br-md'
                          : msg.isError
                          ? 'bg-rose-50 text-rose-800 border border-rose-200 rounded-bl-md'
                          : 'bg-white text-slate-800 border border-slate-200 rounded-bl-md'
                      }`}
                    >
                      {msg.image?.previewUrl && (
                        <img
                          src={msg.image.previewUrl}
                          alt="Ảnh bài tập đính kèm"
                          className="max-h-44 rounded-xl mb-2 border border-white/20 object-contain bg-black/10"
                        />
                      )}

                      {isUser ? (
                        <div className="whitespace-pre-wrap break-words font-medium">
                          <MathView math={msg.text} />
                        </div>
                      ) : msg.isError ? (
                        <div className="whitespace-pre-wrap break-words font-semibold">
                          {msg.text}
                        </div>
                      ) : (
                        <div className="space-y-1.5 break-words liki-ai-markdown">
                          {msg.text ? (
                            <div className="whitespace-pre-wrap">
                              <MathView math={msg.text} />
                            </div>
                          ) : (
                            <span className="text-slate-400 italic">LIKI AI đang suy nghĩ...</span>
                          )}
                        </div>
                      )}
                    </div>

                    {!isUser && !msg.isStreaming && msg.text && !msg.isError && (
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(msg)}
                        className="mt-1 px-2 py-0.5 rounded-lg text-[10px] font-bold text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        {copiedMsgId === msg.id ? (
                          <>
                            <Check size={11} className="text-emerald-600" />
                            <span className="text-emerald-700">Đã sao chép</span>
                          </>
                        ) : (
                          <>
                            <Copy size={11} />
                            <span>Sao chép</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Composer Area */}
          <div className="p-3 bg-white border-t border-slate-200 space-y-2 shrink-0">
            {attachmentError && (
              <div className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-semibold flex items-center justify-between gap-2">
                <span>{attachmentError}</span>
                <button
                  type="button"
                  onClick={() => setAttachmentError(null)}
                  className="text-rose-500 hover:text-rose-700 cursor-pointer"
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {attachedImage?.previewUrl && (
              <div className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-50 border border-slate-200">
                <img
                  src={attachedImage.previewUrl}
                  alt="Ảnh chuẩn bị gửi"
                  className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <div className="flex-1 min-w-0 text-[11px] text-slate-600 font-semibold truncate">
                  Ảnh bài tập đính kèm sẵn sàng
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  aria-label="Xóa ảnh đính kèm"
                  className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            <div className="flex items-end gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isStreaming}
                title="Đính kèm ảnh đề bài (PNG/JPG/WEBP)"
                aria-label="Đính kèm ảnh đề bài"
                className="p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 border border-slate-200 transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
              >
                <ImagePlus size={18} />
              </button>

              <textarea
                ref={textareaRef}
                rows={2}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder="Hỏi LIKI AI về Toán, Lý, Hóa hoặc dán ảnh đề bài..."
                className="flex-1 resize-none rounded-2xl bg-slate-50 border border-slate-200 focus:bg-white focus:border-blue-500 focus:outline-none px-3.5 py-2 text-xs text-slate-800 placeholder:text-slate-400 leading-snug max-h-28"
              />

              {isStreaming ? (
                <button
                  type="button"
                  onClick={handleStopStreaming}
                  title="Dừng phản hồi"
                  aria-label="Dừng phản hồi"
                  className="p-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white shadow-xs transition-colors shrink-0 cursor-pointer"
                >
                  <Square size={17} />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => sendMessage()}
                  disabled={!inputText.trim() && !attachedImage}
                  title="Gửi câu hỏi"
                  aria-label="Gửi câu hỏi"
                  className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white shadow-xs transition-colors shrink-0 cursor-pointer disabled:cursor-not-allowed"
                >
                  <SendHorizontal size={17} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};

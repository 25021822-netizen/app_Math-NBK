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
          className="fixed bottom-5 right-5 z-40 h-12 pl-2.5 pr-4 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white border border-slate-700/80 shadow-[0_14px_34px_-8px_rgba(15,23,42,0.42)] flex items-center gap-2.5 transition-all hover:-translate-y-0.5 active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white shadow-xs shrink-0">
            <Bot size={17} />
          </div>
          <span className="text-xs font-extrabold tracking-tight">Trợ lý LIKI</span>
        </button>
      )}

      {/* Assistant Chat Panel */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="Trợ lý LIKI"
          className={`fixed bottom-3 right-3 sm:bottom-5 sm:right-5 z-50 flex flex-col bg-white rounded-2xl sm:rounded-3xl border border-slate-200/90 shadow-[0_24px_64px_-12px_rgba(15,23,42,0.22),0_0_0_1px_rgba(15,23,42,0.03)] overflow-hidden transition-all duration-200 ${
            isExpanded
              ? 'w-[calc(100vw-1.5rem)] sm:w-[680px] h-[min(760px,calc(100dvh-5rem))]'
              : 'w-[calc(100vw-1.5rem)] sm:w-[436px] h-[min(610px,calc(100dvh-5rem))]'
          }`}
        >
          {/* Top Bar */}
          <div className="px-5 py-3.5 bg-white/95 backdrop-blur-sm text-slate-900 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
            <h3 className="text-[15px] font-extrabold tracking-tight text-slate-900 truncate">
              Trợ lý LIKI
            </h3>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setIsExpanded((v) => !v)}
                title={isExpanded ? 'Thu gọn khung chat' : 'Mở rộng khung chat'}
                aria-label={isExpanded ? 'Thu gọn khung chat' : 'Mở rộng khung chat'}
                className="hidden sm:flex w-8 h-8 items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer"
              >
                {isExpanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </button>
              <button
                type="button"
                onClick={handleResetChat}
                title="Cuộc trò chuyện mới"
                aria-label="Tạo cuộc trò chuyện mới"
                className="w-8 h-8 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer"
              >
                <RotateCcw size={16} />
              </button>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                title="Đóng Trợ lý LIKI"
                aria-label="Đóng Trợ lý LIKI"
                className="w-8 h-8 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 active:scale-95 transition-all cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>
          </div>

          {/* Message List */}
          <div
            className={`flex-1 overflow-y-auto px-5 py-5 ${
              messages.length === 0
                ? 'flex flex-col items-center justify-center bg-[radial-gradient(circle_at_center,rgba(37,99,235,0.045)_0%,transparent_72%)] bg-white'
                : 'space-y-4 bg-slate-50/50'
            }`}
          >
            {messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center max-w-xs mx-auto select-none">
                <div className="flex flex-col items-center gap-3 mb-5">
                  <div className="w-14 h-14 rounded-2xl bg-blue-600 flex items-center justify-center text-white shadow-[0_12px_26px_-6px_rgba(37,99,235,0.45)] ring-4 ring-blue-50">
                    <BookOpen size={27} className="stroke-[2.4]" />
                  </div>
                  <div className="text-[15px] font-extrabold tracking-tight text-slate-900">
                    Toán Học <span className="text-blue-600">LIKI</span>
                  </div>
                </div>
                <p className="text-[18px] font-bold tracking-tight text-slate-900 leading-snug">
                  Xin chào {userName}
                </p>
                <p className="text-[13px] font-medium text-slate-500 mt-1.5 leading-relaxed">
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
                      className={`max-w-[90%] rounded-2xl px-4 py-2.5 text-[13px] leading-relaxed ${
                        isUser
                          ? 'bg-blue-600 text-white rounded-br-sm shadow-[0_2px_10px_-2px_rgba(37,99,235,0.3)]'
                          : msg.isError
                          ? 'bg-rose-50 text-rose-800 border border-rose-200 rounded-bl-sm shadow-2xs'
                          : 'bg-white text-slate-800 border border-slate-200/90 rounded-bl-sm shadow-2xs'
                      }`}
                    >
                      {msg.image?.previewUrl && (
                        <img
                          src={msg.image.previewUrl}
                          alt="Ảnh bài tập đính kèm"
                          className="max-h-48 rounded-xl mb-2.5 border border-white/20 object-contain bg-black/10"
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
                            <span className="text-slate-400 italic text-xs">LIKI AI đang suy nghĩ...</span>
                          )}
                        </div>
                      )}
                    </div>

                    {!isUser && !msg.isStreaming && msg.text && !msg.isError && (
                      <button
                        type="button"
                        onClick={() => handleCopyMessage(msg)}
                        className="mt-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        {copiedMsgId === msg.id ? (
                          <>
                            <Check size={12} className="text-emerald-600" />
                            <span className="text-emerald-700">Đã sao chép</span>
                          </>
                        ) : (
                          <>
                            <Copy size={12} />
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

          {/* Unified Composer Area */}
          <div className="p-3.5 bg-white border-t border-slate-100 space-y-2.5 shrink-0">
            {attachmentError && (
              <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between gap-2">
                <span>{attachmentError}</span>
                <button
                  type="button"
                  onClick={() => setAttachmentError(null)}
                  className="text-rose-500 hover:text-rose-700 cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            {attachedImage?.previewUrl && (
              <div className="flex items-center gap-2.5 p-2 rounded-xl bg-slate-50 border border-slate-200/90">
                <img
                  src={attachedImage.previewUrl}
                  alt="Ảnh chuẩn bị gửi"
                  className="w-12 h-12 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <div className="flex-1 min-w-0 text-xs text-slate-600 font-semibold truncate">
                  Ảnh bài tập đính kèm sẵn sàng
                </div>
                <button
                  type="button"
                  onClick={() => setAttachedImage(null)}
                  aria-label="Xóa ảnh đính kèm"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 bg-slate-50/75 focus-within:bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/10 transition-all p-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="hidden"
              />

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
                placeholder="Nhập câu hỏi hoặc dán ảnh đề bài..."
                className="w-full resize-none bg-transparent focus:outline-none px-2 pt-1 pb-1.5 text-[13px] text-slate-800 placeholder:text-slate-400 leading-relaxed max-h-28"
              />

              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/60">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isStreaming}
                  title="Đính kèm ảnh đề bài (PNG/JPG/WEBP)"
                  aria-label="Đính kèm ảnh đề bài"
                  className="h-8 px-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-600 hover:text-slate-900 border border-slate-200/80 text-[11px] font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                >
                  <ImagePlus size={15} className="text-blue-600 shrink-0" />
                  <span>Đính kèm ảnh</span>
                </button>

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStopStreaming}
                    title="Dừng phản hồi"
                    aria-label="Dừng phản hồi"
                    className="h-8 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center gap-1.5 shadow-xs transition-all active:scale-95 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Square size={13} />
                    <span>Dừng</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => sendMessage()}
                    disabled={!inputText.trim() && !attachedImage}
                    title="Gửi câu hỏi"
                    aria-label="Gửi câu hỏi"
                    className="h-8 w-8 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 text-white flex items-center justify-center shadow-xs transition-all active:scale-95 shrink-0 cursor-pointer disabled:cursor-not-allowed"
                  >
                    <SendHorizontal size={15} />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

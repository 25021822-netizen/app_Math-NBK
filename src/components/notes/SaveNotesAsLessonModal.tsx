import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpenCheck,
  CheckCircle2,
  CloudUpload,
  ExternalLink,
  FileCheck2,
  FileText,
  FolderOpen,
  HardDrive,
  Loader2,
  Lock,
  LogOut,
  Search,
  Share2,
  X,
} from 'lucide-react';
import type { Classroom, ClassroomLesson, Exam } from '../../types/math';
import type { InkNoteBook } from './types';
import {
  DEFAULT_DRIVE_FOLDER_NAME,
  findOrCreateDriveFolder,
  getGoogleDriveAccessToken,
  getGoogleDriveAccountInfo,
  initGoogleDriveAuth,
  isDriveAuthExpiredError,
  shareDriveFileAnyoneReader,
  signInWithGoogleDrive,
  signOutGoogleDrive,
  uploadPdfToGoogleDrive,
  type GoogleDriveAccountInfo,
} from '../../services/googleDriveService';
import {
  isFirebaseStorageConfigured,
  probeFirebaseStorageAvailability,
  uploadLessonPdfToFirebaseStorage,
} from '../../services/cloudStorageService';
import { dbUploadPdfBlob } from '../../services/dbSyncService';

function formatPublishError(err: unknown): string {
  const rawMsg = err instanceof Error ? err.message : String(err || 'Có lỗi xảy ra khi lưu bài học.');
  try {
    const parsed = JSON.parse(rawMsg);
    if (parsed && (parsed.error || parsed.operationType)) {
      const detail = String(parsed.error || '').trim();
      if (detail.includes('permission-denied') || detail.includes('Missing or insufficient permissions')) {
        return 'Không có quyền ghi dữ liệu bài học lên Firestore. Vui lòng kiểm tra cấu hình quyền truy cập.';
      }
      if (detail.includes('RESOURCE_EXHAUSTED') || detail.toLowerCase().includes('quota')) {
        return 'Hệ thống đã vượt hạn ngạch Firestore tạm thời. Vui lòng thử lại sau.';
      }
      if (detail.toLowerCase().includes('offline')) {
        return 'Không thể kết nối Firestore (thiết bị đang mất mạng). Vui lòng kiểm tra Internet.';
      }
      return `Lỗi lưu bài học (${parsed.operationType || 'write'} ${parsed.path || ''}): ${detail}`;
    }
  } catch {
    // Plain error message
  }
  return rawMsg;
}

interface SaveNotesAsLessonModalProps {
  isOpen: boolean;
  onClose: () => void;
  notebook: InkNoteBook;
  currentUserId?: string;
  currentUserName?: string;
  userRole?: 'student' | 'teacher' | 'admin';
  classrooms: Classroom[];
  exams: Exam[];
  lessons: ClassroomLesson[];
  onSaveLesson: (lesson: ClassroomLesson) => Promise<void> | void;
  onOpenSavedLesson?: (classId: string, lessonId: string) => void;
  generatePdfBlob: (options?: { maxSizeBytes?: number }) => Promise<{ blob: Blob; fileName: string; fileSize: string }>;
}

type StorageDestination = 'firebase_storage' | 'drive' | 'server';
type SaveStage =
  | 'idle'
  | 'rendering_pdf'
  | 'uploading_cloud'
  | 'uploading_drive'
  | 'sharing_drive'
  | 'uploading_server'
  | 'saving_lesson'
  | 'done';

export const SaveNotesAsLessonModal: React.FC<SaveNotesAsLessonModalProps> = ({
  isOpen,
  onClose,
  notebook,
  currentUserId,
  currentUserName,
  userRole,
  classrooms,
  exams,
  lessons,
  onSaveLesson,
  onOpenSavedLesson,
  generatePdfBlob,
}) => {
  const storageAvailable = isFirebaseStorageConfigured();

  const managedClassrooms = useMemo(() => {
    if (userRole === 'teacher' && currentUserId) {
      const lowerUid = currentUserId.trim().toLowerCase();
      return classrooms.filter(
        (c) => (c.teacherId || '').trim().toLowerCase() === lowerUid
      );
    }
    return classrooms;
  }, [classrooms, userRole, currentUserId]);

  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [chapterSelection, setChapterSelection] = useState<string>('__new__');
  const [customChapterInput, setCustomChapterInput] = useState<string>('');
  const [lessonTitle, setLessonTitle] = useState<string>('');
  const [lessonDescription, setLessonDescription] = useState<string>('');
  const [selectedExamId, setSelectedExamId] = useState<string>('');
  const [examSearch, setExamSearch] = useState<string>('');

  const [storageDestination, setStorageDestination] = useState<StorageDestination>('server');
  const [cloudStorageHint, setCloudStorageHint] = useState<string | null>(null);
  const [shareWithStudents, setShareWithStudents] = useState<boolean>(true);
  const [driveToken, setDriveToken] = useState<string | null>(() => getGoogleDriveAccessToken());
  const [driveAccount, setDriveAccount] = useState<GoogleDriveAccountInfo | null>(() =>
    getGoogleDriveAccountInfo()
  );
  const [isConnectingGoogle, setIsConnectingGoogle] = useState<boolean>(false);

  const [stage, setStage] = useState<SaveStage>('idle');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [offerServerFallback, setOfferServerFallback] = useState<boolean>(false);
  const [savedResult, setSavedResult] = useState<{
    lessonId: string;
    classId: string;
    lessonTitle: string;
    className: string;
    chapter: string;
    fileUrl: string;
    examTitle?: string;
    destination: StorageDestination;
    warningNote?: string;
  } | null>(null);

  useEffect(() => {
    setDriveToken(getGoogleDriveAccessToken());
    setDriveAccount(getGoogleDriveAccountInfo());
    const unsub = initGoogleDriveAuth(
      (_user, token, account) => {
        setDriveToken(token);
        setDriveAccount(account);
      },
      () => {
        setDriveToken(null);
        setDriveAccount(null);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!isOpen || !storageAvailable) {
      setCloudStorageHint(null);
      return;
    }
    let cancelled = false;
    void probeFirebaseStorageAvailability().then((probe) => {
      if (cancelled) return;
      setCloudStorageHint(probe.available ? null : probe.reason || 'Firebase Storage chưa được kích hoạt.');
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, storageAvailable]);

  const getChaptersForClass = (clsId: string): Array<{ name: string; count: number }> => {
    const cls = managedClassrooms.find((c) => c.id === clsId);
    const classLessons = lessons.filter((l) => l.classId === clsId);
    const counts = new Map<string, number>();
    const earliest = new Map<string, number>();

    for (const les of classLessons) {
      const ch = (les.chapter || '').trim();
      if (!ch) continue;
      counts.set(ch, (counts.get(ch) || 0) + 1);
      const t = Date.parse(les.publishedAt || les.createdAt || '') || 0;
      if (t > 0 && (!earliest.has(ch) || t < (earliest.get(ch) || 0))) {
        earliest.set(ch, t);
      }
    }

    const orderedNames: string[] = [];
    const seen = new Set<string>();
    if (Array.isArray(cls?.chapterOrder)) {
      for (const ch of cls.chapterOrder) {
        const clean = (ch || '').trim();
        if (clean && counts.has(clean) && !seen.has(clean)) {
          orderedNames.push(clean);
          seen.add(clean);
        }
      }
    }

    const remaining = Array.from(counts.keys())
      .filter((ch) => !seen.has(ch))
      .sort((a, b) => (earliest.get(a) || 0) - (earliest.get(b) || 0));

    return [...orderedNames, ...remaining].map((name) => ({
      name,
      count: counts.get(name) || 0,
    }));
  };

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    setOfferServerFallback(false);
    setStage('idle');
    setUploadProgress(0);
    setSavedResult(null);
    setExamSearch('');
    setDriveToken(getGoogleDriveAccessToken());
    setDriveAccount(getGoogleDriveAccountInfo());

    const matchedExam =
      (notebook.sourceExamId && exams.find((e) => e.id === notebook.sourceExamId)) || undefined;
    setSelectedExamId(matchedExam?.id || '');

    let initialClassId = managedClassrooms[0]?.id || '';
    if (matchedExam?.targetClassIds && matchedExam.targetClassIds.length > 0) {
      const targetMatch = managedClassrooms.find((c) => matchedExam.targetClassIds?.includes(c.id));
      if (targetMatch) initialClassId = targetMatch.id;
    }
    setSelectedClassId(initialClassId);

    const chapters = initialClassId ? getChaptersForClass(initialClassId) : [];
    if (chapters.length > 0) {
      setChapterSelection(chapters[0].name);
      setCustomChapterInput('');
    } else {
      setChapterSelection('__new__');
      setCustomChapterInput('Chữa đề & Luyện tập');
    }

    setLessonTitle(notebook.title?.trim() || 'Bài giảng & Chữa bài');
    setLessonDescription(
      matchedExam
        ? `Tài liệu viết bảng chữa chi tiết và đề thi "${matchedExam.title}".`
        : 'Tài liệu viết bảng bài giảng và lời giải chi tiết.'
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, notebook.id]);

  const selectedClass = useMemo(
    () => managedClassrooms.find((c) => c.id === selectedClassId) || null,
    [managedClassrooms, selectedClassId]
  );

  const existingChapters = useMemo(() => {
    if (!selectedClassId) return [];
    return getChaptersForClass(selectedClassId);
  }, [selectedClassId, managedClassrooms, lessons]);

  const resolvedChapter =
    chapterSelection === '__new__' ? customChapterInput.trim() : chapterSelection.trim();

  const filteredExams = useMemo(() => {
    const q = examSearch.trim().toLowerCase();
    if (!q) return exams;
    return exams.filter(
      (ex) =>
        (ex.title || '').toLowerCase().includes(q) ||
        (ex.variantCode || '').toLowerCase().includes(q) ||
        String(ex.grade || '').toLowerCase().includes(q)
    );
  }, [exams, examSearch]);

  const selectedExam = useMemo(
    () => exams.find((e) => e.id === selectedExamId) || null,
    [exams, selectedExamId]
  );

  useEffect(() => {
    if (!isOpen) return;
    if (managedClassrooms.length === 0) {
      if (selectedClassId) setSelectedClassId('');
      return;
    }
    if (!selectedClassId || !managedClassrooms.some((c) => c.id === selectedClassId)) {
      const firstId = managedClassrooms[0].id;
      setSelectedClassId(firstId);
      const nextChapters = getChaptersForClass(firstId);
      if (nextChapters.length > 0) {
        setChapterSelection(nextChapters[0].name);
        setCustomChapterInput('');
      } else {
        setChapterSelection('__new__');
        setCustomChapterInput('Chữa đề & Luyện tập');
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, managedClassrooms, selectedClassId]);

  if (!isOpen) return null;

  const isBusy = stage !== 'idle' && stage !== 'done';
  const cleanedPdfStem = (lessonTitle || notebook.title || 'bai-chua')
    .trim()
    .replace(/[^a-zA-Z0-9\u00C0-\u1EF9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  const safeBaseFileName = `${cleanedPdfStem || 'bai_hoc'}.pdf`;

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setOfferServerFallback(false);
    setIsConnectingGoogle(true);
    try {
      const res = await signInWithGoogleDrive();
      setDriveToken(res.accessToken);
      setDriveAccount(res.account);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Không thể đăng nhập Google Drive.');
    } finally {
      setIsConnectingGoogle(false);
    }
  };

  const handleGoogleDisconnect = async () => {
    setErrorMsg(null);
    await signOutGoogleDrive();
    setDriveToken(null);
    setDriveAccount(null);
  };

  const executePublish = async (destinationOverride?: StorageDestination) => {
    if (isBusy) return;
    const activeDestination = destinationOverride || storageDestination;
    setErrorMsg(null);
    setOfferServerFallback(false);
    setUploadProgress(0);

    if (!selectedClassId) {
      setErrorMsg('Vui lòng chọn một lớp học bạn phụ trách để lưu bài học.');
      return;
    }
    if (!resolvedChapter) {
      setErrorMsg('Vui lòng chọn một chương có sẵn hoặc nhập tên chương mới.');
      return;
    }
    if (!lessonTitle.trim()) {
      setErrorMsg('Vui lòng nhập tiêu đề bài học.');
      return;
    }
    if (activeDestination === 'drive') {
      const liveToken = getGoogleDriveAccessToken();
      if (!liveToken) {
        setDriveToken(null);
        setDriveAccount(null);
        setErrorMsg('Phiên kết nối Google Drive chưa sẵn sàng hoặc đã hết hạn. Vui lòng nhấn "Sign in with Google".');
        return;
      }
    }

    try {
      setStage('rendering_pdf');
      const serverPdfBudget = activeDestination === 'drive' ? undefined : 3.8 * 1024 * 1024;
      const { blob, fileName, fileSize } = await generatePdfBlob(
        serverPdfBudget ? { maxSizeBytes: serverPdfBudget } : undefined
      );
      const targetFileName = safeBaseFileName || fileName;

      let uploadedUrl = '';
      let driveViewLink: string | undefined;
      let resolvedDestination: StorageDestination = activeDestination;
      let warningNote: string | undefined;

      if (activeDestination === 'firebase_storage') {
        setStage('uploading_cloud');
        try {
          const cloudRes = await uploadLessonPdfToFirebaseStorage(blob, {
            classId: selectedClassId,
            fileName: targetFileName,
            onProgress: (pct) => setUploadProgress(pct),
          });
          uploadedUrl = cloudRes.downloadUrl;
        } catch (cloudErr: any) {
          console.warn('[SaveNotesAsLessonModal] Firebase Storage không khả dụng, tự động chuyển sang Máy chủ web:', cloudErr);
          const cloudReason = cloudErr?.message || 'Firebase Storage chưa sẵn sàng.';
          setCloudStorageHint(cloudReason);
          setStage('uploading_server');
          const serverUpload = await dbUploadPdfBlob(targetFileName, blob);
          if (!serverUpload.success || !serverUpload.fileUrl) {
            const serverReason = serverUpload.error || 'Máy chủ không thể lưu tệp PDF.';
            throw new Error(
              `Kho đám mây lỗi (${cloudReason}) và lưu dự phòng Máy chủ web cũng thất bại (${serverReason})`
            );
          }
          uploadedUrl = serverUpload.fileUrl;
          resolvedDestination = 'server';
          warningNote =
            'Firebase Storage chưa được kích hoạt hoặc đang chặn quyền tải lên, nên hệ thống đã tự động lưu tệp PDF lên Máy chủ web.';
        }
      } else if (activeDestination === 'drive') {
        const token = getGoogleDriveAccessToken();
        if (!token) {
          setDriveToken(null);
          setDriveAccount(null);
          throw new Error('Phiên kết nối Google Drive đã hết hạn. Vui lòng đăng nhập lại Google Drive.');
        }

        setStage('uploading_drive');
        let folderId: string | null = null;
        try {
          folderId = await findOrCreateDriveFolder(token, DEFAULT_DRIVE_FOLDER_NAME);
        } catch (folderErr: any) {
          if (isDriveAuthExpiredError(folderErr)) {
            setDriveToken(null);
            setDriveAccount(null);
            throw folderErr;
          }
          const msg = String(folderErr?.message || '');
          if (msg.includes('Google Drive API chưa được bật') || msg.includes('chưa cấp đủ quyền')) {
            throw folderErr;
          }
          console.warn('[SaveNotesAsLessonModal] Không thể tạo/tìm thư mục Drive, tải thẳng vào Drive gốc:', folderErr);
          warningNote = 'Không tạo được thư mục riêng trên Drive nên hệ thống đã lưu tệp vào thư mục gốc Google Drive.';
        }

        const uploaded = await uploadPdfToGoogleDrive(token, {
          fileName: targetFileName,
          pdfBlob: blob,
          folderId,
          description: `${lessonTitle.trim()} - ${selectedClass?.name || ''}`,
        });

        if (shareWithStudents) {
          setStage('sharing_drive');
          try {
            await shareDriveFileAnyoneReader(token, uploaded.id);
          } catch (shareErr: any) {
            console.warn('[SaveNotesAsLessonModal] Không thể bật quyền chia sẻ công khai trên Drive:', shareErr);
            warningNote = warningNote
              ? `${warningNote} Đồng thời chưa bật được quyền xem công khai — hãy kiểm tra quyền chia sẻ trong Drive.`
              : 'Tệp đã lưu vào Google Drive nhưng tài khoản của bạn hạn chế chia sẻ công khai — hãy cấp quyền xem trong Drive nếu học sinh không mở được.';
          }
        }

        uploadedUrl = uploaded.webViewLink;
        driveViewLink = uploaded.webViewLink;
      } else {
        setStage('uploading_server');
        const serverUpload = await dbUploadPdfBlob(targetFileName, blob);
        if (!serverUpload.success || !serverUpload.fileUrl) {
          throw new Error(
            serverUpload.error || 'Không thể tải tệp PDF lên máy chủ lưu trữ. Vui lòng thử lại.'
          );
        }
        uploadedUrl = serverUpload.fileUrl;
      }

      setStage('saving_lesson');
      const cleanChapter = resolvedChapter;
      const chapterLessons = lessons.filter(
        (l) => l.classId === selectedClassId && (l.chapter || '').trim() === cleanChapter
      );
      const maxSortOrder = chapterLessons.reduce((maxVal, les, idx) => {
        const val =
          typeof les.sortOrder === 'number' && Number.isFinite(les.sortOrder) ? les.sortOrder : idx;
        return Math.max(maxVal, val);
      }, -1);
      const nextSortOrder = Math.max(chapterLessons.length, maxSortOrder + 1);

      const nowIso = new Date().toISOString();
      const cleanTitle = lessonTitle.trim();
      const pagesCount = Array.isArray(notebook.pages) ? notebook.pages.length : 1;
      const cleanDesc =
        lessonDescription.trim() ||
        (selectedExam
          ? `Bài viết chữa chi tiết (${pagesCount} trang) kèm đề "${selectedExam.title}".`
          : `Tài liệu viết bảng bài giảng (${pagesCount} trang).`);

      const theorySummary = `Tài liệu bài giảng & bài chữa: "${cleanTitle}" (${pagesCount} trang).`;

      const practiceSummary = selectedExam
        ? `Đề thi / bài tập đi kèm: "${selectedExam.title}" (${selectedExam.questions.length} câu hỏi · ${selectedExam.durationMinutes} phút). Học sinh chuyển sang tab Luyện tập để làm bài trực tiếp.`
        : 'Ôn tập lại phần bài chữa viết tay trong tệp PDF đính kèm.';

      const newLesson: ClassroomLesson = {
        id: `les_note_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        classId: selectedClassId,
        chapter: cleanChapter,
        title: cleanTitle,
        description: cleanDesc,
        theoryContent: theorySummary,
        practiceContent: practiceSummary,
        exercisesContent: practiceSummary,
        content: cleanDesc,
        teacherName: currentUserName || 'Giáo viên bộ môn',
        createdAt: nowIso.split('T')[0],
        publishedAt: nowIso,
        sortOrder: nextSortOrder,
        exercisesCount: selectedExam?.questions?.length || 0,
        completedStudentIds: [],
        externalLink: driveViewLink,
        pdfAttachment: {
          fileName: targetFileName,
          fileSize,
          fileData: '',
          fileUrl: uploadedUrl,
        },
        attachments: [
          {
            name: targetFileName,
            type: 'pdf',
            url: uploadedUrl,
            size: fileSize,
          },
        ],
        attachedExamIds: selectedExam ? [selectedExam.id] : undefined,
      };

      await onSaveLesson(newLesson);

      setStage('done');
      setSavedResult({
        lessonId: newLesson.id,
        classId: newLesson.classId,
        lessonTitle: cleanTitle,
        className: selectedClass?.name || 'Lớp học',
        chapter: cleanChapter,
        fileUrl: uploadedUrl,
        examTitle: selectedExam?.title,
        destination: resolvedDestination,
        warningNote,
      });
    } catch (err: any) {
      console.error('[SaveNotesAsLessonModal] Error saving lesson:', err);
      if (isDriveAuthExpiredError(err)) {
        setDriveToken(null);
        setDriveAccount(null);
      }
      setErrorMsg(formatPublishError(err));
      setOfferServerFallback(activeDestination === 'firebase_storage' || activeDestination === 'drive');
      setStage('idle');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executePublish();
  };

  const stageLabel =
    stage === 'rendering_pdf'
      ? `Đang xuất ${notebook.pages.length} trang ghi chú thành PDF...`
      : stage === 'uploading_cloud'
      ? `Đang tải PDF lên Kho đám mây chung (${uploadProgress}%)...`
      : stage === 'uploading_drive'
      ? 'Đang tải tệp PDF lên Google Drive...'
      : stage === 'sharing_drive'
      ? 'Đang bật quyền xem liên kết cho học sinh...'
      : stage === 'uploading_server'
      ? 'Đang tải tệp PDF lên máy chủ...'
      : stage === 'saving_lesson'
      ? 'Đang lưu bài học vào lớp học...'
      : '';

  const destinationLabel =
    savedResult?.destination === 'firebase_storage'
      ? 'Kho chung của web'
      : savedResult?.destination === 'drive'
      ? 'Google Drive'
      : 'Máy chủ ứng dụng';

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-lesson-modal-title"
    >
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50/80 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-xs">
              <BookOpenCheck size={20} />
            </div>
            <div className="min-w-0">
              <h2
                id="save-lesson-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 truncate"
              >
                Lưu bài viết &amp; đề thành Bài học
              </h2>
              <p className="text-xs text-slate-500 truncate">
                Sổ &ldquo;{notebook.title}&rdquo; ({notebook.pages.length} trang)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Đóng hộp thoại"
            className="w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        {savedResult ? (
          <div className="p-6 space-y-5 overflow-y-auto">
            <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-5 flex items-start gap-3.5">
              <CheckCircle2 size={24} className="text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1.5 min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-emerald-950">
                  Đã xuất bản bài học thành công!
                </h3>
                <p className="text-xs sm:text-sm text-emerald-800 leading-relaxed">
                  Bài học <strong>{savedResult.lessonTitle}</strong> đã được thêm vào{' '}
                  <strong>{savedResult.className}</strong> ({savedResult.chapter}).
                  {savedResult.examTitle
                    ? ` Đề "${savedResult.examTitle}" đã được liên kết trực tiếp trong bài học.`
                    : ''}
                </p>
              </div>
            </div>

            {savedResult.warningNote && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed">
                {savedResult.warningNote}
              </div>
            )}

            {savedResult.fileUrl && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-600">{destinationLabel}</div>
                  <span className="text-slate-500 truncate block font-mono text-[11px]">
                    {savedResult.fileUrl}
                  </span>
                </div>
                <a
                  href={savedResult.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold flex items-center gap-1.5 shrink-0 transition-colors"
                >
                  <ExternalLink size={13} />
                  <span>Mở PDF</span>
                </a>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5">
              {onOpenSavedLesson && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSavedLesson(savedResult.classId, savedResult.lessonId);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <BookOpenCheck size={15} />
                  <span>Xem trong Lớp học</span>
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold cursor-pointer transition-colors"
              >
                Hoàn tất
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {errorMsg && (
                <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-3 text-xs font-medium text-rose-800 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="leading-relaxed">{errorMsg}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setOfferServerFallback(false);
                      }}
                      className="text-rose-500 hover:text-rose-800 shrink-0 cursor-pointer"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  {offerServerFallback && (
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setStorageDestination('server');
                          void executePublish('server');
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        Lưu tạm lên Máy chủ ứng dụng ngay
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setStorageDestination('drive');
                          setErrorMsg(null);
                          setOfferServerFallback(false);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        Chuyển sang Google Drive
                      </button>
                    </div>
                  )}
                </div>
              )}

              {managedClassrooms.length === 0 ? (
                <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 text-xs text-amber-900">
                  Bạn chưa phụ trách lớp học nào. Hãy tạo ít nhất 1 lớp học trong mục{' '}
                  <strong>Lớp học</strong> trước khi lưu bài viết thành bài học.
                </div>
              ) : (
                <>
                  {/* Section 1: Teacher's Managed Class & Chapter */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700">
                        Lớp học bạn phụ trách <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={selectedClassId}
                        onChange={(e) => {
                          const nextCid = e.target.value;
                          setSelectedClassId(nextCid);
                          const nextChapters = getChaptersForClass(nextCid);
                          if (nextChapters.length > 0) {
                            setChapterSelection(nextChapters[0].name);
                            setCustomChapterInput('');
                          } else {
                            setChapterSelection('__new__');
                            setCustomChapterInput('Chữa đề & Luyện tập');
                          }
                        }}
                        disabled={isBusy}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:border-blue-500"
                      >
                        {managedClassrooms.map((cls) => (
                          <option key={cls.id} value={cls.id}>
                            {cls.name} (Khối {cls.grade} · {cls.studentIds?.length || 0} HS)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700">
                        Chương học trong lớp <span className="text-rose-500">*</span>
                      </label>
                      <select
                        value={chapterSelection}
                        onChange={(e) => {
                          const val = e.target.value;
                          setChapterSelection(val);
                          if (val === '__new__' && !customChapterInput.trim()) {
                            setCustomChapterInput('Chữa đề & Luyện tập');
                          }
                        }}
                        disabled={isBusy}
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:border-blue-500"
                      >
                        {existingChapters.map((ch) => (
                          <option key={ch.name} value={ch.name}>
                            {ch.name} ({ch.count} bài học)
                          </option>
                        ))}
                        <option value="__new__">+ Tạo chương / chuyên đề mới...</option>
                      </select>
                    </div>
                  </div>

                  {chapterSelection === '__new__' && (
                    <div className="space-y-1.5">
                      <label className="block text-xs font-bold text-slate-700">
                        Tên chương mới sẽ tạo trong lớp <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={customChapterInput}
                        onChange={(e) => setCustomChapterInput(e.target.value)}
                        disabled={isBusy}
                        placeholder="Ví dụ: Chương 1 - Hàm số và Đồ thị"
                        className="w-full h-10 px-3 rounded-xl border border-blue-300 bg-blue-50/30 text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:border-blue-500"
                      />
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700">
                      Tiêu đề bài học <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={lessonTitle}
                      onChange={(e) => setLessonTitle(e.target.value)}
                      disabled={isBusy}
                      placeholder="Nhập tên bài học..."
                      className="w-full h-10 px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-slate-900 focus:outline-none focus:border-blue-500"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-bold text-slate-700">
                      Mô tả ngắn (tuỳ chọn)
                    </label>
                    <textarea
                      rows={2}
                      value={lessonDescription}
                      onChange={(e) => setLessonDescription(e.target.value)}
                      disabled={isBusy}
                      placeholder="Tóm tắt nội dung buổi chữa bài hoặc hướng dẫn học sinh..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm text-slate-800 focus:outline-none focus:border-blue-500 resize-none"
                    />
                  </div>

                  {/* Section 2: Attached Exam */}
                  <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileCheck2 size={16} className="text-blue-600 shrink-0" />
                        <span className="text-xs font-bold text-slate-900">
                          Đề thi / Bài tập đính kèm cùng bài học
                        </span>
                      </div>
                      {notebook.sourceExamId && selectedExamId === notebook.sourceExamId && (
                        <span className="text-[11px] font-semibold text-blue-700">
                          Đã tự khớp đề gốc
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <div className="sm:col-span-5 relative">
                        <Search
                          size={14}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                        />
                        <input
                          type="text"
                          value={examSearch}
                          onChange={(e) => setExamSearch(e.target.value)}
                          disabled={isBusy}
                          placeholder="Lọc nhanh tên đề..."
                          className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-200 bg-white text-xs text-slate-800 focus:outline-none focus:border-blue-500"
                        />
                      </div>
                      <div className="sm:col-span-7">
                        <select
                          value={selectedExamId}
                          onChange={(e) => setSelectedExamId(e.target.value)}
                          disabled={isBusy}
                          className="w-full h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:border-blue-500"
                        >
                          <option value="">
                            — Không đính kèm đề (chỉ lưu bài viết PDF) —
                          </option>
                          {filteredExams.map((ex) => (
                            <option key={ex.id} value={ex.id}>
                              {ex.title} ({ex.questions?.length || 0} câu · Khối {ex.grade})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                  </div>

                  {/* Section 3: PDF Storage Destination */}
                  <div className="rounded-2xl border border-slate-200 p-4 space-y-3">
                    <div className="flex items-center gap-2">
                      <FileText size={16} className="text-blue-600 shrink-0" />
                      <span className="text-xs font-bold text-slate-900">
                        Nơi lưu tệp PDF ({safeBaseFileName})
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setStorageDestination('server');
                          setOfferServerFallback(false);
                        }}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          storageDestination === 'server'
                            ? 'bg-emerald-50/80 border-emerald-500 ring-1 ring-emerald-500/25'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                          <HardDrive size={15} className="text-emerald-600 shrink-0" />
                          <span>Máy chủ web</span>
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setStorageDestination('drive');
                          setOfferServerFallback(false);
                        }}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer ${
                          storageDestination === 'drive'
                            ? 'bg-blue-50/75 border-blue-500 ring-1 ring-blue-500/25'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                          <FolderOpen size={15} className="text-blue-600 shrink-0" />
                          <span>Google Drive</span>
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || !storageAvailable}
                        onClick={() => {
                          setStorageDestination('firebase_storage');
                          setOfferServerFallback(false);
                        }}
                        className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-45 ${
                          storageDestination === 'firebase_storage'
                            ? 'bg-teal-50/80 border-teal-500 ring-1 ring-teal-500/25'
                            : 'bg-white border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
                          <CloudUpload size={15} className="text-teal-600 shrink-0" />
                          <span>Kho đám mây</span>
                        </div>
                      </button>
                    </div>

                    {storageDestination === 'firebase_storage' && cloudStorageHint && (
                      <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-[11px] text-amber-900 leading-relaxed">
                        {cloudStorageHint} Khi bấm đăng bài, hệ thống sẽ tự động chuyển sang lưu trên Máy chủ web.
                      </div>
                    )}

                    {storageDestination === 'drive' && (
                      <div className="pt-1 space-y-3">
                        {!driveToken ? (
                          <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div className="text-xs font-bold text-slate-900">
                              Kết nối Google Drive
                            </div>

                            {/* Official Google Sign-In Styled Button */}
                            <button
                              type="button"
                              onClick={handleGoogleSignIn}
                              disabled={isConnectingGoogle || isBusy}
                              className="gsi-material-button inline-flex items-center justify-center gap-2.5 h-10 px-4 rounded-lg border border-[#747775] bg-white hover:bg-[#f8faff] active:bg-[#e8f0fe] text-[#1f1f1f] text-xs font-semibold shadow-2xs transition-colors cursor-pointer shrink-0 disabled:opacity-50"
                            >
                              <div className="gsi-material-button-icon w-[18px] h-[18px] shrink-0">
                                <svg
                                  version="1.1"
                                  xmlns="http://www.w3.org/2000/svg"
                                  viewBox="0 0 48 48"
                                  style={{ display: 'block', width: '100%', height: '100%' }}
                                >
                                  <path
                                    fill="#EA4335"
                                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                                  />
                                  <path
                                    fill="#4285F4"
                                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                                  />
                                  <path
                                    fill="#FBBC05"
                                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                                  />
                                  <path
                                    fill="#34A853"
                                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                                  />
                                  <path fill="none" d="M0 0h48v48H0z" />
                                </svg>
                              </div>
                              <span className="gsi-material-button-contents whitespace-nowrap">
                                {isConnectingGoogle ? 'Đang kết nối...' : 'Sign in with Google'}
                              </span>
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            <div className="rounded-xl bg-emerald-50/70 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-emerald-950 truncate">
                                  {driveAccount?.email || driveAccount?.displayName || 'Tài khoản Google'}
                                </div>
                                <div className="text-[11px] text-emerald-800 truncate">
                                  Thư mục: {DEFAULT_DRIVE_FOLDER_NAME}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={handleGoogleDisconnect}
                                disabled={isBusy}
                                className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-700 hover:text-rose-700 text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer transition-colors"
                              >
                                <LogOut size={12} />
                                <span>Đăng xuất</span>
                              </button>
                            </div>

                            <label className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 bg-slate-50/60 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={shareWithStudents}
                                onChange={(e) => setShareWithStudents(e.target.checked)}
                                disabled={isBusy}
                                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              />
                              <span className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                                {shareWithStudents ? (
                                  <Share2 size={13} className="text-blue-600" />
                                ) : (
                                  <Lock size={13} className="text-slate-500" />
                                )}
                                <span>Chia sẻ liên kết xem cho học sinh</span>
                              </span>
                            </label>

                            <div className="rounded-xl bg-blue-50/70 border border-blue-200/80 px-3.5 py-2 text-[11px] text-blue-950">
                              Xác nhận tải lên thư mục <em>&ldquo;{DEFAULT_DRIVE_FOLDER_NAME}&rdquo;</em>
                              {shareWithStudents ? ' với quyền xem qua liên kết.' : ' ở chế độ riêng tư.'}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Footer */}
            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50/90 flex items-center justify-between gap-3 shrink-0">
              <div className="text-xs text-slate-600 flex items-center gap-2 min-w-0">
                {isBusy && (
                  <>
                    <Loader2 size={15} className="animate-spin text-blue-600 shrink-0" />
                    <span className="truncate font-medium text-blue-800">{stageLabel}</span>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isBusy}
                  className="h-9 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={
                    isBusy ||
                    managedClassrooms.length === 0 ||
                    (storageDestination === 'drive' && !driveToken)
                  }
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isBusy ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <BookOpenCheck size={14} />
                  )}
                  <span>
                    {storageDestination === 'drive'
                      ? 'Xác nhận tải lên Drive & Đăng bài học'
                      : 'Tải lên & Đăng bài học'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

# Toán Học LIKI — Hệ Thống Học Tập & Luyện Thi THPT

Nền tảng học tập và luyện thi trực tuyến dành cho giáo viên và học sinh THPT theo chương trình GDPT 2018. Hệ thống hỗ trợ quản lý nhóm lớp, soạn đề thi đa phương thức (thủ công, bóc tách PDF/Word/LaTeX, cắt câu hỏi trực tiếp), tổ chức thi chống gian lận, chấm điểm tự động, ghi chú viết tay chữa đề, cùng các phòng thí nghiệm mô phỏng 2D/3D cho Toán học, Vật Lý và Hóa Học.

---

## Tính Năng Chính

### 1. Dành cho Giáo viên
- **Tạo đề thi đa phương thức & Kho Đề Thi:**
  - Tự soạn câu hỏi thủ công theo 3 phần chuẩn cấu trúc thi THPT (Phần I: Trắc nghiệm 4 lựa chọn, Phần II: Đúng/Sai, Phần III: Trả lời ngắn) kèm công thức toán KaTeX và hình ảnh đính kèm.
  - Tải tệp đề thi (`PDF`, `Word`, ảnh) hoặc mã nguồn `LaTeX` để bóc tách câu hỏi tự động.
  - **Phòng Cắt Câu Đề Thi:** Cắt trực tiếp vùng đề bài, đáp án từ tài liệu PDF/Word/ảnh.
  - Toàn bộ đề mới tạo được lưu tập trung vào **Kho Đề Thi**, hỗ trợ chỉnh sửa nội dung/đáp án (tự động chấm lại bài đã nộp), đồng bộ ảnh, xem thử đề và chuyển toàn bộ câu hỏi sang **Ghi Chú** để **Chữa Đề**.
  - Đề thi từ Kho Đề Thi được giao trực tiếp cho từng **Nhóm Lớp**, tùy chỉnh khung giờ mở/đóng, số lượt làm bài, chế độ hiển thị điểm (`Biết ngay`, `Biết sau`, `Không cho biết`) và giám sát màn hình.
- **Quản lý Nhóm Lớp & Bài Giảng:**
  - Tạo lớp công khai hoặc riêng tư, duyệt thành viên tham gia, quản lý mục lục chương – bài học (đóng/mở theo từng chương), sắp xếp danh sách theo tên tiếng Việt và lưu tùy chọn sắp xếp.
  - Trò chuyện nhóm lớp theo thời gian thực (hỗ trợ đính kèm ảnh, thả biểu cảm, nhắc tên `@tên`).
- **Bảng Tổng Hợp Điểm Thi:**
  - Thống kê phổ điểm, xếp loại, lọc theo nhóm lớp/đề thi và xuất báo cáo PDF/Excel.

### 2. Dành cho Học sinh
- **Nhóm Lớp & Bài Học:** Xem thông báo, trao đổi trong nhóm lớp, học bài giảng theo từng chương và làm các đề thi được giáo viên giao cho lớp.
- **Phòng Thi Trực Tuyến:**
  - Đồng hồ đếm ngược, bảng điều hướng câu hỏi (lọc câu chưa làm/đã làm/đánh dấu), nhập công thức toán, chế độ toàn màn hình và giám sát chuyển tab.
  - Tự động lưu bài nháp cục bộ, chấm điểm tức thời theo thang điểm từng phần, hiển thị lời giải chi tiết (theo cấu hình của giáo viên).
- **Lịch Sử & Học Bạ:** Theo dõi điểm số, thời gian làm bài và xem lại từng bài thi đã nộp.

### 3. Công Cụ Mô Phỏng, Ghi Chú & Tương Tác
- **Vẽ Hình 2D/3D & Đồ Thị Hàm Số:** Vẽ hình học không gian `Oxyz` bằng Three.js, khảo sát đồ thị hàm số.
- **Phòng Thí Nghiệm Vật Lý:** Mô phỏng dao động, điện từ, khí lý tưởng, nhiệt học và vật lý hiện đại.
- **Phòng Thí Nghiệm Hóa Học:** Cân bằng phương trình hóa học, mô phỏng phản ứng và cấu trúc phân tử 3D.
- **Ghi Chú Viết Tay (`InkNotes`):** Sổ tay vẽ tay, bút nhớ, nhận dạng và hỗ trợ chữa đề trực tiếp trên trang giấy dòng kẻ.
- **Bảng Quản Trị (Admin):** Duyệt tài khoản giáo viên/học sinh, cấu hình duyệt tự động, gửi thông báo toàn hệ thống (`Broadcast`) và theo dõi nhật ký vi phạm phòng thi.

---

## Công Nghệ Sử Dụng

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS v4, Lucide Icons, Motion
- **Toán & Tài liệu:** KaTeX, `pdf-parse`, `mammoth`, `word-extractor`, `docx`, `docx-preview`, `jspdf`, `html2canvas`, `xlsx`
- **Đồ họa 3D:** Three.js (`three`, `@types/three`)
- **Backend:** Node.js, Express (`server.ts`), `tsx`
- **Cơ sở dữ liệu & AI:** Firebase / Firestore (`firebase`), Gemini SDK (`@google/genai`)

---

## Cấu Trúc Thư Mục

```text
├── api/                    # Entrypoint serverless (nếu triển khai Vercel)
├── public/                 # Tài nguyên tĩnh
├── scripts/                # Script hỗ trợ
├── src/
│   ├── components/
│   │   ├── admin/          # Giao diện quản trị & thông báo toàn hệ thống
│   │   ├── auth/           # Đăng nhập / đăng ký tài khoản
│   │   ├── chemistry/      # Phòng thí nghiệm & mô phỏng Hóa học 3D
│   │   ├── classroom/      # Quản lý nhóm lớp, bài học, chat lớp
│   │   ├── common/         # Component dùng chung (sắp xếp, modal, ảnh, hướng dẫn...)
│   │   ├── geometry/       # Vẽ hình học 2D/3D Oxyz
│   │   ├── notes/          # Sổ ghi chú viết tay & chữa đề
│   │   ├── physics/        # Phòng thí nghiệm & mô phỏng Vật lý
│   │   ├── social/         # Kết bạn & tương tác
│   │   ├── student/        # Phòng thi trực tuyến, lịch sử làm bài, hồ sơ
│   │   └── teacher/        # Cổng soạn đề, Kho Đề Thi, Phòng Cắt Câu, Bảng điểm
│   ├── lib/                # Bộ giải mã LaTeX/PDF, máy chấm điểm, chuyển đề sang ghi chú, Firebase
│   ├── services/           # Đồng bộ dữ liệu DB & ảnh đề thi
│   ├── types/              # Định nghĩa kiểu dữ liệu TypeScript
│   ├── utils/              # Tiện ích sắp xếp tên tiếng Việt & lưu cấu hình
│   ├── App.tsx             # Điều phối luồng ứng dụng chính
│   └── main.tsx            # Điểm khởi chạy React
├── server.ts               # Máy chủ Express + API + Vite middleware
├── firebase-blueprint.json # Lược đồ dữ liệu Firestore
├── firestore.rules         # Quy tắc bảo mật Firestore
├── package.json            # Danh sách thư viện và câu lệnh chạy
└── .env.example            # Mẫu biến môi trường
```

---

## Hướng Dẫn Cài Đặt & Chạy Dự Án

### Yêu cầu môi trường
- Node.js (khuyến nghị bản LTS 20 trở lên)
- npm hoặc bun

### Bước 1: Cài đặt thư viện
```bash
npm install
```

### Bước 2: Cấu hình biến môi trường
Tạo tệp `.env` ở thư mục gốc dựa trên `.env.example`:

```env
GEMINI_API_KEY="your_gemini_api_key"
FIREBASE_API_KEY="your_firebase_api_key_optional"
APP_URL="http://localhost:3000"
```

> **Lưu ý:** Nếu không khai báo `FIREBASE_API_KEY`, ứng dụng sẽ dùng cấu hình từ `firebase-applet-config.json` (nếu có). `GEMINI_API_KEY` cần thiết cho các tính năng bóc tách đề thi PDF/ảnh bằng AI phía máy chủ.

### Bước 3: Chạy môi trường phát triển (Port 3000)
```bash
npm run dev
```
Truy cập ứng dụng tại: `http://localhost:3000`

### Các câu lệnh khác
```bash
npm run lint      # Kiểm tra lỗi TypeScript (tsc --noEmit)
npm run build     # Đóng gói bản production vào thư mục dist/
npm start         # Khởi chạy server production trên server.ts
npm run clean     # Xóa thư mục build tạm (dist, server.js)
```

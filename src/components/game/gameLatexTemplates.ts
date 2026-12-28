import { GameQuestionType, GameSubject, isLanguageGameSubject } from '../../types/math';

export interface GameLatexTemplateSection {
  type: GameQuestionType;
  label: string;
  count: number;
  note: string;
  latex: string;
}

export interface GameSubjectLatexTemplate {
  subject: GameSubject;
  slug: string;
  sections: GameLatexTemplateSection[];
}

export function getGameLatexTemplateTypes(subject: GameSubject): GameQuestionType[] {
  const base: GameQuestionType[] = ['mcq', 'true_false', 'short_answer', 'matching', 'fill_blank'];
  if (isLanguageGameSubject(subject)) {
    return [...base, 'flashcard', 'listening'];
  }
  return base;
}

const TEMPLATES: Record<GameSubject, GameSubjectLatexTemplate> = {
  'Toán Học': {
    subject: 'Toán Học',
    slug: 'toan-hoc',
    sections: [
      {
        type: 'mcq',
        label: 'Trắc nghiệm',
        count: 3,
        note: 'Mỗi câu gồm 4 phương án A, B, C, D và 1 đáp án đúng.',
        latex: `% === MÔN TOÁN HỌC - DẠNG TRẮC NGHIỆM (3 câu mẫu) ===
\\begin{gamequestion}[type=mcq, grade=12, diff=nb, topic=Dao ham]
  Đạo hàm của hàm số $y = x^3 - 3x^2 + 2$ là:
  \\choice{A}{$y' = 3x^2 - 6x$}
  \\choice{B}{$y' = 3x^2 + 6x$}
  \\choice{C}{$y' = x^2 - 6x$}
  \\choice{D}{$y' = 3x^2 - 6x + 2$}
  \\answer{A}
  \\explain{Áp dụng $(x^n)' = nx^{n-1}$, ta có $y' = 3x^2 - 6x$.}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=11, diff=th, topic=Cap so cong]
  Cho cấp số cộng $(u_n)$ có $u_1 = 2$ và công sai $d = 3$. Giá trị của $u_5$ bằng:
  \\choice{A}{$11$}
  \\choice{B}{$14$}
  \\choice{C}{$17$}
  \\choice{D}{$15$}
  \\answer{B}
  \\explain{$u_5 = u_1 + 4d = 2 + 4 \\cdot 3 = 14$.}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=12, diff=th, topic=Nguyen ham]
  Họ tất cả các nguyên hàm của hàm số $f(x) = \\cos x + 2x$ là:
  \\choice{A}{$-\\sin x + x^2 + C$}
  \\choice{B}{$\\sin x + x^2 + C$}
  \\choice{C}{$\\sin x + 2x^2 + C$}
  \\choice{D}{$-\\sin x + 2 + C$}
  \\answer{B}
  \\explain{$\\int (\\cos x + 2x)\\,dx = \\sin x + x^2 + C$.}
\\end{gamequestion}`,
      },
      {
        type: 'true_false',
        label: 'Đúng / Sai',
        count: 2,
        note: 'Mỗi câu gồm 4 mệnh đề a, b, c, d với đáp án Đ (Đúng) hoặc S (Sai).',
        latex: `% === MÔN TOÁN HỌC - DẠNG ĐÚNG / SAI (2 câu mẫu) ===
\\begin{gamequestion}[type=true_false, grade=12, diff=th, topic=Khao sat ham so]
  Cho hàm số $y = x^3 - 3x + 1$. Xét tính đúng sai của các mệnh đề sau:
  \\itemtf{a}{Đ}{Đạo hàm của hàm số là $y' = 3x^2 - 3$.}
  \\itemtf{b}{S}{Hàm số đồng biến trên khoảng $(-1; 1)$.}
  \\itemtf{c}{Đ}{Điểm cực đại của đồ thị hàm số là $(-1; 3)$.}
  \\itemtf{d}{Đ}{Giá trị nhỏ nhất của hàm số trên $[0; 2]$ bằng $-1$.}
  \\answer{a:Đ|b:S|c:Đ|d:Đ}
  \\explain{$y' = 3(x^2-1)$, nghịch biến trên $(-1;1)$, $y(1)=-1$, $y(-1)=3$.}
\\end{gamequestion}

\\begin{gamequestion}[type=true_false, grade=10, diff=nb, topic=Vectơ]
  Trong mặt phẳng tọa độ $Oxy$, cho $\\vec{a} = (2; -1)$ và $\\vec{b} = (1; 2)$.
  \\itemtf{a}{Đ}{$\\vec{a} + \\vec{b} = (3; 1)$.}
  \\itemtf{b}{Đ}{$\\vec{a} \\perp \\vec{b}$.}
  \\itemtf{c}{S}{$|\\vec{a}| = 3$.}
  \\itemtf{d}{Đ}{$2\\vec{a} - \\vec{b} = (3; -4)$.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
  \\explain{$\\vec{a}\\cdot\\vec{b} = 2\\cdot 1 + (-1)\\cdot 2 = 0$; $|\\vec{a}| = \\sqrt{5}$.}
\\end{gamequestion}`,
      },
      {
        type: 'short_answer',
        label: 'Trả lời ngắn',
        count: 3,
        note: 'Đáp án là số hoặc biểu thức ngắn gọn.',
        latex: `% === MÔN TOÁN HỌC - DẠNG TRẢ LỜI NGẮN (3 câu mẫu) ===
\\begin{gamequestion}[type=short_answer, grade=12, diff=th, topic=Tich phan]
  Tính giá trị tích phân $I = \\int_0^2 (3x^2 + 1)\\,dx$.
  \\answer{10}
  \\explain{$I = [x^3 + x]_0^2 = 8 + 2 = 10$.}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=11, diff=nb, topic=Logarit]
  Tính giá trị của biểu thức $P = \\log_2 8 + \\log_3 9$.
  \\answer{5}
  \\explain{$P = 3 + 2 = 5$.}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=10, diff=th, topic=Ham so bac hai]
  Hoành độ đỉnh của parabol $(P): y = 2x^2 - 8x + 5$ là bao nhiêu?
  \\answer{2}
  \\explain{$x_I = -\\frac{b}{2a} = -\\frac{-8}{4} = 2$.}
\\end{gamequestion}`,
      },
      {
        type: 'matching',
        label: 'Nối câu (ghép cặp)',
        count: 2,
        note: 'Từ 2 đến 8 cặp cột A ↔ cột B; hệ thống tự xáo trộn cột B.',
        latex: `% === MÔN TOÁN HỌC - DẠNG NỐI CÂU (2 câu mẫu) ===
\\begin{gamequestion}[type=matching, grade=12, diff=nb, topic=Dao ham co ban]
  Nối mỗi hàm số ở cột A với đạo hàm tương ứng ở cột B:
  \\pair{$\\sin x$}{$\\cos x$}
  \\pair{$\\cos x$}{$-\\sin x$}
  \\pair{$e^x$}{$e^x$}
  \\pair{$\\ln x$}{$\\frac{1}{x}$}
\\end{gamequestion}

\\begin{gamequestion}[type=matching, grade=12, diff=th, topic=Cong thuc the tich]
  Nối mỗi khối hình ở cột A với công thức thể tích tương ứng ở cột B:
  \\pair{Hình lập phương cạnh $a$}{$V = a^3$}
  \\pair{Hình chóp diện tích đáy $B$, chiều cao $h$}{$V = \\frac{1}{3}Bh$}
  \\pair{Hình trụ bán kính $r$, chiều cao $h$}{$V = \\pi r^2 h$}
  \\pair{Hình cầu bán kính $R$}{$V = \\frac{4}{3}\\pi R^3$}
\\end{gamequestion}`,
      },
      {
        type: 'fill_blank',
        label: 'Điền từ vào chỗ trống',
        count: 2,
        note: 'Dùng ___ cho mỗi chỗ trống; ngăn cách nhiều đáp án chấp nhận bằng dấu |.',
        latex: `% === MÔN TOÁN HỌC - DẠNG ĐIỀN TỪ VÀO CHỖ TRỐNG (2 câu mẫu) ===
\\begin{gamequestion}[type=fill_blank, grade=12, diff=nb, topic=Cuc tri ham so]
  Nếu $f'(x)$ đổi dấu từ dương sang âm khi qua $x_0$ thì $x_0$ là điểm ___ của hàm số; tổng số nghiệm thực của phương trình $x^2 - 9 = 0$ là ___.
  \\blanks{cực đại|cuc dai ; 2}
  \\explain{Đổi dấu (+) sang (-) cho điểm cực đại; phương trình có 2 nghiệm $x = \\pm 3$.}
\\end{gamequestion}

\\begin{gamequestion}[type=fill_blank, grade=10, diff=th, topic=Phuong trinh bac hai]
  Theo định lí Vi-ét, với phương trình $ax^2 + bx + c = 0$ ($a \\neq 0$) có hai nghiệm $x_1, x_2$ thì $x_1 + x_2 = $ ___ và $x_1 x_2 = $ ___.
  \\blanks{-b/a ; c/a}
\\end{gamequestion}`,
      },
    ],
  },
  'Vật Lý': {
    subject: 'Vật Lý',
    slug: 'vat-ly',
    sections: [
      {
        type: 'mcq',
        label: 'Trắc nghiệm',
        count: 3,
        note: 'Mỗi câu gồm 4 phương án A, B, C, D và 1 đáp án đúng.',
        latex: `% === MÔN VẬT LÝ - DẠNG TRẮC NGHIỆM (3 câu mẫu) ===
\\begin{gamequestion}[type=mcq, grade=12, diff=nb, topic=Dao dong dieu hoa]
  Chu kì dao động điều hòa của con lắc đơn chiều dài $l$ tại nơi có gia tốc trọng trường $g$ là:
  \\choice{A}{$T = 2\\pi\\sqrt{\\frac{l}{g}}$}
  \\choice{B}{$T = 2\\pi\\sqrt{\\frac{g}{l}}$}
  \\choice{C}{$T = \\frac{1}{2\\pi}\\sqrt{\\frac{l}{g}}$}
  \\choice{D}{$T = 2\\pi\\frac{l}{g}$}
  \\answer{A}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=11, diff=th, topic=Dien truong]
  Đơn vị của cường độ điện trường trong hệ SI là:
  \\choice{A}{N/m}
  \\choice{B}{V/m}
  \\choice{C}{J/C}
  \\choice{D}{C/m}
  \\answer{B}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=10, diff=nb, topic=Dong luc hoc]
  Theo định luật II Newton, biểu thức liên hệ giữa hợp lực $\\vec{F}$, khối lượng $m$ và gia tốc $\\vec{a}$ là:
  \\choice{A}{$\\vec{F} = \\frac{m}{\\vec{a}}$}
  \\choice{B}{$\\vec{F} = m\\vec{a}$}
  \\choice{C}{$\\vec{a} = m\\vec{F}$}
  \\choice{D}{$m = \\vec{F}\\vec{a}$}
  \\answer{B}
\\end{gamequestion}`,
      },
      {
        type: 'true_false',
        label: 'Đúng / Sai',
        count: 2,
        note: 'Mỗi câu gồm 4 mệnh đề a, b, c, d với đáp án Đ hoặc S.',
        latex: `% === MÔN VẬT LÝ - DẠNG ĐÚNG / SAI (2 câu mẫu) ===
\\begin{gamequestion}[type=true_false, grade=12, diff=th, topic=Song co]
  Một sóng cơ lan truyền với tần số $f = 10\\text{ Hz}$ và bước sóng $\\lambda = 0{,}5\\text{ m}$.
  \\itemtf{a}{Đ}{Chu kì của sóng là $T = 0{,}1\\text{ s}$.}
  \\itemtf{b}{Đ}{Tốc độ truyền sóng là $v = 5\\text{ m/s}$.}
  \\itemtf{c}{S}{Sóng cơ truyền được trong chân không.}
  \\itemtf{d}{Đ}{Tần số sóng không đổi khi truyền từ môi trường này sang môi trường khác.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}

\\begin{gamequestion}[type=true_false, grade=12, diff=nb, topic=Khi li tuong]
  Xét một lượng khí lí tưởng xác định biến đổi đẳng nhiệt ở nhiệt độ $T$ không đổi.
  \\itemtf{a}{Đ}{Áp suất tỉ lệ nghịch với thể tích (định luật Boyle).}
  \\itemtf{b}{Đ}{Tích $p \\cdot V$ là một hằng số.}
  \\itemtf{c}{S}{Nội năng của khí tăng gấp đôi khi thể tích tăng gấp đôi.}
  \\itemtf{d}{Đ}{Đường đẳng nhiệt trong hệ $(p, V)$ là nhánh hypebol.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}`,
      },
      {
        type: 'short_answer',
        label: 'Trả lời ngắn',
        count: 2,
        note: 'Ghi rõ đơn vị cần tính ngay trong câu hỏi.',
        latex: `% === MÔN VẬT LÝ - DẠNG TRẢ LỜI NGẮN (2 câu mẫu) ===
\\begin{gamequestion}[type=short_answer, grade=10, diff=th, topic=Dong nang]
  Một vật khối lượng $m = 2\\text{ kg}$ chuyển động với vận tốc $v = 4\\text{ m/s}$. Động năng của vật bằng bao nhiêu jun (J)?
  \\answer{16}
  \\explain{$W_d = \\frac{1}{2}mv^2 = \\frac{1}{2}\\cdot 2 \\cdot 4^2 = 16\\text{ J}$.}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=12, diff=th, topic=Dao dong dieu hoa]
  Một vật dao động điều hòa với phương trình $x = 6\\cos(4\\pi t)\\text{ cm}$. Chu kì dao động của vật bằng bao nhiêu giây?
  \\answer{0.5}
  \\explain{$T = \\frac{2\\pi}{\\omega} = \\frac{2\\pi}{4\\pi} = 0{,}5\\text{ s}$.}
\\end{gamequestion}`,
      },
      {
        type: 'matching',
        label: 'Nối câu (ghép cặp)',
        count: 2,
        note: 'Ghép đại lượng với đơn vị hoặc công thức tương ứng.',
        latex: `% === MÔN VẬT LÝ - DẠNG NỐI CÂU (2 câu mẫu) ===
\\begin{gamequestion}[type=matching, grade=11, diff=nb, topic=Don vi SI]
  Nối mỗi đại lượng vật lý ở cột A với đơn vị SI ở cột B:
  \\pair{Công suất}{Watt (W)}
  \\pair{Cường độ dòng điện}{Ampe (A)}
  \\pair{Hiệu điện thế}{Volt (V)}
  \\pair{Điện trở}{Ohm ($\\Omega$)}
\\end{gamequestion}

\\begin{gamequestion}[type=matching, grade=12, diff=th, topic=Cong thuc vat ly]
  Nối mỗi đại lượng ở cột A với biểu thức tương ứng ở cột B:
  \\pair{Cảm kháng cuộn dây}{$Z_L = \\omega L$}
  \\pair{Dung kháng tụ điện}{$Z_C = \\frac{1}{\\omega C}$}
  \\pair{Bước sóng}{$\\lambda = \\frac{v}{f}$}
  \\pair{Năng lượng photon}{$\\varepsilon = hf$}
\\end{gamequestion}`,
      },
      {
        type: 'fill_blank',
        label: 'Điền từ vào chỗ trống',
        count: 2,
        note: 'Dùng ___ cho mỗi vị trí cần điền.',
        latex: `% === MÔN VẬT LÝ - DẠNG ĐIỀN TỪ VÀO CHỖ TRỐNG (2 câu mẫu) ===
\\begin{gamequestion}[type=fill_blank, grade=12, diff=nb, topic=Song dien tu]
  Trong chân không, tốc độ lan truyền của sóng điện từ xấp xỉ $3 \\times 10^8$ ___ và sóng điện từ là sóng ___.
  \\blanks{m/s ; ngang}
\\end{gamequestion}

\\begin{gamequestion}[type=fill_blank, grade=10, diff=nb, topic=Cong va cong suat]
  Đơn vị của công cơ học là ___ và công suất được tính bằng thương số giữa ___ và thời gian thực hiện.
  \\blanks{J|jun ; công|cong}
\\end{gamequestion}`,
      },
    ],
  },
  'Hóa Học': {
    subject: 'Hóa Học',
    slug: 'hoa-hoc',
    sections: [
      {
        type: 'mcq',
        label: 'Trắc nghiệm',
        count: 3,
        note: 'Có thể viết công thức hóa học bằng $\\text{H}_2\\text{SO}_4$ hoặc H$_2$SO$_4$.',
        latex: `% === MÔN HÓA HỌC - DẠNG TRẮC NGHIỆM (3 câu mẫu) ===
\\begin{gamequestion}[type=mcq, grade=12, diff=nb, topic=Ester]
  Công thức phân tử của ethyl acetate là:
  \\choice{A}{$\\text{C}_2\\text{H}_4\\text{O}_2$}
  \\choice{B}{$\\text{C}_3\\text{H}_6\\text{O}_2$}
  \\choice{C}{$\\text{C}_4\\text{H}_8\\text{O}_2$}
  \\choice{D}{$\\text{C}_4\\text{H}_6\\text{O}_2$}
  \\answer{C}
  \\explain{Ethyl acetate là $\\text{CH}_3\\text{COOC}_2\\text{H}_5$ có công thức $\\text{C}_4\\text{H}_8\\text{O}_2$.}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=11, diff=nb, topic=pH dung dich]
  Dung dịch có $\\text{pH} = 3$ ở $25^\\circ\\text{C}$ có môi trường gì?
  \\choice{A}{Acid}
  \\choice{B}{Base}
  \\choice{C}{Trung tính}
  \\choice{D}{Lưỡng tính}
  \\answer{A}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=10, diff=th, topic=Lien ket hoa hoc]
  Liên kết trong phân tử $\\text{NaCl}$ thuộc loại liên kết nào?
  \\choice{A}{Cộng hóa trị không phân cực}
  \\choice{B}{Cộng hóa trị phân cực}
  \\choice{C}{Ion}
  \\choice{D}{Hydrogen}
  \\answer{C}
\\end{gamequestion}`,
      },
      {
        type: 'true_false',
        label: 'Đúng / Sai',
        count: 2,
        note: 'Mỗi câu gồm 4 nhận định a, b, c, d.',
        latex: `% === MÔN HÓA HỌC - DẠNG ĐÚNG / SAI (2 câu mẫu) ===
\\begin{gamequestion}[type=true_false, grade=12, diff=th, topic=Carbohydrate]
  Xét tính chất hóa học của glucose ($\\text{C}_6\\text{H}_{12}\\text{O}_6$).
  \\itemtf{a}{Đ}{Glucose có phản ứng tráng bạc với thuốc thử Tollens.}
  \\itemtf{b}{Đ}{Glucose thuộc loại monosaccharide.}
  \\itemtf{c}{S}{Glucose có phản ứng thủy phân tạo thành fructose.}
  \\itemtf{d}{Đ}{Dung dịch glucose hòa tan $\\text{Cu(OH)}_2$ tạo dung dịch xanh lam.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}

\\begin{gamequestion}[type=true_false, grade=11, diff=nb, topic=Nitrogen]
  Xét tính chất của phân tử ammonia ($\\text{NH}_3$).
  \\itemtf{a}{Đ}{Khí $\\text{NH}_3$ tan rất nhiều trong nước.}
  \\itemtf{b}{Đ}{Dung dịch $\\text{NH}_3$ làm quỳ tím hóa xanh.}
  \\itemtf{c}{S}{$\\text{NH}_3$ là một acid yếu.}
  \\itemtf{d}{Đ}{$\\text{NH}_3$ có cấu trúc chóp tam giác.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}`,
      },
      {
        type: 'short_answer',
        label: 'Trả lời ngắn',
        count: 2,
        note: 'Dùng cho câu tính mol, khối lượng, pH hoặc số oxi hóa.',
        latex: `% === MÔN HÓA HỌC - DẠNG TRẢ LỜI NGẮN (2 câu mẫu) ===
\\begin{gamequestion}[type=short_answer, grade=10, diff=nb, topic=So oxi hoa]
  Số oxi hóa của nguyên tố $\\text{S}$ trong phân tử $\\text{H}_2\\text{SO}_4$ là bao nhiêu?
  \\answer{6}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=11, diff=th, topic=Tinh pH]
  Dung dịch $\\text{HCl}$ nồng độ $0{,}01\\text{ M}$ có giá trị $\\text{pH}$ bằng bao nhiêu?
  \\answer{2}
  \\explain{$\\text{pH} = -\\log(10^{-2}) = 2$.}
\\end{gamequestion}`,
      },
      {
        type: 'matching',
        label: 'Nối câu (ghép cặp)',
        count: 2,
        note: 'Ghép chất hóa học với công thức hoặc tên gọi.',
        latex: `% === MÔN HÓA HỌC - DẠNG NỐI CÂU (2 câu mẫu) ===
\\begin{gamequestion}[type=matching, grade=12, diff=nb, topic=Cong thuc hoa hoc]
  Nối mỗi chất hữu cơ ở cột A với công thức tương ứng ở cột B:
  \\pair{Acetic acid}{$\\text{CH}_3\\text{COOH}$}
  \\pair{Ethanol}{$\\text{C}_2\\text{H}_5\\text{OH}$}
  \\pair{Methane}{$\\text{CH}_4$}
  \\pair{Benzene}{$\\text{C}_6\\text{H}_6$}
\\end{gamequestion}

\\begin{gamequestion}[type=matching, grade=10, diff=nb, topic=Nguyen to hoa hoc]
  Nối mỗi nguyên tố ở cột A với số hiệu nguyên tử $Z$ ở cột B:
  \\pair{Carbon (C)}{$Z = 6$}
  \\pair{Nitrogen (N)}{$Z = 7$}
  \\pair{Oxygen (O)}{$Z = 8$}
  \\pair{Sodium (Na)}{$Z = 11$}
\\end{gamequestion}`,
      },
      {
        type: 'fill_blank',
        label: 'Điền từ vào chỗ trống',
        count: 2,
        note: 'Dùng dấu | để chấp nhận nhiều cách viết.',
        latex: `% === MÔN HÓA HỌC - DẠNG ĐIỀN TỪ VÀO CHỖ TRỐNG (2 câu mẫu) ===
\\begin{gamequestion}[type=fill_blank, grade=10, diff=nb, topic=Phan ung oxi hoa khu]
  Trong phản ứng oxi hóa - khử, chất khử là chất ___ electron và có số oxi hóa ___.
  \\blanks{nhường|nhuong|cho ; tăng|tang}
\\end{gamequestion}

\\begin{gamequestion}[type=fill_blank, grade=12, diff=th, topic=Kim loai]
  Kim loại dẫn điện tốt nhất là ___ và kim loại nhẹ nhất là ___.
  \\blanks{Ag|bạc|bac ; Li|liti}
\\end{gamequestion}`,
      },
    ],
  },
  'Ngữ Văn': {
    subject: 'Ngữ Văn',
    slug: 'ngu-van',
    sections: [
      {
        type: 'mcq',
        label: 'Trắc nghiệm',
        count: 2,
        note: 'Phù hợp cho đọc hiểu, tác giả, tác phẩm và biện pháp tu từ.',
        latex: `% === MÔN NGỮ VĂN - DẠNG TRẮC NGHIỆM (2 câu mẫu) ===
\\begin{gamequestion}[type=mcq, grade=12, diff=nb, topic=Tac gia tac pham]
  Tác phẩm \\textit{Vợ chồng A Phủ} của nhà văn Tô Hoài thuộc tập truyện nào?
  \\choice{A}{Truyện Tây Bắc}
  \\choice{B}{Vang bóng một thời}
  \\choice{C}{Gió đầu mùa}
  \\choice{D}{Tắt đèn}
  \\answer{A}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=10, diff=th, topic=Bien phap tu tu]
  Trong câu thơ \`\`Mặt trời xuống biển như hòn lửa'', tác giả Huy Cận đã sử dụng biện pháp tu từ nào?
  \\choice{A}{Ẩn dụ}
  \\choice{B}{Hoán dụ}
  \\choice{C}{So sánh}
  \\choice{D}{Nhân hóa}
  \\answer{C}
\\end{gamequestion}`,
      },
      {
        type: 'true_false',
        label: 'Đúng / Sai',
        count: 2,
        note: 'Kiểm tra hiểu biết văn học và nghệ thuật.',
        latex: `% === MÔN NGỮ VĂN - DẠNG ĐÚNG / SAI (2 câu mẫu) ===
\\begin{gamequestion}[type=true_false, grade=11, diff=nb, topic=Chi Pheo]
  Xét các nhận định về tác phẩm \\textit{Chí Phèo} của Nam Cao.
  \\itemtf{a}{Đ}{Nhân vật Chí Phèo là đại diện cho bi kịch bị cự tuyệt quyền làm người.}
  \\itemtf{b}{S}{Tác phẩm được sáng tác theo thể thơ lục bát.}
  \\itemtf{c}{Đ}{Bát cháo hành của Thị Nở đánh thức phần người lương thiện trong Chí Phèo.}
  \\itemtf{d}{Đ}{Nam Cao là nhà văn tiêu biểu của trào lưu hiện thực phê phán.}
  \\answer{a:Đ|b:S|c:Đ|d:Đ}
\\end{gamequestion}

\\begin{gamequestion}[type=true_false, grade=12, diff=th, topic=Viet Bac]
  Xét các nhận định về bài thơ \\textit{Việt Bắc} của Tố Hữu.
  \\itemtf{a}{Đ}{Bài thơ được viết theo thể thơ lục bát truyền thống.}
  \\itemtf{b}{Đ}{Kết cấu bài thơ theo lối đối đáp giữa người ở lại và người ra đi.}
  \\itemtf{c}{S}{Tố Hữu sáng tác bài thơ này trước Cách mạng tháng Tám năm 1945.}
  \\itemtf{d}{Đ}{Giọng thơ mang âm hưởng ngọt ngào, ân tình thủy chung.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}`,
      },
      {
        type: 'short_answer',
        label: 'Trả lời ngắn',
        count: 2,
        note: 'Trả lời bằng tên tác giả, thể thơ hoặc cụm từ ngắn.',
        latex: `% === MÔN NGỮ VĂN - DẠNG TRẢ LỜI NGẮN (2 câu mẫu) ===
\\begin{gamequestion}[type=short_answer, grade=12, diff=nb, topic=Tac gia]
  Ai là tác giả bài thơ \\textit{Tây Tiến}?
  \\answer{Quang Dũng}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=10, diff=nb, topic=The tho]
  \\textit{Truyện Kiều} của Nguyễn Du được viết theo thể thơ gì?
  \\answer{Lục bát}
\\end{gamequestion}`,
      },
      {
        type: 'matching',
        label: 'Nối câu (ghép cặp)',
        count: 2,
        note: 'Ghép tác phẩm với tác giả hoặc biện pháp tu từ với khái niệm.',
        latex: `% === MÔN NGỮ VĂN - DẠNG NỐI CÂU (2 câu mẫu) ===
\\begin{gamequestion}[type=matching, grade=12, diff=nb, topic=Tac gia va tac pham]
  Nối mỗi tác phẩm ở cột A với tác giả tương ứng ở cột B:
  \\pair{Vợ nhặt}{Kim Lân}
  \\pair{Chiếc thuyền ngoài xa}{Nguyễn Minh Châu}
  \\pair{Sóng}{Xuân Quỳnh}
  \\pair{Người lái đò Sông Đà}{Nguyễn Tuân}
\\end{gamequestion}

\\begin{gamequestion}[type=matching, grade=10, diff=th, topic=Bien phap tu tu]
  Nối mỗi biện pháp tu từ ở cột A với đặc điểm ở cột B:
  \\pair{So sánh}{Đối chiếu sự vật này với sự vật khác có nét tương đồng}
  \\pair{Ẩn dụ}{Gọi tên sự vật khác dựa trên quan hệ tương đồng}
  \\pair{Hoán dụ}{Gọi tên sự vật khác dựa trên quan hệ gần gũi}
  \\pair{Nhân hóa}{Gán hành động, cảm xúc của người cho vật}
\\end{gamequestion}`,
      },
      {
        type: 'fill_blank',
        label: 'Điền từ vào chỗ trống',
        count: 2,
        note: 'Hoàn thiện câu thơ hoặc nhận định văn học.',
        latex: `% === MÔN NGỮ VĂN - DẠNG ĐIỀN TỪ VÀO CHỖ TRỐNG (2 câu mẫu) ===
\\begin{gamequestion}[type=fill_blank, grade=12, diff=nb, topic=Song]
  \`\`Dữ dội và ___ / Ồn ào và lặng lẽ / Sông không hiểu nổi mình / Sóng tìm ra tận ___.'' (Xuân Quỳnh)
  \\blanks{dịu êm|diu em ; bể|bể|be}
\\end{gamequestion}

\\begin{gamequestion}[type=fill_blank, grade=10, diff=nb, topic=Truyen Kieu]
  Câu thơ mở đầu \\textit{Truyện Kiều}: \`\`Trăm năm trong cõi ___ / Chữ tài chữ mệnh khéo là ___ nhau.''
  \\blanks{người ta|nguoi ta ; ghét|ghet}
\\end{gamequestion}`,
      },
    ],
  },
  'Tiếng Anh': {
    subject: 'Tiếng Anh',
    slug: 'tieng-anh',
    sections: [
      {
        type: 'mcq',
        label: 'Trắc nghiệm',
        count: 3,
        note: 'Ngữ pháp, từ vựng và giao tiếp.',
        latex: `% === MÔN TIẾNG ANH - DẠNG TRẮC NGHIỆM (3 câu mẫu) ===
\\begin{gamequestion}[type=mcq, grade=12, diff=nb, topic=Verb Tenses]
  By the time we arrived at the station, the train \\underline{\\hspace{1.2cm}}.
  \\choice{A}{leaves}
  \\choice{B}{left}
  \\choice{C}{had left}
  \\choice{D}{has left}
  \\answer{C}
  \\explain{Hành động xảy ra trước một hành động quá khứ dùng thì quá khứ hoàn thành.}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=11, diff=th, topic=Vocabulary]
  Solar and wind power are examples of \\underline{\\hspace{1.2cm}} energy sources.
  \\choice{A}{renewable}
  \\choice{B}{harmful}
  \\choice{C}{finite}
  \\choice{D}{polluted}
  \\answer{A}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=10, diff=nb, topic=Conditionals]
  If it rains tomorrow, we \\underline{\\hspace{1.2cm}} at home and watch a movie.
  \\choice{A}{stay}
  \\choice{B}{will stay}
  \\choice{C}{stayed}
  \\choice{D}{would stay}
  \\answer{B}
\\end{gamequestion}`,
      },
      {
        type: 'true_false',
        label: 'Đúng / Sai',
        count: 2,
        note: 'Kiểm tra đúng/sai ngữ pháp hoặc đọc hiểu.',
        latex: `% === MÔN TIẾNG ANH - DẠNG ĐÚNG / SAI (2 câu mẫu) ===
\\begin{gamequestion}[type=true_false, grade=11, diff=th, topic=Grammar Check]
  Xác định mỗi câu tiếng Anh sau đây đúng ngữ pháp (Đ) hay sai ngữ pháp (S):
  \\itemtf{a}{Đ}{She has lived in Hanoi since 2018.}
  \\itemtf{b}{S}{He don't like drinking coffee in the evening.}
  \\itemtf{c}{Đ}{If I were you, I would apply for that scholarship.}
  \\itemtf{d}{S}{They are interesting in learning English.}
  \\answer{a:Đ|b:S|c:Đ|d:S}
\\end{gamequestion}

\\begin{gamequestion}[type=true_false, grade=12, diff=nb, topic=Reading]
  Read: \`\`Recycling reduces waste, saves energy, and helps protect natural habitats.''
  \\itemtf{a}{Đ}{Recycling helps cut down on waste.}
  \\itemtf{b}{S}{Recycling uses more energy than dumping.}
  \\itemtf{c}{Đ}{Natural habitats benefit from recycling.}
  \\itemtf{d}{S}{The sentence argues against recycling.}
  \\answer{a:Đ|b:S|c:Đ|d:S}
\\end{gamequestion}`,
      },
      {
        type: 'short_answer',
        label: 'Trả lời ngắn',
        count: 2,
        note: 'Điền dạng đúng của từ hoặc nghĩa ngắn.',
        latex: `% === MÔN TIẾNG ANH - DẠNG TRẢ LỜI NGẮN (2 câu mẫu) ===
\\begin{gamequestion}[type=short_answer, grade=10, diff=nb, topic=Word Form]
  Viết dạng quá khứ đơn (V2) của động từ \`\`go'':
  \\answer{went}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=12, diff=th, topic=Synonyms]
  Viết một từ đồng nghĩa với \`\`enormous'' (bắt đầu bằng chữ h):
  \\answer{huge}
\\end{gamequestion}`,
      },
      {
        type: 'matching',
        label: 'Nối câu (ghép cặp)',
        count: 2,
        note: 'Ghép từ tiếng Anh với nghĩa tiếng Việt hoặc từ đồng nghĩa.',
        latex: `% === MÔN TIẾNG ANH - DẠNG NỐI CÂU (2 câu mẫu) ===
\\begin{gamequestion}[type=matching, grade=12, diff=nb, topic=Vocabulary]
  Match each English word in column A with its Vietnamese meaning in column B:
  \\pair{sustainable}{bền vững}
  \\pair{resilience}{khả năng phục hồi}
  \\pair{emission}{lượng khí thải}
  \\pair{biodiversity}{đa dạng sinh học}
\\end{gamequestion}

\\begin{gamequestion}[type=matching, grade=11, diff=th, topic=Phrasal Verbs]
  Match each phrasal verb with its meaning:
  \\pair{look up}{tra cứu}
  \\pair{give up}{từ bỏ}
  \\pair{turn down}{từ chối}
  \\pair{carry out}{tiến hành}
\\end{gamequestion}`,
      },
      {
        type: 'fill_blank',
        label: 'Điền từ vào chỗ trống',
        count: 2,
        note: 'Dùng ___ cho mỗi chỗ trống trong câu.',
        latex: `% === MÔN TIẾNG ANH - DẠNG ĐIỀN TỪ VÀO CHỖ TRỐNG (2 câu mẫu) ===
\\begin{gamequestion}[type=fill_blank, grade=11, diff=th, topic=Prepositions]
  She is very good ___ mathematics and always looks forward ___ helping her classmates.
  \\blanks{at ; to}
\\end{gamequestion}

\\begin{gamequestion}[type=fill_blank, grade=12, diff=th, topic=Grammar]
  Neither the teacher ___ the students ___ satisfied with the old schedule.
  \\blanks{nor ; were|are}
\\end{gamequestion}`,
      },
      {
        type: 'flashcard',
        label: 'Thẻ ghi nhớ',
        count: 3,
        note: 'Mặt trước: từ vựng + phiên âm IPA; Mặt sau: nghĩa + câu ví dụ (có thể gắn MP3).',
        latex: `% === MÔN TIẾNG ANH - DẠNG THẺ GHI NHỚ (3 thẻ mẫu) ===
\\begin{gamequestion}[type=flashcard, grade=12, diff=nb, topic=Academic Vocab]
  \\front{resilience}
  \\phonetic{/rɪˈzɪl.jəns/}
  \\back{khả năng phục hồi, sự kiên cường}
  \\example{She showed great resilience after the setback.}
  \\audio{optional.mp3}
\\end{gamequestion}

\\begin{gamequestion}[type=flashcard, grade=11, diff=nb, topic=Environment]
  \\front{sustainable}
  \\phonetic{/səˈsteɪ.nə.bəl/}
  \\back{bền vững, thân thiện lâu dài}
  \\example{We need more sustainable ways of producing energy.}
  \\audio{optional.mp3}
\\end{gamequestion}

\\begin{gamequestion}[type=flashcard, grade=12, diff=th, topic=IELTS Vocab]
  \\front{meticulous}
  \\phonetic{/məˈtɪk.jə.ləs/}
  \\back{tỉ mỉ, cẩn trọng từng chi tiết}
  \\example{He kept meticulous notes during the experiment.}
  \\audio{optional.mp3}
\\end{gamequestion}`,
      },
      {
        type: 'listening',
        label: 'Bài nghe (MP3)',
        count: 2,
        note: 'Tải file .mp3/.m4a/.wav/.ogg trực tiếp trong form; chọn trả lời trắc nghiệm hoặc điền ngắn.',
        latex: `% === MÔN TIẾNG ANH - DẠNG BÀI NGHE (2 câu mẫu) ===
\\begin{gamequestion}[type=listening, grade=12, diff=th, topic=Daily Conversation]
  \\audio{conversation_01.mp3}
  \\prompt{Nghe đoạn hội thoại và chọn nơi hai người sẽ gặp nhau lúc 7 giờ tối:}
  \\choice{A}{At the cinema}
  \\choice{B}{At the library}
  \\choice{C}{At the coffee shop}
  \\choice{D}{At the bus stop}
  \\answer{C}
\\end{gamequestion}

\\begin{gamequestion}[type=listening, grade=11, diff=nb, topic=Dictation]
  \\audio{vocab_02.mp3}
  \\prompt{Nghe phát âm và gõ lại đúng từ tiếng Anh bạn vừa nghe:}
  \\answer{environment}
\\end{gamequestion}`,
      },
    ],
  },
  'Tiếng Trung': {
    subject: 'Tiếng Trung',
    slug: 'tieng-trung',
    sections: [
      {
        type: 'mcq',
        label: 'Trắc nghiệm',
        count: 3,
        note: 'Hỗ trợ đầy đủ chữ Hán (giản thể/phồn thể) và phiên âm Pinyin.',
        latex: `% === MÔN TIẾNG TRUNG - DẠNG TRẮC NGHIỆM (3 câu mẫu) ===
\\begin{gamequestion}[type=mcq, grade=10, diff=nb, topic=Giao tiep co ban]
  Từ \`\`谢谢'' (xièxie) có nghĩa tiếng Việt là gì?
  \\choice{A}{Xin chào}
  \\choice{B}{Cảm ơn}
  \\choice{C}{Xin lỗi}
  \\choice{D}{Tạm biệt}
  \\answer{B}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=11, diff=nb, topic=Luong tu]
  Lượng từ phù hợp đi với danh từ \`\`书'' (shū - sách) là:
  \\choice{A}{本 (běn)}
  \\choice{B}{杯 (bēi)}
  \\choice{C}{条 (tiáo)}
  \\choice{D}{辆 (liàng)}
  \\answer{A}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=12, diff=th, topic=HSK3]
  Chọn phiên âm đúng của từ \`\`图书馆'':
  \\choice{A}{túshūguǎn}
  \\choice{B}{dúshūguǎn}
  \\choice{C}{túshūguān}
  \\choice{D}{tùshūguǎn}
  \\answer{A}
\\end{gamequestion}`,
      },
      {
        type: 'true_false',
        label: 'Đúng / Sai',
        count: 2,
        note: 'Kiểm tra ngữ nghĩa chữ Hán, Pinyin và ngữ pháp.',
        latex: `% === MÔN TIẾNG TRUNG - DẠNG ĐÚNG / SAI (2 câu mẫu) ===
\\begin{gamequestion}[type=true_false, grade=10, diff=nb, topic=Tu vung HSK1]
  Xác định tính đúng sai của các cặp từ vựng tiếng Trung sau:
  \\itemtf{a}{Đ}{你好 (nǐ hǎo) có nghĩa là \`\`Xin chào''.}
  \\itemtf{b}{S}{再见 (zàijiàn) có nghĩa là \`\`Cảm ơn''.}
  \\itemtf{c}{Đ}{老师 (lǎoshī) có nghĩa là \`\`Giáo viên''.}
  \\itemtf{d}{Đ}{中国 (Zhōngguó) có nghĩa là \`\`Trung Quốc''.}
  \\answer{a:Đ|b:S|c:Đ|d:Đ}
\\end{gamequestion}

\\begin{gamequestion}[type=true_false, grade=11, diff=th, topic=Ngu phap]
  Xét các câu tiếng Trung sau (Đ: đúng ngữ pháp, S: sai ngữ pháp):
  \\itemtf{a}{Đ}{我是越南学生。}
  \\itemtf{b}{Đ}{你明天去不去学校？}
  \\itemtf{c}{S}{他喜欢喝很茶。}
  \\itemtf{d}{Đ}{今天天气很好。}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}`,
      },
      {
        type: 'short_answer',
        label: 'Trả lời ngắn',
        count: 2,
        note: 'Cho phép học sinh nhập nghĩa tiếng Việt hoặc Pinyin.',
        latex: `% === MÔN TIẾNG TRUNG - DẠNG TRẢ LỜI NGẮN (2 câu mẫu) ===
\\begin{gamequestion}[type=short_answer, grade=10, diff=nb, topic=So dem]
  Chữ Hán biểu thị số 10 trong tiếng Trung là gì?
  \\answer{十}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=11, diff=th, topic=Pinyin]
  Gõ phiên âm không dấu của từ \`\`学习'' (học tập):
  \\answer{xuexi}
\\end{gamequestion}`,
      },
      {
        type: 'matching',
        label: 'Nối câu (ghép cặp)',
        count: 2,
        note: 'Ghép chữ Hán với Pinyin hoặc nghĩa tiếng Việt.',
        latex: `% === MÔN TIẾNG TRUNG - DẠNG NỐI CÂU (2 câu mẫu) ===
\\begin{gamequestion}[type=matching, grade=10, diff=nb, topic=HSK1]
  Nối chữ Hán ở cột A với nghĩa tiếng Việt ở cột B:
  \\pair{朋友 (péngyou)}{bạn bè}
  \\pair{学校 (xuéxiào)}{trường học}
  \\pair{水 (shuǐ)}{nước}
  \\pair{米饭 (mǐfàn)}{cơm}
\\end{gamequestion}

\\begin{gamequestion}[type=matching, grade=11, diff=th, topic=Chu Han - Pinyin]
  Nối mỗi chữ Hán ở cột A với phiên âm Pinyin tương ứng ở cột B:
  \\pair{时间}{shíjiān}
  \\pair{快乐}{kuàilè}
  \\pair{准备}{zhǔnbèi}
  \\pair{旅游}{lǚyóu}
\\end{gamequestion}`,
      },
      {
        type: 'fill_blank',
        label: 'Điền từ vào chỗ trống',
        count: 2,
        note: 'Có thể chấp nhận cả chữ Hán và Pinyin bằng dấu |.',
        latex: `% === MÔN TIẾNG TRUNG - DẠNG ĐIỀN TỪ VÀO CHỖ TRỐNG (2 câu mẫu) ===
\\begin{gamequestion}[type=fill_blank, grade=10, diff=nb, topic=Giao tiep]
  我 ___ 越南人，我 ___ 学习汉语。 (Gợi ý: là / thích)
  \\blanks{是|shi ; 喜欢|xihuan}
\\end{gamequestion}

\\begin{gamequestion}[type=fill_blank, grade=11, diff=th, topic=Luong tu]
  请给我一 ___ 茶和两 ___ 书。
  \\blanks{杯|bei ; 本|ben}
\\end{gamequestion}`,
      },
      {
        type: 'flashcard',
        label: 'Thẻ ghi nhớ',
        count: 3,
        note: 'Mặt trước: chữ Hán + Pinyin; Mặt sau: nghĩa tiếng Việt + câu ví dụ (có thể gắn MP3).',
        latex: `% === MÔN TIẾNG TRUNG - DẠNG THẺ GHI NHỚ (3 thẻ mẫu) ===
\\begin{gamequestion}[type=flashcard, grade=10, diff=nb, topic=HSK1]
  \\front{你好}
  \\phonetic{nǐ hǎo}
  \\back{Xin chào}
  \\example{你好，很高兴认识你！(Xin chào, rất vui được gặp bạn!)}
  \\audio{optional.mp3}
\\end{gamequestion}

\\begin{gamequestion}[type=flashcard, grade=11, diff=nb, topic=HSK2]
  \\front{加油}
  \\phonetic{jiā yóu}
  \\back{Cố lên!}
  \\example{考试加油！(Thi cử cố lên nhé!)}
  \\audio{optional.mp3}
\\end{gamequestion}

\\begin{gamequestion}[type=flashcard, grade=12, diff=th, topic=HSK3]
  \\front{坚持}
  \\phonetic{jiān chí}
  \\back{Kiên trì}
  \\example{学习语言需要每天坚持。(Học ngôn ngữ cần kiên trì mỗi ngày.)}
  \\audio{optional.mp3}
\\end{gamequestion}`,
      },
      {
        type: 'listening',
        label: 'Bài nghe (MP3)',
        count: 2,
        note: 'Tải file .mp3 trực tiếp trong form; chọn trả lời trắc nghiệm hoặc gõ lại chữ Hán / Pinyin.',
        latex: `% === MÔN TIẾNG TRUNG - DẠNG BÀI NGHE (2 câu mẫu) ===
\\begin{gamequestion}[type=listening, grade=10, diff=nb, topic=Nghe HSK1]
  \\audio{hsk1_01.mp3}
  \\prompt{Nghe audio và chọn nghĩa tiếng Việt đúng:}
  \\choice{A}{Xin chào}
  \\choice{B}{Hẹn gặp lại}
  \\choice{C}{Không có gì}
  \\choice{D}{Rất xin lỗi}
  \\answer{B}
\\end{gamequestion}

\\begin{gamequestion}[type=listening, grade=11, diff=th, topic=Nghe dien tu]
  \\audio{hsk2_02.mp3}
  \\prompt{Nghe và gõ lại chữ Hán của từ chỉ thời tiết bạn vừa nghe:}
  \\answer{下雨}
\\end{gamequestion}`,
      },
    ],
  },
  'Lịch Sử': {
    subject: 'Lịch Sử',
    slug: 'lich-su',
    sections: [
      {
        type: 'mcq',
        label: 'Trắc nghiệm',
        count: 2,
        note: 'Mốc thời gian, sự kiện và nhân vật lịch sử.',
        latex: `% === MÔN LỊCH SỬ - DẠNG TRẮC NGHIỆM (2 câu mẫu) ===
\\begin{gamequestion}[type=mcq, grade=12, diff=nb, topic=Chien tranh GPDT]
  Chiến thắng Điện Biên Phủ kết thúc thắng lợi vào ngày tháng năm nào?
  \\choice{A}{30/4/1975}
  \\choice{B}{7/5/1954}
  \\choice{C}{19/8/1945}
  \\choice{D}{2/9/1945}
  \\answer{B}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=11, diff=nb, topic=Lich su the gioi]
  Tổ chức Liên hợp quốc chính thức thành lập vào năm nào?
  \\choice{A}{1945}
  \\choice{B}{1947}
  \\choice{C}{1949}
  \\choice{D}{1955}
  \\answer{A}
\\end{gamequestion}`,
      },
      {
        type: 'true_false',
        label: 'Đúng / Sai',
        count: 2,
        note: 'Đánh giá nhận định lịch sử đúng/sai.',
        latex: `% === MÔN LỊCH SỬ - DẠNG ĐÚNG / SAI (2 câu mẫu) ===
\\begin{gamequestion}[type=true_false, grade=12, diff=th, topic=Cach mang thang Tam]
  Xét các nhận định về Cách mạng tháng Tám năm 1945 ở Việt Nam.
  \\itemtf{a}{Đ}{Ngày 2/9/1945, Chủ tịch Hồ Chí Minh đọc Tuyên ngôn Độc lập tại Quảng trường Ba Đình.}
  \\itemtf{b}{Đ}{Cách mạng tháng Tám lật đổ ách thống trị của phát xít Nhật và phong kiến.}
  \\itemtf{c}{S}{Nước Việt Nam Dân chủ Cộng hòa ra đời năm 1954.}
  \\itemtf{d}{Đ}{Sự kiện mở ra kỉ nguyên độc lập, tự do cho dân tộc Việt Nam.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}

\\begin{gamequestion}[type=true_false, grade=10, diff=nb, topic=Van minh co dai]
  Xét các nhận định về nền văn minh Ai Cập cổ đại.
  \\itemtf{a}{Đ}{Kim tự tháp là công trình kiến trúc tiêu biểu.}
  \\itemtf{b}{Đ}{Nền văn minh hình thành bên lưu vực sông Nin.}
  \\itemtf{c}{S}{Cư dân Ai Cập cổ đại dùng chữ Quốc ngữ.}
  \\itemtf{d}{Đ}{Người Ai Cập cổ đại đã biết làm lịch và ướp xác.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}`,
      },
      {
        type: 'short_answer',
        label: 'Trả lời ngắn',
        count: 2,
        note: 'Nhập năm diễn ra sự kiện hoặc địa danh.',
        latex: `% === MÔN LỊCH SỬ - DẠNG TRẢ LỜI NGẮN (2 câu mẫu) ===
\\begin{gamequestion}[type=short_answer, grade=12, diff=nb, topic=Dai thang mua Xuan]
  Chiến dịch Hồ Chí Minh toàn thắng vào năm nào?
  \\answer{1975}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=10, diff=nb, topic=Khang chien chong Mong Nguyen]
  Năm nào nhà Trần giành chiến thắng vang dội trên sông Bạch Đằng lần thứ ba?
  \\answer{1288}
\\end{gamequestion}`,
      },
      {
        type: 'matching',
        label: 'Nối câu (ghép cặp)',
        count: 2,
        note: 'Ghép mốc thời gian với sự kiện tương ứng.',
        latex: `% === MÔN LỊCH SỬ - DẠNG NỐI CÂU (2 câu mẫu) ===
\\begin{gamequestion}[type=matching, grade=12, diff=nb, topic=Moc thoi gian]
  Nối mỗi mốc thời gian ở cột A với sự kiện lịch sử ở cột B:
  \\pair{1930}{Đảng Cộng sản Việt Nam thành lập}
  \\pair{1945}{Cách mạng tháng Tám thành công}
  \\pair{1954}{Chiến thắng Điện Biên Phủ}
  \\pair{1975}{Giải phóng hoàn toàn miền Nam}
\\end{gamequestion}

\\begin{gamequestion}[type=matching, grade=10, diff=nb, topic=Chien thang lich su]
  Nối mỗi trận đánh với năm diễn ra tương ứng:
  \\pair{Bạch Đằng (Ngô Quyền)}{938}
  \\pair{Chi Lăng - Xương Giang}{1427}
  \\pair{Rạch Gầm - Xoài Mút}{1785}
  \\pair{Ngọc Hồi - Đống Đa}{1789}
\\end{gamequestion}`,
      },
      {
        type: 'fill_blank',
        label: 'Điền từ vào chỗ trống',
        count: 2,
        note: 'Hoàn thiện sự kiện và địa danh lịch sử.',
        latex: `% === MÔN LỊCH SỬ - DẠNG ĐIỀN TỪ VÀO CHỖ TRỐNG (2 câu mẫu) ===
\\begin{gamequestion}[type=fill_blank, grade=12, diff=nb, topic=Tuyen ngon Doc lap]
  Ngày 2/9/1945, tại Quảng trường ___, Chủ tịch ___ đã đọc bản Tuyên ngôn Độc lập.
  \\blanks{Ba Đình|Ba Dinh ; Hồ Chí Minh|Ho Chi Minh}
\\end{gamequestion}

\\begin{gamequestion}[type=fill_blank, grade=11, diff=th, topic=Doi moi]
  Đường lối Đổi mới toàn diện đất nước được đề ra tại Đại hội Đảng lần thứ ___ năm ___.
  \\blanks{VI|6 ; 1986}
\\end{gamequestion}`,
      },
    ],
  },
  'Địa Lý': {
    subject: 'Địa Lý',
    slug: 'dia-ly',
    sections: [
      {
        type: 'mcq',
        label: 'Trắc nghiệm',
        count: 2,
        note: 'Địa lý tự nhiên, dân cư và kinh tế Việt Nam / thế giới.',
        latex: `% === MÔN ĐỊA LÝ - DẠNG TRẮC NGHIỆM (2 câu mẫu) ===
\\begin{gamequestion}[type=mcq, grade=12, diff=nb, topic=Dia ly tu nhien VN]
  Việt Nam nằm ở khu vực nào của châu Á?
  \\choice{A}{Đông Á}
  \\choice{B}{Đông Nam Á}
  \\choice{C}{Nam Á}
  \\choice{D}{Tây Nam Á}
  \\answer{B}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=10, diff=nb, topic=Trai Dat]
  Đường vĩ tuyến gốc ($0^\\circ$) còn được gọi là gì?
  \\choice{A}{Chí tuyến Bắc}
  \\choice{B}{Xích đạo}
  \\choice{C}{Kinh tuyến gốc}
  \\choice{D}{Vòng cực Bắc}
  \\answer{B}
\\end{gamequestion}`,
      },
      {
        type: 'true_false',
        label: 'Đúng / Sai',
        count: 2,
        note: 'Kiểm tra nhận định khí hậu, địa hình và vùng kinh tế.',
        latex: `% === MÔN ĐỊA LÝ - DẠNG ĐÚNG / SAI (2 câu mẫu) ===
\\begin{gamequestion}[type=true_false, grade=12, diff=th, topic=Khi hau Viet Nam]
  Xét đặc điểm khí hậu nhiệt đới ẩm gió mùa của Việt Nam.
  \\itemtf{a}{Đ}{Nước ta có lượng mưa trung bình năm lớn (1500 - 2000 mm).}
  \\itemtf{b}{Đ}{Miền Bắc có một mùa đông lạnh.}
  \\itemtf{c}{S}{Việt Nam nằm hoàn toàn ở bán cầu Nam.}
  \\itemtf{d}{Đ}{Biển Đông góp phần làm khí hậu nước ta điều hòa hơn.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}

\\begin{gamequestion}[type=true_false, grade=11, diff=nb, topic=Dia ly the gioi]
  Xét đặc điểm các châu lục trên thế giới.
  \\itemtf{a}{Đ}{Châu Á là châu lục có diện tích lớn nhất.}
  \\itemtf{b}{S}{Châu Úc có dân số đông hơn châu Phi.}
  \\itemtf{c}{Đ}{Rừng mưa nhiệt đới Amazon nằm ở Nam Mỹ.}
  \\itemtf{d}{Đ}{Kênh đào Suez nối Địa Trung Hải với Biển Đỏ.}
  \\answer{a:Đ|b:S|c:Đ|d:Đ}
\\end{gamequestion}`,
      },
      {
        type: 'short_answer',
        label: 'Trả lời ngắn',
        count: 2,
        note: 'Nhập tên quốc gia, đỉnh núi hoặc số liệu.',
        latex: `% === MÔN ĐỊA LÝ - DẠNG TRẢ LỜI NGẮN (2 câu mẫu) ===
\\begin{gamequestion}[type=short_answer, grade=12, diff=nb, topic=Dia hinh VN]
  Đỉnh núi cao nhất Việt Nam (3143 m) có tên là gì?
  \\answer{Fansipan}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=10, diff=nb, topic=Dai duong]
  Đại dương lớn nhất trên Trái Đất là đại dương nào?
  \\answer{Thái Bình Dương}
\\end{gamequestion}`,
      },
      {
        type: 'matching',
        label: 'Nối câu (ghép cặp)',
        count: 2,
        note: 'Ghép quốc gia với thủ đô hoặc vùng kinh tế với thế mạnh.',
        latex: `% === MÔN ĐỊA LÝ - DẠNG NỐI CÂU (2 câu mẫu) ===
\\begin{gamequestion}[type=matching, grade=11, diff=nb, topic=ASEAN]
  Nối mỗi quốc gia Đông Nam Á ở cột A với thủ đô tương ứng ở cột B:
  \\pair{Việt Nam}{Hà Nội}
  \\pair{Thái Lan}{Bangkok}
  \\pair{Nhật Bản}{Tokyo}
  \\pair{Hàn Quốc}{Seoul}
\\end{gamequestion}

\\begin{gamequestion}[type=matching, grade=12, diff=th, topic=Vung kinh te]
  Nối mỗi vùng kinh tế Việt Nam với đặc sản / thế mạnh nổi bật:
  \\pair{Tây Nguyên}{Cà phê, đất bazan}
  \\pair{Đồng bằng sông Cửu Long}{Lúa gạo, thủy sản}
  \\pair{Đông Nam Bộ}{Công nghiệp, dịch vụ}
  \\pair{Trung du và miền núi Bắc Bộ}{Thủy điện, chè}
\\end{gamequestion}`,
      },
      {
        type: 'fill_blank',
        label: 'Điền từ vào chỗ trống',
        count: 2,
        note: 'Hoàn thiện kiến thức địa lý cơ bản.',
        latex: `% === MÔN ĐỊA LÝ - DẠNG ĐIỀN TỪ VÀO CHỖ TRỐNG (2 câu mẫu) ===
\\begin{gamequestion}[type=fill_blank, grade=12, diff=nb, topic=Bien Dong]
  Đường bờ biển Việt Nam kéo dài từ ___ đến ___, tổng chiều dài khoảng 3.260 km.
  \\blanks{Móng Cái|Mong Cai ; Hà Tiên|Ha Tien}
\\end{gamequestion}

\\begin{gamequestion}[type=fill_blank, grade=10, diff=nb, topic=Trai Dat]
  Trái Đất tự quay quanh trục theo hướng từ ___ sang ___ hết khoảng 24 giờ.
  \\blanks{Tây|Tay ; Đông|Dong}
\\end{gamequestion}`,
      },
    ],
  },
  'Sinh Học': {
    subject: 'Sinh Học',
    slug: 'sinh-hoc',
    sections: [
      {
        type: 'mcq',
        label: 'Trắc nghiệm',
        count: 2,
        note: 'Tế bào, di truyền, sinh thái và sinh lý học.',
        latex: `% === MÔN SINH HỌC - DẠNG TRẮC NGHIỆM (2 câu mẫu) ===
\\begin{gamequestion}[type=mcq, grade=12, diff=nb, topic=ADN]
  Đơn phân cấu tạo nên phân tử DNA là:
  \\choice{A}{Amino acid}
  \\choice{B}{Nucleotide}
  \\choice{C}{Glucose}
  \\choice{D}{Fatty acid}
  \\answer{B}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=10, diff=nb, topic=Te bao]
  Bào quan nào được mệnh danh là \`\`nhà máy năng lượng'' (tổng hợp ATP) của tế bào nhân thực?
  \\choice{A}{Bộ máy Golgi}
  \\choice{B}{Ti thể}
  \\choice{C}{Ribosome}
  \\choice{D}{Lysosome}
  \\answer{B}
\\end{gamequestion}`,
      },
      {
        type: 'true_false',
        label: 'Đúng / Sai',
        count: 2,
        note: 'Đánh giá nhận định sinh học đúng/sai.',
        latex: `% === MÔN SINH HỌC - DẠNG ĐÚNG / SAI (2 câu mẫu) ===
\\begin{gamequestion}[type=true_false, grade=12, diff=th, topic=Nguyen tac bo sung]
  Xét nguyên tắc bổ sung trong cấu trúc phân tử DNA mạch kép.
  \\itemtf{a}{Đ}{Adenine (A) liên kết với Thymine (T) bằng 2 liên kết hydrogen.}
  \\itemtf{b}{Đ}{Guanine (G) liên kết với Cytosine (C) bằng 3 liên kết hydrogen.}
  \\itemtf{c}{S}{Phân tử DNA chứa loại base Uracil (U).}
  \\itemtf{d}{Đ}{Hai mạch của DNA xoắn kép và song song ngược chiều nhau.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}

\\begin{gamequestion}[type=true_false, grade=11, diff=nb, topic=Quang hop]
  Xét quá trình quang hợp ở thực vật xanh.
  \\itemtf{a}{Đ}{Diễn ra chủ yếu trong lục lạp.}
  \\itemtf{b}{Đ}{Giải phóng khí $\\text{O}_2$ ra môi trường.}
  \\itemtf{c}{S}{Sử dụng khí $\\text{O}_2$ làm nguyên liệu chính để tạo glucose.}
  \\itemtf{d}{Đ}{Cung cấp nguồn năng lượng sơ cấp cho hầu hết sinh giới.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}`,
      },
      {
        type: 'short_answer',
        label: 'Trả lời ngắn',
        count: 2,
        note: 'Dùng cho số lượng NST, tỉ lệ di truyền hoặc thuật ngữ ngắn.',
        latex: `% === MÔN SINH HỌC - DẠNG TRẢ LỜI NGẮN (2 câu mẫu) ===
\\begin{gamequestion}[type=short_answer, grade=12, diff=nb, topic=NST]
  Bộ nhiễm sắc thể lưỡng bội ($2n$) ở người bình thường gồm bao nhiêu nhiễm sắc thể?
  \\answer{46}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=12, diff=th, topic=Ma di truyen]
  Mỗi bộ ba mã hóa trên phân tử mRNA (codon) gồm bao nhiêu nucleotide?
  \\answer{3}
\\end{gamequestion}`,
      },
      {
        type: 'matching',
        label: 'Nối câu (ghép cặp)',
        count: 2,
        note: 'Ghép bào quan hoặc thuật ngữ với chức năng.',
        latex: `% === MÔN SINH HỌC - DẠNG NỐI CÂU (2 câu mẫu) ===
\\begin{gamequestion}[type=matching, grade=10, diff=nb, topic=Bao quan te bao]
  Nối mỗi bào quan ở cột A với chức năng chính ở cột B:
  \\pair{Ti thể}{Hô hấp tế bào, tạo ATP}
  \\pair{Lục lạp}{Thực hiện quang hợp}
  \\pair{Ribosome}{Tổng hợp protein}
  \\pair{Nhân tế bào}{Chứa vật chất di truyền DNA}
\\end{gamequestion}

\\begin{gamequestion}[type=matching, grade=12, diff=th, topic=Phan tu sinh hoc]
  Nối mỗi phân tử sinh học ở cột A với đơn phân ở cột B:
  \\pair{DNA}{Nucleotide (A, T, G, C)}
  \\pair{RNA}{Ribonucleotide (A, U, G, C)}
  \\pair{Protein}{Amino acid}
  \\pair{Tinh bột}{Glucose}
\\end{gamequestion}`,
      },
      {
        type: 'fill_blank',
        label: 'Điền từ vào chỗ trống',
        count: 2,
        note: 'Dùng ___ cho mỗi vị trí cần điền.',
        latex: `% === MÔN SINH HỌC - DẠNG ĐIỀN TỪ VÀO CHỖ TRỐNG (2 câu mẫu) ===
\\begin{gamequestion}[type=fill_blank, grade=12, diff=nb, topic=Co che di truyen]
  Quá trình tổng hợp mRNA từ khuôn DNA được gọi là ___, còn quá trình tổng hợp protein từ mRNA gọi là ___.
  \\blanks{phiên mã|phien ma ; dịch mã|dich ma}
\\end{gamequestion}

\\begin{gamequestion}[type=fill_blank, grade=11, diff=nb, topic=Tuan hoan]
  Ở người, nhóm máu ___ là nhóm máu chuyên cho hồng cầu và nhóm máu ___ là nhóm máu chuyên nhận.
  \\blanks{O ; AB}
\\end{gamequestion}`,
      },
    ],
  },
  'Pháp Luật': {
    subject: 'Pháp Luật',
    slug: 'phap-luat',
    sections: [
      {
        type: 'mcq',
        label: 'Trắc nghiệm',
        count: 2,
        note: 'Hiến pháp, quyền và nghĩa vụ công dân, pháp luật giao thông và lao động.',
        latex: `% === MÔN PHÁP LUẬT - DẠNG TRẮC NGHIỆM (2 câu mẫu) ===
\\begin{gamequestion}[type=mcq, grade=12, diff=nb, topic=Hien phap]
  Theo Hiến pháp Việt Nam, công dân đủ bao nhiêu tuổi trở lên có quyền bầu cử?
  \\choice{A}{16 tuổi}
  \\choice{B}{18 tuổi}
  \\choice{C}{20 tuổi}
  \\choice{D}{21 tuổi}
  \\answer{B}
\\end{gamequestion}

\\begin{gamequestion}[type=mcq, grade=10, diff=nb, topic=He thong phap luat]
  Văn bản nào có hiệu lực pháp lý cao nhất trong hệ thống pháp luật Việt Nam?
  \\choice{A}{Nghị định}
  \\choice{B}{Thông tư}
  \\choice{C}{Hiến pháp}
  \\choice{D}{Quyết định}
  \\answer{C}
\\end{gamequestion}`,
      },
      {
        type: 'true_false',
        label: 'Đúng / Sai',
        count: 2,
        note: 'Đánh giá hành vi và quy định pháp luật đúng/sai.',
        latex: `% === MÔN PHÁP LUẬT - DẠNG ĐÚNG / SAI (2 câu mẫu) ===
\\begin{gamequestion}[type=true_false, grade=12, diff=th, topic=Quyen cong dan]
  Xét các nhận định về quyền và nghĩa vụ của công dân.
  \\itemtf{a}{Đ}{Mọi công dân đều bình đẳng trước pháp luật.}
  \\itemtf{b}{Đ}{Công dân có quyền tự do kinh doanh những ngành nghề pháp luật không cấm.}
  \\itemtf{c}{S}{Chỉ người trưởng thành mới có quyền được bảo vệ tính mạng, sức khỏe.}
  \\itemtf{d}{Đ}{Tuân thủ pháp luật là nghĩa vụ bắt buộc của mọi cá nhân, tổ chức.}
  \\answer{a:Đ|b:Đ|c:S|d:Đ}
\\end{gamequestion}

\\begin{gamequestion}[type=true_false, grade=11, diff=nb, topic=Vi pham phap luat]
  Xét các hành vi dưới đây có đúng quy định pháp luật giao thông hay không (Đ: đúng, S: sai):
  \\itemtf{a}{Đ}{Đội mũ bảo hiểm khi đi xe mô tô, xe gắn máy.}
  \\itemtf{b}{S}{Vượt đèn đỏ khi đường vắng người.}
  \\itemtf{c}{Đ}{Chấp hành hiệu lệnh của người điều khiển giao thông.}
  \\itemtf{d}{S}{Sử dụng điện thoại bằng tay khi đang điều khiển xe máy.}
  \\answer{a:Đ|b:S|c:Đ|d:S}
\\end{gamequestion}`,
      },
      {
        type: 'short_answer',
        label: 'Trả lời ngắn',
        count: 2,
        note: 'Nhập độ tuổi, thuật ngữ hoặc loại trách nhiệm pháp lý.',
        latex: `% === MÔN PHÁP LUẬT - DẠNG TRẢ LỜI NGẮN (2 câu mẫu) ===
\\begin{gamequestion}[type=short_answer, grade=12, diff=nb, topic=Quyen ung cu]
  Theo Hiến pháp năm 2013, công dân đủ bao nhiêu tuổi trở lên có quyền ứng cử vào Quốc hội?
  \\answer{21}
\\end{gamequestion}

\\begin{gamequestion}[type=short_answer, grade=10, diff=nb, topic=Quyen so huu]
  Tên quyền của công dân được phép chiếm hữu, sử dụng và định đoạt tài sản của mình là quyền gì?
  \\answer{Quyền sở hữu}
\\end{gamequestion}`,
      },
      {
        type: 'matching',
        label: 'Nối câu (ghép cặp)',
        count: 2,
        note: 'Ghép loại vi phạm hoặc cơ quan nhà nước với đặc điểm tương ứng.',
        latex: `% === MÔN PHÁP LUẬT - DẠNG NỐI CÂU (2 câu mẫu) ===
\\begin{gamequestion}[type=matching, grade=10, diff=th, topic=Vi pham phap luat]
  Nối mỗi loại vi phạm ở cột A với trách nhiệm pháp lý tương ứng ở cột B:
  \\pair{Vi phạm hình sự}{Trách nhiệm hình sự (phạt tù, cải tạo...)}
  \\pair{Vi phạm hành chính}{Xử phạt hành chính (phạt tiền, cảnh cáo)}
  \\pair{Vi phạm dân sự}{Bồi thường thiệt hại tài sản, tinh thần}
  \\pair{Vi phạm kỉ luật}{Khiển trách, cảnh cáo, buộc thôi việc}
\\end{gamequestion}

\\begin{gamequestion}[type=matching, grade=12, diff=nb, topic=Co quan nha nuoc]
  Nối mỗi cơ quan ở cột A với chức năng hiến định ở cột B:
  \\pair{Quốc hội}{Lập hiến, lập pháp}
  \\pair{Chính phủ}{Hành pháp, quản lý nhà nước}
  \\pair{Tòa án nhân dân}{Xét xử, thực hiện quyền tư pháp}
  \\pair{Viện kiểm sát nhân dân}{Thực hành quyền công tố, kiểm sát}
\\end{gamequestion}`,
      },
      {
        type: 'fill_blank',
        label: 'Điền từ vào chỗ trống',
        count: 2,
        note: 'Hoàn thiện nguyên tắc pháp lý cốt lõi.',
        latex: `% === MÔN PHÁP LUẬT - DẠNG ĐIỀN TỪ VÀO CHỖ TRỐNG (2 câu mẫu) ===
\\begin{gamequestion}[type=fill_blank, grade=12, diff=nb, topic=Phap luat va doi song]
  Công dân đủ ___ tuổi trở lên có quyền bầu cử và đủ ___ tuổi trở lên có quyền ứng cử vào Quốc hội, Hội đồng nhân dân.
  \\blanks{18 ; 21}
\\end{gamequestion}

\\begin{gamequestion}[type=fill_blank, grade=10, diff=nb, topic=Nghia vu cong dan]
  Nước Cộng hòa xã hội chủ nghĩa Việt Nam là Nhà nước ___ xã hội chủ nghĩa của ___, do Nhân dân, vì Nhân dân.
  \\blanks{pháp quyền|phap quyen ; Nhân dân|Nhan dan|nhân dân}
\\end{gamequestion}`,
      },
    ],
  },
};

export function getGameSubjectLatexTemplate(subject: GameSubject): GameSubjectLatexTemplate {
  return TEMPLATES[subject] || TEMPLATES['Toán Học'];
}

export function buildFullSubjectLatexTemplate(subject: GameSubject): string {
  const tpl = getGameSubjectLatexTemplate(subject);
  const header = [
    `% ============================================================`,
    `% MẪU LATEX CÂU HỎI TRÒ CHƠI - MÔN: ${tpl.subject.toUpperCase()}`,
    `% Gồm ${tpl.sections.length} dạng câu hỏi · mỗi dạng 2-3 câu mẫu`,
    `% Lưu ý: Các câu hỏi này tách biệt hoàn toàn với đề thi giáo viên.`,
    `% ============================================================`,
    '',
  ].join('\n');
  return header + tpl.sections.map((s) => s.latex).join('\n\n') + '\n';
}

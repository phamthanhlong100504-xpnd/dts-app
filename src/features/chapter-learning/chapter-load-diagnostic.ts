import { DtsApiError } from '../../lib/api/http';

const messages = {
  CH01: 'Chưa xác nhận được hạng bằng đang học.',
  CH02: 'Chưa đọc được danh sách chương và tiến độ.',
  CH03: 'Bộ câu hỏi và tiến độ chưa khớp nhau.',
  CH04: 'Chưa tìm được thông tin của chương đang mở.',
  CH05: 'Chưa đọc được các câu hỏi trong chương.',
  CH06: 'Chưa đọc được danh sách đáp án đã học.',
  CH07: 'Có đáp án đã học bị trùng trong chương.',
  CH08: 'Đáp án đã học chưa khớp với lựa chọn của câu hỏi.',
  CH09: 'Tổng số câu của chương chưa khớp bộ câu hỏi hiện tại.',
  CH10: 'Vị trí học đã lưu chưa hợp lệ.',
  CH11: 'Thông tin lượt ôn đang mở đã thay đổi.',
};
type Step = keyof typeof messages;
type Summary = Record<string, string | number | boolean | null>;

/** Only bounded option labels, counts and field types may enter this summary. */
export function diagnosticOption(value: unknown): string {
  return typeof value === 'string' && /^[A-D1-4]$/iu.test(value.trim()) ? value.trim().toUpperCase() : 'OTHER';
}
export function diagnosticType(value: unknown): string {
  return value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
}

/** A failed read identifies its exact validation stage without logging a response,
 * question text, account, credential, URL or timestamp. No validation is bypassed. */
export class ChapterLoadDiagnostic {
  private step: Step = 'CH01';
  private summary: Summary = {};
  constructor(private chapterId: number, private mode: string) {}
  mark(step: Step, summary: Summary = {}) { this.step = step; this.summary = summary; }
  fail(error: unknown): never {
    const status = error instanceof DtsApiError ? error.status : undefined;
    if (process.env.NODE_ENV === 'development') {
      console.warn('[DTS_CHAPTER_LOAD_20261212_V2]', {
        code: this.step, chapter: this.chapterId, mode: this.mode,
        status: status ?? null, ...this.summary,
      });
    }
    throw new DtsApiError(`${messages[this.step]} Mã kiểm tra ${this.step}.`, status, this.step);
  }
}

import { currentStudyScope } from '../chapter-learning/question-catalog-service';
import { idOf, invalidStudy, listOf, objectOf, questionOf, textOf } from '../chapter-learning/study-contract';
import { assertStudyScope } from '../chapter-learning/study-service';
import type { StudyQuestion, StudyScope } from '../chapter-learning/study-types';
import { learnerRequest } from '../session/session-service';

export type BookmarkFilter = 'all' | 'theory' | 'signs' | 'situations' | 'critical';

export type BookmarkedQuestionRow = {
  question: StudyQuestion;
  chapterId: number;
  chapterName: string;
  selectedAnswer: string | null;
  isCorrect: boolean | null;
  bookmarkedAt: string | null;
  lastAnsweredAt: string | null;
};

export type BookmarkedOverview = {
  scope: StudyScope;
  total: number;
  questions: BookmarkedQuestionRow[];
};

const FALLBACK_CHAPTER_NAMES: Record<number, string> = {
  1: 'Chương I. Quy định chung và quy tắc giao thông đường bộ',
  2: 'Chương II. Văn hóa giao thông, đạo đức người lái xe',
  3: 'Chương III. Kỹ thuật lái xe',
  4: 'Chương IV. Cấu tạo và sửa chữa',
  5: 'Chương V. Báo hiệu đường bộ',
  6: 'Chương VI. Giải thế sa hình và kỹ năng xử lý tình huống giao thông',
};

export function isBookmarkFilter(value: unknown): value is BookmarkFilter {
  return value === 'all' || value === 'theory' || value === 'signs' || value === 'situations' || value === 'critical';
}

export function filterBookmarkedQuestions(rows: BookmarkedQuestionRow[], filter: BookmarkFilter): BookmarkedQuestionRow[] {
  if (filter === 'all') return rows;
  if (filter === 'critical') return rows.filter((row) => row.question.isCritical);
  if (filter === 'signs') return rows.filter((row) => row.chapterId === 5);
  if (filter === 'situations') return rows.filter((row) => row.chapterId === 6);
  return rows.filter((row) => row.chapterId >= 1 && row.chapterId <= 4);
}

export async function getBookmarkedOverview(licenseClass: string): Promise<BookmarkedOverview> {
  const baseScope = currentStudyScope(licenseClass);
  assertStudyScope(baseScope);
  const query = '?licenseClass=' + encodeURIComponent(baseScope.licenseClass);

  const [catalogRaw, overviewRaw] = await Promise.all([
    learnerRequest<unknown>('/api/practice/v1/questions/learning-catalog' + query),
    learnerRequest<unknown>('/api/practice/v1/questions/bookmarks/overview' + query),
  ]);

  const catalogObj = objectOf(catalogRaw);
  const bankVersion = typeof catalogObj.bankVersion === 'string' && catalogObj.bankVersion.trim()
    ? textOf(catalogObj.bankVersion)
    : 'current';
  const scope: StudyScope = { ...baseScope, bankVersion };

  const chapterNames = new Map<number, string>();
  if (Array.isArray(catalogObj.chapters)) {
    for (const entry of catalogObj.chapters) {
      const ch = objectOf(entry);
      if (typeof ch.chapterId === 'number' && typeof ch.chapterName === 'string' && ch.chapterName.trim()) {
        chapterNames.set(ch.chapterId, ch.chapterName.trim());
      }
    }
  }

  const overviewObj = objectOf(overviewRaw);
  const rawItems = listOf(overviewObj.questions ?? []);
  if (rawItems.length === 0) {
    return { scope, total: 0, questions: [] };
  }

  const parsedEntries = rawItems.map((entry) => {
    const raw = objectOf(entry);
    const questionId = idOf(raw.questionId);
    const chapterId = idOf(raw.chapterId);
    const selectedAnswer = typeof raw.selectedAnswer === 'string' && raw.selectedAnswer.trim()
      ? raw.selectedAnswer.trim().toUpperCase()
      : null;
    const isCorrect = typeof raw.isCorrect === 'boolean' ? raw.isCorrect : null;
    const bookmarkedAt = typeof raw.bookmarkedAt === 'string' ? raw.bookmarkedAt : null;
    const lastAnsweredAt = typeof raw.lastAnsweredAt === 'string' ? raw.lastAnsweredAt : null;
    return { questionId, chapterId, selectedAnswer, isCorrect, bookmarkedAt, lastAnsweredAt };
  });

  const idsParam = Array.from(new Set(parsedEntries.map((item) => item.questionId))).join(',');
  const batchRaw = await learnerRequest<unknown>(
    `/api/practice/v1/questions/batch?ids=${encodeURIComponent(idsParam)}&licenseClass=${encodeURIComponent(scope.licenseClass)}`,
  );

  const questionsById = new Map<number, StudyQuestion>();
  for (const rawQuestion of listOf(batchRaw)) {
    const question = questionOf(rawQuestion, false);
    if (questionsById.has(question.id)) invalidStudy();
    questionsById.set(question.id, question);
  }

  const rows: BookmarkedQuestionRow[] = [];
  for (const entry of parsedEntries) {
    const question = questionsById.get(entry.questionId);
    if (!question) continue;
    const chapterId = question.chapterId ?? entry.chapterId;
    rows.push({
      question,
      chapterId,
      chapterName: chapterNames.get(chapterId) ?? FALLBACK_CHAPTER_NAMES[chapterId] ?? `Chương ${chapterId}`,
      selectedAnswer: entry.selectedAnswer,
      isCorrect: entry.isCorrect,
      bookmarkedAt: entry.bookmarkedAt,
      lastAnsweredAt: entry.lastAnsweredAt,
    });
  }

  return { scope, total: rows.length, questions: rows };
}

export async function toggleQuestionBookmark(
  chapterId: number,
  questionId: number,
  licenseClass: string,
  bookmarked: boolean,
): Promise<{ chapterId: number; questionId: number; licenseClass: string; bookmarked: boolean }> {
  return learnerRequest<{ chapterId: number; questionId: number; licenseClass: string; bookmarked: boolean }>(
    `/api/practice/v1/learning/chapters/${chapterId}/bookmarks/${questionId}`,
    {
      method: 'PUT',
      body: JSON.stringify({ licenseClass, bookmarked }),
    },
  );
}

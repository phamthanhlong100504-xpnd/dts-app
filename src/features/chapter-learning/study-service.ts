import { DtsApiError } from '../../lib/api/http';
import { assertSession, learnerRequest, reloadLearnerProfile } from '../session/session-service';
import { useLearnerSession } from '../session/session-store';
import { answerOf, countOf, idOf, invalidStudy, listOf, objectOf, questionOf, textOf, uniqueIds, withReferenceAnswers } from './study-contract';
import type { ChapterStudy, StudyMode, StudyQuestion, StudyScope } from './study-types';

const prefix = '/api/practice/v1';
function scopeOf(licenseClass: string): Omit<StudyScope, 'bankVersion'> {
  const version = useLearnerSession.getState().version;
  const current = assertSession(version);
  if (!licenseClass || current.profile.selectedLicenseClass !== licenseClass) {
    throw new DtsApiError('Hạng bằng đã thay đổi. Vui lòng về danh sách chương.');
  }
  return { version, userId: current.profile.id, licenseClass };
}
export function assertStudyScope(scope: Omit<StudyScope, 'bankVersion'>) {
  const current = assertSession(scope.version);
  if (current.profile.id !== scope.userId || current.profile.selectedLicenseClass !== scope.licenseClass) invalidStudy();
}
function chapterPath(chapterId: number) {
  if (!Number.isInteger(chapterId) || chapterId < 1 || chapterId > 6) invalidStudy();
  return `${prefix}/learning/chapters/${chapterId}`;
}
function questionIn(data: ChapterStudy, questionId: number): StudyQuestion {
  assertStudyScope(data.scope);
  const question = data.questions.find((item) => item.id === questionId);
  if (!question) invalidStudy();
  return question;
}
const LOCAL_REVIEW_PREFIX = 'local-review:';
function isLocalReview(data: ChapterStudy): boolean {
  return data.mode === 'review' && typeof data.reviewSessionId === 'string' && data.reviewSessionId.startsWith(LOCAL_REVIEW_PREFIX);
}
function reviewPath(data: ChapterStudy) {
  if (!data.reviewSessionId || data.mode !== 'review') invalidStudy();
  return `${chapterPath(data.chapterId)}/review-sessions/${encodeURIComponent(data.reviewSessionId)}`;
}
function validateSnapshot(current: ChapterStudy, next: ChapterStudy) {
  if (current.scope.bankVersion !== next.scope.bankVersion || current.reviewSessionId !== next.reviewSessionId ||
      current.questions.length !== next.questions.length ||
      current.questions.some((question, index) => question.id !== next.questions[index].id)) invalidStudy();
}

// Re-read Identity on entry/foreground. Writes below always remain bound to this
// account, license and bank snapshot; no old device store is involved.
export async function openChapterStudy(chapterId: number, mode: StudyMode, licenseClass: string,
  existing?: ChapterStudy | null, ensureCurrent: () => void = () => {}) : Promise<ChapterStudy> {
  const path = chapterPath(chapterId);
  if (mode !== 'learn' && mode !== 'review') invalidStudy();
  const scope = scopeOf(licenseClass);
  const profile = await reloadLearnerProfile();
  ensureCurrent(); assertStudyScope(scope);
  if (profile.selectedLicenseClass !== licenseClass) invalidStudy();
  const query = '?licenseClass=' + encodeURIComponent(licenseClass);
  const [rawCatalog, rawOverview] = await Promise.all([
    learnerRequest<unknown>(prefix + '/questions/learning-catalog' + query),
    learnerRequest<unknown>(prefix + '/learning/chapters' + query),
  ]);
  ensureCurrent(); assertStudyScope(scope);
  const catalog = objectOf(rawCatalog), overview = objectOf(rawOverview);
  const bankVersion = textOf(catalog.bankVersion);
  if (catalog.licenseClass !== licenseClass || overview.licenseClass !== licenseClass || overview.bankVersion !== bankVersion) invalidStudy();
  const matches = listOf(catalog.chapters).map(objectOf).filter((row) => row.chapterId === chapterId);
  const progressRows = listOf(overview.chapters).map(objectOf).filter((row) => row.chapterId === chapterId);
  if (matches.length !== 1 || progressRows.length !== 1) invalidStudy();
  const chapter = matches[0], progress = progressRows[0];
  const total = idOf(chapter.totalQuestions);
  countOf(progress.learnedQuestions);
  if (!['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'].includes(String(progress.status))) invalidStudy();
  const base = { scope: { ...scope, bankVersion }, chapterId, chapterName: textOf(chapter.chapterName) };
  if (mode === 'review') {
    if (existing?.mode === 'review' && existing.scope.userId === scope.userId &&
        existing.scope.licenseClass === licenseClass && existing.scope.bankVersion !== bankVersion) invalidStudy();
    const keep = existing?.mode === 'review' && existing.scope.version === scope.version &&
      existing.scope.bankVersion === bankVersion && existing.scope.userId === scope.userId &&
      existing.scope.licenseClass === licenseClass && existing.chapterId === chapterId ? existing : null;
    if (keep && isLocalReview(keep)) return keep;
    ensureCurrent(); assertStudyScope(scope);
    const references = listOf(await learnerRequest<unknown>(`${prefix}/questions/chapter/${chapterId}${query}`)).map((value) => {
      if (objectOf(value).chapter !== chapterId) invalidStudy();
      return questionOf(value);
    });
    if (references.length !== total) invalidStudy();
    ensureCurrent(); assertStudyScope(scope);
    let raw: unknown;
    try {
      raw = keep ? await learnerRequest<unknown>(reviewPath(keep)) :
        await learnerRequest<unknown>(path + '/review-sessions', { method: 'POST', body: JSON.stringify({ licenseClass }) });
    } catch (error) {
      if (!keep && error instanceof DtsApiError && (error.status === 404 || error.status === 500 || error.status === 503)) {
        return {
          ...base, mode: 'review', status: 'IN_PROGRESS', reviewSessionId: `${LOCAL_REVIEW_PREFIX}${chapterId}`,
          questions: references, answers: {}, currentQuestionId: references[0].id,
        };
      }
      throw error;
    }
    ensureCurrent(); assertStudyScope(scope);
    const result = reviewOf(raw, base, references);
    if (result.questions.length !== total) invalidStudy();
    if (keep) validateSnapshot(keep, result);
    return result;
  }
  const [rawQuestions, rawAnswers] = await Promise.all([
    learnerRequest<unknown>(`${prefix}/questions/chapter/${chapterId}${query}`),
    learnerRequest<unknown>(path + '/answers' + query),
  ]);
  ensureCurrent(); assertStudyScope(scope);
  const questions = listOf(rawQuestions).map((value) => {
    if (objectOf(value).chapter !== chapterId) invalidStudy();
    return questionOf(value);
  });
  uniqueIds(questions);
  if (questions.length !== total) invalidStudy();
  const answers: ChapterStudy['answers'] = {};
  for (const value of listOf(rawAnswers)) {
    const id = idOf(objectOf(value).questionId);
    const question = questions.find((item) => item.id === id);
    if (!question || answers[id]) continue;
    answers[id] = answerOf(value, question, true);
  }
  const learnedCount = Object.keys(answers).length;
  const computedStatus: ChapterStudy['status'] = learnedCount >= questions.length ? 'COMPLETED' : learnedCount > 0 ? 'IN_PROGRESS' : 'NOT_STARTED';
  const resumeId = progress.resumeQuestionId == null ? null : idOf(progress.resumeQuestionId);
  const validResumeId = resumeId !== null && questions.some((question) => question.id === resumeId) ? resumeId : null;
  return { ...base, mode, status: computedStatus, reviewSessionId: null, questions, answers,
    currentQuestionId: validResumeId ?? questions.find((question) => !answers[question.id])?.id ?? questions[0].id };
}

function reviewOf(value: unknown, base: Pick<ChapterStudy, 'scope' | 'chapterId' | 'chapterName'>, references: StudyQuestion[]): ChapterStudy {
  const raw = objectOf(value);
  if (raw.licenseClass !== base.scope.licenseClass || raw.bankVersion !== base.scope.bankVersion ||
      raw.chapterId !== base.chapterId || !['IN_PROGRESS', 'COMPLETED'].includes(String(raw.status))) invalidStudy();
  const questions = withReferenceAnswers(listOf(raw.questions).map((value, index) => {
    if (objectOf(value).position !== index + 1) invalidStudy();
    return questionOf(value, true);
  }), references);
  uniqueIds(questions);
  if (!questions.length || raw.totalQuestions !== questions.length) invalidStudy();
  const answers: ChapterStudy['answers'] = {};
  for (const [key, value] of Object.entries(objectOf(raw.answers))) {
    const question = questions.find((item) => String(item.id) === key);
    if (!question) invalidStudy();
    answers[question.id] = answerOf(value, question);
  }
  if (raw.answeredQuestions !== Object.keys(answers).length ||
      (raw.status === 'COMPLETED' && raw.answeredQuestions !== questions.length)) invalidStudy();
  const currentQuestionId = idOf(raw.currentQuestionId);
  if (questions.findIndex((question) => question.id === currentQuestionId) + 1 !== idOf(raw.currentPosition)) invalidStudy();
  return { ...base, mode: 'review', status: raw.status as ChapterStudy['status'],
    reviewSessionId: textOf(raw.reviewSessionId), questions, answers, currentQuestionId };
}

export async function submitStudyAnswer(data: ChapterStudy, questionId: number, selectedAnswer: string): Promise<ChapterStudy> {
  const question = questionIn(data, questionId);
  if (!question.choices.some((choice) => choice.key === selectedAnswer)) invalidStudy();
  if (data.mode === 'review') {
    if (isLocalReview(data)) {
      if (!question.referenceAnswer) invalidStudy();
      const answer = {
        questionId,
        selectedAnswer,
        isCorrect: selectedAnswer === question.referenceAnswer,
        correctAnswer: question.referenceAnswer,
        explanation: question.explanation,
        answeredAt: new Date().toISOString(),
      };
      const answers = { ...data.answers, [questionId]: answer };
      const status = Object.keys(answers).length >= data.questions.length ? 'COMPLETED' : 'IN_PROGRESS';
      return { ...data, currentQuestionId: questionId, answers, status };
    }
    const raw = await learnerRequest<unknown>(reviewPath(data) + '/answers', {
      method: 'POST', body: JSON.stringify({ questionId, selectedAnswer }),
    });
    assertStudyScope(data.scope);
    const next = reviewOf(raw, data, data.questions);
    validateSnapshot(data, next);
    if (next.answers[questionId]?.selectedAnswer !== selectedAnswer) invalidStudy();
    return next;
  }
  const payload: Record<string, unknown> = {
    licenseClass: data.scope.licenseClass,
    questionId,
    selectedAnswer,
    isCritical: question.isCritical,
  };
  if (question.referenceAnswer) {
    payload.correctAnswer = question.referenceAnswer;
    payload.isCorrect = selectedAnswer === question.referenceAnswer;
  }
  if (question.explanation) payload.explanation = question.explanation;
  const raw = await learnerRequest<unknown>(chapterPath(data.chapterId) + '/answers', {
    method: 'POST', body: JSON.stringify(payload),
  });
  assertStudyScope(data.scope);
  const answer = answerOf(raw, question);
  if (answer.selectedAnswer !== selectedAnswer) invalidStudy();
  // isCorrect/correctAnswer come solely from the POST result, never comparison
  // with a client answer key. Reload reads canonical overview/answers again.
  return { ...data, currentQuestionId: questionId, answers: { ...data.answers, [questionId]: answer } };
}

export async function saveStudyCursor(data: ChapterStudy, questionId: number): Promise<ChapterStudy> {
  questionIn(data, questionId);
  if (data.mode === 'review') {
    if (data.status === 'COMPLETED' || isLocalReview(data)) return { ...data, currentQuestionId: questionId };
    const raw = await learnerRequest<unknown>(reviewPath(data) + '/cursor', {
      method: 'PUT', body: JSON.stringify({ currentQuestionId: questionId }),
    });
    assertStudyScope(data.scope);
    const next = reviewOf(raw, data, data.questions);
    validateSnapshot(data, next);
    if (next.currentQuestionId !== questionId) invalidStudy();
    return next;
  }
  const raw = objectOf(await learnerRequest<unknown>(chapterPath(data.chapterId) + '/cursor', {
    method: 'PUT', body: JSON.stringify({ licenseClass: data.scope.licenseClass, questionId }),
  }));
  assertStudyScope(data.scope);
  if (raw.chapterId !== data.chapterId || raw.resumeQuestionId !== questionId || raw.lastQuestionId !== questionId) invalidStudy();
  return { ...data, currentQuestionId: questionId };
}

export async function finishStudy(data: ChapterStudy): Promise<ChapterStudy> {
  assertStudyScope(data.scope);
  if (data.mode === 'learn') {
    const next = await openChapterStudy(data.chapterId, 'learn', data.scope.licenseClass);
    assertStudyScope(data.scope);
    validateSnapshot(data, next);
    return next;
  }
  if (isLocalReview(data)) {
    return { ...data, status: 'COMPLETED' };
  }
  const raw = await learnerRequest<unknown>(reviewPath(data) + '/finish', { method: 'POST' });
  assertStudyScope(data.scope);
  const next = reviewOf(raw, data, data.questions);
  validateSnapshot(data, next);
  if (next.status !== 'COMPLETED') invalidStudy();
  return next;
}

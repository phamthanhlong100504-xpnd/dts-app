import { DtsApiError } from '../../lib/api/http';
import { assertSession, learnerRequest, reloadLearnerProfile } from '../session/session-service';
import { useLearnerSession } from '../session/session-store';
import { answerOf, countOf, idOf, invalidStudy, listOf, objectOf, questionOf, textOf, uniqueIds } from './study-contract';
import type { ChapterStudy, StudyMode, StudyQuestion, StudyScope } from './study-types';
import { ChapterLoadDiagnostic, diagnosticOption, diagnosticType } from './chapter-load-diagnostic';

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
  return `/api/progress/v1/learning/chapters/${chapterId}`;
}
function questionIn(data: ChapterStudy, questionId: number): StudyQuestion {
  assertStudyScope(data.scope);
  const question = data.questions.find((item) => item.id === questionId);
  if (!question) invalidStudy();
  return question;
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
  const diagnostic = new ChapterLoadDiagnostic(chapterId, mode);
  try { return await readChapterStudy(chapterId, mode, licenseClass, existing, ensureCurrent, diagnostic); }
  catch (error) { return diagnostic.fail(error); }
}

async function readChapterStudy(chapterId: number, mode: StudyMode, licenseClass: string,
  existing: ChapterStudy | null | undefined, ensureCurrent: () => void, diagnostic: ChapterLoadDiagnostic): Promise<ChapterStudy> {
  const path = chapterPath(chapterId);
  if (mode !== 'learn' && mode !== 'review') invalidStudy();
  const scope = scopeOf(licenseClass);
  const profile = await reloadLearnerProfile();
  ensureCurrent(); assertStudyScope(scope);
  if (profile.selectedLicenseClass !== licenseClass) invalidStudy();
  const query = '?licenseClass=' + encodeURIComponent(licenseClass);
  diagnostic.mark('CH02');
  const [rawCatalog, rawOverview] = await Promise.all([
    learnerRequest<unknown>(prefix + '/questions/learning-catalog' + query),
    learnerRequest<unknown>('/api/progress/v1/learning/chapters' + query),
  ]);
  ensureCurrent(); assertStudyScope(scope);
  const catalog = objectOf(rawCatalog), overview = objectOf(rawOverview);
  const bankVersion = textOf(catalog.bankVersion);
  diagnostic.mark('CH03', { catalogLicenseMatches: catalog.licenseClass === licenseClass,
    progressLicenseMatches: overview.licenseClass === licenseClass, bankMatches: overview.bankVersion === bankVersion });
  if (catalog.licenseClass !== licenseClass || overview.licenseClass !== licenseClass || overview.bankVersion !== bankVersion) invalidStudy();
  diagnostic.mark('CH04');
  const matches = listOf(catalog.chapters).map(objectOf).filter((row) => row.chapterId === chapterId);
  const progressRows = listOf(overview.chapters).map(objectOf).filter((row) => row.chapterId === chapterId);
  if (matches.length !== 1 || progressRows.length !== 1) invalidStudy();
  const chapter = matches[0], progress = progressRows[0];
  const total = idOf(chapter.totalQuestions);
  countOf(progress.learnedQuestions);
  if (!['NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'].includes(String(progress.status))) invalidStudy();
  const base = { scope: { ...scope, bankVersion }, chapterId, chapterName: textOf(chapter.chapterName) };
  if (mode === 'review') {
    const keep = existing?.mode === 'review' && existing.scope.version === scope.version &&
      existing.scope.bankVersion === bankVersion && existing.scope.userId === scope.userId &&
      existing.scope.licenseClass === licenseClass && existing.chapterId === chapterId ? existing : null;
    ensureCurrent(); assertStudyScope(scope);
    diagnostic.mark('CH05');
    const questions = listOf(await learnerRequest<unknown>(`${prefix}/questions/chapter/${chapterId}${query}`)).map((value) => {
      if (objectOf(value).chapter !== chapterId) invalidStudy();
      return questionOf(value);
    });
    uniqueIds(questions);
    if (questions.length !== total) invalidStudy();
    diagnostic.mark('CH11');
    if (keep && (keep.questions.length !== questions.length ||
        keep.questions.some((question, index) => question.id !== questions[index].id))) invalidStudy();
    return {
      ...base,
      mode: 'review',
      status: keep?.status ?? 'IN_PROGRESS',
      reviewSessionId: null,
      questions,
      answers: keep?.answers ?? {},
      currentQuestionId: keep && questions.some((item) => item.id === keep.currentQuestionId)
        ? keep.currentQuestionId
        : questions[0].id,
    };
  }
  diagnostic.mark('CH05');
  const [rawQuestions, rawAnswers] = await Promise.all([
    learnerRequest<unknown>(`${prefix}/questions/chapter/${chapterId}${query}`).catch((error) => { diagnostic.mark('CH05'); throw error; }),
    learnerRequest<unknown>(path + '/answers' + query).catch((error) => { diagnostic.mark('CH06'); throw error; }),
  ]);
  ensureCurrent(); assertStudyScope(scope);
  const questions = listOf(rawQuestions).map((value) => {
    if (objectOf(value).chapter !== chapterId) invalidStudy();
    return questionOf(value);
  });
  uniqueIds(questions);
  diagnostic.mark('CH05', { expectedQuestions: total, loadedQuestions: questions.length });
  if (questions.length !== total) invalidStudy();
  const answers: ChapterStudy['answers'] = {};
  diagnostic.mark('CH06', { answersType: diagnosticType(rawAnswers) });
  for (const value of listOf(rawAnswers)) {
    diagnostic.mark('CH06');
    const raw = objectOf(value);
    diagnostic.mark('CH06', { questionIdType: diagnosticType(raw.questionId) });
    const id = idOf(raw.questionId);
    const question = questions.find((item) => item.id === id);
    // Match the web's projection onto the current chapter. Progress can retain
    // answers for questions no longer in this set; never attach them by index,
    // source number or an offset, and never let them prevent opening the chapter.
    if (!question) continue;
    diagnostic.mark('CH07', { questionId: id, inCurrentChapter: !!question, duplicateAnswer: !!answers[id] });
    if (answers[id]) invalidStudy();
    const selected = typeof raw.selectedAnswer === 'string' ? raw.selectedAnswer.trim().toUpperCase() : null;
    diagnostic.mark('CH08', { questionId: id, selectedOption: diagnosticOption(raw.selectedAnswer),
      availableOptions: question.choices.map((choice) => diagnosticOption(choice.key)).join('|'),
      selectedMatches: question.choices.some((choice) => choice.key === selected),
      verdictType: diagnosticType(raw.isCorrect), lastAnsweredAtType: diagnosticType(raw.lastAnsweredAt),
      learnedAtType: diagnosticType(raw.learnedAt) });
    answers[id] = answerOf(value, question, true);
  }
  const learnedCount = Object.keys(answers).length;
  diagnostic.mark('CH09', { savedAnswers: learnedCount,
    progressLearned: typeof progress.learnedQuestions === 'number' ? progress.learnedQuestions : -1,
    progressTotal: typeof progress.totalQuestions === 'number' ? progress.totalQuestions : -1,
    currentQuestions: questions.length });
  // The summary can include unmatched history or lag the answers GET. Only
  // matched server answers supply feedback; the rollup must not block reading.
  if (progress.totalQuestions !== questions.length) invalidStudy();
  const computedStatus = progress.status as ChapterStudy['status'];
  diagnostic.mark('CH10', { cursorType: diagnosticType(progress.resumeQuestionId),
    cursor: typeof progress.resumeQuestionId === 'number' ? progress.resumeQuestionId : null });
  const resumeId = progress.resumeQuestionId == null ? null : idOf(progress.resumeQuestionId);
  const validResumeId = resumeId !== null && questions.some((question) => question.id === resumeId) ? resumeId : null;
  return { ...base, mode, status: computedStatus, reviewSessionId: null, questions, answers,
    currentQuestionId: validResumeId ?? questions.find((question) => !answers[question.id])?.id ?? questions[0].id };
}

export async function submitStudyAnswer(data: ChapterStudy, questionId: number, selectedAnswer: string): Promise<ChapterStudy> {
  const question = questionIn(data, questionId);
  if (!question.choices.some((choice) => choice.key === selectedAnswer)) invalidStudy();
  if (data.mode === 'review') {
    if (data.status === 'COMPLETED' || !question.referenceAnswer) invalidStudy();
    const isCorrect = selectedAnswer === question.referenceAnswer;
    const answer = {
      questionId,
      selectedAnswer,
      isCorrect,
      correctAnswer: question.referenceAnswer,
      explanation: question.explanation,
      answeredAt: new Date().toISOString(),
    };
    return { ...data, currentQuestionId: questionId, answers: { ...data.answers, [questionId]: answer } };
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
    return { ...data, currentQuestionId: questionId };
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
  return { ...data, status: 'COMPLETED' };
}

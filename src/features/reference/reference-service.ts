import { learnerRequest } from '../session/session-service';
import { useLearnerSession } from '../session/session-store';
import { currentStudyScope } from '../chapter-learning/question-catalog-service';
import { assertStudyScope } from '../chapter-learning/study-service';
import { countOf, idOf, invalidStudy, listOf, objectOf, textOf } from '../chapter-learning/study-contract';
import { resolveQuestionImage } from '../chapter-learning/question-image-service';
export type Sign = { id: string; code: string; name: string; groupCode: string; groupName: string; mediaFileId: string; meaning: string; memoryTip: string | null };
type SignGroup = { code: string; name: string; total: number };
const DEFAULT_SIGN_GROUPS: { code: string; name: string }[] = [
  { code: 'cam', name: 'Biển cấm' },
  { code: 'nguy_hiem', name: 'Biển nguy hiểm' },
  { code: 'hieu_lenh', name: 'Biển hiệu lệnh' },
  { code: 'chi_dan', name: 'Biển chỉ dẫn' },
  { code: 'phu', name: 'Biển phụ' },
];
let cachedSignGroups: { key: string; groups: SignGroup[] } | null = null;

function unwrapEnvelope(raw: Record<string, unknown>): Record<string, unknown> {
  if (raw.success === true && Object.prototype.hasOwnProperty.call(raw, 'data') && raw.data != null) {
    return objectOf(raw.data);
  }
  return raw;
}
function signOf(value: unknown): Sign {
  const s = objectOf(value);
  const groupCode = textOf(s.groupCode ?? s.category);
  const groupName = textOf(s.groupName ?? s.categoryName);
  const mediaFileId = typeof s.mediaFileId === 'string' ? s.mediaFileId.trim() : '';
  const tipRaw = s.memoryTip ?? s.quickTip;
  return {
    id: textOf(s.id),
    code: textOf(s.code),
    name: textOf(s.name),
    groupCode,
    groupName,
    mediaFileId,
    meaning: typeof s.meaning === 'string' && s.meaning.trim() ? s.meaning : textOf(s.name),
    memoryTip: typeof tipRaw === 'string' && tipRaw.trim() ? tipRaw : null,
  };
}
function scope() { const license = useLearnerSession.getState().session?.profile.selectedLicenseClass; if (!license) invalidStudy(); return currentStudyScope(license); }

async function loadPlainSignGroups(scopeKey: string): Promise<SignGroup[]> {
  if (cachedSignGroups?.key === scopeKey) return cachedSignGroups.groups;
  const groups = await Promise.all(DEFAULT_SIGN_GROUPS.map(async (g) => {
    const params = new URLSearchParams({ page: '0', size: '1', group: g.code });
    const raw = objectOf(await learnerRequest('/api/content-builder/v1/traffic-signs?' + params, {}, 'plain'));
    const data = unwrapEnvelope(raw);
    const items = listOf(data.content ?? data.items);
    const first = items[0] ? objectOf(items[0]) : null;
    const name = first && typeof first.categoryName === 'string' && first.categoryName.trim() ? first.categoryName : g.name;
    return { code: g.code, name, total: countOf(data.totalElements) };
  }));
  cachedSignGroups = { key: scopeKey, groups };
  return groups;
}

export async function getSigns(group: string, query: string, page: number) {
  const current = scope(); if (!Number.isSafeInteger(page) || page < 0) invalidStudy();
  const params = new URLSearchParams({ page: String(page), size: '20' }); if (group) params.set('group', group); if (query.trim()) params.set('q', query.trim());
  const raw = unwrapEnvelope(objectOf(await learnerRequest('/api/content-builder/v1/traffic-signs?' + params, {}, 'plain'))); assertStudyScope(current);
  const rawList = raw.items ?? raw.content;
  const items = listOf(rawList).map(signOf), total = countOf(raw.totalElements), pages = countOf(raw.totalPages);
  const pageNumber = raw.pageNumber ?? raw.page ?? raw.number;
  const pageSize = raw.pageSize ?? raw.size;
  if (pageNumber !== page || pageSize !== 20 || items.length > 20 || new Set(items.map((s) => s.id)).size !== items.length || pages !== Math.ceil(total / 20) || group && items.some((s) => s.groupCode !== group)) invalidStudy();
  const groups = Array.isArray(raw.groups)
    ? listOf(raw.groups).map((value) => { const g = objectOf(value); return { code: textOf(g.groupCode), name: textOf(g.groupName), total: countOf(g.totalElements) }; })
    : await loadPlainSignGroups(`${current.version}:${current.userId}`);
  assertStudyScope(current);
  const firstRaw = Array.isArray(rawList) && rawList[0] ? objectOf(rawList[0]) : null;
  const bankVersion = typeof raw.bankVersion === 'string' && raw.bankVersion ? raw.bankVersion :
    (firstRaw && typeof firstRaw.bankVersion === 'string' && firstRaw.bankVersion ? firstRaw.bankVersion : 'dts-traffic-signs-v1');
  return { items, total, pages, groups, page, bankVersion };
}
export async function getSign(id: string) {
  const current = scope();
  const raw = unwrapEnvelope(objectOf(await learnerRequest('/api/content-builder/v1/traffic-signs/' + encodeURIComponent(id), {}, 'plain')));
  assertStudyScope(current);
  const value = signOf(raw);
  if (value.id !== id) invalidStudy();
  return value;
}
export async function getMediaImage(id: string) {
  if (!id) invalidStudy();
  const current = scope();
  const raw = objectOf(await learnerRequest('/api/v1/media/' + encodeURIComponent(id), {}, 'plain'));
  assertStudyScope(current);
  if (raw.mediaId !== id || raw.status !== 'READY' || raw.mediaType !== 'IMAGE') invalidStudy();
  return resolveQuestionImage(textOf(raw.url));
}
export type Tip = { id: string; title: string; quickRule: string; explanation: string };
export async function getTips() {
  const current = scope();
  const first = unwrapEnvelope(objectOf(await learnerRequest('/api/content-builder/v1/memory-tips?bankVersion=dts-2026-600-v1&page=0&size=100', {}, 'plain')));
  assertStudyScope(current);
  const allRaw = [...listOf(first.items ?? first.content)];
  const totalPages = typeof first.totalPages === 'number' && Number.isSafeInteger(first.totalPages) ? first.totalPages : 1;
  for (let p = 1; p < totalPages; p++) {
    const next = unwrapEnvelope(objectOf(await learnerRequest(`/api/content-builder/v1/memory-tips?bankVersion=dts-2026-600-v1&page=${p}&size=100`, {}, 'plain')));
    assertStudyScope(current);
    allRaw.push(...listOf(next.items ?? next.content));
  }
  const items: Tip[] = allRaw.map((value) => {
    const t = objectOf(value);
    idOf(t.sourceTipId ?? t.sourceId);
    return { id: textOf(t.id), title: textOf(t.title), quickRule: textOf(t.quickRule), explanation: textOf(t.explanation) };
  });
  if (items.length !== countOf(first.totalElements) || new Set(items.map((t) => t.id)).size !== items.length) invalidStudy();
  return items;
}

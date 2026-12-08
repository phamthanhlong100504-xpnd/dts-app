import { DtsApiError, gatewayUrl, resolveEndpoint } from '../../lib/api/http';
import { learnerRequest } from '../session/session-service';
import { objectOf, textOf } from './study-contract';
import { assertStudyScope } from './study-service';
import type { StudyQuestion, StudyScope } from './study-types';
import questionMediaMap from '../../lib/question-media-map.json';

const publishedQuestionImages: Readonly<Record<string, string>> = questionMediaMap;

function publishedImageUrl(key: string | null | undefined): string | null {
  if (!key || !Object.prototype.hasOwnProperty.call(publishedQuestionImages, key)) return null;
  const path = publishedQuestionImages[key];
  // This is the same explicit, public image mapping used by the web client.
  // Never derive filenames from database IDs or rewrite a signed URL.
  if (!/^\/question-images\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp)$/u.test(path)) {
    throw new DtsApiError('Địa chỉ ảnh câu hỏi chưa hợp lệ.');
  }
  return resolveEndpoint(path);
}

export function resolveQuestionImage(value: string): string {
  const raw = value.trim();
  if (!raw || raw.startsWith('//')) throw new DtsApiError('Địa chỉ ảnh không hợp lệ.');
  const url = new URL(raw, gatewayUrl() + '/');
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new DtsApiError('Địa chỉ ảnh không hợp lệ.');
  }
  // Current bank images are served publicly by Practice through Gateway.
  // Rebase this known path only; signed Media/CDN URLs must remain intact.
  if (url.pathname.startsWith('/question-images/')) return resolveEndpoint(url.pathname + url.search);
  if (['localhost', '127.0.0.1', '[::1]', 'minio', 'dts-media'].includes(url.hostname)) {
    throw new DtsApiError('Máy chủ trả địa chỉ ảnh nội bộ mà điện thoại không truy cập được.');
  }
  return url.toString();
}

function imageRecord(value: unknown): Record<string, unknown> {
  const raw = objectOf(value);
  return raw.success === true ? objectOf(raw.data) : raw;
}

async function questionMediaUrl(mediaId: string, scope: StudyScope): Promise<string> {
  assertStudyScope(scope);
  let metadata: Record<string, unknown>;
  try {
    metadata = imageRecord(await learnerRequest<unknown>(
      '/api/v1/media/' + encodeURIComponent(mediaId), {}, 'plain',
    ));
  } catch (error) {
    assertStudyScope(scope);
    if (!(error instanceof DtsApiError) || error.status !== 403) throw error;
    // Practice proves that this image belongs to published learner content.
    // The ticket is consumed by Media only; it never goes to storage or logs.
    const proof = objectOf(await learnerRequest<unknown>(
      '/api/practice/v1/questions/published-image-tickets/' + encodeURIComponent(mediaId),
    ));
    assertStudyScope(scope);
    metadata = imageRecord(await learnerRequest<unknown>('/api/v1/media/published-question-image', {
      method: 'POST', body: JSON.stringify({ mediaId, ticket: textOf(proof.ticket) }),
    }, 'plain'));
    assertStudyScope(scope);
    if ((metadata.mediaId != null && metadata.mediaId !== mediaId) ||
      (metadata.status != null && metadata.status !== 'READY') ||
      (metadata.mediaType != null && metadata.mediaType !== 'IMAGE')) {
      throw new DtsApiError('Ảnh câu hỏi chưa sẵn sàng.');
    }
    return resolveQuestionImage(textOf(metadata.url));
  }
  assertStudyScope(scope);
  if (metadata.mediaId !== mediaId || metadata.status !== 'READY' || metadata.mediaType !== 'IMAGE') {
    throw new DtsApiError('Ảnh câu hỏi chưa sẵn sàng.');
  }
  return resolveQuestionImage(textOf(metadata.url));
}

export async function getQuestionImage(question: StudyQuestion, scope: StudyScope): Promise<string | null> {
  assertStudyScope(scope);
  const published = publishedImageUrl(question.mediaFileId) ?? publishedImageUrl(question.imageUrl);
  if (published) return published;
  // Ask Media for a fresh URL before considering a possibly expired bank URL.
  if (question.mediaFileId) return questionMediaUrl(question.mediaFileId, scope);
  if (!question.imageUrl) return null;
  const url = resolveQuestionImage(question.imageUrl);
  const parsed = new URL(url);
  const mediaId = parsed.pathname.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/iu)?.[0];
  if (mediaId && parsed.searchParams.has('X-Amz-Signature')) {
    return publishedImageUrl(mediaId) ?? questionMediaUrl(mediaId, scope);
  }
  return url;
}

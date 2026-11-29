export class DtsApiError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string) {
    super(message);
    this.name = 'DtsApiError';
  }
}

function sanitizeOrigin(raw: string | undefined): string | null {
  const configured = raw?.trim();
  if (!configured) return null;
  if (!/^https?:\/\/[^/\s]+\/?$/.test(configured)) {
    throw new DtsApiError('Chưa cấu hình địa chỉ kết nối DTS hợp lệ.');
  }
  const url = new URL(configured);
  if (url.username || url.password || url.search || url.hash) {
    throw new DtsApiError('Địa chỉ DTS không được chứa tài khoản hoặc tham số.');
  }
  return configured.replace(/\/$/, '');
}

export function gatewayUrl(): string {
  const origin = sanitizeOrigin(process.env.EXPO_PUBLIC_DTS_API_URL);
  if (!origin) {
    throw new DtsApiError('Chưa cấu hình địa chỉ kết nối DTS hợp lệ.');
  }
  return origin;
}

/** Resolves a request path to a service override when configured, otherwise the Gateway. */
export function resolveEndpoint(path: string): string {
  const wrongOrigin = sanitizeOrigin(process.env.EXPO_PUBLIC_DTS_WRONG_URL);
  if (wrongOrigin && /^\/api\/practice\/v1\/questions\/wrong(?:\/overview)?(?:\?|$)/.test(path)) {
    return wrongOrigin + path.replace(/^\/api\/practice/, '/api');
  }
  const identityOrigin = sanitizeOrigin(process.env.EXPO_PUBLIC_DTS_IDENTITY_URL);
  if (identityOrigin && /^\/api\/v1\/(?:auth|users)(?:\/|$|\?)/.test(path)) {
    return identityOrigin + path;
  }
  const mediaOrigin = sanitizeOrigin(process.env.EXPO_PUBLIC_DTS_MEDIA_URL);
  if (mediaOrigin && /^\/api\/v1\/media(?:\/|$|\?)/.test(path)) {
    return mediaOrigin + path;
  }
  const practiceOrigin = sanitizeOrigin(process.env.EXPO_PUBLIC_DTS_PRACTICE_URL);
  if (practiceOrigin && (path.startsWith('/api/practice/') || path.startsWith('/question-images/'))) {
    return practiceOrigin + (path.startsWith('/api/practice/') ? path.replace(/^\/api\/practice/, '/api') : path);
  }
  const resultOrigin = sanitizeOrigin(process.env.EXPO_PUBLIC_DTS_RESULT_URL);
  if (resultOrigin && path.startsWith('/api/result/')) {
    return resultOrigin + path.replace(/^\/api\/result/, '');
  }
  return gatewayUrl() + path;
}

export async function envelopeRequest<T>(path: string, options: RequestInit = {}, format: 'envelope' | 'plain' | 'ack' = 'envelope'): Promise<T> {
  if (!path.startsWith('/api/')) throw new DtsApiError('Đường dẫn DTS không hợp lệ.');
  const targetUrl = resolveEndpoint(path);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(targetUrl, {
      ...options,
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
    const trace = response.headers.get('X-Trace-Id') || response.headers.get('X-Request-ID');
    const raw = await response.text();
    let body: { success?: boolean; data?: T; message?: string; errorCode?: string; traceId?: string };
    try { body = JSON.parse(raw); }
    catch { throw new DtsApiError(`Không đọc được phản hồi DTS (HTTP ${response.status}${trace ? ` · ${trace}` : ''}).`, response.status); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new DtsApiError('Phản hồi DTS không đúng định dạng.', response.status);
    }
    if (!response.ok || body.success === false) {
      const id = body.traceId || trace;
      throw new DtsApiError(`${body.message || 'Không thực hiện được yêu cầu.'} (HTTP ${response.status}${id ? ` · ${id}` : ''})`, response.status, body.errorCode);
    }
    if (format === 'plain') return body as T;
    // Identity omits null data for Void responses (@JsonInclude NON_NULL).
    // Only explicit no-data commands may accept this; reads still require data.
    if (format === 'ack') {
      if (body.success !== true || (Object.prototype.hasOwnProperty.call(body, 'data') && body.data !== null)) {
        throw new DtsApiError('Phản hồi xác nhận DTS không đúng định dạng.', response.status);
      }
      return undefined as T;
    }
    if (!Object.prototype.hasOwnProperty.call(body, 'data')) throw new DtsApiError('Phản hồi DTS thiếu dữ liệu.', response.status);
    return body.data as T;
  } catch (error) {
    if (error instanceof DtsApiError) throw error;
    throw new DtsApiError('Không kết nối được DTS. Kiểm tra Wi-Fi và địa chỉ máy chủ.');
  } finally {
    clearTimeout(timeout);
  }
}

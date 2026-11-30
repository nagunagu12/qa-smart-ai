// An explicitly empty VITE_API_BASE_URL means "same origin" (for example a Vercel /api rewrite).
export const apiBaseUrl = (
  import.meta.env.VITE_API_BASE_URL ?? 'http://127.0.0.1:8000'
).replace(/\/+$/, '');

const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
let csrfToken = '';
let unauthorizedHandler: (() => void) | null = null;

/** Set by the auth provider after sign-in; sent with every state-changing request. */
export function setCsrfToken(token: string) {
  csrfToken = token;
}

/** Called when a protected request reports that the session has ended. */
export function setUnauthorizedHandler(handler: (() => void) | null) {
  unauthorizedHandler = handler;
}

/** fetch() for the QA Smart AI API: sends the session cookie and the CSRF token. */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const method = (init.method ?? 'GET').toUpperCase();
  const headers = new Headers(init.headers);
  if (UNSAFE_METHODS.has(method) && csrfToken) headers.set('X-CSRF-Token', csrfToken);
  const response = await bufferBody(await fetch(input, { ...init, headers, credentials: 'include' }));
  if (response?.status === 401 && unauthorizedHandler && !input.includes('/api/v1/auth/')) {
    unauthorizedHandler();
  }
  return response;
}

const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);

/**
 * Reads the whole body now and returns an equivalent Response. API responses are `no-store`;
 * browsers keep such a request open until its body is read, and the app often ignores bodies
 * (a 401 check, a successful save). Left unread they hold HTTP/1.1 connections (6 per host) and
 * can stall later requests. Responses here are small JSON or CSV, so buffering is cheap.
 */
async function bufferBody(response: Response): Promise<Response> {
  if (!response || typeof response.arrayBuffer !== 'function' || !(response instanceof Response)) return response;
  const body = NULL_BODY_STATUSES.has(response.status) ? null : await response.arrayBuffer();
  return new Response(body, { status: response.status, statusText: response.statusText, headers: response.headers });
}

export async function responseError(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (typeof body === 'object' && body !== null && 'detail' in body) {
      const { detail } = body;
      if (typeof detail === 'string') return detail;
      if (Array.isArray(detail)) {
        const messages = detail
          .map((item) =>
            typeof item === 'object'
            && item !== null
            && 'msg' in item
            && typeof item.msg === 'string'
              ? item.msg
              : '',
          )
          .filter(Boolean);
        if (messages.length) return messages.join(' ');
      }
    }
  } catch {
    return `Request failed with HTTP ${response.status}.`;
  }
  return `Request failed with HTTP ${response.status}.`;
}

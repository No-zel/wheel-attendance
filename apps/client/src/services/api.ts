export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}
let csrfToken: string | undefined;
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = init.method ?? 'GET';
  if (!['GET', 'HEAD'].includes(method) && !csrfToken) {
    const token = await api<{ csrfToken: string }>('/auth/csrf');
    csrfToken = token.csrfToken;
  }
  const response = await fetch(`/api${path}`, {
    ...init,
    credentials: 'same-origin',
    headers: {
      ...(init.body && !(init.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
      ...init.headers,
    },
  });
  if (response.status === 204) {
    csrfToken = undefined;
    return undefined as T;
  }
  const body = await response
    .json()
    .catch(() => ({ error: 'Server returned an unexpected response.' }));
  if (!response.ok) {
    if (response.status === 403) csrfToken = undefined;
    const fields = body.fields
      ? Object.entries(body.fields as Record<string, string[]>)
          .map(([field, issues]) => `${field}: ${issues.join(', ')}`)
          .join(' · ')
      : '';
    throw new ApiError(
      `${body.error ?? 'Request failed.'}${fields ? ` ${fields}` : ''}`,
      response.status,
    );
  }
  if (body?.csrfToken) csrfToken = body.csrfToken;
  return body as T;
}

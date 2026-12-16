export default {
  fetch(request, env) {
    const url = new URL(request.url);
    const isBackendRequest = ['/api', '/socket.io'].some(
      (prefix) => url.pathname === prefix || url.pathname.startsWith(`${prefix}/`),
    );

    if (!isBackendRequest) return env.ASSETS.fetch(request);

    if (!env.BACKEND_ORIGIN) {
      return new Response('Backend origin is missing', { status: 503 });
    }

    const upstream = new URL(env.BACKEND_ORIGIN);
    upstream.pathname = url.pathname;
    upstream.search = url.search;

    return fetch(new Request(upstream, request), { redirect: 'manual' });
  },
};
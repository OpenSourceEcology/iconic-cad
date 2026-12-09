// Serves iconic-cad.goodancestor.com from the landing page that publish-app.yml
// copies to GitHub Pages under /iconic-cad/about/. The page is static and needs
// no local model, so it does not run on nimo-blk-ose (the tutor coach does).
const ORIGIN = 'https://opensourceecology.github.io/iconic-cad/about';

export default {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } });
    }
    const url = new URL(request.url);
    let path = url.pathname;
    if (path === '/favicon.ico') path = '/img/favicon.svg';
    if (path.endsWith('/')) path += 'index.html';

    const upstream = await fetch(ORIGIN + path, {
      method: request.method,
      redirect: 'manual',
      cf: { cacheEverything: true, cacheTtl: 300 },
    });

    const headers = new Headers(upstream.headers);
    // GitHub redirects a directory without its trailing slash; keep the visitor on our host.
    const loc = headers.get('location');
    if (loc && loc.startsWith(ORIGIN)) headers.set('location', url.origin + loc.slice(ORIGIN.length));
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};

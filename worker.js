export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/like/hit' || url.pathname === '/like/get') {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type'
      };
      if (request.method === 'OPTIONS') {
        return new Response(null, { headers: cors });
      }
      const key = url.searchParams.get('k') || 'index';
      const cur = parseInt((await env.LIKES.get(key)) || '0', 10);
      let value = cur;
      if (url.pathname === '/like/hit') {
        value = cur + 1;
        await env.LIKES.put(key, String(value));
      }
      return new Response(JSON.stringify({ key: key, value: value }), {
        headers: { ...cors, 'Content-Type': 'application/json' }
      });
    }

    return env.ASSETS.fetch(request);
  }
};

// 공공데이터포털 중계 (Cloudflare Workers, 무료)
// 작성기 사이트에서 apis.data.go.kr 로 바로 연결이 막힐 때만 사용합니다.
// 사용법: Cloudflare 대시보드 → Workers & Pages → Create → Worker → 이 코드 붙여넣기 → Deploy
//        나온 주소(https://○○.workers.dev)를 작성기의 「중계 주소」 칸에 넣으세요.
const ALLOW_ORIGIN = 'https://parkcdapac.github.io';
const ALLOW_HOST = 'apis.data.go.kr';

export default {
  async fetch(request) {
    const cors = {
      'Access-Control-Allow-Origin': ALLOW_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': '*',
    };
    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
    const target = new URL(request.url).searchParams.get('url');
    let u;
    try { u = new URL(target); } catch { return new Response('url 파라미터가 필요합니다', { status: 400, headers: cors }); }
    if (u.protocol !== 'https:' || u.hostname !== ALLOW_HOST) {
      return new Response('허용되지 않은 주소입니다', { status: 403, headers: cors });
    }
    const r = await fetch(u.toString(), { headers: { Accept: 'application/json' } });
    const h = new Headers(r.headers);
    Object.entries(cors).forEach(([k, v]) => h.set(k, v));
    return new Response(r.body, { status: r.status, headers: h });
  },
};

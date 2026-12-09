// 한국부동산원(R-ONE) 통계를 내려받아 rone/data/*.json 으로 저장합니다.
// 실행: RONE_KEY=인증키 node rone/fetch.mjs   (GitHub Actions에서 매일 실행, 키는 저장소 Secret)
// 브라우저에서도 같은 build()를 쓸 수 있도록 Node 전용 코드는 맨 아래에만 둡니다.

export const SETS = [
  { id: 'apt', name: '아파트 매매가격지수', unit: '지수', cycle: 'M', from: '201001',
    tables: [{ id: 'A_2024_00045' }], region: 'CLS_FULLNM', item: '지수' },
  { id: 'vil', name: '연립다세대 매매가격지수', unit: '지수', cycle: 'M', from: '201001',
    tables: [{ id: 'A_2024_00080' }], region: 'CLS_FULLNM', item: '지수' },
  { id: 'off', name: '오피스텔 매매가격지수', unit: '지수', cycle: 'M', from: '201801',
    tables: [{ id: 'A_2024_00615' }], region: 'GRP_FULLNM', item: '지수', only: r => r.CLS_NM === '전체' },
  { id: 'zone', name: '지가변동률(용도지역별)', unit: '%', cycle: 'M', from: '201801',
    tables: [{ id: 'A_2024_00007' }], region: 'GRP_FULLNM', sub: 'CLS_NM', item: '지가변동률' },
  { id: 'use', name: '지가변동률(이용상황별)', unit: '%', cycle: 'M', from: '201801',
    tables: [{ id: 'A_2024_00008' }], region: 'GRP_FULLNM', sub: 'CLS_NM', item: '지가변동률' },
  // 누계(1월~해당 월)는 부동산원 조회 방식대로 지가지수로 계산 → 지수도 받음
  { id: 'zonei', name: '지가지수(용도지역별)', unit: '지수', cycle: 'M', from: '201712',
    tables: [{ id: 'A_2024_00003' }], region: 'GRP_FULLNM', sub: 'CLS_NM', item: '지수' },
  { id: 'usei', name: '지가지수(이용상황별)', unit: '지수', cycle: 'M', from: '201712',
    tables: [{ id: 'A_2024_00004' }], region: 'GRP_FULLNM', sub: 'CLS_NM', item: '지수' },
  ...[
    ['office', '오피스', ['A_2024_00394', 'A_2024_00398', 'A_2024_00402', 'A_2024_00406', 'A_2024_00410', 'A_2024_00366', 'T245883135037859']],
    ['mid', '중대형상가', ['A_2024_00395', 'A_2024_00399', 'A_2024_00403', 'A_2024_00407', 'A_2024_00411', 'A_2024_00367', 'T242083134887473']],
    ['small', '소규모상가', ['A_2024_00396', 'A_2024_00400', 'A_2024_00404', 'A_2024_00408', 'A_2024_00412', 'A_2024_00368', 'T246253134913401']],
    ['agg', '집합상가', ['A_2024_00397', 'A_2024_00401', 'A_2024_00405', 'A_2024_00409', 'A_2024_00413', 'A_2024_00369', 'T246393134978815']],
  ].map(([id, nm, t]) => ({ id, name: nm + ' 자본수익률', unit: '%', cycle: 'Q', from: '201301',
    tables: t.map(x => ({ id: x, whole: true })), region: 'CLS_FULLNM', item: '자본수익률' })),
];

const BASE = 'https://www.reb.or.kr/r-one/openapi/SttsApiTblData.do';

/* 기간 id: 월 YYYYMM, 분기 YYYY0Q */
export const nextPer = (p, cycle) => {
  let y = +p.slice(0, 4), n = +p.slice(4);
  if (cycle === 'M') { n++; if (n > 12) { n = 1; y++ } }
  else { n++; if (n > 4) { n = 1; y++ } }
  return `${y}${String(n).padStart(2, '0')}`;
};
export const perIdx = (start, p, cycle) => {
  const k = cycle === 'M' ? 12 : 4;
  return (+p.slice(0, 4) - +start.slice(0, 4)) * k + (+p.slice(4) - +start.slice(4));
};

async function pages(get, q) {
  const out = [];
  for (let i = 1; i < 60; i++) {
    const j = await get(`${q}&pIndex=${i}&pSize=1000`);
    const k = Object.keys(j)[0];
    const body = j[k];
    if (!Array.isArray(body) || !body[1]) break;
    out.push(...body[1].row);
    const tot = body[0].head[0].list_total_count;
    if (out.length >= tot) break;
  }
  return out;
}

/* key: 인증키, get: (query)=>Promise<json>, prev: 이전 결과 {id: dataset} */
export async function build({ key, get, prev = {}, now = new Date(), log = () => {} }) {
  const fetchJson = get || (async q => {
    for (let a = 0; a < 4; a++) {
      try {
        const r = await fetch(`${BASE}?KEY=${key}&Type=json&${q}`);
        if (r.ok) return await r.json();
      } catch (e) { /* 재시도 */ }
      await new Promise(r => setTimeout(r, 1500 * (a + 1)));
    }
    throw new Error('R-ONE 응답 없음: ' + q.replace(/KEY=[^&]+/, ''));
  });
  const thisPer = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const res = {};
  for (const S of SETS) {
    const old = prev[S.id];
    const v = old ? JSON.parse(JSON.stringify(old.v)) : {};
    const put = r => {
      if (S.only && !S.only(r)) return;
      if (S.item && r.ITM_NM !== S.item) return;
      const reg = r[S.region] || r.CLS_FULLNM || '전국';
      const k = S.sub ? `${reg}|${r[S.sub]}` : reg;
      const p = r.WRTTIME_IDTFR_ID;
      if (p < S.from) return;
      const i = perIdx(S.from, p, S.cycle);
      const val = r.DTA_VAL == null || r.DTA_VAL === '' ? null : +r.DTA_VAL;
      (v[k] = v[k] || [])[i] = val == null ? null : Math.round(val * 1e4) / 1e4;
    };
    if (S.tables[0].whole) {
      // 분기 통계: 표 전체를 받음 (작음). 과거 표는 이전 결과가 있으면 건너뜀
      for (const [ti, T] of S.tables.entries()) {
        if (old && ti < S.tables.length - 1) continue;
        const rows = await pages(fetchJson, `STATBL_ID=${T.id}&DTACYCLE_CD=QY`);
        log(`${S.id} ${T.id} ${rows.length}행`);
        rows.forEach(put);
      }
    } else {
      // 월간: 이전 결과의 마지막 달 3개월 전부터 다시 받음 (정정 반영)
      let p = S.from;
      if (old && old.end) { p = old.end; for (let i = 0; i < 3; i++) { const y = +p.slice(0, 4), m = +p.slice(4) - 1; p = m < 1 ? `${y - 1}12` : `${y}${String(m).padStart(2, '0')}`; } if (p < S.from) p = S.from; }
      const pers = []; while (p <= thisPer) { pers.push(p); p = nextPer(p, 'M'); }
      for (let i = 0; i < pers.length; i += 4) {   // 4개월씩 동시에
        const got = await Promise.all(pers.slice(i, i + 4).map(q => pages(fetchJson, `STATBL_ID=${S.tables[0].id}&DTACYCLE_CD=MM&WRTTIME_IDTFR_ID=${q}`)));
        got.forEach((rows, j) => { rows.forEach(put); log(`${S.id} ${pers[i + j]} ${rows.length}행`); });
      }
    }
    // 끝 기간 = 값이 하나라도 있는 마지막 기간
    let last = -1;
    for (const k in v) { const a = v[k]; for (let i = a.length - 1; i > last; i--) if (a[i] != null) { last = i; break; } }
    for (const k in v) { const a = v[k]; for (let i = 0; i < a.length; i++) if (a[i] === undefined) a[i] = null; }
    let end = S.from; for (let i = 0; i < last; i++) end = nextPer(end, S.cycle);
    res[S.id] = { id: S.id, name: S.name, unit: S.unit, cycle: S.cycle, start: S.from, end,
      table: S.tables.map(t => t.id), v };
  }
  return res;
}

/* ---- Node 실행부 ---- */
if (typeof process !== 'undefined' && process.argv && import.meta.url === `file://${process.argv[1]}`) {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const key = process.env.RONE_KEY;
  if (!key) { console.error('RONE_KEY 가 없습니다 (저장소 Settings → Secrets → Actions 에 등록)'); process.exit(1); }
  const dir = path.join(path.dirname(new URL(import.meta.url).pathname), 'data');
  fs.mkdirSync(dir, { recursive: true });
  const prev = {};
  for (const S of SETS) { const f = path.join(dir, S.id + '.json'); if (fs.existsSync(f)) prev[S.id] = JSON.parse(fs.readFileSync(f, 'utf8')); }
  const kst = new Date(Date.now() + 9 * 3600e3);
  const res = await build({ key, prev, now: kst, log: m => console.log(m) });
  const meta = { updated: kst.toISOString().slice(0, 16).replace('T', ' '), sets: {} };
  for (const id in res) {
    fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(res[id]));
    meta.sets[id] = { name: res[id].name, start: res[id].start, end: res[id].end, n: Object.keys(res[id].v).length };
  }
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
  console.log(meta);
}

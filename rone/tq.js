/* 시점수정 계산 공용 모듈 (한국부동산원 R-ONE 자료)
   집합건물 작성기·토지건물 작성기·단독 페이지가 함께 씁니다.
   자료: 같은 폴더의 data/*.json (GitHub Actions가 매일 갱신)
   RTQ.open(opts) → 창을 띄움, RTQ.mount(el, opts) → 페이지 안에 그림 */
(function () {
  'use strict';
  const SRC = (document.currentScript && document.currentScript.src) || location.href;
  const DATA = new URL('data/', SRC).href;
  const cache = {};
  const load = id => cache[id] || (cache[id] = fetch(DATA + id + '.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('자료 없음'); return r.json(); }).catch(e => { delete cache[id]; throw e; }));
  const meta = () => load('meta');

  const KINDS = {
    res: [['apt', '아파트'], ['vil', '연립다세대'], ['off', '오피스텔']],
    nr: [['office', '오피스'], ['mid', '중대형상가'], ['small', '소규모상가'], ['agg', '집합상가']],
    land: [['zone', '용도지역별'], ['use', '이용상황별']],
  };
  const KNAME = Object.fromEntries([...KINDS.res, ...KINDS.nr]);

  /* ---------- 날짜 ---------- */
  const DAY = 864e5;
  const U = (y, m, d) => Date.UTC(y, m - 1, d) / DAY;
  const ymd = n => { const t = new Date(n * DAY); return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()]; };
  const mdays = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
  function pdate(s) {
    s = String(s || '').trim(); if (!s) return null;
    let m = s.match(/^(\d{4})(\d{2})(\d{2})$/) || s.match(/^(\d{2,4})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})/);
    if (!m) return null;
    let y = +m[1]; if (y < 100) y += 2000;
    const mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > mdays(y, mo)) return null;
    return U(y, mo, d);
  }
  const dot = n => { const [y, m, d] = ymd(n); return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`; };
  const kor = n => { const [y, m, d] = ymd(n); return `${y}년 ${m}월 ${d}일`; };
  const perOf = (ds, i) => { // 자료의 i번째 기간 → {y, n}
    const k = ds.cycle === 'M' ? 12 : 4, y0 = +ds.start.slice(0, 4), n0 = +ds.start.slice(4) - 1, t = n0 + i;
    return { y: y0 + Math.floor(t / k), n: (t % k) + 1 };
  };
  const idxOf = (ds, y, n) => (y - +ds.start.slice(0, 4)) * (ds.cycle === 'M' ? 12 : 4) + (n - +ds.start.slice(4));
  const endIdx = ds => idxOf(ds, +ds.end.slice(0, 4), +ds.end.slice(4));

  /* ---------- 지역 이름 ---------- */
  const show = r => { const p = String(r).split('>'); return p.filter((s, i) => i === 0 || i === p.length - 1 || !/(권|지역)$/.test(s)).join(' '); };
  const SIDO = [['서울', /^서울/], ['부산', /^부산/], ['대구', /^대구/], ['인천', /^인천/], ['광주', /^광주/], ['대전', /^대전/], ['울산', /^울산/], ['세종', /^세종/], ['경기', /^경기/], ['강원', /^강원/], ['충북', /^충(청)?북/], ['충남', /^충(청)?남/], ['전북', /^전(라)?북|^전북/], ['전남', /^전(라)?남/], ['경북', /^경(상)?북/], ['경남', /^경(상)?남/], ['제주', /^제주/]];
  function guess(addr, regions) {
    const t = String(addr || '').replace(/[(),]/g, ' ').split(/\s+/).filter(Boolean);
    if (!t.length) return null;
    let sido = null; for (const [nm, re] of SIDO) if (re.test(t[0])) { sido = nm; break; }
    const sgg = t.slice(sido ? 1 : 0, 4).filter(x => /(시|군|구)$/.test(x));
    let best = null, bs = -1;
    for (const r of regions) {
      const seg = r.split('>');
      const top = seg[0] === '전남광주' ? seg[1] : seg[0];
      if (sido && top !== sido && !(seg[0] === '전남광주' && (sido === '광주' || sido === '전남') && seg.length === 1)) continue;
      let s = sido ? 1 : 0, ok = true;
      for (const x of seg.slice(1)) { if (x === top) continue; if (/(권|지역)$/.test(x)) continue; if (sgg.includes(x)) s += 2; else ok = false; }
      if (!ok) continue;
      if (s > bs || (s === bs && best && r.length < best.length)) { bs = s; best = r; }
    }
    return bs > 0 ? best : null;
  }
  function zoneOf(z) {
    z = String(z || '');
    if (/주거/.test(z)) return '주거지역'; if (/상업/.test(z)) return '상업지역'; if (/공업/.test(z)) return '공업지역';
    if (/녹지/.test(z)) return '녹지지역'; if (/보전관리/.test(z)) return '보전관리지역'; if (/생산관리/.test(z)) return '생산관리지역';
    if (/계획관리/.test(z)) return '계획관리지역'; if (/관리/.test(z)) return '관리(통합)지역'; if (/농림/.test(z)) return '농림지역';
    if (/자연환경/.test(z)) return '자연환경보전지역'; return '';
  }

  /* ---------- 계산 ---------- */
  const num = (x, d) => (Math.round(x * 10 ** d) / 10 ** d);
  const r5 = x => num(x, 5).toFixed(5);
  const dec = x => String(+(x / 100).toFixed(8)); // 0.98 → 0.0098

  /* ① 매매가격지수 (주거용): 기준시점 전월 지수 ÷ 거래시점 전월 지수 */
  function calcIndex(ds, region, d0, d1, o) {
    const a = ds.v[region]; if (!a) return { err: '이 지역의 지수가 없습니다' };
    const prevM = d => { const [y, m] = ymd(d); return o.same ? { y, n: m } : (m === 1 ? { y: y - 1, n: 12 } : { y, n: m - 1 }); };
    const last = endIdx(ds);
    const pick = (d, who) => {
      const p = prevM(d); let i = idxOf(ds, p.y, p.n), note = '';
      if (i < 0) return { err: `${who}(${kor(d)})의 지수가 자료(${ds.start.slice(0, 4)}.${ds.start.slice(4)}~)보다 앞섭니다` };
      while (i > last || (i >= 0 && a[i] == null)) { i--; }
      if (i < 0) return { err: `${who} 지수가 없습니다` };
      const q = perOf(ds, i);
      if (q.y !== p.y || q.n !== p.n) note = `※ 해당 월 지수 미공표 → 최근 공표분(${q.y}년 ${q.n}월) 지수를 적용함`;
      return { p, q, v: num(a[i], o.dec), note };
    };
    const A = pick(d0, '거래시점'); if (A.err) return A;
    const B = pick(d1, '기준시점'); if (B.err) return B;
    const v = num(B.v / A.v, 5);
    const f = x => x.toFixed(o.dec);
    const L = [
      KNAME[ds.id],
      `지역 : ${show(region)}`,
      `매매가격지수(한국부동산원) : ${A.q.y}.${String(A.q.n).padStart(2, '0')} ~ ${B.q.y}.${String(B.q.n).padStart(2, '0')}`,
      `※ 거래시점(${kor(d0)})의 ${o.same ? '당월인' : '전월인'} ${A.p.y}년 ${A.p.n}월 지수를 적용함`,
    ];
    if (A.note) L.push(A.note);
    L.push(`※ 기준시점(${kor(d1)})의 ${o.same ? '당월인' : '전월인'} ${B.p.y}년 ${B.p.n}월 지수를 적용함`);
    if (B.note) L.push(B.note);
    L.push(`시점수정치 : ${f(B.v)}/${f(A.v)}≒${r5(v)}`);
    return { v, lines: L, from: d0, to: d1, basis: `한국부동산원 ${ds.name}`, region };
  }

  /* 기간 [d0, d1] (양끝 포함) 을 월/분기 구간으로 나눔 */
  function segs(ds, a, d0, d1) {
    const out = [], last = endIdx(ds), M = ds.cycle === 'M';
    const lastVal = () => { let i = last; while (i >= 0 && a[i] == null) i--; return i; };
    const li = lastVal(); if (li < 0) return { err: '자료가 없습니다' };
    const lp = perOf(ds, li);
    let [y, m] = ymd(d0); let n = M ? m : Math.ceil(m / 3);
    const E = d1 + 1;
    while (true) {
      const s = M ? U(y, n, 1) : U(y, n * 3 - 2, 1);
      const e = M ? U(y, n, 1) + mdays(y, n) : (n === 4 ? U(y + 1, 1, 1) : U(y, n * 3 + 1, 1));
      if (s >= E) break;
      const i = idxOf(ds, y, n);
      if (i < 0) return { err: `거래시점이 자료 시작(${ds.start.slice(0, 4)}년)보다 앞섭니다` };
      const ss = Math.max(s, d0), ee = Math.min(e, E);
      const pub = i <= li && a[i] != null;
      out.push({ y, n, s, e, ss, ee, days: ee - ss, len: e - s, r: pub ? a[i] : null, pub });
      if (M) { n++; if (n > 12) { n = 1; y++; } } else { n++; if (n > 4) { n = 1; y++; } }
    }
    return { out, lp, li, lr: a[li] };
  }

  /* ② 분기 자본수익률 (비주거용) */
  function calcRate(ds, region, d0, d1) {
    const a = ds.v[region]; if (!a) return { err: '이 지역의 자본수익률이 없습니다' };
    const S = segs(ds, a, d0, d1); if (S.err) return S;
    const r2 = x => num(x, 2);
    const L = [KNAME[ds.id], `지역 : ${show(region)}`], F = [];
    const q0 = S.out[0], q1 = S.out[S.out.length - 1];
    L.push(`자본수익률(한국부동산원 상업용부동산 임대동향조사) : (${q0.y}.${q0.n} ~ ${q1.y}.${q1.n})`);
    let v = 1;
    for (const g of S.out) {
      const r = g.pub ? r2(g.r) : r2(S.lr);
      const part = g.days < g.len;
      v *= 1 + r / 100 * (g.days / g.len);
      L.push(`${g.y}년 ${g.n}분기 : ${r}%` + (g.pub ? '' : ` (${S.lp.y}년 ${S.lp.n}분기 자료)`) + (part ? ` (${g.days}일/${g.len}일)` : ''));
      F.push(part ? `(1+${dec(r)}*${g.days}/${g.len})` : `(1+${dec(r)})`);
    }
    v = num(v, 5);
    L.push(`${F.join('*')} ≒ ${r5(v)}`);
    if (S.out.some(g => !g.pub)) L.push(`※ ${S.lp.y}년 ${S.lp.n}분기 공표분까지 반영, 미공표 분기는 최근 공표 분기의 자본수익률을 적용함`);
    return { v, lines: L, from: d0, to: d1, basis: `한국부동산원 상업용부동산 임대동향조사 ${KNAME[ds.id]} 자본수익률`, region };
  }

  /* ③ 월간 지가변동률 (토지) — 부동산원 지가변동률 조회 방식 */
  function calcLand(ds, key, d0, d1, dsI) {
    const a = ds.v[key]; if (!a) return { err: '이 지역·용도의 지가변동률이 없습니다' };
    const [region, sub] = key.split('|');
    const S = segs(ds, a, d0, d1); if (S.err) return S;
    const r3 = x => num(x, 3);
    const L = ['토지', `지역 : ${show(region)}`, `${ds.id === 'use' ? '이용상황' : '용도지역'} : ${sub}`, `지가변동률(한국부동산원) : ${kor(d0)} ~ ${kor(d1)}`];
    const F = []; let v = 1;
    const pub = S.out.filter(g => g.pub), unp = S.out.filter(g => !g.pub);
    // 1월 1일부터 온전히 포함된 해는 누계 한 줄로
    const years = [...new Set(pub.map(g => g.y))];
    for (const y of years) {
      const G = pub.filter(g => g.y === y);
      const full = G.filter(g => g.days === g.len);
      const merge = G[0].n === 1 && G[0].days === G[0].len && full.length === G.length && G.length >= 2;
      if (merge) {
        let cum = null;
        if (dsI && dsI.v[key]) { const X = dsI.v[key], i1 = idxOf(dsI, y, G[G.length - 1].n), i0 = idxOf(dsI, y - 1, 12); if (i0 >= 0 && X[i0] && X[i1]) cum = r3((X[i1] / X[i0] - 1) * 100); }
        if (cum == null) cum = r3((G.reduce((p, g) => p * (1 + r3(g.r) / 100), 1) - 1) * 100);
        G.forEach(g => L.push(`${y}년 ${g.n}월 : ${r3(g.r)}%`));
        L.push(`${y}년 1월 ~ ${G[G.length - 1].n}월 누계 : ${cum}%`);
        F.push(`(1+${dec(cum)})`); v *= 1 + cum / 100;
      } else {
        for (const g of G) {
          const r = r3(g.r), part = g.days < g.len;
          L.push(`${y}년 ${g.n}월 : ${r}%` + (part ? ` (${g.days}일/${g.len}일)` : ''));
          F.push(part ? `(1+${dec(r)}*${g.days}/${g.len})` : `(1+${dec(r)})`);
          v *= 1 + r / 100 * g.days / g.len;
        }
      }
    }
    if (unp.length) {
      const days = unp.reduce((s, g) => s + g.days, 0), base = mdays(S.lp.y, S.lp.n), r = r3(S.lr);
      L.push(`${kor(unp[0].ss)} ~ ${kor(d1)} : ${r}% × ${days}일/${base}일 (미공표 → ${S.lp.y}년 ${S.lp.n}월 변동률로 일할 추정)`);
      F.push(`(1+${dec(r)}*${days}/${base})`); v *= 1 + r / 100 * days / base;
    }
    v = num(v, 5);
    L.push(`${F.join('*')} ≒ ${r5(v)}`);
    if (unp.length) L.push(`※ ${S.lp.y}.${S.lp.n}월 공표분까지 반영, 이후는 마지막 공표월 변동률 × (경과일수/공표월 일수)로 일할 추정함 (부동산원 지가변동률 조회 방식)`);
    return { v, lines: L, from: d0, to: d1, basis: `한국부동산원 ${ds.name}`, region, sub };
  }

  async function calc(o) {
    const d0 = typeof o.d0 === 'number' ? o.d0 : pdate(o.d0), d1 = typeof o.d1 === 'number' ? o.d1 : pdate(o.d1);
    if (d0 == null) return { err: '거래시점을 읽지 못했습니다 (예: 20250315)' };
    if (d1 == null) return { err: '기준시점을 읽지 못했습니다' };
    if (d1 < d0) return { err: '기준시점이 거래시점보다 앞섭니다' };
    const ds = await load(o.set);
    let r;
    if (o.set === 'zone' || o.set === 'use') r = calcLand(ds, `${o.region}|${o.sub}`, d0, d1, await load(o.set + 'i').catch(() => null));
    else if (ds.cycle === 'Q') r = calcRate(ds, o.region, d0, d1);
    else r = calcIndex(ds, o.region, d0, d1, { dec: o.dec == null ? 1 : o.dec, same: !!o.same });
    if (!r.err) { r.text = r.lines.join('\n'); r.set = o.set; r.period = `${dot(d0)}~${dot(d1)}`; }
    return r;
  }

  /* ---------- 화면 ---------- */
  const CSS = `
.rtq{--ac:#0b6b68;--ln:#d9dee3;--mu:#6b7480;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;color:#1d232a}
.rtq *{box-sizing:border-box}.rtq [hidden]{display:none!important}
.rtq h3{margin:0 0 2px;font-size:17px}.rtq .sub{color:var(--mu);font-size:12.5px;margin:0 0 12px}
.rtq .tabs{display:flex;gap:6px;margin:0 0 10px;flex-wrap:wrap}
.rtq .tabs button{border:1px solid var(--ln);background:#fff;border-radius:8px;padding:7px 14px;font:inherit;cursor:pointer;color:#333}
.rtq .tabs button.on{background:var(--ac);border-color:var(--ac);color:#fff;font-weight:600}
.rtq .tabs.sm button{padding:4px 11px;font-size:13px}
.rtq .row{display:grid;grid-template-columns:88px 1fr;gap:6px 10px;align-items:center;margin:6px 0}
.rtq label{color:var(--mu);font-size:12.5px}
.rtq input,.rtq select,.rtq textarea{font:inherit;border:1px solid var(--ln);border-radius:7px;padding:6px 8px;background:#fff;color:inherit;width:100%}
.rtq .basis{font-size:12.5px;color:var(--mu);margin:4px 0 8px}
.rtq .rbox{border:1px solid var(--ln);border-radius:8px;max-height:210px;overflow:auto;margin-top:4px}
.rtq table{border-collapse:collapse;width:100%;font-size:13px}.rtq td,.rtq th{text-align:left!important;background:none}
.rtq .rbox td{padding:4px 8px;border-bottom:1px solid #f0f2f4;cursor:pointer;white-space:nowrap}
.rtq .rbox tr:hover td{background:#f3f8f8}.rtq .rbox tr.on td{background:#dff0ef;font-weight:600}
.rtq .rsel{font-size:12.5px;color:var(--ac);font-weight:600}
.rtq .res{margin-top:12px;border-top:1px solid var(--ln);padding-top:12px}
.rtq .fig{display:flex;align-items:baseline;gap:10px}.rtq .fig b{font-size:28px;letter-spacing:.5px;color:var(--ac)}
.rtq .cap{font-size:12px;color:var(--mu)}
.rtq textarea.f{height:190px;font:12.5px/1.55 ui-monospace,Menlo,Consolas,monospace;background:#fafbfc;resize:vertical;margin-top:6px}
.rtq .bar{display:flex;gap:8px;align-items:center;margin-top:8px;flex-wrap:wrap}
.rtq .bar button{border:1px solid var(--ac);background:var(--ac);color:#fff;border-radius:8px;padding:7px 14px;font:inherit;cursor:pointer;font-weight:600}
.rtq .bar button.s{background:#fff;color:var(--ac)}
.rtq .er{color:#b42318}.rtq .msg{font-size:12.5px;color:var(--mu)}
.rtq .cases td,.rtq .cases th{border-bottom:1px solid #eef0f2;padding:4px 6px;text-align:left}.rtq .cases th{font-weight:600;color:var(--mu);font-size:12px}
.rtq .cases input{padding:3px 6px}
.rtq .foot{font-size:11.5px;color:var(--mu);margin-top:10px}
.rtq-ov{position:fixed;inset:0;background:rgba(15,20,25,.45);z-index:99999;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:24px 10px}
.rtq-ov .rtq{background:#fff;border-radius:14px;max-width:720px;width:100%;padding:18px 20px;box-shadow:0 12px 40px rgba(0,0,0,.25);position:relative}
.rtq-ov .x{position:absolute;right:12px;top:10px;border:0;background:none;font-size:20px;cursor:pointer;color:#666}
@media(max-width:560px){.rtq .row{grid-template-columns:1fr}}`;
  let cssDone = false;
  const css = () => { if (cssDone) return; cssDone = true; const s = document.createElement('style'); s.textContent = CSS; document.head.appendChild(s); };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

  function mount(el, o = {}) {
    css();
    const st = {
      tab: o.tab || 'bld', use: o.use || 'res',
      kind: { res: o.kind && KNAME[o.kind] && KINDS.res.some(k => k[0] === o.kind) ? o.kind : 'apt', nr: o.kind && KINDS.nr.some(k => k[0] === o.kind) ? o.kind : 'office', land: o.landBy || 'zone' },
      region: {}, zone: zoneOf(o.zone) || '주거지역', addr: o.region || '', q: '',
      d0: o.d0 || '', d1: o.d1 || '', dec: o.dec == null ? 1 : o.dec, same: false,
      cases: (o.cases || []).map(c => ({ ...c })), res: null, many: [],
    };
    const box = document.createElement('div'); box.className = 'rtq'; el.appendChild(box);
    const lock = o.lock || []; // 'tab', 'use' 숨김
    const setId = () => st.tab === 'land' ? st.kind.land : st.kind[st.use];
    let regions = [], subsOf = {}, dsCur = null, metaInfo = null;

    box.innerHTML = `
      <h3>시점수정 계산</h3><p class="sub">한국부동산원 매매가격지수·자본수익률·지가변동률로 거래시점 → 기준시점 시점수정치를 산정합니다.</p>
      <div class="tabs" data-g="tab" ${lock.includes('tab') ? 'hidden' : ''}><button data-v="bld">집합건물</button><button data-v="land">토지 (지가변동률)</button></div>
      <div class="tabs sm" data-g="use"><button data-v="res">주거용</button><button data-v="nr">비주거용</button></div>
      <div class="basis" data-x="basis"></div>
      <div class="row"><label data-x="klab">유형</label><select data-x="kind"></select></div>
      <div class="row" data-x="zrow"><label>용도지역</label><select data-x="zone"></select></div>
      <div class="row"><label>지역</label><div><div style="display:flex;gap:8px;align-items:center"><input data-x="q" placeholder="검색 (예: 수성, 분당, 강남구)"><span class="rsel" data-x="rsel" style="white-space:nowrap"></span></div><div class="rbox"><table><tbody data-x="rlist"></tbody></table></div></div></div>
      <div data-x="dates">
        <div class="row"><label>거래시점 (사례)</label><input data-x="d0" placeholder="YYYY.MM.DD"></div>
      </div>
      <div class="row"><label>기준시점</label><input data-x="d1" placeholder="YYYY.MM.DD"></div>
      <div class="row" data-x="orow"><label>지수 적용</label><div style="display:flex;gap:8px"><select data-x="same"><option value="0">거래·기준시점 모두 전월 지수</option><option value="1">거래·기준시점 당월 지수</option></select><select data-x="dec" style="width:auto"><option value="1">소수 1자리</option><option value="2">소수 2자리</option><option value="4">전체</option></select></div></div>
      <div class="hint cap" style="margin:2px 0 0">20260501처럼 숫자만 쳐도 됩니다</div>
      <div class="res" data-x="res"></div>
      <div class="foot" data-x="foot"></div>`;
    const $ = k => box.querySelector(`[data-x="${k}"]`);
    if (st.cases.length) {
      $('dates').innerHTML = `<table class="cases"><thead><tr><th>구분</th><th>거래시점 · 기준일</th><th>시점수정치</th></tr></thead><tbody>${st.cases.map((c, i) => `<tr><td>${esc(c.label || c.id)}</td><td><input data-c="${i}" value="${esc(c.d0 || '')}" placeholder="YYYY.MM.DD"></td><td data-rcv="${i}">-</td></tr>`).join('')}</tbody></table>`;
    }
    $('d0') && ($('d0').value = st.d0); $('d1').value = st.d1; $('dec').value = String(st.dec);

    const paint = () => {
      box.querySelectorAll('[data-g="tab"] button').forEach(b => b.classList.toggle('on', b.dataset.v === st.tab));
      box.querySelectorAll('[data-g="use"] button').forEach(b => b.classList.toggle('on', b.dataset.v === st.use));
      box.querySelector('[data-g="use"]').hidden = st.tab === 'land' || lock.includes('use');
      const g = st.tab === 'land' ? 'land' : st.use;
      $('klab').textContent = st.tab === 'land' ? '구분' : '유형';
      $('kind').innerHTML = KINDS[g].map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
      $('kind').value = st.kind[g];
      $('zrow').hidden = st.tab !== 'land';
      $('orow').hidden = !(st.tab === 'bld' && st.use === 'res');
      $('basis').textContent = '산정 기준 · ' + (st.tab === 'land' ? `지가변동률 (한국부동산원, ${st.kind.land === 'use' ? '이용상황별' : '용도지역별'} 월간)` : st.use === 'res' ? '매매가격지수 (한국부동산원)' : '자본수익률 (상업용부동산 임대동향조사)');
    };

    async function loadSet() {
      const id = setId();
      $('rlist').innerHTML = `<tr><td class="msg">자료를 불러오는 중…</td></tr>`;
      try {
        dsCur = await load(id);
        metaInfo = metaInfo || await meta().catch(() => null);
      } catch (e) {
        dsCur = null;
        $('rlist').innerHTML = `<tr><td class="er">한국부동산원 자료를 아직 불러올 수 없습니다. (자료 갱신 전이거나 인터넷 연결 확인)</td></tr>`;
        $('res').innerHTML = ''; return;
      }
      subsOf = {};
      if (id === 'zone' || id === 'use') {
        Object.keys(dsCur.v).forEach(k => { const [r, s] = k.split('|'); (subsOf[r] = subsOf[r] || []).push(s); });
        regions = Object.keys(subsOf);
      } else regions = Object.keys(dsCur.v);
      regions.sort((a, b) => a.localeCompare(b, 'ko'));
      const pri = ['전국', '전체', '수도권', '지방', '지방권'];
      regions.sort((a, b) => (pri.includes(b) - pri.includes(a)));
      if (!st.region[id] || !regions.includes(st.region[id])) st.region[id] = guess(st.addr, regions) || (regions.includes('전국') ? '전국' : regions.includes('전체') ? '전체' : regions[0]);
      drawZones(); drawRegions(); run();
    }
    function drawZones() {
      if (st.tab !== 'land' || !dsCur) return;
      const subs = subsOf[st.region[setId()]] || [];
      const want = st.kind.land === 'use' ? (st.useSub || subs[0]) : st.zone;
      $('zone').innerHTML = subs.map(s => `<option>${esc(s)}</option>`).join('');
      $('zone').value = subs.includes(want) ? want : subs[0];
      box.querySelector('[data-x="zrow"] label').textContent = st.kind.land === 'use' ? '이용상황' : '용도지역';
    }
    function drawRegions() {
      const id = setId(), cur = st.region[id], q = st.q.replace(/\s+/g, '');
      const list = regions.filter(r => !q || r.replace(/[>\s]/g, '').includes(q) || show(r).replace(/\s/g, '').includes(q));
      const depth = Math.min(4, Math.max(1, ...list.map(r => r.split('>').length)));
      $('rlist').innerHTML = list.slice(0, 400).map(r => { const p = r.split('>'); return `<tr data-r="${esc(r)}" class="${r === cur ? 'on' : ''}">${Array.from({ length: depth }, (_, i) => `<td>${esc(p[i] || '')}</td>`).join('')}</tr>`; }).join('') || `<tr><td class="msg">검색 결과가 없습니다</td></tr>`;
      $('rsel').textContent = cur ? '선택: ' + show(cur) : '';
      const on = $('rlist').querySelector('tr.on'); if (on && !q) on.scrollIntoView({ block: 'nearest' });
    }
    async function run() {
      if (!dsCur) return;
      const id = setId(), base = { set: id, region: st.region[id], sub: $('zone').value, d1: $('d1').value, dec: +$('dec').value, same: $('same').value === '1' };
      if (st.cases.length) {
        st.many = [];
        for (const [i, c] of st.cases.entries()) {
          const r = await calc({ ...base, d0: c.d0 }); st.many[i] = r;
          const td = box.querySelector(`[data-rcv="${i}"]`); if (td) { td.textContent = r.err ? '—' : r5(r.v); td.title = r.err || ''; td.className = r.err ? 'er' : ''; }
        }
        const ok = st.many.filter(r => !r.err);
        $('res').innerHTML = `<div class="fig"><span class="cap">계산된 사례</span><b>${ok.length}/${st.cases.length}</b></div>
          ${st.many.map((r, i) => r.err ? `<div class="er cap">${esc(st.cases[i].label || st.cases[i].id)} : ${esc(r.err)}</div>` : '').join('')}
          <textarea class="f" readonly>${esc(st.many.map((r, i) => r.err ? '' : `[${st.cases[i].label || st.cases[i].id}]\n${r.text}`).filter(Boolean).join('\n\n'))}</textarea>
          <div class="bar">${o.onApply ? '<button data-a="apply">작성기에 적용</button>' : ''}<button class="s" data-a="copy">산식 복사</button><span class="msg" data-x="msg"></span></div>`;
        st.res = null;
      } else {
        const r = await calc({ ...base, d0: $('d0').value }); st.res = r;
        $('res').innerHTML = r.err ? `<div class="msg">결과</div><div class="er">${esc(r.err)}</div>` :
          `<div class="fig"><span class="cap">시점수정치</span><b>${r5(r.v)}</b><span class="cap">여섯째 자리에서 반올림</span></div>
           <textarea class="f" readonly>${esc(r.text)}</textarea>
           <div class="bar">${o.onApply ? '<button data-a="apply">작성기에 적용</button>' : ''}<button class="s" data-a="copy">산식 복사</button><span class="msg" data-x="msg"></span></div>`;
      }
      const m = metaInfo && metaInfo.sets && metaInfo.sets[id];
      $('foot').textContent = `데이터 기준 · 한국부동산원 ${dsCur.name} · ${dsCur.end.slice(0, 4)}.${dsCur.cycle === 'Q' ? dsCur.end.slice(5) + '분기' : dsCur.end.slice(4)} 공표분까지` + (metaInfo ? ` (${metaInfo.updated} 수신)` : '') + (st.tab === 'bld' && st.use === 'res' ? ` · ${$('same').value === '1' ? '당월' : '거래·기준시점 모두 전월'} 지수 적용` : '');
    }

    box.addEventListener('click', e => {
      const b = e.target.closest('button,tr[data-r]'); if (!b) return;
      const g = b.parentElement.dataset.g;
      if (g === 'tab') { st.tab = b.dataset.v; paint(); loadSet(); }
      else if (g === 'use') { st.use = b.dataset.v; paint(); loadSet(); }
      else if (b.dataset.r) { st.region[setId()] = b.dataset.r; drawZones(); drawRegions(); run(); }
      else if (b.dataset.a === 'copy') { const t = box.querySelector('textarea.f'); navigator.clipboard.writeText(t.value).then(() => { $('msg').textContent = '복사했습니다'; }, () => { t.select(); document.execCommand('copy'); $('msg').textContent = '복사했습니다'; }); }
      else if (b.dataset.a === 'apply') {
        const out = st.cases.length ? st.cases.map((c, i) => ({ ...c, ...st.many[i] })).filter(r => !r.err) : (st.res && !st.res.err ? [st.res] : []);
        if (!out.length) { $('msg').textContent = '적용할 결과가 없습니다'; return; }
        o.onApply(st.cases.length ? out : out[0]); if (o.close) o.close();
      }
    });
    box.addEventListener('change', e => {
      const k = e.target.dataset.x;
      if (k === 'kind') { const g = st.tab === 'land' ? 'land' : st.use; st.kind[g] = e.target.value; paint(); loadSet(); }
      else if (k === 'zone') { if (st.kind.land === 'use') st.useSub = e.target.value; else st.zone = e.target.value; run(); }
      else if (k === 'same' || k === 'dec') run();
    });
    box.addEventListener('input', e => {
      const k = e.target.dataset.x;
      if (k === 'q') { st.q = e.target.value; drawRegions(); }
      else if (e.target.dataset.c != null) { st.cases[+e.target.dataset.c].d0 = e.target.value; run(); }
      else if (k === 'd0' || k === 'd1') run();
    });
    box.addEventListener('focusout', e => { const t = e.target; if (t.dataset.x === 'd0' || t.dataset.x === 'd1' || t.dataset.c != null) { const d = pdate(t.value); if (d != null) { t.value = dot(d); if (t.dataset.c != null) st.cases[+t.dataset.c].d0 = t.value; run(); } } });

    paint(); loadSet();
    return { el: box, run };
  }

  function open(o = {}) {
    css();
    const ov = document.createElement('div'); ov.className = 'rtq-ov';
    const holder = document.createElement('div'); holder.style.cssText = 'width:100%;max-width:720px';
    ov.appendChild(holder); document.body.appendChild(ov);
    const close = () => { ov.remove(); document.removeEventListener('keydown', kd); };
    const kd = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', kd);
    ov.addEventListener('mousedown', e => { if (e.target === ov) close(); });
    const m = mount(holder, { ...o, close });
    const x = document.createElement('button'); x.className = 'x'; x.textContent = '✕'; x.title = '닫기'; x.onclick = close; m.el.appendChild(x);
    return { close };
  }

  window.RTQ = { open, mount, calc, load, meta, guess, zoneOf, pdate, dot, show, KINDS };
})();

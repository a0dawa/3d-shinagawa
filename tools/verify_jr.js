// JR 等の線路・道路橋・ホーム・架線柱・列車の数値検証(品川版 ⑮。2026-12-22)。
//   基準値は検証側が持つ(HTML から読まない)。線路の平面の位置は gsi_rail.js の rails(国土地理院の断片。つなぐ前)と比べる。
//   使い方: node tools/verify_jr.js [keikyu_shinagawa_3d.html]
const fs = require('fs'), pth = require('path');
const path = process.argv[2] || 'keikyu_shinagawa_3d.html';
const X = require('./stub_three')(path, 'JRP:JRP,JRL:JRL,JRS:JRS,JRT:JRT,BRG:BRG,BRG_K:BRG_K,surfH:surfH,terH:terH,prjXY:prjXY,railY:railY,deckHalf:deckHalf,DOM:DOM,TER:TER,jrAt:jrAt,stepXRail:stepXRail,camera:camera,SIDEWALKS:(typeof SIDEWALKS!=="undefined"?SIDEWALKS:[])');
const REF = {
  KM: [45, 50],          // 線路の延長[km](国土地理院の断片の合計 約47.6km)
  PLAN: 0.5,             // 平面のずれの 99% 点[m]:元の折れ線は曲線を点でつないだ形で、点の間が 40〜60m の所は弧から 0.5m ほど内を通る(半径 400m・弦 40m の矢高=0.5m)。丸めた線はその分だけ外を通る
  TER95: 0.35, TERMAX: 1.3, // 道床の下端と地表の差[m](地表は道床の下端+0.10m)
  GRAD: 0.040,           // 勾配(推定の標高のならし。旅客線の上限 35‰ に、標高データの誤差の余裕 5‰)。地形を平らへ消す遠く(線路から 400m 超)は除く
  BRG_N: 3,              // 線路の上の道路橋(八ツ山橋・国道15号・御殿山の橋)
  BRG_CLR: 4.2,          // 桁下(レール面から)[m]:在来線の車両とパンタグラフ折りたたみ 約4.1m
  BRG_STEP: 0.45,        // 橋の端と地形の道路の面の段差[m]
  PLAT_N: 7, PLAT_L: 200, // 品川駅のホーム(在来線5面+新幹線2面。JR 東日本の構内図の面数の記憶による=自信が無い)・長さの最長が 200m 以上
  EDGE: [1.45, 1.95],    // 線路の中心からホームの縁まで[m](在来線の車体の半幅 1.475・新幹線 1.68 より外)
  POLE: 1.9,             // 線路の中心から架線柱の中心まで[m]
  CARS: { 山手: 11, 京浜: 10, 東海: 15, 横須: 15, 新幹: 16 },   // 公表の両数(東海道・横須賀は最長の 15両)
  STOP_Z: [-1750, -1100], // 停車した編成が収まる範囲(品川駅のホームの z)
  TURN_N: 100,           // 分岐器の数(国土地理院の線の分かれ目 約120か所)
  FROG: 0.12,            // クロッシングが2本のレールの交わる所から離れてよい距離[m](線は 2.5m ごとの点を結ぶので、その分の誤差を含む)
  GUARD: [0.04, 0.09],   // ガードレールとレールの頭の間(車輪のフランジの通り道)[m]
  MACHINE: 1.5,          // 転てつ機と、いちばん近い線路の中心[m]
  PEOPLE: { N: 400, EDGE: 1.0, GAP: 0.55 },   // ホームの人:人数・縁からの距離(狭いホームは幅の 0.3 倍まで)・人どうし
  VMAX: 130 / 3.6,
};
let ng = 0;
const ok = (n, c, ref, v) => { if (!c) ng++; console.log(n.padEnd(34, ' ') + String(ref).padEnd(34, ' ') + String(v).padEnd(44, ' ') + (c ? 'OK' : 'NG')); };
console.log('項目'.padEnd(34) + '基準'.padEnd(34) + '結果');
const { JRL, JRS, JRT, BRG, BRG_K } = X;
const src = fs.readFileSync(pth.join(pth.dirname(pth.resolve(path)), 'gsi_rail.js'), 'utf8');
const G = JSON.parse(src.slice(src.indexOf('{'), src.lastIndexOf('}') + 1));
const pct = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * p))]; };
{ // 平面
  const km = JRL.reduce((a, l) => a + l.s[l.n - 1], 0) / 1000; ok('線路の延長', km > REF.KM[0] && km < REF.KM[1], REF.KM.join('〜') + 'km', km.toFixed(1) + 'km・' + JRL.length + '本');
  const cell = new Map(), C = 20, key = (x, z) => Math.floor(x / C) + ',' + Math.floor(z / C);
  for (const r of G.rails) for (let i = 0; i < r.length - 1; i++) { const a = r[i], b = r[i + 1], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10); const S = new Set(); for (let k = 0; k <= n; k++) S.add(key(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n)); for (const k of S) { if (!cell.has(k)) cell.set(k, []); cell.get(k).push([a, b]); } }
  const D = []; for (const L of JRL) for (let i = 0; i < L.n; i++) { let m = 1e9; const I = Math.floor(L.x[i] / C), J = Math.floor(L.z[i] / C);
    for (let p = I - 1; p <= I + 1; p++) for (let q = J - 1; q <= J + 1; q++) for (const [a, b] of (cell.get(p + ',' + q) || [])) { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((L.x[i] - a[0]) * dx + (L.z[i] - a[1]) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(L.x[i] - a[0] - dx * t, L.z[i] - a[1] - dz * t)); }
    D.push(m); }
  ok('線路の平面 ⇄ 国土地理院', pct(D, 0.99) <= REF.PLAN, '99%点 ≤' + REF.PLAN + 'm', pct(D, 0.99).toFixed(2) + 'm(最大 ' + Math.max(...D).toFixed(2) + ')');
}
{ // 高さ
  const T = []; let g = 0, at = ''; for (const L of JRL) for (let i = 0; i < L.n; i++) { const q = X.prjXY(L.x[i], L.z[i]); if (Math.abs(q.off) > 400 || q.s < X.DOM.x0 || q.s > X.DOM.x1) continue;
    if (!L.b[i]) T.push(Math.abs(X.terH(L.x[i], L.z[i]) - L.y[i] - 0.10));
    if (i) { const v = Math.abs(L.y[i] - L.y[i - 1]) / (L.s[i] - L.s[i - 1]); if (v > g) { g = v; at = 's=' + q.s.toFixed(0) + ' off=' + q.off.toFixed(0); } } }
  ok('線路と地表の高さの差', pct(T, 0.95) <= REF.TER95 && Math.max(...T) <= REF.TERMAX, '95%点 ≤' + REF.TER95 + ' 最大 ≤' + REF.TERMAX + 'm', pct(T, 0.95).toFixed(2) + ' / ' + Math.max(...T).toFixed(2) + 'm(' + T.length + '点)');
  ok('線路の最急勾配', g <= REF.GRAD, '≤' + REF.GRAD * 1000 + '‰', (g * 1000).toFixed(1) + '‰ ' + at);
}
{ // 道路橋
  const real = BRG.filter((B) => B.nR > 0); ok('線路の上の道路橋', real.length >= REF.BRG_N, '≥' + REF.BRG_N + '橋', real.length + '橋(幅 ' + real.map((B) => B.w.toFixed(0)).join('・') + 'm)');
  let c = 99, st = 0, pi = 99;
  for (const B of real) {
    for (const L of JRL) for (let i = 0; i < L.n; i++) { if (L.b[i]) continue; const q = BRG_K.uv(B, L.x[i], L.z[i]); if (q[0] < 0 || q[0] > B.L || Math.abs(q[1]) > B.w / 2) continue; c = Math.min(c, BRG_K.yAt(B, q[0]) - 1.10 - (L.y[i] + 0.46)); }   // 1.10=床版 0.30+桁 0.80
    const n = B.c.length; for (const e of [0, 1]) { const a = B.c[e ? n - 1 : 0], b = B.c[e ? n - 2 : 1], l = Math.hypot(a[0] - b[0], a[1] - b[1]), x = a[0] + (a[0] - b[0]) / l * 14, z = a[1] + (a[1] - b[1]) / l * 14; st = Math.max(st, Math.abs(BRG_K.yAt(B, e ? B.L + 14 : -14) - 0.12 - X.terH(x, z))); }
    for (const u of B.piers) for (let v = -B.w / 2; v <= B.w / 2; v++) { let i = 0; while (i < n - 2 && u > B.c[i + 1][2]) i++; const a = B.c[i], b = B.c[i + 1], l = b[2] - a[2], tx = (b[0] - a[0]) / l, tz = (b[1] - a[1]) / l; const h = X.jrAt(a[0] + tx * (u - a[2]) - tz * v, a[1] + tz * (u - a[2]) + tx * v, 12, true); if (h) pi = Math.min(pi, h.d); }
  }
  ok('道路橋の桁下(レール面から)', c >= REF.BRG_CLR, '≥' + REF.BRG_CLR + 'm', c.toFixed(2) + 'm'); ok('道路橋の端と道路の段差', st <= REF.BRG_STEP, '≤' + REF.BRG_STEP + 'm', st.toFixed(2) + 'm');
  ok('道路橋の橋脚が線路に掛からない', pi >= 1.9, '≥1.9m', pi > 90 ? '近くに線路なし' : pi.toFixed(2) + 'm');
}
{ // ホーム
  const P = JRS.plats, S = P.filter((p) => p.z > -1700 && p.z < -1050); let lo = 9, hi = 0;
  for (const p of P) for (const c of p.c) for (const e of [c.A, c.B]) { let m = 9; for (const L of JRL) for (let i = 1; i < L.n; i++) { if (Math.abs(L.x[i] - e[0]) > 14 || Math.abs(L.z[i] - e[1]) > 14) continue; const ax = L.x[i - 1], az = L.z[i - 1], dx = L.x[i] - ax, dz = L.z[i] - az, t = Math.max(0, Math.min(1, ((e[0] - ax) * dx + (e[1] - az) * dz) / (dx * dx + dz * dz))); m = Math.min(m, Math.hypot(e[0] - ax - dx * t, e[1] - az - dz * t)); } lo = Math.min(lo, m); hi = Math.max(hi, m); }
  ok('品川駅の JR のホーム', S.length >= REF.PLAT_N && Math.max(...S.map((p) => p.L)) >= REF.PLAT_L, '≥' + REF.PLAT_N + '面・最長 ≥' + REF.PLAT_L + 'm', S.length + '面・' + S.map((p) => p.L).join('/') + 'm');
  ok('ホームの縁と線路の中心', lo >= REF.EDGE[0] && hi <= REF.EDGE[1], REF.EDGE.join('〜') + 'm', lo.toFixed(2) + '〜' + hi.toFixed(2) + 'm');
}
{ let m = 99; for (const p of JRS.poles) { const h = X.jrAt(p[0], p[1], 9, true); if (h) m = Math.min(m, h.d); } ok('架線柱が線路に掛からない', m >= REF.POLE && JRS.poles.length > 200, '≥' + REF.POLE + 'm', m.toFixed(2) + 'm・' + JRS.poles.length + '本'); }
{ // 分岐器:クロッシング・ガードレール・転てつ機の位置を、線路(JRL)から測り直す
  const T = JRS.turnouts, dst = (L, x, z) => { let m = 1e9; for (let i = 1; i < L.n; i++) { const ax = L.x[i - 1], az = L.z[i - 1], dx = L.x[i] - ax, dz = L.z[i] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return m; };
  const by = new Map(JRL.map((l) => [l.id, l])); let fr = 0, g0 = 9, g1 = 0, mc = 9;
  for (const t of T) { const g = ((t.k === 2 && by.get(t.M).k === 2 ? 1.435 : 1.067) + 0.065) / 2, A = by.get(t.L), B = by.get(t.M);
    fr = Math.max(fr, Math.abs(dst(A, t.frog[0], t.frog[1]) - g), Math.abs(dst(B, t.frog[0], t.frog[1]) - g));
    for (const [L, G2] of [[B, t.gd], [A, t.g2]]) for (const q of [G2[1], G2[2]]) { const v = g - 0.034 - dst(L, q[0], q[1]) - 0.026; g0 = Math.min(g0, v); g1 = Math.max(g1, v); }
    if (t.mc) for (const L of JRL) mc = Math.min(mc, dst(L, t.mc[0], t.mc[1])); }
  ok('分岐器の数', T.length >= REF.TURN_N, '≥' + REF.TURN_N, T.length + 'か所'); ok('クロッシング ⇄ レールの交点', fr <= REF.FROG, '≤' + REF.FROG + 'm', fr.toFixed(3) + 'm');
  ok('ガードレールとレールの間', g0 >= REF.GUARD[0] && g1 <= REF.GUARD[1], REF.GUARD.join('〜') + 'm', g0.toFixed(3) + '〜' + g1.toFixed(3) + 'm'); ok('転てつ機が線路に掛からない', mc >= REF.MACHINE, '≥' + REF.MACHINE + 'm', mc.toFixed(2) + 'm');
}
{ // ホームの人
  const L = X.JRP.L.filter((m) => !m.nk && !m.cc && !m.now); let e = 9, g = 9, h = 0, line = 9; for (const m of L) { e = Math.min(e, Math.min(m.v, m.w - m.v) / Math.min(1, m.w * 0.30 / REF.PEOPLE.EDGE) ); const q = X.jrAt(m.x, m.z, 4, true); if (q) line = Math.min(line, q.d); }
  const S = L.slice().sort((a, b) => a.x - b.x); for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length && S[j].x - S[i].x < 1; j++) if (Math.abs(S[j].y - S[i].y) < 2) g = Math.min(g, Math.hypot(S[i].x - S[j].x, S[i].z - S[j].z));
  for (const m of L) { const p = JRS.plats.reduce((a, b) => { const f = (p) => Math.min(...p.c.map((c) => Math.hypot((c.A[0] + c.B[0]) / 2 - m.x, (c.A[1] + c.B[1]) / 2 - m.z))); return f(a) <= f(b) ? a : b; }), i = p.c.map((c, k) => [Math.hypot((c.A[0] + c.B[0]) / 2 - m.x, (c.A[1] + c.B[1]) / 2 - m.z), k]).sort((a, b) => a[0] - b[0])[0][1]; h = Math.max(h, Math.abs(m.y - (p.c[i].y + 0.46 + 1.0))); }
  ok('ホームの人の数・縁からの距離', L.length >= REF.PEOPLE.N && e >= REF.PEOPLE.EDGE && line >= 2.4, '≥' + REF.PEOPLE.N + '人・縁 ≥' + REF.PEOPLE.EDGE + 'm・線路 ≥2.4m', L.length + '人・' + e.toFixed(2) + 'm・' + line.toFixed(2) + 'm');
  ok('ホームの人の高さ・人どうし', h <= 0.3 && g >= REF.PEOPLE.GAP, '±0.3m・≥' + REF.PEOPLE.GAP + 'm', h.toFixed(2) + 'm・' + g.toFixed(2) + 'm');
}
{ // 列車:時刻を 0.5 秒ずつ 6 分進めて、描いた車両の位置(インスタンスの行列でなく JRT.pos と at)を調べる
  let bad = null; const R = JRT.runs; const names = {};
  for (const r of R) { names[r.key] = (names[r.key] || 0) + 1; if (r.D.n !== REF.CARS[r.key]) bad = bad || r.key + ' ' + r.D.n + '両'; }
  ok('列車の系統・両数', R.length === 10 && Object.keys(REF.CARS).every((k) => names[k] === 2) && !bad, '5系統×上下・公表の両数', bad || Object.keys(names).map((k) => k + JRT.S[k].n).join(' '));
  let off = 0, v = 0, z0 = 1e9, z1 = -1e9, gap = 1e9, o = [0, 0, 0, 0], rv = 0;
  for (const r of R) { const D = r.D;
    for (let t = 0; t < r.T; t += 0.5) { const d = r.at(t + 0.5) - r.at(t); v = Math.max(v, d / 0.5); if (d < -1e-6) rv++; }
    for (let d = 0; d < r.L; d += 7) { JRT.pos(r, d, o); if (o[3]) continue; const h = X.jrAt(o[0], o[2], 4, true); off = Math.max(off, h ? h.d : 9); if (h && Math.abs(h.y + 0.46 - o[1]) > 0.6) bad = bad || r.n + ' 高さ ' + (o[1] - h.y).toFixed(2); }
    const h = r.at((r.stop[0] + r.stop[1]) / 2); for (const d of [h, h - D.n * r.pitch]) { JRT.pos(r, d, o); z0 = Math.min(z0, o[2]); z1 = Math.max(z1, o[2]); }
    for (let t = D.h; t < r.T; t += 1) gap = Math.min(gap, r.at(t) - D.n * r.pitch - r.at(t - D.h)); }
  // jrAt は 2.5m ごとの点との距離なので、線路の上でも最大 1.25m になる
  ok('列車が線路の上を走る', off <= 1.7 && !bad, '点の間隔 2.5m → ≤1.7m・高さ ±0.6m', off.toFixed(2) + 'm ' + (bad || ''));
  ok('列車の速さ・後戻りしない', v <= REF.VMAX && rv === 0, '≤130km/h', (v * 3.6).toFixed(0) + 'km/h・後戻り ' + rv);
  ok('品川の停車位置(編成の端)', z0 >= REF.STOP_Z[0] && z1 <= REF.STOP_Z[1], 'z ' + REF.STOP_Z.join('〜'), z0.toFixed(0) + '〜' + z1.toFixed(0));
  ok('続行の列車とぶつからない', gap >= 60, '間隔 ≥60m', gap.toFixed(0) + 'm');
  // 左側通行:品川の停車位置で、北行きの線が南行きの西
  let lh = null; for (const k of Object.keys(REF.CARS)) { const a = R.find((r) => r.key === k && r.up), b = R.find((r) => r.key === k && !r.up), pa = a.Q[a.ic]; JRT.pos(a, a.up ? a.s[a.ic] : a.L - a.s[a.ic], o); const xa = o[0]; let best = 1e9, xb = 0; for (const q of b.Q) if (Math.abs(q[1] - pa[1]) < best) { best = Math.abs(q[1] - pa[1]); xb = q[0]; } if (!(xa < xb - 2)) lh = lh || k + ' 北行き ' + xa.toFixed(1) + ' 南行き ' + xb.toFixed(1); }
  ok('左側通行(北行きが西)', !lh, '全系統', lh || '全て');
  X.camera.position.set(-230, 30, -1300); let n = 0; for (let i = 0; i < 600; i++) { X.stepXRail(0.5); n = Math.max(n, JRT.live); } ok('近くの車両を描く', n > 20, '>20両', '最大 ' + n + '両');
  // 前照灯と尾灯:先頭車の印(aTl)は、1編成につき 0(先頭)と 1(最後尾)が1つずつ=同じ数
  let a0 = 0, a1 = 0, wr = 0; for (let i = 0; i < 40; i++) { X.stepXRail(5); for (const k in JRT.S) { const D = JRT.S[k], A = D.head.geometry.attributes.aTl.array; for (let j = 0; j < D.nh; j++) { if (A[j] > 0.5) a1++; else a0++; } if (Array.from(D.mid.geometry.attributes.aTl.array).some((v) => v)) wr++; } }
  const src2 = fs.readFileSync(path, 'utf8'); ok('最後尾は尾灯・先頭は前照灯', a0 > 20 && a1 > 20 && Math.abs(a0 - a1) < 0.35 * a0 && !wr && /if\(aTl>\.5\)/.test(src2) && /#ff2a18/.test(src2), '先頭と最後尾が同じくらい', '先頭 ' + a0 + '・最後尾 ' + a1);
}
console.log(ng ? 'RESULT: FAIL(' + ng + '項目NG)' : 'RESULT: PASS'); process.exit(ng ? 1 : 0);

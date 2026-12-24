// 線形・縦断・構造の数値検証(品川版 ③)。
//
//   京王版の verify_line.js は京王の留置線・交差鉄道に依存するので、品川版では線区に依存しない数値を
//   ここで測る。基準値は検証側が持つ(HTML からは読まない。CLAUDE.md の「検証の基準値」の表と同じ)。
//     ・最小曲線半径(線路中心。20m の弦の3点の外接円)
//     ・最急勾配(レール面。10m の差分)/ホームの中の勾配(新設の駅)
//     ・構造物の半幅 − 最も外の線路の中心(高架・掘割の縁から線路まで)
//     ・JR 等の線路の上の桁下の離隔(国土地理院の線路の中心 → 地表+レール面の高さ)
//     ・道路の上の桁下の離隔(国土地理院の道路の面)
//     ・JR 等の線路の上・道路の上に立つ高架の柱の数
//     ・品川の停止位置がホームに収まり、8両(2100形)がホームに入ること
//   使い方: node tools/verify_geom.js [keikyu_shinagawa_3d.html]
const path = process.argv[2] || 'keikyu_shinagawa_3d.html';
const X = require('./stub_three')(path,
  'DOM:DOM,STA:STA,frame:frame,railY:railY,prjXY:prjXY,deckHalf:deckHalf,TRACKS:TRACKS,platRange:platRange,' +
  'stopPosOf:stopPosOf,DECK_END:DECK_END,PS0:PS0,DECK_DROP:DECK_DROP,GIRDER:GIRDER,terH:terH,' +
  'GSR:(typeof GSR!=="undefined"?GSR:null),ROADS_PL:ROADS_PL,VIA_COLS:VIA_COLS,K21:K21,TRAIN_CARS:TRAIN_CARS,' +
  'cutTris:cutTris,surfH:surfH,jrAt:jrAt,MNT:MNT,STRUCT:STRUCT,roadHit:roadHit,RAIL_TOP:RAIL_TOP,' +
  'VIA_THRU:(typeof VIA_THRU!=="undefined"?VIA_THRU:[]),PIERS:PIERS,SG_DECK:(typeof SG_DECK!=="undefined"?SG_DECK:[])');

/* ---- 検証側が独立に持つ基準値 ---- */
const REF = {
  R_MIN: 169,          // 最小曲線半径(線路中心)[m]。2026-12-25 利用者の確認「最も急なカーブは半径170mとなる見込み」(以前は推定の線形の下限 140m)
  R_TIGHT: 170, R_TOL: 1, R_AT: [880, 1030],   // 最も急な線路(上り・下りの各線)の半径[m]と許す差、それがある範囲(八ツ山)の s
  G_MAX: 0.035,        // 最急勾配(35‰)
  G_PLAT: 0.005,       // ホームの中の勾配(5‰)
  // 北品川の保守線と保守用斜路(東京都のパンフレット 000051458 p.4 の平面図・縦断図、p.6 の d-d 断面からの読み取り)
  MNT: {OFF: 11.5, EDGE: 14.5, TOL: 0.5, STA: [628, 741],          // 保守線の中心・床版の西の縁(線路の中心から西へ)[m]、ホームの範囲
    RAMP: [[505, 14.8], [533, 12.9], [562, 10.8], [591, 8.8]], RT: 0.6, TOP: 493, BOT: 604,    // 斜路の路面の TP と読み取りの誤差
    GRADE: 0.10, ROOM: 4.0, HW: 1.6},                               // 斜路の勾配・斜路の上の桁下(作業車)・保守線の車両の半幅
  EDGE: 2.34,          // 構造物の半幅 − 最も外の線路の中心[m](車両限界の半幅 1.70 + 保守の通路など)
  JR_CLEAR: 6.0,       // JR 等の線路のレール面から桁下まで[m](架線を張る高さ)
  JR_RAIL_H: 0.46,     // 描いた JR の線路のレール面の高さ(地表から。道床 0.30+レール 0.16)
  ROAD_CLEAR: 4.7,     // 道路の上の桁下の離隔[m](道路構造令の建築限界 4.5m+余裕)
  AT_GRADE: 2.0, GRADE_S: 1300,   // 地平区間:レール面と地表の差[m]がこれ未満・始まりの s(縦断図で線路が地表に着く所)
  ROAD_Y: 0.12,        // 道路の面の高さ(地表から)
  JR_COL: 2.5,         // 柱が JR 等の線路の中心から離れるべき距離[m]
  STOP_FIT: 1.0,       // 編成の両端とホームの端の余裕[m]
  GIRDER: 2.4,         // 標準の RC 桁(縦梁・横梁)の下端:レール面からの深さ[m]
  DECK_DROP: 0.55, THRU_FLOOR: 1.05,   // 下路桁:床版の上面(レール面−0.55)から床組の下端まで[m]
  THRU_SPAN: 34,       // これを超える径間は下路桁(鋼)にする[m]
  CAT_TOP: 6.15,       // 京急の架線が占める高さの上端(レール面から。き電ちょう架線 5.90+余裕 0.25)
  CAT_GAP: 0.3,        // 自由通路の床の下端と架線の上端の離隔[m]
  CROSS: 45,           // 「線路を横切る道路」とみなす角度[°](道路の面の主軸と線路の接線。これ未満は線路に沿う道路=別線の用地)
};

const rows = [];
let ng = 0;
function ok(name, cond, expect, got) { if (!cond) ng++; rows.push([name, expect, got, cond ? 'OK' : 'NG']); }

/* ---- 1. 最小曲線半径 ---- */
{
  let rmin = Infinity, at = null;
  const P = (s) => X.frame(s, 0);
  for (let s = X.DOM.x0 + 10; s <= X.DOM.x1 - 10; s += 1) {
    const a = P(s - 10), b = P(s), c = P(s + 10);
    const ab = Math.hypot(b.x - a.x, b.z - a.z), bc = Math.hypot(c.x - b.x, c.z - b.z), ca = Math.hypot(a.x - c.x, a.z - c.z);
    const cr = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));   // 2×三角形の面積
    const R = cr < 1e-9 ? Infinity : ab * bc * ca / (2 * cr);
    if (R < rmin) { rmin = R; at = s; }
  }
  ok('最小曲線半径(線路中心)', rmin >= REF.R_MIN, '≥' + REF.R_MIN + 'm', rmin.toFixed(0) + 'm(s=' + at + ')');
  // 上り・下りの線路ごと(線路の中心からの振れ zf を含む実際の線路の形)の最小半径。同じ ±10m の3点の円
  let tm = Infinity, ts = null, tid = '';
  for (const t of X.TRACKS) { if (!/^本線/.test(t.id)) continue;
    for (let s = Math.max(t.x0, X.DOM.x0) + 10; s <= Math.min(t.x1, X.DOM.x1) - 10; s += 1) {
      const a = X.frame(s - 10, t.zf(s - 10)), b = X.frame(s, t.zf(s)), c = X.frame(s + 10, t.zf(s + 10));
      const cr = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)); if (cr < 1e-9) continue;
      const R = Math.hypot(b.x - a.x, b.z - a.z) * Math.hypot(c.x - b.x, c.z - b.z) * Math.hypot(a.x - c.x, a.z - c.z) / (2 * cr);
      if (R < tm) { tm = R; ts = s; tid = t.id; } } }
  ok('最も急なカーブ(線路ごと・八ツ山)', Math.abs(tm - REF.R_TIGHT) <= REF.R_TOL && ts >= REF.R_AT[0] && ts <= REF.R_AT[1],
    REF.R_TIGHT + '±' + REF.R_TOL + 'm・s' + REF.R_AT.join('〜'), tm.toFixed(1) + 'm(s=' + ts + ' ' + tid + ')');
}

/* ---- 2. 勾配 ---- */
const grade = (s) => (X.railY(s + 5) - X.railY(s - 5)) / 10;
{
  let gmax = 0, at = null;
  for (let s = X.DOM.x0 + 5; s <= X.DOM.x1 - 5; s += 1) { const g = Math.abs(grade(s)); if (g > gmax) { gmax = g; at = s; } }
  ok('最急勾配', gmax <= REF.G_MAX + 1e-4, '≤' + REF.G_MAX * 1000 + '‰', (gmax * 1000).toFixed(1) + '‰(s=' + at + ')');
  for (const st of X.STA) {
    const r = X.platRange(st); let g = 0;
    for (let s = r[0] + 5; s <= r[1] - 5; s += 1) g = Math.max(g, Math.abs(grade(s)));
    ok('ホームの中の勾配(' + st.n + ')', g <= REF.G_PLAT + 1e-6, '≤' + REF.G_PLAT * 1000 + '‰', (g * 1000).toFixed(2) + '‰');
  }
}

/* ---- 3. 構造物の半幅 − 最も外の線路 ---- */
{
  let mmin = Infinity, at = null;
  for (let s = X.DOM.x0; s <= X.DECK_END; s += 1) {
    let o = 0; for (const t of X.TRACKS) if (s >= t.x0 && s <= t.x1 && !/^保守線/.test(t.id)) o = Math.max(o, Math.abs(t.zf(s)));   // 保守線は床版が別(下の 3b)
    const m = X.deckHalf(s) - o; if (m < mmin) { mmin = m; at = s; }
  }
  ok('構造の半幅 − 最も外の線路', mmin >= REF.EDGE - 1e-6, '≥' + REF.EDGE + 'm', mmin.toFixed(2) + 'm(s=' + at + ')');
}

/* ---- 3b. 北品川の保守線と保守用斜路 ---- */
{
  const M = X.MNT, R = REF.MNT, t = X.TRACKS.find((q) => /^保守線/.test(q.id)), slab = X.STRUCT.filter((q) => q.tag === '保守線の床版');
  ok('保守線がある・ホームの範囲を通る', !!t && t.x0 < R.STA[0] && t.x1 >= R.STA[1], 's ' + R.STA.join('〜'), t ? t.x0.toFixed(0) + '〜' + t.x1.toFixed(0) : '無い');
  let d1 = 0, m = 9, bad = null;
  if (t) for (let s = Math.ceil(t.x0); s <= t.x1; s++) {
    if (s >= R.STA[0] && s <= R.STA[1]) d1 = Math.max(d1, Math.abs(-t.zf(s) - R.OFF), Math.abs(M.out(s) - R.EDGE));
    m = Math.min(m, Math.max(X.deckHalf(s), M.out(s)) + t.zf(s));
    // 作業車の通る空間(半幅 HW・レール面+0.3〜3.8m)に高欄・壁・外装が入らない
    for (const q of X.STRUCT) if (s >= q.s0 && s <= q.s1 && /高欄|外装|柱|上屋|大屋根/.test(q.tag) && !bad) {
      if (q.tag === '高欄') { if (Math.abs(-t.zf(s) - X.deckHalf(s)) < R.HW + 0.1 && q.o1 < 0) bad = '高欄 s=' + s; }
      else if (q.s1 - q.s0 < 3 && q.o0 < t.zf(s) + R.HW && q.o1 > t.zf(s) - R.HW && q.y1 > X.railY(s) + 0.3 && q.y0 < X.railY(s) + 3.8) bad = q.tag + ' s=' + s;
    }
  }
  ok('保守線の位置・床版の縁(d-d 断面)', !!t && d1 <= R.TOL, R.OFF + 'm・' + R.EDGE + 'm(±' + R.TOL + ')', d1.toFixed(2) + 'm の差');
  ok('保守線の中心 → 床版の縁', m >= REF.EDGE - 1e-6 && slab.length > 0, '≥' + REF.EDGE + 'm', m.toFixed(2) + 'm・床版 ' + slab.length + '区画');
  ok('保守線の車両の空間に高欄・柱が無い', bad === null, '0件', bad || '0件');
  let dr = 0, g = 0, room = 9, dt = 9, db = 9, off = 9;
  for (const [s, tp] of R.RAMP) dr = Math.max(dr, Math.abs(M.rampY(s) + 3 - tp));
  for (let s = R.TOP - 5; s <= R.BOT; s++) {
    g = Math.max(g, Math.abs(M.rampY(s + 1) - M.rampY(s)));
    const eo = Math.max(X.deckHalf(s), M.out(s)); if (eo > -M.rOff - M.rHw + 0.3) room = Math.min(room, X.railY(s) - (s < M.cols[0].s - 2 ? REF.DECK_DROP + 0.40 : REF.GIRDER) - M.rampY(s));   // 柱の列より南は床版(厚 0.40)だけ、北は横梁の下端
    off = Math.min(off, -M.rOff - M.rHw - X.deckHalf(Math.min(s, 575)));
  }
  { const f = X.frame(R.BOT, M.rOff); dt = Math.abs(M.rampY(R.TOP - 4) - X.railY(R.TOP - 4) - X.RAIL_TOP); db = Math.abs(M.rampY(R.BOT) - X.terH(f.x, f.z) - REF.ROAD_Y); }
  ok('斜路の路面の高さ(縦断図)', dr <= R.RT, '±' + R.RT + 'm', dr.toFixed(2) + 'm');
  ok('斜路の上端=レール面・下端=地表', dt <= 0.05 && db <= 0.35, '≤0.05・≤0.35m', dt.toFixed(2) + '・' + db.toFixed(2) + 'm');
  ok('斜路の勾配', g <= R.GRADE, '≤' + R.GRADE * 100 + '%', (g * 100).toFixed(1) + '%');
  ok('斜路の上の桁下', room >= R.ROOM, '≥' + R.ROOM + 'm', room.toFixed(2) + 'm');
  let cb = null; for (const c of M.cols) { if (c.s < R.BOT && Math.abs(c.o - M.rOff) < M.rHw + 0.45) cb = '斜路の中 s=' + c.s; const f = X.frame(c.s, c.o); if (X.roadHit(f.x, f.z, 0.3)) cb = '道路の上 s=' + c.s; }
  for (const s of M.piers) { const f = X.frame(s, M.rOff); if (X.roadHit(f.x, f.z, 0.3)) cb = '橋脚が道路の上 s=' + s; }
  ok('保守線・斜路の柱が道路と斜路に入らない', cb === null && M.cols.length >= 8 && M.piers.length >= 5, '0本', cb || '0本(柱 ' + M.cols.length + '・橋脚 ' + M.piers.length + ')');
}

/* ---- 4. JR 等の線路の上の桁下の離隔 ---- */
// 桁の下端:標準の RC 桁は縦梁・横梁の下端(レール面−GIRDER)、下路桁の径間は床組の下端(床版の上面−THRU_FLOOR)
const inThru = (s) => X.VIA_THRU.some((q) => s > q.s0 && s < q.s1);
const bottom = (s) => inThru(s) ? X.railY(s) - REF.DECK_DROP - REF.THRU_FLOOR : X.railY(s) - REF.GIRDER;
{
  let cmin = Infinity, at = null, n = 0;
  if (X.GSR) for (const L of X.GSR.rails) for (let i = 0; i < L.length - 1; i++) {
    const A = L[i], B = L[i + 1], k = Math.max(1, Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / 2));
    for (let j = 0; j <= k; j++) {
      const x = A[0] + (B[0] - A[0]) * j / k, z = A[1] + (B[1] - A[1]) * j / k, q = X.prjXY(x, z);
      if (q.s < X.DOM.x0 || q.s > X.DECK_END || Math.abs(q.off) > X.deckHalf(q.s)) continue;
      const c = bottom(q.s) - (((h) => h ? h.y : X.terH(x, z))(X.jrAt(x, z, 4)) + REF.JR_RAIL_H); n++;
      if (c < cmin) { cmin = c; at = q.s; }
    }
  }
  ok('JR 等の線路の上の桁下の離隔', n > 0 && cmin >= REF.JR_CLEAR, '≥' + REF.JR_CLEAR + 'm',
     n ? cmin.toFixed(2) + 'm(s=' + at.toFixed(0) + '・' + n + '点)' : '線路が高架の下に無い');
}

/* 4b(道路橋と JR 等の線路の上下)は 2026-12-22 に verify_jr.js(⑮。橋を立体にして桁下を測る)へ移した */

/* ---- 5. 道路の上の桁下の離隔 ---- */
{
  let cmin = Infinity, at = null, n = 0;
  for (const R of X.ROADS_PL) for (const p of R.P) {
    const q = X.prjXY(p[0], p[1]);
    if (q.s < X.DOM.x0 || q.s > X.DECK_END || Math.abs(q.off) > X.deckHalf(q.s) + 1) continue;
    if (X.railY(q.s) - X.surfH(p[0], p[1]) < REF.AT_GRADE) continue;      // 地平区間(桁が無い)は下の「道路の面を描かない」で見る
    const c = bottom(q.s) - (X.surfH(p[0], p[1]) + REF.ROAD_Y); n++;
    if (c < cmin) { cmin = c; at = q.s; }
  }
  // 地平区間:線路とホームの下になる現況の道路の面は切り抜いて描かない(構造物の幅の中の点が切り抜いた後の三角形に入らない)
  let left = 0, nG = 0;
  for (const R of X.ROADS_PL) {
    const S = R.P.map((p) => X.prjXY(p[0], p[1])); if (Math.max(...S.map((q) => q.s)) < REF.GRADE_S || Math.min(...S.map((q) => q.s)) > X.DECK_END || Math.min(...S.map((q) => Math.abs(q.off))) > 80) continue;
    const G = X.cutTris(R.P); nG++;
    // 京急の帯の中の点(s は 1m ごと・横は 1m ごとと縁の 5cm 内)が、切り抜いた後の三角形の中に無いこと
    const s0 = Math.max(REF.GRADE_S, Math.min(...S.map((q) => q.s))), s1 = Math.min(X.DECK_END, Math.max(...S.map((q) => q.s)));
    const near = G.T.map((t) => t.map((k) => G.V[k])).filter((t) => t.some((v) => { const q = X.prjXY(v[0], v[1]); return Math.abs(q.off) < X.deckHalf(q.s) + 30; }));
    if (near.length) for (let q = Math.ceil(s0); q <= s1; q++) { const h = X.deckHalf(q), O = [-h + 0.05, h - 0.05]; for (let o = Math.ceil(-h); o < h; o++) O.push(o);
      for (const o of O) { const f = X.frame(q, o); if (near.some(([a, b, c]) => { const d = (u, v) => (v[0] - u[0]) * (f.z - u[1]) - (v[1] - u[1]) * (f.x - u[0]), e = [d(a, b), d(b, c), d(c, a)]; return e.every((w) => w > 0) || e.every((w) => w < 0); })) left++; } }
  }
  ok('地平区間の下に現況の道路の面が残らない', nG > 0 && left === 0, '0点', left + '点(道路 ' + nG + '面)');
  ok('道路の上の桁下の離隔', n > 0 && cmin >= REF.ROAD_CLEAR, '≥' + REF.ROAD_CLEAR + 'm',
     n ? cmin.toFixed(2) + 'm(s=' + at.toFixed(0) + '・' + n + '点)' : '道路が高架の下に無い');
}

/* ---- 6. JR 等の線路の上・道路の上の高架の柱 ---- */
{
  const jr = [];
  if (X.GSR) for (const L of X.GSR.rails) for (let i = 0; i < L.length - 1; i++) {
    const A = L[i], B = L[i + 1], k = Math.max(1, Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) / 1));
    for (let j = 0; j <= k; j++) jr.push([A[0] + (B[0] - A[0]) * j / k, A[1] + (B[1] - A[1]) * j / k]);
  }
  const inPoly = (P, x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i], b = P[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  // 道路の面の主軸の向き(主成分)。線路の接線との角度で「横切る道路」かを決める
  const axis = (R) => { let mx = 0, mz = 0; for (const p of R.P) { mx += p[0]; mz += p[1]; } mx /= R.P.length; mz /= R.P.length;
    let a = 0, b = 0, c = 0; for (const p of R.P) { const dx = p[0] - mx, dz = p[1] - mz; a += dx * dx; b += dx * dz; c += dz * dz; }
    return 0.5 * Math.atan2(2 * b, a - c); };
  const crossing = (R, s) => { const f0 = X.frame(s, 0), f1 = X.frame(s + 1, 0), tl = Math.atan2(f1.z - f0.z, f1.x - f0.x);
    let d = Math.abs(((axis(R) - tl) % Math.PI + Math.PI) % Math.PI); if (d > Math.PI / 2) d = Math.PI - d; return d * 180 / Math.PI >= REF.CROSS; };
  let nJ = 0, nR = 0, nC = 0, eJ = null, eR = null;
  for (const c of X.VIA_COLS) for (const o of c.offs) {
    const f = X.frame(c.s, o); nC++;
    if (jr.some((p) => Math.hypot(p[0] - f.x, p[1] - f.z) < REF.JR_COL)) { nJ++; if (!eJ) eJ = 's=' + c.s.toFixed(0); }
    if (c.s >= X.PS0 && X.ROADS_PL.some((R) => f.x > R.bb[0] && f.x < R.bb[1] && f.z > R.bb[2] && f.z < R.bb[3] && inPoly(R.P, f.x, f.z) && crossing(R, c.s))) {
      nR++; if (!eR) eR = 's=' + c.s.toFixed(0); }
  }
  ok('JR 等の線路の上の柱', nC > 0 && nJ === 0, '0本(中心から ' + REF.JR_COL + 'm 以内)', nJ + '本' + (eJ ? '(' + eJ + ')' : '') + ' / 柱 ' + nC + '本');
  ok('線路を横切る道路の上の柱(事業区間)', nR === 0, '0本', nR + '本' + (eR ? '(' + eR + ')' : ''));
}

/* ---- 6b. 長い径間は下路桁 ---- */
{
  const P = X.PIERS.slice().sort((a, b) => a - b); let bad = null, n = 0;
  for (let i = 1; i < P.length; i++) {
    if (P[i] - P[i - 1] <= REF.THRU_SPAN) continue; n++;
    if (!X.VIA_THRU.some((q) => Math.abs(q.s0 - P[i - 1]) < 0.01 && Math.abs(q.s1 - P[i]) < 0.01) && !bad) bad = P[i - 1].toFixed(0) + '〜' + P[i].toFixed(0);
  }
  ok('径間 ' + REF.THRU_SPAN + 'm 超は下路桁', bad === null, '全て', bad ? bad + ' が RC 桁' : n + '径間(下路桁 ' + X.VIA_THRU.length + '径間)');
}

/* ---- 6b'. JR 等の線路を跨ぐ径間は下路トラス(八ツ山跨線々路橋。東京都の架設写真) ---- */
{
  let bad = null, nJ = 0;
  for (const T of X.VIA_THRU) {
    let jr = false;
    if (X.GSR) for (const L of X.GSR.rails) for (const p of L) { const q = X.prjXY(p[0], p[1]); if (q.s > T.s0 && q.s < T.s1 && Math.abs(q.off) < X.deckHalf(q.s)) jr = true; }
    if (jr) { nJ++; if (!T.truss && !bad) bad = T.s0.toFixed(0) + '〜' + T.s1.toFixed(0) + ' が下路桁'; }
  }
  ok('JR 等の線路を跨ぐ径間は下路トラス', bad === null && nJ > 0, '全て', bad || nJ + '径間');
}

/* ---- 6c. 品川の東西自由通路・西口駅前広場デッキ ---- */
{
  // デッキ・通路の下の道路(国土地理院の道路の面)の桁下
  let cmin = Infinity, at = null, n = 0;
  for (const d of X.SG_DECK) for (const R of X.ROADS_PL) for (const p of R.P) {
    const q = X.prjXY(p[0], p[1]); if (!d.inside(q.s, q.off, 0)) continue;
    const c = d.y0 - (X.surfH(p[0], p[1]) + REF.ROAD_Y); n++;
    if (c < cmin) { cmin = c; at = d.kind; }
  }
  ok('西口デッキ・自由通路の下の道路の桁下', X.SG_DECK.length > 0 && n > 0 && cmin >= REF.ROAD_CLEAR, '≥' + REF.ROAD_CLEAR + 'm',
     X.SG_DECK.length ? (n ? cmin.toFixed(2) + 'm(' + at + '・' + n + '点)' : '道路が下に無い') : 'デッキが無い');
  // 線路の上を渡る部分(京急の線路の帯の中)の床の下端と京急の架線
  let gmin = Infinity, ga = null;
  for (const d of X.SG_DECK) for (let s = d.s0; s <= d.s1; s += 2) for (const t of X.TRACKS) {
    if (s < t.x0 || s > t.x1) continue; const o = t.zf(s); if (!d.inside(s, o, 0)) continue;
    const g = d.y0 - (X.railY(s) + REF.CAT_TOP); if (g < gmin) { gmin = g; ga = d.kind + ' s=' + s.toFixed(0); }
  }
  // 橋上駅舎(線路をまたぐ本体)は 7章 concourse。ここでは延伸の部分が線路に掛からないことも含めて見る
  ok('自由通路の床の下端と京急の架線', gmin === Infinity || gmin >= REF.CAT_GAP, '≥' + REF.CAT_GAP + 'm(架線の上端 レール面+' + REF.CAT_TOP + 'm)',
     gmin === Infinity ? '延伸の部分は線路に掛からない' : gmin.toFixed(2) + 'm(' + ga + ')');
}

/* ---- 7. 品川の停止位置と編成の長さ ---- */
{
  const L = (X.TRAIN_CARS - 1) * X.K21.PITCH + X.K21.LEN;
  for (const st of X.STA.filter((q) => q.n === '品川')) {
    const r = X.platRange(st);
    for (const d of [1, -1]) {
      const head = X.stopPosOf(st, d), tail = head - d * L;
      const a = Math.min(head, tail), b = Math.max(head, tail);
      ok('停止位置(' + st.n + (d > 0 ? '・泉岳寺方面' : '・横浜方面') + ')', a >= r[0] + REF.STOP_FIT - 1e-6 && b <= r[1] - REF.STOP_FIT + 1e-6,
         'ホーム ' + r[0].toFixed(1) + '〜' + r[1].toFixed(1) + ' の内(余裕' + REF.STOP_FIT + 'm)', a.toFixed(1) + '〜' + b.toFixed(1) + '(' + L.toFixed(1) + 'm)');
    }
  }
}

/* ---- 表 ---- */
const w = (t, n) => { t = String(t); let l = 0; for (const ch of t) l += ch.charCodeAt(0) > 255 ? 2 : 1; return t + ' '.repeat(Math.max(1, n - l)); };
for (const r of rows) console.log(w(r[0], 36) + w(r[1], 34) + w(r[2], 40) + r[3]);
console.log(ng ? 'RESULT: FAIL(' + ng + '項目NG)' : 'RESULT: PASS');
process.exit(ng ? 1 : 0);

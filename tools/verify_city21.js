// 街並み・自動車・歩く人・再開発(計画)・現況の重ね・地形の上の高さの数値検証(品川版 ⑰。2026-12-23)。
//   京王版 verify_city.js のうち品川に当てはまる項目を、線区の値(交差鉄道・玉川上水など)を外して書き直したもの。基準は検証側が持つ。
//   使い方: node tools/verify_city21.js [keikyu_shinagawa_3d.html]
const path = process.argv[2] || 'keikyu_shinagawa_3d.html';
const X = require('./stub_three')(path, 'CITY:CITY,CITY_LODS:CITY_LODS,bldWinPatch:bldWinPatch,cityLod:cityLod,PLAN:PLAN,NOWV:NOWV,SG_DECK:SG_DECK,MNT:MNT,ROADS_PL:ROADS_PL,BRG:BRG,JRL:JRL,jrAt:jrAt,' +
  'RD_CARS:RD_CARS,RD_LANES:RD_LANES,stepRoadCars:stepRoadCars,carsDraw:carsDraw,PEDS:PEDS,SIDEWALKS:SIDEWALKS,pedPos:pedPos,stepPeds:stepPeds,surfH:surfH,terH:terH,' +
  'NK:NK,JRP:JRP,JRS:JRS,CONC_IN:CONC_IN,KB:KB,GSR:GSR,trains:trains,placeTrain:placeTrain,K21:K21,TRAIN_CARS:TRAIN_CARS,scene:scene,CONC_EXT:CONC_EXT,STAIRS:STAIRS,'+
  'prjXY:prjXY,frame:frame,railY:railY,deckHalf:deckHalf,cutHalf:cutHalf,DECK_END:DECK_END,DOM:DOM,VIA_COLS:VIA_COLS,GRD_S:GRD_S,STA:STA,LOOP:LOOP,camera:camera,waterHit:waterHit,Y_TP:Y_TP');
const REF = {
  BLD: 3000, TREE: 2500,       // 建物・木の数の下限(PLATEAU 2025年度と航空写真の緑から。線路から 480m の帯)
  BAND: 1.5,                   // 京急の構造物の縁から建物の壁まで[m](保守の通路と塀)
  JR: 2.0,                     // JR 等の線路の中心から建物の壁まで[m](在来線の車体の半幅 1.475+余裕 0.5。線路上空の建物は対象外=実データに含めない)
  JR_BAD: 0.004,               // 国土地理院の線路と PLATEAU の建物は作成年が違うので、食い違ってよい割合
  ROAD_IN: 0.6,                // 建物が道路の面へ食い込んでよい深さ[m](PLATEAU の建物と国土地理院の道路の面の位置の差)
  WATER: 1,                    // 水面に掛かってよい棟数(国土地理院の水面と PLATEAU の建物の作成年の違い。天王洲寄りの岸の1棟)
  BASE: 0.6,                   // 建物の下端が、足跡の角の地表より上に浮いてよい高さ[m]
  CAR: { N: 60, LANE: 10, TRUCK: 3, BUS: 3, COL: 2.0, HEAD: 8 },     // 台数・車線・高架の柱から[m]・向きの差[°]
  CAR3: { N: 50, DY: 0.25, HEAD: 10, LOOP: 6, VP: 9 },       // 環状第4号線・北口広場の車(速さは広場の中。30km/h=8.3m/s に余裕)
  PED: { N: 300, STEP: 0.35 }, // 歩く人の数・足元と路面(または歩道)の差[m]
  // 再開発の計画(公表値)。敷地面積[m²]・建物の高さの上端(TP。基準の高さ+公表の高さ)・階数。出典は reference/official_tokyo.md
  PLAN: { A: [23580, 5 + 155, 29], 'B-1': [27500, 20 + 140, 31], 'C-1': [16180, 5.1 + 155, 30], D: [4180, 30 + 135, 34] }, AREA: 0.08, TOP: 0.5,
  ST: { 北街区: [150, 28], '南-a': [150, 28], '南-b': [47, 9] },     // 品川駅街区:高さ・階数(公表)
  // JR 品川駅の北口:交通広場 約7,000m2・取付道路の幅 11.5m(港区議会 建設常任委員会 2019-11-22 資料5)・歩行者広場 約3,800m2(港区の資料)・
  //   駅ビル 地上10階・建築面積 約11,020m2・最高 約58〜59m(公表。地盤を TP3.0〜3.5 とみて上端 TP61〜62.5)
  NK: { T: [7000, 0.12], P: [3800, 0.12], B: [11020, 0.06], TOP: [61, 62.5], ST: 9, ROAD_W: [11, 13], GRADE: 0.09, CLR: 6.0, PIER: 2.2, STA_H: [18, 24] },
  // 現況の京急線の高さ(東京都 区部点群 2024年度を線路の帯で測った値。[s, TP]。新馬場の高架・北品川の地上駅の南・北品川・八ツ山・品川の高架駅)
  // PLATEAU の写真(plateau_tex.js):写真の色を使う建物の数・写真の面の数の下限、写真を貼る高さの下限[m](低い建物は近くでぼやけるので色だけ)、壁の色の範囲(青/赤の比の上限=青かぶりを取ってあるか・暗すぎない)
  TEX: { B: 300, S: 5000, H: 28, BLUE: 1.35, DARK: 0x20 },
  NOW: [[0, 12.4], [560, 8.6], [680, 8.6], [922, 9.9], [1396, 9.4]], NOW_TOL: 0.7,
};
let ng = 0; const rows = [];
const ok = (n, c, ref, v) => { if (!c) ng++; rows.push([n, ref, v, c ? 'OK' : 'NG']); };
const polyD = (P, x, z) => { let ins = false, d = 1e9; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[j], b = P[i];
  if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) ins = !ins;
  const dx = b[0] - a[0], dz = b[1] - a[1], l = dx * dx + dz * dz, t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0; d = Math.min(d, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t)); } return ins ? -d : d; };
const area = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p[0] * q[1] - q[0] * p[1]; } return Math.abs(a / 2); };
// 縁の点(角と、辺の 2m ごと)
const rim = (P) => { const R = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2)); for (let k = 0; k < n; k++) R.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); } return R; };
const half = (s, off) => Math.max(s > X.DECK_END ? X.cutHalf(s, off < 0 ? -1 : 1) : X.deckHalf(s), off < 0 && s < X.MNT.end ? X.MNT.out(s) : 0);
const B = X.CITY.buildings, T = X.CITY.trees, at = (x, z) => '(' + x.toFixed(0) + ',' + z.toFixed(0) + ')';
// 道路の面を 40m の格子に
const CELL = 40, G = new Map(); const roads = X.ROADS_PL.filter((R) => !(R.k === 2 && R.sec === 2));
for (const R of roads) for (let a = Math.floor(R.bb[0] / CELL); a <= Math.floor(R.bb[1] / CELL); a++) for (let b = Math.floor(R.bb[2] / CELL); b <= Math.floor(R.bb[3] / CELL); b++) { const k = a + ',' + b; if (!G.has(k)) G.set(k, []); G.get(k).push(R); }
const roadD = (x, z) => { let d = 9; for (const R of G.get(Math.floor(x / CELL) + ',' + Math.floor(z / CELL)) || []) if (x > R.bb[0] - 3 && x < R.bb[1] + 3 && z > R.bb[2] - 3 && z < R.bb[3] + 3) d = Math.min(d, polyD(R.P, x, z)); return d; };

ok('建物の数・木の数', B.length >= REF.BLD && T.length >= REF.TREE, '≥' + REF.BLD + '棟・≥' + REF.TREE + '本', B.length + '棟・' + T.length + '本');
{ // 建物:京急の構造物・JR の線路・道路・デッキ・水面・地表
  let bk = null, mk = 99, nj = 0, bj = null, nr = 0, br = null, bd = null, bw = null, bb = null, up = 0, nw = 0;
  for (const b of B) { if (!b.poly) continue; let jr = false, rd = 0, g = 1e9;
    for (const p of rim(b.poly)) { const q = X.prjXY(p[0], p[1]);
      if (q.s > X.DOM.x0 && q.s < X.DOM.x1) { const m = Math.abs(q.off) - half(q.s, q.off); if (m < mk) { mk = m; bk = at(p[0], p[1]) + ' s=' + q.s.toFixed(0); }
        for (const d of X.SG_DECK) if (d.inside(q.s, q.off, -0.5) && !bd) bd = d.kind + ' ' + at(p[0], p[1]); }
      const h = X.jrAt(p[0], p[1], REF.JR); if (h) jr = true;
      rd = Math.min(rd, roadD(p[0], p[1])); g = Math.min(g, X.terH(p[0], p[1])); }
    if (jr) { nj++; bj = bj || at(b.x, b.z); }
    if (rd < -REF.ROAD_IN) { nr++; br = br || at(b.x, b.z) + ' ' + rd.toFixed(2) + 'm'; }
    if (X.waterHit(b.x, b.z, 0)) { nw++; bw = bw || at(b.x, b.z); }
    if (b.base !== undefined) { up = Math.max(up, b.base - g); if (b.base - g > REF.BASE && !bb) bb = at(b.x, b.z) + ' ' + (b.base - g).toFixed(2) + 'm'; } }
  ok('建物が京急の構造物に掛からない', mk >= REF.BAND, '縁から ≥' + REF.BAND + 'm', mk.toFixed(2) + 'm ' + bk);
  ok('建物が JR 等の線路に掛からない', nj <= REF.JR_BAD * B.length, '線路の中心から ' + REF.JR + 'm・食い違い ≤' + REF.JR_BAD * 100 + '%', nj + '棟 ' + (bj || ''));
  ok('建物が道路の上に無い', nr === 0, '食い込み ≤' + REF.ROAD_IN + 'm', nr + '棟 ' + (br || ''));
  ok('建物がデッキ・自由通路に重ならない', !bd, '0棟', bd || '0棟'); ok('建物が水面の上に無い', nw <= REF.WATER, '≤' + REF.WATER + '棟', nw + '棟 ' + (bw || ''));
  ok('建物が地表から浮かない', !bb, '≤' + REF.BASE + 'm', bb || '最大 ' + up.toFixed(2) + 'm');
}
{ // 木
  let k = null, j = null, r = null, b2 = null, h = 0; const BG = new Map();
  for (const b of B) if (b.poly) { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of b.poly) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
    for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) for (let c = Math.floor(z0 / CELL); c <= Math.floor(z1 / CELL); c++) { const q = a + ',' + c; if (!BG.has(q)) BG.set(q, []); BG.get(q).push(b); } }
  for (const t of T) { const q = X.prjXY(t.x, t.z);
    if (q.s > X.DOM.x0 && q.s < X.DOM.x1 && Math.abs(q.off) - t.r < half(q.s, q.off) && !k) k = at(t.x, t.z) + ' s=' + q.s.toFixed(0) + ' off=' + q.off.toFixed(1);
    if (X.jrAt(t.x, t.z, 1.8) && !j) j = at(t.x, t.z);
    if (!/桜|街路樹/.test(t.kind) && roadD(t.x, t.z) < -0.3 && !r) r = t.kind + at(t.x, t.z);
    for (const b of BG.get(Math.floor(t.x / CELL) + ',' + Math.floor(t.z / CELL)) || []) if (polyD(b.poly, t.x, t.z) < 0 && !b2) b2 = t.kind + at(t.x, t.z);
    if (t.y !== undefined) h = Math.max(h, Math.abs(t.y - X.terH(t.x, t.z))); }
  ok('木が京急・JR の線路に掛からない', !k && !j, '0本', k || j || '0本'); ok('木の幹が道路・建物の中に無い', !r && !b2, '0本(街路樹・桜は道路の縁)', r || b2 || '0本');
  ok('木が地表に立つ', h <= 0.4, '≤0.4m', h.toFixed(2) + 'm');
}
{ // 自動車:道路の上・柱に当たらない・左側通行・向き・高さ・京急の地平区間に入らない
  const ALLC = X.RD_CARS, M = ALLC.meshes || {}, C = ALLC.filter((c) => !c.lane.y), nk = (k) => C.filter((c) => c.kind === k).length;
  ok('自動車の台数・車種', C.length >= REF.CAR.N && X.RD_LANES.length >= REF.CAR.LANE && nk('truck') >= REF.CAR.TRUCK && nk('bus') >= REF.CAR.BUS, '≥' + REF.CAR.N + '台・≥' + REF.CAR.LANE + '車線・トラックとバス 各 ≥3', C.length + '台・' + X.RD_LANES.length + '車線・トラック ' + nk('truck') + '・バス ' + nk('bus'));
  X.carsDraw(true); const pos = (c) => { const q = M[c.kind].mats[c.mi], Q = q.q; return { x: q.p.x, y: q.p.y, z: q.p.z, hx: 1 - 2 * (Q.y * Q.y + Q.z * Q.z), hz: 2 * (Q.x * Q.z - Q.w * Q.y) }; };
  const cols = []; for (const c of X.VIA_COLS) for (const o of c.offs) { const f = X.frame(c.s, o); cols.push([f.x, f.z]); } for (const c of X.MNT.cols) { const f = X.frame(c.s, c.o); cols.push([f.x, f.z]); }
  let bad = null, L = 0, R = 0, hw = 0, dy = 0, gr = null, ov = null; let prev = C.map(pos);
  for (let k = 0; k < 180 && !bad; k++) { X.stepRoadCars(0.5); X.carsDraw(true); const P = C.map(pos);
    P.forEach((q, i) => { if (bad) return; const c = C[i], v = prev[i], dx = q.x - v.x, dz = q.z - v.z, d = Math.hypot(dx, dz), pj = X.prjXY(q.x, q.z);
      const onB = X.BRG.some((b) => q.x > b.bb[0] - 3 && q.x < b.bb[1] + 3 && q.z > b.bb[2] - 3 && q.z < b.bb[3] + 3);
      if (!onB && roadD(q.x, q.z) > 0.25) bad = '道路の外 ' + at(q.x, q.z); if (cols.some((p) => Math.hypot(p[0] - q.x, p[1] - q.z) < REF.CAR.COL)) bad = '柱に近い ' + at(q.x, q.z);
      if (pj.s > X.GRD_S && pj.s < X.DOM.x1 && Math.abs(pj.off) < half(pj.s, pj.off) + 0.5 && !gr) gr = 's=' + pj.s.toFixed(0) + ' off=' + pj.off.toFixed(1);
      { const l = Math.hypot(q.hx, q.hz) || 1, w = c.L * 0.31, e = [-1, 1].map((s) => X.surfH(q.x + q.hx / l * w * s, q.z + q.hz / l * w * s)); dy = Math.max(dy, Math.min(Math.abs(q.y - X.surfH(q.x, q.z)), Math.abs(q.y - (e[0] + e[1]) / 2))); }   // 長い車は前後の車輪の所の路面の平均に載る
      if (d > 0.5 && d < 20) { hw = Math.max(hw, Math.acos(Math.max(-1, Math.min(1, (dx * q.hx + dz * q.hz) / d / Math.hypot(q.hx, q.hz)))) * 57.3);
        if (c.lane.off > 0) { let px, pz; if (c.lane.kind === '並') { const f = X.frame(pj.s, c.lane.oc(pj.s)); px = q.x - f.x; pz = q.z - f.z; } else { const l = c.lane, t = (q.x - l.cx) * l.dx + (q.z - l.cz) * l.dz; px = q.x - l.cx - l.dx * t; pz = q.z - l.cz - l.dz * t; } if (px * dz - pz * dx > 0) L++; else R++; } } });
    if (!ov) for (const l of X.RD_LANES) { const A = P.filter((_, i) => C[i].lane === l), D = C.filter((c) => c.lane === l); for (let i = 0; i < A.length; i++) for (let j = i + 1; j < A.length; j++) { const d = Math.hypot(A[i].x - A[j].x, A[i].z - A[j].z); if (d > 0.01 && d < (D[i].L + D[j].L) / 2 + 0.9) ov = d.toFixed(1) + 'm ' + at(A[i].x, A[i].z); } }
    prev = P; }
  ok('自動車が道路の上・柱に当たらない', !bad, '90秒', bad || C.length + '台×180回'); ok('自動車が京急の地平区間に入らない', !gr, '0回', gr || '0回'); ok('左側通行・重ならない', L > 500 && !R && !ov, '右側 0', '左 ' + L + '・右 ' + R + (ov ? '・重なり ' + ov : ''));
  ok('自動車の向き・高さ', hw <= REF.CAR.HEAD && dy <= 0.6, '≤' + REF.CAR.HEAD + '°・路面から ≤0.6m', hw.toFixed(1) + '°・' + dy.toFixed(2) + 'm');
}
{ // 立体の車(環状第4号線・取付道路・北口広場)
  const N = X.NK, C = X.RD_CARS.filter((c) => c.lane.y), M = X.RD_CARS.meshes, H = REF.CAR3; const pos = (c) => { const q = M[c.kind].mats[c.mi], Q = q.q; return { x: q.p.x, y: q.p.y, z: q.p.z, hx: 1 - 2 * (Q.y * Q.y + Q.z * Q.z), hz: 2 * (Q.x * Q.z - Q.w * Q.y) }; };
  let bad = null, dy = 0, hd = 0, side = null, ov = null, pk = 9, vis = new Set(), stop = 0, vP = 0, jump = 0; X.carsDraw(true); let prev = C.map(pos);
  for (let k = 0; k < 480; k++) { X.stepRoadCars(0.25); X.carsDraw(true); const P = C.map(pos);
    P.forEach((q, i) => { const c = C[i], j = X.prjXY(q.x, q.z), s = j.s, o = j.off, inT = polyD(N.T, s, o) < -1.2, in4 = o > N.C.o0 && o < N.C.o1 && s > N.lin(N.C.S, o) + 4.4 && s < N.lin(N.C.N, o) - 4.4, inR = N.inR(s, o, -2.2 - 0.9), v = prev[i], dx = q.x - v.x, dz = q.z - v.z, d = Math.hypot(dx, dz);
      if (!inT && !in4 && !inR && !(s > 1606 && s < 1624 && o > 76 && o < 86) && !(s > 1738 && s < 1770 && o > 66 && o < 99)) bad = bad || c.lane.name + ' s=' + s.toFixed(1) + ' off=' + o.toFixed(1);
      const y = N.inC4(s, o, 0) ? N.c4(o) : s > 1616 ? N.rd(s) : N.Y2 - 3; dy = Math.max(dy, Math.abs(q.y - y));
      if (in4 && !(o > 60 && o < 110)) { const t = (s - N.lin(N.C.S, o)) / (N.lin(N.C.N, o) - N.lin(N.C.S, o)), east = X.prjXY(q.x + q.hx, q.z + q.hz).off > o; if (east !== (t > 0.5)) side = side || 's=' + s.toFixed(0) + ' off=' + o.toFixed(0); }
      if (inT) { vis.add(i); if (d / 0.25 > vP && d < 8) vP = d / 0.25; for (const p of N.parked) pk = Math.min(pk, Math.max(Math.abs(s - p[0]) - 1.25, Math.abs(o - p[1]) - 1.25) + 0); if (c.kind === 'bus' && d < 1e-6 && Math.abs(c.u - c.lane.stop) < 1) stop++; }
      if (d > 0.3 && d < 8) hd = Math.max(hd, Math.acos(Math.max(-1, Math.min(1, (dx * q.hx + dz * q.hz) / d / Math.hypot(q.hx, q.hz)))) * 57.3); });
    if (!ov && k % 4 === 0) for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { const dd = Math.hypot(P[i].x - P[j].x, P[i].z - P[j].z); if (dd < 11 && Math.abs(P[i].y - P[j].y) < 3 && C[i].lane === C[j].lane && Math.abs(C[i].u - C[j].u) < 40 && dd < (C[i].L + C[j].L) / 2 * 0.9) ov = dd.toFixed(1) + 'm s=' + X.prjXY(P[i].x, P[i].z).s.toFixed(0);
      else if (dd < 2.2 && Math.abs(P[i].y - P[j].y) < 3 && (C[i].lane !== C[j].lane || Math.abs(C[i].u - C[j].u) >= 40)) ov = '車線の間 ' + dd.toFixed(1) + 'm'; }
    prev = P; }
  ok('立体の車:台数・車線', C.length >= H.N && N.lanes.length === 4, '≥' + H.N + '台・4車線', C.length + '台・' + N.lanes.length + '車線'); ok('立体の車:路面の上・高さ', !bad && dy <= H.DY, '車道の内・±' + H.DY + 'm', (bad || '車道の内') + '・' + dy.toFixed(2) + 'm');
  ok('立体の車:左側通行・向き・重ならない', !side && hd <= H.HEAD && !ov, '右側 0・≤' + H.HEAD + '°', (side || '右側 0') + '・' + hd.toFixed(1) + '°・' + (ov || '重なり 0')); ok('立体の車:広場を回る・停留所に停まる', vis.size >= H.LOOP && stop > 20 && vP <= H.VP && pk >= 0.3, '2分で ≥' + H.LOOP + '台・速さ ≤' + H.VP + 'm/s・停まった車から離れる', vis.size + '台・' + vP.toFixed(1) + 'm/s・停車 ' + stop + 'コマ・' + pk.toFixed(1) + 'm');
}
{ // 歩く人
  const P = X.PEDS; let bad = null, mv = 0, h = 0, gr = null; const p0 = P.map(X.pedPos); for (let k = 0; k < 60; k++) { X.stepPeds(1);
    for (const m of P) { const q = X.pedPos(m), f = m.sw.f(m.u), lat = (q.x - f.x) * f.fz - (q.z - f.z) * f.fx, j = X.prjXY(q.x, q.z); if (Math.abs(lat) > m.sw.w / 2 + 1e-3 || !(m.sw.seg || []).some((s) => m.u >= s[0] - 0.01 && m.u <= s[1] + 0.01)) bad = bad || '歩道の外 ' + at(q.x, q.z);
      h = Math.max(h, Math.abs(q.y - X.surfH(q.x, q.z))); if (j.s > X.GRD_S && j.s < X.DOM.x1 && Math.abs(j.off) < half(j.s, j.off) && !gr) gr = 's=' + j.s.toFixed(0) + ' off=' + j.off.toFixed(1); } }
  P.forEach((m, i) => { const q = X.pedPos(m); if (Math.hypot(q.x - p0[i].x, q.z - p0[i].z) > 1) mv++; });
  ok('歩道を人が歩く', P.length >= REF.PED.N && !bad && mv > 0.85 * P.length, '≥' + REF.PED.N + '人・歩道の幅の内', P.length + '人・動いた ' + mv + (bad ? ' ' + bad : '')); ok('歩く人の高さ・地平区間に入らない', h <= REF.PED.STEP && !gr, '≤' + REF.PED.STEP + 'm・0回', h.toFixed(2) + 'm・' + (gr || '0回'));
}
/* LOD2 の壁の向きと写真(2026-12-24。以前は塔が敷地の隅にある建物などで 3,483面の壁が裏返り、外から抜けて見えた)。
   CityGML の面は外から見て反時計回り。データの並び順から求めた法線の向きに、描いた頂点の法線がそろっているか */
{
  let nW = 0, bad = 0, ex = null, nT = 0, uvBad = 0; const key = (x, y, z, n) => [x, y, z].map((v) => Math.fround(v).toFixed(1)).join() + '|' + n.map((v) => Math.round(v * 20)).join();
  const cl = []; const VT = new Set();
  for (const C of X.CITY_LODS) {
    if (!C.B || !C.B.some((b) => b.l2)) continue;
    if (!C.m[0]) C.m[0] = C.make(C);
    const V = new Set();
    for (const m of [C.m[0]].concat(C.mt || [])) { const p = m.geometry.attributes.position.array, n = m.geometry.attributes.normal.array;
      for (let i = 0; i < p.length; i += 3) { const a = [n[i], n[i + 1], n[i + 2]]; for (const d of [0, 0.02, -0.02]) V.add(key(p[i], p[i + 1], p[i + 2], a.map((v) => v + d))); }
      if (m !== C.m[0]) { const u = m.geometry.attributes.uv.array; nT += u.length / 2; for (const v of u) if (!(v >= 0 && v <= 1)) uvBad++; } }
    for (const b of C.B) if (b.l2) { let sx = 0, sz = 0, tot = 0;
      for (const S of b.l2) { if (S.t === 1) continue; let nx = 0, ny = 0, nz = 0; const Q = S.V;
        for (let i = 0; i < Q.length; i++) { const a = Q[i], c = Q[(i + 1) % Q.length]; nx += (a[1] - c[1]) * (a[2] + c[2]); ny += (a[2] - c[2]) * (a[0] + c[0]); nz += (a[0] - c[0]) * (a[1] + c[1]); }
        const l = Math.hypot(nx, ny, nz); if (l < 6) continue; nW++; sx += nx; sz += nz; tot += Math.hypot(nx, nz);
        if (![0, 0.02, -0.02].some((d) => V.has(key(Q[0][0], Q[0][1] + b.base, Q[0][2], [nx / l + d, ny / l + d, nz / l + d])))) { bad++; if (!ex) ex = at(Q[0][0], Q[0][2]); } }
      if (tot > 0) cl.push(Math.hypot(sx, sz) / tot); }
  }
  ok('LOD2 の壁が外を向く', nW > 8000 && !bad, '3m²以上の壁すべて', bad ? bad + '面が逆 ' + ex : nW + '面');
  const D = {}, fs = require('fs'), f = require('path').join(require('path').dirname(path), 'plateau_tex.js'); if (fs.existsSync(f)) new Function('globalThis', fs.readFileSync(f, 'utf8'))(D);
  const t = D.PLATEAU_TEX, tb = B.filter((b) => b.tex > 0), hi = B.filter((b) => b.lod2 && b.h >= REF.TEX.H && b.texHex != null), nS = tb.reduce((a, b) => a + b.tex, 0);
  ok('PLATEAU の写真を貼った建物と面', !!t && /PLATEAU/.test(t.source) && t.license === 'CC BY 4.0' && tb.length >= hi.length * 0.95 && nS >= REF.TEX.S && tb.every((b) => b.h >= REF.TEX.H) && nT > 3 * nS * 0.9 && !uvBad, '高さ ' + REF.TEX.H + 'm 以上の LOD2 の 95% 以上・出典あり', tb.length + '/' + hi.length + '棟・' + nS + '面・範囲外 ' + uvBad);
  const c = B.filter((b) => b.texHex !== null && b.texHex !== undefined), w = c.filter((b) => { const r = b.texHex >> 16, g = (b.texHex >> 8) & 255, q = b.texHex & 255; return Math.max(r, g, q) < REF.TEX.DARK || q > r * REF.TEX.BLUE; });
  ok('写真から取った壁の色', c.length >= REF.TEX.B && w.length <= c.length * 0.03, '≥' + REF.TEX.B + '棟・黒や真っ青が 3% 以下', c.length + '棟・外れ ' + w.length);
}
{ // 外装のシェーダのカメラの位置:three r128 は Lambert の材質に cameraPosition を渡さない(0 のまま)。自前の uCam がカメラの位置そのものを指すか。写真の材質にも近くの外装があるか
  const mk = (photo) => { const m = { userData: {} }; X.bldWinPatch(m, photo); const sh = { uniforms: {}, vertexShader: '#include <begin_vertex>', fragmentShader: '#include <color_fragment>\n#include <emissivemap_fragment>\n#include <dithering_fragment>' }; m.onBeforeCompile(sh); return sh; }, a = mk(false), b = mk(true);
  ok('外装の距離とカメラの位置', [a, b].every((s) => !/cameraPosition/.test(s.fragmentShader) && /uniform vec3 uCam/.test(s.fragmentShader) && s.uniforms.uCam && s.uniforms.uCam.value === X.camera.position) && /mix\(phC,diffuseColor\.rgb,nb\)/.test(b.fragmentShader), 'uCam=カメラの位置・写真の壁も近くは外装', 'OK');
  let n = 0, t = 0; for (const C of X.CITY_LODS) for (const q of C.B || []) if (q.l2) { t++; if (q.l2.some((S) => (S.fl || 0) & 71)) n++; }
  ok('LOD2 の建物の1階(店先・入口・扉)', n >= t * 0.7, '≥70%の棟', n + '/' + t + '棟');
}
{ // 現況「今の姿」:線路の高さ=点群の実測・JR の線路の上の桁下・柱・列車が今の線路の上・品川の停車位置がホームの中・切り替えで元に戻る
  const N = X.NOWV, all = []; X.scene.traverse((o) => all.push([o, o.layers.mask])); N.set(2);
  const hid = N.list(), names = new Set(hid.map((o) => o.name)), nHid = N.hid ? N.hid.length : 0; let h = 0; for (const [s, y] of REF.NOW) if (s > 220) h = Math.max(h, Math.abs(N.at(s, 0).y + X.Y_TP - y));
  let col = 9; for (const c of N.cols) for (const L of X.GSR.lines) for (let i = 1; i < L.p.length; i++) { const a = L.p[i - 1], b = L.p[i], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((c[0] - a[0]) * dx + (c[1] - a[1]) * dz) / (dx * dx + dz * dz || 1))); col = Math.min(col, Math.hypot(c[0] - a[0] - dx * t, c[1] - a[1] - dz * t)); }
  let clr = 99, sh = 0; for (const q of N.L) { const r = X.prjXY(q[0], q[1]); if (r.s < 240 || r.s > 1740) continue; let d = 1e9; for (let i = 1; i < N.P.length; i++) { const a = N.P[i - 1], b = N.P[i], dx = b.x - a.x, dz = b.z - a.z, k = Math.max(0, Math.min(1, ((q[0] - a.x) * dx + (q[1] - a.z) * dz) / (dx * dx + dz * dz))); d = Math.min(d, Math.hypot(q[0] - a.x - dx * k, q[1] - a.z - dz * k)); } sh = Math.max(sh, d); } for (let s = N.truss[0]; s < N.truss[1]; s += 2) { for (const o of [-4, 0, 4]) { const p = N.at(s, o); if (!X.jrAt(p.x, p.z, 2.2)) continue; clr = Math.min(clr, p.y - 0.95 - (X.terH(p.x, p.z) + 0.3)); } }
  // 許す差は八ツ山の急曲線(半径 約60〜100m)から:台車間 12.6m の弦の中央は 12.6²÷8R=0.2〜0.33m 内側、18m 間隔の弦は 0.1〜0.2m 短い。内側の線(半径がさらに 1.9m 小さい)と点の間隔 5m の誤差ぶんを足した
  let off = 0, dy = 0, gap = 0, st = null; for (const t of X.trains) { const x0 = t.x; for (const x of [560, 900, 1000, 1240, 1541]) { t.x = x; X.placeTrain(t); let pv = null; for (const c of t.cars) { if (!c.visible) continue; const P = c.position; let y = 0, d = 1e9; for (let i = 1; i < N.P.length; i++) { const a = N.P[i - 1], b = N.P[i], dx = b.x - a.x, dz = b.z - a.z, k = Math.max(0, Math.min(1, ((P.x - a.x) * dx + (P.z - a.z) * dz) / (dx * dx + dz * dz))), e = Math.hypot(P.x - a.x - dx * k, P.z - a.z - dz * k); if (e < d) { d = e; y = a.y + (b.y - a.y) * k; } } off = Math.max(off, Math.abs(d - 1.9)); dy = Math.max(dy, Math.abs(P.y - y)); if (pv) gap = Math.max(gap, Math.abs(pv.distanceTo(P) - X.K21.PITCH)); pv = P.clone(); } }
    if (t.dir > 0) { const head = 1430.016 + X.TRAIN_CARS * X.K21.PITCH / 2, a = head - N.shift(head), b = a - X.TRAIN_CARS * X.K21.PITCH, S = N.sta['品川']; st = [a, b]; if (!(a <= S[1] && b >= S[0])) st = null; } t.x = x0; }
  N.set(0); const back = all.every(([o, m]) => o.layers.mask === m) && !N.sol.visible; for (const t of X.trains) X.placeTrain(t);
  ok('今の姿:線路の高さ・桁下・柱', h <= REF.NOW_TOL && col >= 2.4 && clr >= 4.0 && sh <= 3 && N.X.length === 3, '点群 ±' + REF.NOW_TOL + 'm・平面 ±3m・JR から柱 ≥2.4m・桁下 ≥4.0m・踏切 3', h.toFixed(2) + 'm・' + sh.toFixed(1) + 'm・' + col.toFixed(1) + 'm・' + clr.toFixed(1) + 'm・踏切 ' + N.X.length);
  ok('今の姿:列車が今の線路の上', off <= 0.75 && dy <= 0.35 && gap <= 0.55 && !!st, '横 ±0.75m・高さ ±0.35m・車両の間隔 ±0.55m・品川のホームの中に停車', off.toFixed(2) + '・' + dy.toFixed(2) + '・' + gap.toFixed(2) + 'm・停車 ' + (st ? st.map((v) => v.toFixed(0)).join('〜') : 'ホームの外'));
  ok('今の姿:事業後の構造物を隠し、戻す', ['高架橋 934', '高架橋 1414', '駅 品川', '駅 北品川', '北口の広場と道路', '北品川駅の駅前広場', 'コンコースの内部', 'ホームドアの戸'].every((n) => names.has(n)) && !names.has('高架橋 -26') && !names.has('駅 新馬場') && nHid > 60 && back, '8種を隠す・新馬場は残す・OFF で元どおり', nHid + '個・戻り ' + (back ? 'OK' : 'NG') + '・復元した建物 ' + N.bld + '棟');
}
{ // 北品川駅の駅前広場(品川区画街路第7号線):面積 約2,300m²・取付道路 延長 約140m・幅員 6〜8m(品川区の都市計画案)。建物・木・物が高架の柱や区域の外に出ない
  const K = X.KB, A = area(K.P), R = K.R, w = [], cl = [[5, 6], [4, 7], [3, 8], [2, 9], [1, 0]]; let L = 0, pm = null;
  for (const [a, b] of [[5, 8], [4, 9], [3, 10], [2, 11]]) { let m = 1e9; for (let t = 0; t <= 1; t += 0.05) { const q = R[(b) % 12], u = R[(b + 1) % 12]; const d = Math.abs(polyD([q, u, [u[0], u[1] - 1e-3], [q[0], q[1] - 1e-3]], R[a][0], R[a][1])); m = Math.min(m, d); } w.push(m); }
  const C = [[699, -28.2], [719, -29.6], [734, -29], [766, -25.4], [804, -20.8], [827, -31]]; for (let i = 1; i < C.length; i++) L += Math.hypot(C[i][0] - C[i - 1][0], C[i][1] - C[i - 1][1]);
  const inB = B.filter((b) => { const q = X.prjXY(b.x, b.z); return q.s > 600 && q.s < 840 && (polyD(K.P, q.s, q.off) < 0 || polyD(K.R, q.s, q.off) < 0); }).length, out = K.trees.concat(K.cars, K.ppl.map((p) => [p[0], p[1]])).filter((p) => polyD(K.P, p[0], p[1]) > -0.8).length, col = X.VIA_COLS.reduce((n, c) => n + c.offs.filter((o) => K.trees.concat(K.cars).some((t) => Math.hypot(t[0] - c.s, t[1] - o) < 1.6)).length, 0);
  ok('北品川の駅前広場の面積・取付道路', Math.abs(A / 2300 - 1) <= 0.08 && L > 126 && L < 154 && w.every((v) => v >= 5.5 && v <= 9), '2,300m² ±8%・140m ±10%・6〜8m(±1m)', A.toFixed(0) + 'm²・' + L.toFixed(0) + 'm・' + w.map((v) => v.toFixed(1)).join('/') + 'm');
  ok('駅前広場の中の物', !inB && !out && !col && K.trees.length >= 8 && K.ppl.length >= 25, '建物 0・区域の内・柱に当たらない', '建物 ' + inB + '・外 ' + out + '・柱 ' + col + '・木 ' + K.trees.length + '・人 ' + K.ppl.length);
}
{ // 品川駅のコンコース:中央自由通路の幅(配置図の 約22m)・改札が通路の南北の両側・階段と EV が改札の中・改札機の通路の幅(0.55m 以上)・人が物に掛からない
  const C = X.CONC_IN, pq = X.CONC_EXT['品川'].pq, G = C.gates.map((g) => g[0] - pq), up = X.STAIRS.filter((w) => w.st.n === '品川'), F = Math.min(...G.map(Math.abs)) * 2 - 1.8, gl = Math.min(...G.map(Math.abs)) + 0.85;
  const bad = up.filter((w) => w.kind === '階段' ? Math.min(Math.abs(w.s0 - pq), Math.abs(w.s1 - pq)) < gl + 1 : w.s0 - pq < gl), pb = C.ppl.filter((p) => C.blocks.some((q) => p[0] > q[0] - 0.3 && p[0] < q[1] + 0.3 && p[1] > q[2] - 0.3 && p[1] < q[3] + 0.3));
  ok('コンコース:自由通路と改札', Math.abs(F - 22) <= 2 && G.some((v) => v > 0) && G.some((v) => v < 0) && C.gates.length >= 24 && C.gates.every((g) => g[2] >= 0.55) && !bad.length && C.ppl.length > 60 && !pb.length, '幅 22±2m・南北に改札・階段と EV は改札の中', '幅 ' + F.toFixed(1) + 'm・改札 ' + C.gates.length + '通路・中に無い ' + bad.length + '・人 ' + C.ppl.length + '(掛かり ' + pb.length + ')');
}
{ // 再開発(計画):敷地の面積・高さ・階数・切り替え
  const S = X.PLAN.SITES, b = [], a = []; for (const k in REF.PLAN) { const s = S[k], r = REF.PLAN[k]; if (!s) { b.push(k + ' が無い'); continue; } const m = s.b.reduce((p, q) => q.h > p.h ? q : p), A = area(s.site), e = A / r[0] - 1; a.push(k + ' ' + (e * 100).toFixed(1) + '%');
    if (Math.abs(e) > REF.AREA) b.push(k + ' 面積 ' + A.toFixed(0)); if (Math.abs(s.tp + m.h - r[1]) > REF.TOP || m.st !== r[2]) b.push(k + ' 高さ ' + (s.tp + m.h) + ' ' + m.st + '階'); for (const q of s.b) for (const p of q.P) if (polyD(s.site, p[0], p[1]) > 2) b.push(k + ' の建物が敷地の外'); }
  ok('再開発の敷地の面積・高さ・階数', !b.length, '公表の面積 ±' + REF.AREA * 100 + '%・高さ・階数が一致', b[0] || a.join(' '));
  const st = X.PLAN.ST, c = []; for (const k in REF.ST) { const q = st.find((r) => r[0] === k); if (!q || Math.abs(q[6] - 0 - REF.ST[k][0]) > 5 && Math.abs(q[6] - q[5] - REF.ST[k][0]) > 5) c.push(k + ' 高さ'); }
  ok('品川駅街区の高さ', !c.length, '公表 150・150・47m(±5m)', c[0] || '一致');
  // 品川駅街区:配置図・断面図(国家戦略特区 第26回分科会 資料1 p.1〜2)から読んだ範囲[s0, s1]・低層部とホテル棟の上端(基準 TP4.9+図の高さ。±4m)
  const G = { '北街区': [1426, 1548, 154.9], '南-a': [1270, 1400, 154.9], '南-a ホテル棟': [1097, 1178, 92.5], '北街区 低層部': [1426, 1565, 41], '南-a 低層部(船形)': [1058, 1157, 45], '南-b': [1186, 1266, 52] }, d = [];
  for (const k in G) { const b = X.PLAN.b.find((q) => q.n === k); if (!b) { d.push(k + ' が無い'); continue; } const q = b.P.map((p) => X.prjXY(p[0], p[1]).s), z = b.base + b.h - X.Y_TP * -1; if (Math.abs(Math.min(...q) - G[k][0]) > 12 || Math.abs(Math.max(...q) - G[k][1]) > 12) d.push(k + ' ' + Math.min(...q).toFixed(0) + '〜' + Math.max(...q).toFixed(0)); if (Math.abs(z - G[k][2]) > 4) d.push(k + ' 上端 TP' + z.toFixed(1)); }
  // 線路(京急・JR)の上の床の下端は、京急のレール面から 7.4m(架線柱の頂部)以上
  let lo = 1e9; for (const b of X.PLAN.b) if (/低層部/.test(b.n) && /街区|南-a/.test(b.n)) for (const p of b.P) { const q = X.prjXY(p[0], p[1]); lo = Math.min(lo, b.base - X.railY(q.s)); }
  ok('駅街区の棟の位置・高さ・線路の上の余裕', !d.length && lo >= 7.4 && X.PLAN.vcol.concat(X.PLAN.cols).every(([s, o]) => { const f = X.frame(s, o); return !X.jrAt(f.x, f.z, 2.2) && Math.abs(o) > (s > 1319 ? 17 : X.deckHalf(s)); }), '図 ±12m・上端 ±4m・レール面から ≥7.4m・柱が線路に無い', d[0] || lo.toFixed(2) + 'm・柱 ' + X.PLAN.cols.length + '本');
  const vis = () => { const v = { plan: 0, old: 0 }; X.camera.position.set(-300, 120, -1400); X.cityLod(); for (const C of X.CITY_LODS) if (C.set) for (const m of C.m) if (m && m.visible) v[C.set]++; return v; };
  X.PLAN.set(false); const o = vis(); X.PLAN.set(true); const n = vis(); X.PLAN.set(false); const e = vis();
  ok('再開発 ON/OFF', o.plan === 0 && o.old > 0 && n.plan > 0 && n.old === 0 && e.plan === 0 && e.old > 0, 'ON=計画だけ・OFF=現況だけ', 'OFF 計画' + o.plan + '/現況' + o.old + '・ON 計画' + n.plan + '/現況' + n.old);
}
{ // JR 品川駅の北口:面積・高さ・線路との離れ
  const N = X.NK, R = REF.NK, er = (P, r) => area(P) / r[0] - 1, e = [er(N.T, R.T), er(N.P, R.P), er(N.B, R.B)], bl = X.PLAN.b.filter((b) => /^駅ビル/.test(b.n));
  ok('北口:交通広場・歩行者広場・駅ビルの面積', Math.abs(e[0]) <= R.T[1] && Math.abs(e[1]) <= R.P[1] && Math.abs(e[2]) <= R.B[1], '7,000・3,800m2 ±12%・11,020m2 ±6%', [N.T, N.P, N.B].map((P) => area(P).toFixed(0)).join('・') + 'm2');
  ok('北口:駅ビルの高さ・階数', bl.length === 2 && N.TOP >= R.TOP[0] && N.TOP <= R.TOP[1] && bl.reduce((a, b) => a + b.st, 0) === R.ST, '上端 TP' + R.TOP.join('〜') + 'm・2〜10階', 'TP' + N.TOP + 'm・' + bl.map((b) => b.st).join('+') + '層');
  let c = 99, ca = '', g = 0, w0 = 99, w1 = 0, pd = 99; const under = (s, o) => { let y = 1e9; for (const P of [N.T, N.P, N.B]) if (polyD(P, s, o) < 0) y = Math.min(y, N.Y2 - 3 - N.SL); if (N.inR(s, o, 0)) y = Math.min(y, N.rd(s) - N.SL - 0.3); if (N.inC4(s, o, 0)) y = Math.min(y, N.c4(o) - N.SL - 0.3); return y; };
  for (const L of X.JRL) for (let i = 0; i < L.n; i++) { const q = X.prjXY(L.x[i], L.z[i]); if (q.s < 1430 || q.s > 1800) continue; const y = under(q.s, q.off); if (y < 1e8 && y - L.y[i] - 0.46 < c) { c = y - L.y[i] - 0.46; ca = 's=' + q.s.toFixed(0) + ' off=' + q.off.toFixed(0); } }
  { const k = N.Y2 - 3 - 0.55 - X.railY(N.L.s); if (k < c) { c = k; ca = '西への通路と京急'; } const k2 = N.c4(0) - N.SL - 0.3 - Math.max(X.railY(1775), X.railY(1430)); if (k2 < c) { c = k2; ca = '環状第4号線と京急'; } }
  ok('北口:線路の上の桁下(レール面から)', c >= R.CLR, '≥' + R.CLR + 'm', c.toFixed(2) + 'm ' + ca);
  for (let s = 1622; s < 1758; s += 2) { g = Math.max(g, Math.abs(N.rd(s + 1) - N.rd(s))); if (s < 1745) { const a = N.lin(N.R.map((q) => [q[0], q[1]]), s), b = N.lin(N.R.map((q) => [q[0], q[2]]), s); w0 = Math.min(w0, b - a); w1 = Math.max(w1, b - a); } } for (let o = N.C.o0; o < N.C.o1; o++) g = Math.max(g, Math.abs(N.c4(o + 1) - N.c4(o)));
  ok('北口:取付道路の幅・道路の勾配', w0 >= R.ROAD_W[0] && w1 <= R.ROAD_W[1] && g <= R.GRADE, R.ROAD_W.join('〜') + 'm・≤' + R.GRADE * 100 + '%', w0.toFixed(1) + '〜' + w1.toFixed(1) + 'm・' + (g * 100).toFixed(1) + '%');
  for (const p of N.piers) for (const L of X.JRL) for (let i = 1; i < L.n; i++) { if (Math.abs(L.x[i] - p[0]) > 8 || Math.abs(L.z[i] - p[1]) > 8) continue; const ax = L.x[i - 1], az = L.z[i - 1], dx = L.x[i] - ax, dz = L.z[i] - az, t = Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - az) * dz) / (dx * dx + dz * dz || 1))); pd = Math.min(pd, Math.hypot(p[0] - ax - dx * t, p[1] - az - dz * t)); }
  ok('北口:橋脚と線路の中心', N.piers.length > 60 && pd >= R.PIER, '≥' + R.PIER + 'm', pd.toFixed(2) + 'm・' + N.piers.length + '本');
  const pp = X.JRP.L.filter((m) => m.nk), pb = pp.filter((m) => { const q = X.prjXY(m.x, m.z); return polyD(N.P, q.s, q.off) > -1 || Math.abs(m.y - (N.Y2 - 3 + 0.15)) > 0.02; }).length; ok('北口:広場の人', pp.length >= 60 && !pb, '≥60人・広場の上', pp.length + '人・外 ' + pb);
  const near = X.JRS.decks.filter((d) => { const q = X.prjXY(d[0][0][0], d[0][0][1]); return q.s > 1220 && q.s < 1620 && q.off < 240 && area(d[0]) > 1500; }), hh = near.map((d) => d[1]); ok('JR の今の駅舎の高さ(PLATEAU)', hh.length >= 4 && Math.min(...hh) >= R.STA_H[0] && Math.max(...hh) <= R.STA_H[1], '4棟以上・' + R.STA_H.join('〜') + 'm', hh.join('・') + 'm');
}
{ // 現況の重ね
  const L = X.NOWV.L.map((p) => { const q = X.prjXY(p[0], p[1]); return [q.s, p[2], q.off]; }); let w = 0; const o = [];
  for (const [s, tp] of REF.NOW) { const p = L.reduce((a, b) => Math.abs(b[0] - s) < Math.abs(a[0] - s) ? b : a), d = p[1] - tp; o.push(d.toFixed(2)); w = Math.max(w, Math.abs(d)); }
  ok('現況の線路の高さ(点群)', w <= REF.NOW_TOL && L.length > 80, '±' + REF.NOW_TOL + 'm', o.join(' ') + 'm・' + L.length + '点'); ok('現況の重ねは既定で出ない・ホーム2駅', X.NOWV.grp && !X.NOWV.grp.visible && X.NOWV.plat.length === 2, '非表示', X.NOWV.grp ? (X.NOWV.grp.visible ? '表示' : '非表示') + '・' + X.NOWV.plat.join('・') : '無い');
}
const w = (t, n) => { t = String(t); let l = 0; for (const ch of t) l += ch.charCodeAt(0) > 255 ? 2 : 1; return t + ' '.repeat(Math.max(1, n - l)); };
for (const r of rows) console.log(w(r[0], 40) + w(r[1], 58) + w(r[2], 56) + r[3]);
console.log(ng ? 'RESULT: FAIL(' + ng + '項目NG)' : 'RESULT: PASS'); process.exit(ng ? 1 : 0);

// 高架橋の桁幅・架線・架線柱・掘割の検証(品川版 ⑯。2026-12-23 に京王版 verify_line.js から移植)。
//   京王の留置線・交差鉄道・笹塚の項目は外し、品川の数値(柱の間隔・掘割の場所・保守線)に置き換えた。基準は検証側が持つ。
//
//   桁幅は「広すぎても狭すぎても」まずい。狭ければ車両が桁からはみ出し(防御的設計の
//   違反)、広ければ現実には有り得ない構造物になる。どちらも見た目では判断しづらいので
//   線路とホームの実態から必要幅を独立に計算し、その通りかを数値で確かめる。
//   架線は「線路の上に必ずあること」「吊り点が架線柱の真下にあること」に加え、
//   インテグレート架線としての形(き電ちょう架線2条+トロリ線・偏位の交互・ハンガの間隔・
//   パンタに当たらない支持物・柱の建築限界)を、登録簿と実際に描いた電線の頂点で見る。
//
//   使い方: node tools/verify_line21.js [keikyu_shinagawa_3d.html]
const path = process.argv[2] || 'keikyu_shinagawa_3d.html';
const X = require('./stub_three')(path,
  'deckHalf:deckHalf,outerOff:outerOff,platOuter:platOuter,mainOff:mainOff,' +
  'poleStep:poleStep,STA:STA,DOM:DOM,DECK_END:DECK_END,frame:frame,RAIL_TOP:RAIL_TOP,' +
  'DECK_MIN:DECK_MIN,railY:railY,platRange:platRange,PLAT_EDGE:PLAT_EDGE,' +
  'TRACKS:(typeof TRACKS!=="undefined"?TRACKS:null),' +
  'WIRES:(typeof WIRES!=="undefined"?WIRES:null),' +
  'POLE_S:(typeof POLE_S!=="undefined"?POLE_S:[]),' +
  'PIERS:(typeof PIERS!=="undefined"?PIERS:[]),' +
  'XINGS:XINGS,MNT:MNT,PULL:PULL,VIA_THRU:VIA_THRU,TRUSS:TRUSS,prjXY:prjXY,UPD:UPD,scene:scene,trains:trains,placeTrain:placeTrain,PULL:PULL,CAR_HALF:CAR_HALF,' +
  'WIRE_CAT:WIRE_CAT,WIRE_TRO:WIRE_TRO,BEAM_LOW:BEAM_LOW,POLE_TOP:POLE_TOP,' +
  'VIA_COLS:(typeof VIA_COLS!=="undefined"?VIA_COLS:[]),STRUCT:(typeof STRUCT!=="undefined"?STRUCT:[]),' +
  'ROAD_SKIP:ROAD_SKIP,PS0:PS0,PLATS:PLATS,VIA_CH:VIA_CH,' +
  'CHAINS:(typeof CHAINS!=="undefined"?CHAINS:[]),SUPS:(typeof SUPS!=="undefined"?SUPS:[]),' +
  'POLES:(typeof POLES!=="undefined"?POLES:[]),BEAMS:(typeof BEAMS!=="undefined"?BEAMS:[]),' +
  'POLE_LAMPS:(typeof POLE_LAMPS!=="undefined"?POLE_LAMPS:[]),PSD:(typeof PSD!=="undefined"?PSD:[]),stepPSD:stepPSD');

/* ---- 設計上の要件(検証側が独立して持つ) ---------------------------------- */
const REQ = {
  CLEAR: 2.45,       // 最外軌道から桁端までの最小距離[m](建築限界+柱)
  PLAT_MARGIN: 0.6,  // ホーム外縁から桁端までの最小距離[m]
  DECK_MIN: 4.45,    // 複線区間の標準半幅[m]
  SLACK: 0.05,       // 必要幅に対して許容する余剰[m]
  GRAD: 1.30,        // 桁幅の変化率の上限[m / 5m]
  STEP: 5,
};

/* ---- インテグレート架線の基準(検証側が独立して持つ) ---------------------------- */
const CATREF = {
  TRO: 4.95,           // トロリ線の高さ(レール面から)=8000系のパンタのすり板の上面
  SYS: [0.85, 1.05],   // 支持点でのき電ちょう架線とトロリ線の間隔
  TWIN: [0.12, 0.18],  // き電ちょう架線2条の間隔
  STAG: [0.15, 0.25],  // 偏位(支持点でのトロリ線の振れ)
  BEND: 0.06,          // 線路が柱間の弦からこれ以上膨らむ支持点を「曲線」とみなす[m]
  DEV: 0.30,           // 柱間のどこでもトロリ線は線路中心からこれ以内(パンタの集電範囲)
  HANG: 5.5,           // ハンガの間隔の上限
  HANG_END: 3.0,       // 支持点から最初のハンガまでの上限
  HANG_MIN: 0.5,       // 最も短いハンガ(垂れの最下点)の長さの下限
  DROP_CLEAR: 1.25,    // ブラケットの付け根(柱の面・吊りパイプ)は線路中心からこれ以上(パンタの半幅1.1+余裕)
  STEADY_SLOPE: 0.12,  // 振止め金具の上り勾配の下限(トロリ線から離れるほど高く)
  POLE_CLEAR: 1.70,    // 架線柱の面は線路中心からこれ以上(車体の半幅1.385+余裕)
  POLE_EDGE: 1.0,      // ホームの上に立つ柱は線路側の縁からこれ以上
  BEAM_OVER: 0.5,      // ビームの下端はき電ちょう架線よりこれ以上上
};

const rows = [];
let ng = 0;
function ok(name, cond, expect, got) { if (!cond) ng++; rows.push([name, expect, got, cond ? 'OK' : 'NG']); }

/* ---- 1. 桁幅 ------------------------------------------------------------- */
const need = (s) => Math.max(REQ.DECK_MIN, X.outerOff(s) + REQ.CLEAR, X.platOuter(s) + REQ.PLAT_MARGIN);
{
  let narrow = null, wide = null, steep = null, prev = null, sum = 0, n = 0;
  for (let s = X.DOM.x0; s < X.DECK_END; s += REQ.STEP) {
    const h = X.deckHalf(s), w = need(s);
    if (h < X.outerOff(s) + REQ.CLEAR - 1e-9 && !narrow) narrow = [s, (h - X.outerOff(s)).toFixed(2)];
    if (h < X.platOuter(s) + REQ.PLAT_MARGIN - 1e-9 && !narrow) narrow = [s, 'ホーム外'];
    if (h - w > REQ.SLACK && (!wide || h - w > wide[1])) wide = [s, h - w];
    if (prev !== null && Math.abs(h - prev) > REQ.GRAD && !steep) steep = [s, (h - prev).toFixed(2)];
    prev = h; sum += h - w; n++;
  }
  ok('桁が最外軌道から2.45m以上', narrow === null, '違反なし', narrow ? 's=' + narrow[0] + ' ' + narrow[1] + 'm' : '違反なし');
  ok('桁に無駄な幅がない', wide === null, '余剰≤' + REQ.SLACK + 'm',
    wide ? 's=' + wide[0].toFixed(0) + ' +' + wide[1].toFixed(2) + 'm' : '余剰 0.00m');
  ok('桁幅が急変しない', steep === null, '≤' + REQ.GRAD + 'm/' + REQ.STEP + 'm',
    steep ? 's=' + steep[0] + ' ' + steep[1] + 'm' : '滑らか');
  rows.push(['平均余剰', '0.00m', (sum / n).toFixed(3) + 'm', 'OK']);
}
// 駅ごとに必要幅が確保されているか(ホームが桁からはみ出さない)
{
  let bad = null;
  // 描いたホーム(登録簿 PLATS。待避線に沿って曲がる縁も edge(s) で)の外縁を 5m ごとに桁の半幅と比べる(2026-10-13:駅の中心の表の値だけでは
  // 芦花公園の拡幅や曲がる縁を見ない)
  let n = 0;
  for (const q of X.PLATS) for (let s = q.x0; s <= q.x1 + 1e-6; s += 5) {
    if (s > X.DECK_END) continue;                       // 仙川は地上区間
    const e = Math.max(...[-1, 1].map((sg) => Math.abs(q.edge ? q.edge(s, sg) : q.off + sg * q.hw))), h = X.deckHalf(s); n++;
    if (h < e + REQ.PLAT_MARGIN - 1e-9 && !bad) bad = ['s=' + s.toFixed(0), (h - e).toFixed(2)];
  }
  ok('全駅でホームが桁に載る', bad === null && n > 150, '違反なし(5m ごと)', bad ? bad.join(' ') + 'm' : n + '点とも');
}

/* ---- 2. 架線:線路の上にあるか / 吊り点が柱の真下か ------------------------ */
if (X.TRACKS && X.WIRES) {
  // 2-1 架線の無い線路が無いこと
  const uncovered = X.TRACKS.filter((t) => !/^保守線/.test(t.id) && !X.WIRES.some((w) => w.id === t.id));
  ok('全ての線路に架線がある', uncovered.length === 0, '0本',
    uncovered.length ? uncovered.map((t) => t.id).join(',') : '0本');
  // 2-2 架線の横位置が線路の中心と一致すること
  {
    let bad = null;
    for (const w of X.WIRES) {
      const t = X.TRACKS.find((q) => q.id === w.id);
      if (!t) continue;
      for (let s = w.x0; s <= w.x1; s += 25) {
        const d = Math.abs(w.zf(s) - t.zf(s));
        if (d > 0.01 && (!bad || d > bad[1])) bad = [w.id, d];
      }
    }
    ok('架線が線路の真上にある', bad === null, 'ずれ≤0.01m', bad ? bad[0] + ' ' + bad[1].toFixed(3) + 'm' : 'ずれ 0.000m');
  }
  // 2-3 吊り点(垂れ0の点)が架線柱の位置と一致すること
  {
    let bad = null;
    for (const w of X.WIRES) {
      for (const h of w.sup) {
        if (!X.POLE_S.some((p) => Math.abs(p - h) < 0.01)) { bad = bad || [w.id, h.toFixed(1)]; }
      }
    }
    ok('吊り点が架線柱の真下', bad === null, '全て一致', bad ? bad.join(' @s=') : '全て一致');
  }
  // 2-4 架線が線路の全長をカバーすること
  {
    let bad = null;
    for (const t of X.TRACKS) {
      const w = X.WIRES.find((q) => q.id === t.id);
      if (!w) continue;
      const gap = Math.max(w.x0 - t.x0, t.x1 - w.x1);
      if (gap > 1 && (!bad || gap > bad[1])) bad = [t.id, gap];
    }
    ok('架線が線路の全長を覆う', bad === null, '未架設≤1m', bad ? bad[0] + ' ' + bad[1].toFixed(0) + 'm' : '全長を覆う');
  }
  // 2-4b 架線は架線柱の間で直線であること
  //      線路のように滑らかな曲線にしてはいけない(実物は吊り点を結んだ折れ線)。
  //      節点が「鎖の両端と柱の真下」だけであることと、描いた電線(区画の LineSegments)に
  //      支持点から次の支持点までの1本の線分が、トロリ線の高さ(レール面+4.95m)で
  //      そのまま入っていることを確かめる(中間点があれば1本の線分にならない)。
  {
    const poleSet = new Set(X.POLE_S.map((v) => v.toFixed(3)));
    const key = (a, b) => { const k = (p) => p.map((v) => Math.round(v * 200)).join(','); const x = k(a), y = k(b); return x < y ? x + '|' + y : y + '|' + x; };
    const segs = new Set();
    for (const C of X.VIA_CH) for (let i = 0; i + 5 < C.wl.length; i += 6)
      segs.add(key([C.wl[i], C.wl[i + 1], C.wl[i + 2]], [C.wl[i + 3], C.wl[i + 4], C.wl[i + 5]]));
    let bad = null, spans = 0;
    for (const c of X.CHAINS) {
      for (let i = 1; i < c.nodes.length - 1; i++)
        if (!poleSet.has(c.nodes[i].toFixed(3)) && !bad) bad = [c.ids[0], 's=' + c.nodes[i].toFixed(1) + ' は柱の位置でない'];
      const P = c.nodes.map((s, k) => { const f = X.frame(s, c.zf(s) + c.d[k]); return [f.x, X.railY(s) + X.RAIL_TOP + CATREF.TRO, f.z]; });
      for (let k = 0; k < P.length - 1; k++) {
        if (c.nodes[k + 1] - c.nodes[k] < 0.05) continue;
        spans++;
        if (!segs.has(key(P[k], P[k + 1])) && !bad) bad = [c.ids[0], 's=' + c.nodes[k].toFixed(1) + '〜' + c.nodes[k + 1].toFixed(1) + ' に1本のトロリ線が無い'];
      }
    }
    ok('架線柱間が直線(トロリ線)', bad === null, '支持点間=1本の線分・レール面+' + CATREF.TRO + 'm',
      bad ? bad.join(' ') : spans + 'スパンすべて');
  }
  /* 2-4c 高架下に構造物がある位置に橋脚を立てないこと。
     横断する道路・鉄道・河川の上には立てない。高架下駅舎の範囲では柱の列は通してよいが、
     柱は駅舎の壁より内側に収まること(壁を貫いて見えない)。駅舎の壁の位置は登録簿 STRUCT の
     '駅舎' から、柱の太さは検証側の値で測る。期待値(横断部の幅)は検証側が独立に持つ。 */
  {
    // 駅舎の範囲は登録簿 STRUCT の '駅舎' から読む(駅の中心とは限らない。下高井戸は駅の西端部)
    // 高架下を横切るもの [名称, s, 柱を立てない半幅[m]]
    const CROSS = [];
    for (const g of X.XINGS) CROSS.push(['踏切道 ' + g[0], g[1], 6]);
    let bad = null;
    const COL_HALF = 0.48;                                   // 柱の半幅(面取りした角柱の外接)
    const BLDGS = X.STRUCT.filter((q) => q.tag === '駅舎');
    const nB = X.STA.filter((st) => st.t !== 'ctx' && st.t !== 'gnd').length;
    if (BLDGS.length < nB && !bad) bad = ['駅舎の登録', BLDGS.length + '件(' + nB + '駅)'];
    for (const x of X.PIERS) {
      for (const b of BLDGS) {
        if (x < b.s0 - 1 || x > b.s1 + 1) continue;
        const c = X.VIA_COLS.find((q) => Math.abs(q.s - x) < 0.01);
        if (!c) { if (!bad) bad = ['駅舎の範囲の柱', '柱の登録なし s=' + x.toFixed(0)]; continue; }
        for (const o of c.offs)
          if ((o - COL_HALF < b.o0 || o + COL_HALF > b.o1) && !bad)
            bad = ['駅舎の壁を柱が貫く', 's=' + x.toFixed(0), 'off=' + o.toFixed(2)];
      }
      for (const c of CROSS)
        if (Math.abs(x - c[1]) < c[2] && !bad) bad = [c[0] + 'の直上', 's=' + x.toFixed(0)];
    }
    ok('構造物の上に橋脚が無い', bad === null, '横断部に0本・駅舎の壁の内側',
      bad ? bad.join(' ') : X.PIERS.length + '本すべて');
  }
  // 2-5 架線の高さの順序:トロリ線 < ちょう架線 < ビーム下弦(部材と干渉しない)
  {
    const good = X.WIRE_TRO < X.WIRE_CAT && X.WIRE_CAT < X.BEAM_LOW && X.BEAM_LOW < X.POLE_TOP;
    ok('架線とビームの高さ関係', good, 'トロリ<ちょう架<下弦<上弦',
      [X.WIRE_TRO, X.WIRE_CAT, X.BEAM_LOW, X.POLE_TOP].map((v) => v.toFixed(2)).join(' < '));
  }
  // 2-5b インテグレート架線の形(基準値は検証側が持つ)
  {
    // 電線の構成:き電ちょう架線2条+トロリ線1条。き電線は別に張らない
    let bad = null;
    const want = ['き電ちょう架線', 'き電ちょう架線', 'トロリ線'].join();
    for (const c of X.CHAINS) {
      if ((c.cond || []).join() !== want && !bad) bad = [c.ids[0], (c.cond || []).join('・') || '構成の記録なし'];
      if (!(c.twin >= CATREF.TWIN[0] && c.twin <= CATREF.TWIN[1]) && !bad) bad = [c.ids[0], '2条の間隔 ' + c.twin];
    }
    if (/function\s+feeder\s*\(/.test(X.__html) && !bad) bad = ['き電線(feeder)が別に張られている'];
    ok('電線=き電ちょう架線2条+トロリ線', bad === null && X.CHAINS.length > 0,
      '間隔' + CATREF.TWIN.join('〜') + 'm・き電線なし', bad ? bad.join(' ') : X.CHAINS.length + '本すべて');
  }
  {
    /* 偏位:直線では支持点ごとに左右へ交互(ジグザグ)、0.15〜0.25m。
       曲線(線路が柱間の弦から膨らむ所)では膨らむ側=曲線の外側へ寄せる(大きさ≤0.25m)。
       膨らみは検証側が線路の式と frame から独立に求める */
    const bulge = (zf, a, b) => {
      const fa = X.frame(a, zf(a)), fb = X.frame(b, zf(b));
      let m = 0;
      for (let u = 0.05; u < 0.96; u += 0.05) {
        const s = a + (b - a) * u, f = X.frame(s, zf(s)), g = X.frame(s, zf(s) + 1);
        const e = (f.x - fa.x - (fb.x - fa.x) * u) * (g.x - f.x) + (f.z - fa.z - (fb.z - fa.z) * u) * (g.z - f.z);
        if (Math.abs(e) > Math.abs(m)) m = e;
      }
      return m;
    };
    let bad = null, nS = 0, nC = 0;
    for (const c of X.CHAINS) {
      let prev = 0;
      for (let k = 1; k < c.nodes.length - 1; k++) {
        const d = c.d[k], s = c.nodes[k];
        const b = (bulge(c.zf, c.nodes[k - 1], s) + bulge(c.zf, s, c.nodes[k + 1])) / 2;
        if (Math.abs(b) < CATREF.BEND) {
          nS++;
          if ((Math.abs(d) < CATREF.STAG[0] || Math.abs(d) > CATREF.STAG[1]) && !bad) bad = [c.ids[0], 's=' + s.toFixed(0), '偏位 ' + d.toFixed(3)];
          if (prev && Math.sign(prev) === Math.sign(d) && !bad) bad = [c.ids[0], 's=' + s.toFixed(0), '直線で同じ側が続く'];
          prev = d;
        } else {
          nC++;
          if ((Math.sign(d) !== Math.sign(b) || Math.abs(d) > CATREF.STAG[1]) && !bad)
            bad = [c.ids[0], 's=' + s.toFixed(0), '曲線で外側へ寄っていない(偏位' + d.toFixed(3) + '・膨らみ' + b.toFixed(3) + ')'];
          prev = 0;
        }
      }
    }
    ok('トロリ線の偏位(直線は交互・曲線は外側)', bad === null && nS > 0, '±' + CATREF.STAG.join('〜') + 'm',
      bad ? bad.join(' ') : '直線' + nS + '・曲線' + nC + '支持点');
  }
  {
    // 柱間のどこでもトロリ線が線路中心からパンタの集電範囲内(曲線では弦が内へ寄る)
    let worst = 0, at = null;
    for (const c of X.CHAINS) {
      for (let k = 0; k < c.nodes.length - 1; k++) {
        const s0 = c.nodes[k], s1 = c.nodes[k + 1];
        if (s1 - s0 < 0.05) continue;
        const A = X.frame(s0, c.zf(s0) + c.d[k]), B = X.frame(s1, c.zf(s1) + c.d[k + 1]);
        for (let u = 0; u <= 1.0001; u += 0.05) {
          const s = s0 + (s1 - s0) * u, px = A.x + (B.x - A.x) * u, pz = A.z + (B.z - A.z) * u;
          const o = c.zf(s), f = X.frame(s, o), g = X.frame(s, o + 1);
          const dev = (px - f.x) * (g.x - f.x) + (pz - f.z) * (g.z - f.z);
          if (Math.abs(dev) > worst) { worst = Math.abs(dev); at = [c.ids[0], 's=' + s.toFixed(0)]; }
        }
      }
    }
    ok('トロリ線が集電範囲内', worst <= CATREF.DEV, '線路中心から≤' + CATREF.DEV + 'm',
      worst.toFixed(3) + 'm' + (at ? '(' + at.join(' ') + ')' : ''));
  }
  {
    // ハンガ:約5m間隔。支持点から最初のハンガまでも離れすぎない。最短のハンガの長さ
    let bad = null, n = 0, maxSag = 0;
    for (const c of X.CHAINS) {
      const H = c.hang.slice().sort((a, b) => a - b);
      for (let k = 0; k < c.nodes.length - 1; k++) {
        const s0 = c.nodes[k], s1 = c.nodes[k + 1];
        if (s1 - s0 < 2 * CATREF.HANG_END) continue;
        const in_ = H.filter((h) => h > s0 && h < s1);
        n += in_.length;
        const pts = [s0].concat(in_, [s1]);
        for (let i = 1; i < pts.length; i++) {
          const g = pts[i] - pts[i - 1], lim = (i === 1 || i === pts.length - 1) ? CATREF.HANG_END : CATREF.HANG;
          if (g > lim + 1e-6 && !bad) bad = [c.ids[0], 's=' + pts[i - 1].toFixed(1) + '〜' + pts[i].toFixed(1), g.toFixed(2) + 'm'];
        }
        maxSag = Math.max(maxSag, c.sag[k] || 0);
      }
    }
    const minLen = X.WIRE_CAT - maxSag - X.WIRE_TRO;
    ok('ハンガの間隔', bad === null && n > 0, '≤' + CATREF.HANG + 'm(支持点から≤' + CATREF.HANG_END + 'm)',
      bad ? bad.join(' ') : n + '本');
    ok('トロリ線の高さ・ハンガの長さ', Math.abs(X.WIRE_TRO - CATREF.TRO) < 0.005 &&
      X.WIRE_CAT - X.WIRE_TRO >= CATREF.SYS[0] && X.WIRE_CAT - X.WIRE_TRO <= CATREF.SYS[1] && minLen >= CATREF.HANG_MIN,
      'トロリ' + CATREF.TRO + 'm・間隔' + CATREF.SYS.join('〜') + 'm・最短≥' + CATREF.HANG_MIN + 'm',
      'トロリ' + X.WIRE_TRO.toFixed(2) + 'm・間隔' + (X.WIRE_CAT - X.WIRE_TRO).toFixed(2) + 'm・最短' + minLen.toFixed(2) + 'm');
  }
  {
    // 支持点ごとに、その架線を支える可動ブラケット(または懸垂)があること
    let bad = null, n = 0;
    X.CHAINS.forEach((c, ci) => {
      for (let k = 1; k < c.nodes.length - 1; k++) {
        const s = c.nodes[k], o = c.zf(s) + c.d[k];
        n++;
        const q = X.SUPS.find((u) => Math.abs(u.s - s) < 1e-6 && u.ch.indexOf(ci) >= 0 && u.M.some((m) => Math.abs(m - o) < 1e-6));
        if (!q && !bad) bad = [c.ids[0], 's=' + s.toFixed(0)];
      }
    });
    const by = {}; for (const u of X.SUPS) by[u.mount] = (by[u.mount] || 0) + 1;
    ok('支持点に可動ブラケット', bad === null && n > 0, '全支持点', bad ? bad.join(' ') + ' に支持が無い' :
      Object.keys(by).map((k) => k + by[k]).join('・'));
  }
  {
    // 支持物がパンタ・車両に当たらない:付け根(柱の面・吊りパイプ)は線路中心から離す/
    // 振止め金具はトロリ線から離れるほど高い(上り勾配)
    const tracksAt = (s) => X.TRACKS.filter((t) => s >= t.x0 - 0.5 && s <= t.x1 + 0.5).map((t) => t.zf(s));
    let bad = null, nb = 0, ns = 0;
    for (const u of X.SUPS) {
      if (u.b !== undefined) {
        nb++;
        const near = Math.min.apply(null, tracksAt(u.s).map((z) => Math.abs(u.b - z)));
        if (near < CATREF.DROP_CLEAR && !bad) bad = [u.mount, 's=' + u.s.toFixed(0), '付け根が線路中心から' + near.toFixed(2) + 'm'];
      }
      for (const st of u.steady) {
        ns++;
        const dx = Math.abs(st[0][0] - st[1][0]), dy = st[0][1] - st[1][1];
        if ((dx < 0.3 || dy / dx < CATREF.STEADY_SLOPE) && !bad) bad = [u.mount, 's=' + u.s.toFixed(0), '振止めの勾配 ' + (dy / Math.max(dx, 1e-6)).toFixed(3)];
      }
      if (u.mount === 'ビーム' || u.mount === '屋根' || u.mount === '床版' || u.mount === '柱') {
        if (u.h1 === undefined && !bad) bad = [u.mount, 's=' + u.s.toFixed(0), 'ブラケットの記録なし'];
      }
    }
    ok('ブラケットがパンタに当たらない', bad === null && nb > 0, '付け根≥' + CATREF.DROP_CLEAR + 'm・振止め勾配≥' + CATREF.STEADY_SLOPE,
      bad ? bad.join(' ') : '付け根' + nb + '・振止め' + ns);
  }
  {
    // 架線柱:建築限界の外(線路中心から柱の面まで)/ホームの上なら線路側の縁から離す/
    // 大屋根の下には建てない(屋根の梁から吊る)/ビームはき電ちょう架線より上
    // 大屋根の駅は北品川だけ(新馬場・品川は片持ちの上屋)。範囲は描いた屋根の部品(登録簿 STRUCT の '大屋根')から
    const RF = X.STRUCT.filter((q) => q.tag === '大屋根'), r0 = Math.min(...RF.map((q) => q.s0)), r1 = Math.max(...RF.map((q) => q.s1));
    const underRoof = (s) => s > r0 + 1 && s < r1 - 1;
    let bad = null, minC = 1e9;
    for (const q of X.POLES) {
      for (const t of X.TRACKS) {
        if (q.s < t.x0 - q.r || q.s > t.x1 + q.r) continue;
        const c = Math.abs(q.o - t.zf(q.s)) - q.r;
        minC = Math.min(minC, c);
        if (c < (/^保守線/.test(t.id) ? 1.55 : CATREF.POLE_CLEAR) && !bad)     // 保守線は作業車だけ(半幅 約1.4m+余裕 0.15m)
          bad = ['s=' + q.s.toFixed(0), t.id + 'から' + c.toFixed(2) + 'm'];
      }
      for (const pl of X.PLATS) {
        if (q.s < pl.x0 || q.s > pl.x1 || Math.abs(q.o - pl.off) > pl.hw) continue;
        // 線路側の縁(その縁の外に線路がある縁)からの距離
        for (const sg of [-1, 1]) {
          const edge = pl.off + sg * pl.hw;
          const faces = X.TRACKS.some((t) => q.s >= t.x0 && q.s <= t.x1 && sg * (t.zf(q.s) - edge) > 0 && sg * (t.zf(q.s) - edge) < 2.6);
          if (faces && Math.abs(edge - q.o) - q.r < CATREF.POLE_EDGE && !bad) bad = ['s=' + q.s.toFixed(0), 'ホームの縁から' + (Math.abs(edge - q.o) - q.r).toFixed(2) + 'm'];
        }
      }
      if (underRoof(q.s) && !bad) bad = ['s=' + q.s.toFixed(0), '大屋根の下に柱'];
    }
    for (const u of X.SUPS) if (underRoof(u.s) !== (u.mount.indexOf('屋根') === 0) && !bad) bad = ['s=' + u.s.toFixed(0), u.mount + 'が屋根の' + (underRoof(u.s) ? '下' : '外')];
    for (const b of X.BEAMS) {
      const y = X.railY(b.s) + X.RAIL_TOP + X.WIRE_CAT + CATREF.BEAM_OVER;
      if (b.y0 < y && !bad) bad = ['s=' + b.s.toFixed(0), 'ビームの下端が低い ' + (b.y0 - X.railY(b.s) - X.RAIL_TOP).toFixed(2)];
    }
    for (const L of X.POLE_LAMPS) if (!X.POLES.some((q) => Math.abs(q.s - L.s) < 0.01 && Math.abs(q.o - L.o) < 0.7) && !bad) bad = ['s=' + L.s.toFixed(0), '灯りが柱に付いていない'];
    ok('架線柱の位置', bad === null && X.POLES.length > 0, '線路中心から面まで≥' + CATREF.POLE_CLEAR + 'm・ホームの縁から≥' + CATREF.POLE_EDGE + 'm・大屋根の下に無し',
      bad ? bad.join(' ') : X.POLES.length + '本(最小' + minC.toFixed(2) + 'm)・ビーム' + X.BEAMS.length);
  }
  // 2-6 同じ場所に線路(と架線)が二重に敷かれていないこと
  //     副本線や留置線を分岐の終わりより先まで伸ばすと、本線と同じ位置に架線が重なり
  //     「不要な線」として見える。実際にこの検査で12組の重複を検出・除去した。
  {
    const T = X.TRACKS;
    let worst = null, pairs = 0;
    for (let i = 0; i < T.length; i++) {
      for (let j = i + 1; j < T.length; j++) {
        const a = T[i], b = T[j];
        const lo = Math.max(a.x0, b.x0), hi = Math.min(a.x1, b.x1);
        if (hi - lo < 20) continue;
        let run = 0, best = 0;
        for (let s = lo; s <= hi; s += 5) {
          if (Math.abs(a.zf(s) - b.zf(s)) < 0.15) { run += 5; if (run > best) best = run; }
          else run = 0;
        }
        if (best >= 20) { pairs++; if (!worst || best > worst[2]) worst = [a.id, b.id, best]; }
      }
    }
    // ※分岐の見え方を優先し、副本線・留置線は本線と重なる範囲まで敷設する方針に
    //   戻したため、ここは合否ではなく参考値として出す。
    rows.push(['線路の重複(参考)', '-',
      pairs ? pairs + '組 最長' + worst[2] + 'm' : '0組', 'OK']);
  }
  rows.push(['架線柱の本数', '-', X.POLE_S.length + '本', 'OK']);
  rows.push(['敷設した線路', '-', X.TRACKS.length + '本', 'OK']);
} else {
  rows.push(['架線の検査', 'TRACKS/WIRES', '未登録(スキップ)', '--']);
}

/* ---- 3. 高架橋の構造(RCラーメン) -------------------------------------------
   柱・梁・床版・高欄は結合ジオメトリで作るので、登録簿(VIA_COLS・STRUCT)で測る。
   構造上の目安は検証側が持つ(HTMLからは読まない)。 */
{
  const V = {
    COL_IN: 1.0,       // 柱の中心は桁端から1.0m以上内側(側道に出ない)
    COL_GAP: 9.6,      // 1列の柱の間隔の上限[m](横梁の支間)
    SPAN_MAX: 34, THRU_MAX: 90,     // 柱の列の間隔の上限[m]:標準の桁・下路桁(登録簿 VIA_THRU の径間だけ)
    TRUSS_L: 100,      // 八ツ山跨線線路橋の全長[m](公表。鉄道コム・乗りものニュースの報道。径間はこれより長くない)
    TRUSS_PAR: 0.35,   // 下路トラスの上の地覆の上端(レール面から)[m]。施工イメージでは床の縁に壁が無く主構が見える
    PAR_H: 2.1,        // 高欄の上端(レール面から)[m]=従来の防音壁と同じ
    BODY_HW: 1.39 + 0.06, BODY_Y: [0.3, 4.3],
  };
  const C = X.VIA_COLS;
  ok('柱の列がある', C.length > 100, '100列以上', C.length + '列');
  let bIn = null, bGap = null, bSpan = null, bTop = null;
  const onTruss = (s) => X.VIA_THRU.some((t) => t.truss && s > t.s0 - 0.01 && s < t.s1 + 0.01);
  for (let i = 0; i < C.length; i++) {
    const c = C[i], h = X.deckHalf(c.s);
    if (i > 0 && c.s - C[i - 1].s > (X.VIA_THRU.some((t) => t.s0 <= C[i - 1].s + 1 && t.s1 >= c.s - 1) ? (onTruss((c.s + C[i - 1].s) / 2) ? V.TRUSS_L : V.THRU_MAX) : V.SPAN_MAX) + 1e-6 && !bSpan)
      bSpan = [C[i - 1].s.toFixed(0) + '〜' + c.s.toFixed(0), (c.s - C[i - 1].s).toFixed(0) + 'm'];
    if (onTruss(c.s)) continue;        // 鉄橋の両端の橋脚は桁の外の主構を受けるので、下の「八ツ山の鉄橋」で別に測る
    if (c.offs.length < 2 && !bIn) bIn = ['s=' + c.s.toFixed(0), c.offs.length + '本'];
    for (const o of c.offs) if (Math.abs(o) > h - V.COL_IN + 1e-6 && !bIn) bIn = ['s=' + c.s.toFixed(0), 'off=' + o.toFixed(2), '桁端' + h.toFixed(2)];
    for (let k = 1; k < c.offs.length; k++) {
      const g = c.offs[k] - c.offs[k - 1];
      if (g > V.COL_GAP && !bGap) bGap = ['s=' + c.s.toFixed(0), g.toFixed(2) + 'm'];
    }
    if (Math.abs(c.top - (X.railY(c.s) - 2.4)) > 0.01 && !bTop) bTop = ['s=' + c.s.toFixed(0), c.top.toFixed(2)];
  }
  ok('柱が桁の下に収まる', bIn === null, '桁端から' + V.COL_IN + 'm以上内側・2本以上', bIn ? bIn.join(' ') : '全て');
  ok('1列の柱の間隔', bGap === null, '≤' + V.COL_GAP + 'm', bGap ? bGap.join(' ') : '全て');
  ok('柱の列の間隔(支間)', bSpan === null, '≤' + V.SPAN_MAX + 'm(下路桁 ≤' + V.THRU_MAX + 'm・八ツ山の鉄橋 ≤' + V.TRUSS_L + 'm)', bSpan ? bSpan.join(' ') : '全て');
  ok('柱の上端=横梁の下端', bTop === null, 'レール面-2.4m', bTop ? bTop.join(' ') : '全て');
  const GAPS = [[485, 493], [553, 600]];       // 西の高欄を切ってよい範囲(斜路の乗り入れ口・保守線が高架の縁を横切る所)
  // 床版と高欄が全線に途切れなく続く(登録簿の区間を合成して隙間を探す)
  const cover = (tag, pred) => {
    const seg = X.STRUCT.filter((q) => q.tag === tag && pred(q)).map((q) => [q.s0, q.s1]).concat(pred({ o0: -9, o1: -8 }) && tag === '高欄' ? GAPS : []).sort((a, b) => a[0] - b[0]);
    let end = X.DOM.x0, gap = null;
    for (const g of seg) { if (g[0] > end + 0.05 && !gap) gap = [end.toFixed(1), g[0].toFixed(1)]; end = Math.max(end, g[1]); }
    if (end < X.DECK_END - 0.05 && !gap) gap = [end.toFixed(1), X.DECK_END.toFixed(1)];
    return gap;
  };
  const gS = cover('床版', () => true), gN = cover('高欄', (q) => q.o0 > 0), gSo = cover('高欄', (q) => q.o1 < 0);
  ok('床版が途切れない', gS === null, X.DOM.x0.toFixed(0) + '〜' + X.DECK_END, gS ? '隙間 ' + gS.join('〜') : '連続');
  ok('高欄が両側で途切れない', gN === null && gSo === null, '東・西とも連続(西は保守線・斜路の口を除く)',
    gN ? '東 ' + gN.join('〜') : gSo ? '西 ' + gSo.join('〜') : '連続');
  // 高欄の高さと位置(桁端に立つ)
  let bP = null;
  for (const q of X.STRUCT) {
    if (q.tag !== '高欄') continue;
    const s = (q.s0 + q.s1) / 2, top = q.y1 - Math.max(X.railY(q.s0), X.railY(q.s1));
    const h = Math.max(X.deckHalf(q.s0), X.deckHalf(q.s1)) + 0.06;   // 笠木は外へ6cm張り出す
    if (Math.abs(top - (onTruss(q.s0 + 0.1) && onTruss(q.s1 - 0.1) ? V.TRUSS_PAR : V.PAR_H)) > 0.05 && !bP) bP = ['s=' + s.toFixed(0), '高さ' + top.toFixed(2)];
    const outer = Math.max(Math.abs(q.o0), Math.abs(q.o1));
    // 掃引は2m標本・誤差2cmで間引くので、標本の間の曲がり(幅のなめらかな変化)ぶんを8cmまで許す
    // (登録簿は横に動く所を細かく切るので、標本の間の直線の上の点も測る。幅の変わり始めで最大7cm。床版も同じ標本で描く)
    if (Math.abs(outer - h) > 0.08 && !bP) bP = ['s=' + s.toFixed(0), '外面' + outer.toFixed(2) + '≠桁端+笠木' + h.toFixed(2)];
  }
  ok('高欄の高さ・位置', bP === null, 'レール面+' + V.PAR_H + 'm・桁端', bP ? bP.join(' ') : '全て');
  // 高架の部品(高欄・ケーブルトラフ・柱・梁)が車両の通る空間に入らない
  let bC = null, n = 0;
  for (const q of X.STRUCT) {
    if (['高欄', 'ケーブルトラフ', '柱', '横梁', '縦梁', '下路トラス'].indexOf(q.tag) < 0) continue;
    n++;
    for (const s of [q.s0, (q.s0 + q.s1) / 2, q.s1]) {
      const y = X.railY(s);
      for (const t of X.TRACKS) {
        if (s < t.x0 || s > t.x1) continue;
        const o = t.zf(s);
        if (q.y1 > y + V.BODY_Y[0] && q.y0 < y + V.BODY_Y[1] && q.o1 > o - V.BODY_HW && q.o0 < o + V.BODY_HW && !bC)
          bC = [q.tag, 's=' + s.toFixed(0), t.id];
      }
    }
  }
  ok('高架の部品が車両に当たらない', bC === null, '0件(' + n + '部品)', bC ? bC.join(' ') : '0件(' + n + '部品)');

  /* ---- 3b. 八ツ山跨線線路橋(下路トラス)の形。基準は公表と施工イメージ(鉄道コム https://www.tetsudo.com/report/529/ 。
     reference/official_tokyo.md の「八ツ山跨線線路橋」):白・全長 100m・9格間のワーレン(垂直材なし)・弓なりの上弦・まっすぐな主構 */
  const R = { L: 100, L_TOL: 1.5, PANELS: 9, WHITE: 0xd8, RISE: 1.5, STRAIGHT: 0.05, HEAD: [8, 13] };
  ok('八ツ山の鉄橋がある', X.TRUSS.length === 1, '1橋', X.TRUSS.length + '橋');
  for (const T of X.TRUSS) {
    const d2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]), a = T.low[0], b = T.low[T.low.length - 1], L = d2(a, b);
    ok('鉄橋の全長', Math.abs(L - R.L) <= R.L_TOL, R.L + 'm ±' + R.L_TOL, L.toFixed(1) + 'm');
    ok('鉄橋の格点', T.low.length === R.PANELS + 1 && T.up.length === R.PANELS, '下弦 ' + (R.PANELS + 1) + '・上弦 ' + R.PANELS, '下弦 ' + T.low.length + '・上弦 ' + T.up.length);
    let near = 1e9; for (const u of T.up) for (const l of T.low) near = Math.min(near, d2(u, l));
    ok('鉄橋に垂直材が無い(上弦と下弦の格点が互い違い)', near >= L / R.PANELS * 0.4, '水平の間隔 ≥' + (L / R.PANELS * 0.4).toFixed(1) + 'm', near.toFixed(2) + 'm');
    const H = T.up.map((u) => { const t = d2(a, u) / L; return u[1] - (a[1] + (b[1] - a[1]) * t); }), m = Math.floor((H.length - 1) / 2);      // 下弦の線からの上弦の高さ
    let mono = true; for (let i = 0; i < m; i++) if (H[i + 1] <= H[i] || H[H.length - 2 - i] <= H[H.length - 1 - i]) mono = false;
    ok('鉄橋の上弦が弓なり', mono && H[m] - Math.max(H[0], H[H.length - 1]) >= R.RISE && H[0] >= R.HEAD[0] && H[m] <= R.HEAD[1], '中央が端より ' + R.RISE + 'm 以上高い・主構高 ' + R.HEAD.join('〜') + 'm', '端 ' + H[0].toFixed(1) + '・中央 ' + H[m].toFixed(1) + 'm');
    let off = 0; for (const q of T.low.concat(T.up)) off = Math.max(off, Math.abs((q[0] - a[0]) * (b[2] - a[2]) - (q[2] - a[2]) * (b[0] - a[0])) / L);
    ok('鉄橋の主構がまっすぐ', off <= R.STRAIGHT, '≤' + R.STRAIGHT + 'm', off.toFixed(3) + 'm');
    ok('鉄橋の色が白', [16, 8, 0].every((k) => ((T.col >> k) & 255) >= R.WHITE), '各色 ≥' + R.WHITE, '#' + T.col.toString(16));
    let bad = null;
    for (const s of [T.s0, T.s1]) { const c = C.find((q) => Math.abs(q.s - s) < 0.01); if (!c || c.offs.length !== 2) { bad = 's=' + s + ' に橋脚が無い'; continue; }
      [-1, 1].forEach((sg, k) => { const p = T.at(s, sg), o = X.prjXY(p[0], p[1]).off; if (Math.abs(o - c.offs[k]) > 1.1) bad = 's=' + s + ' 柱 ' + c.offs[k].toFixed(2) + ' 主構 ' + o.toFixed(2); }); }
    ok('鉄橋の橋脚が主構の下', bad === null, '主構から ≤1.1m', bad || '両端');
  }
}

/* ---- 3c. 泉岳寺方の上下線の段差。基準は東京都パンフレット p.4 縦断図(線の座標)と p.5 a-a 断面:s 1764 で 1.1m・1837 で 2.1m・1924 で 2.3〜2.7m、
   上り(西)が下り(東)より低い。描いたレールの頂点(結合した形)と列車の高さで測る ---- */
{
  // 2026-12-25 利用者の確認「最急勾配は 35‰が正しい」。図の段差(1837 で 2.1m・1924 で 2.3〜2.7m)は、下りの縦断と地上へ出る位置を保つと 35‰と両立しないので、
  // 勾配を優先する。s 1764 は図の値のまま。その先は「下りより低く、図の値を超えない」範囲(下限 0.9m・上限=図の値)で見る
  const GRAD = 35, REFU = [[1630, 0, 0.05], [1764, 1.1, 0.3], [1837, 1.5, 0.6], [1924, 1.8, 0.9]];
  // レールの頭の頂点(線路の中心から 0.7535±0.06m)を [s, 高さ] で集め、同じ s は最も高い点(頭の上面)。直線部は頂点が間引かれるので前後から補間する
  const H = { W: new Map(), E: new Map() }, tr = X.TRACKS.filter((q) => /^本線/.test(q.id));
  for (const g of X.scene.children) { if (!/^高架橋 (1414|1654|1894)$/.test(g.name || '')) continue;
    g.traverse((o) => { const A = o.geometry && o.geometry.attributes && o.geometry.attributes.position; if (!A || !A.array || o.isInstancedMesh === true) return; const P = A.array;
      for (let i = 0; i < P.length; i += 3) { if (P[i + 1] > 1.6 || P[i + 2] > -1560) continue; const q = X.prjXY(P[i], P[i + 2]); if (q.s < 1600 || q.s > 2010) continue;
        for (const t of tr) { if (q.s < t.x0 || q.s > t.x1) continue; const z = t.zf(q.s); if (Math.abs(Math.abs(q.off - z) - 0.7535) > 0.06) continue; const M = z < 0 ? H.W : H.E, k = Math.round(q.s * 2), y = P[i + 1] - X.railY(q.s); if (Math.abs(y - 0.06) > 0.03 && (z > 0 || y > 0.1 || y < -4)) continue; M.set(k, Math.max(M.has(k) ? M.get(k) : -99, y + X.railY(q.s))); } } }); }
  const at = (M, s) => { const K = [...M.keys()].sort((a, b) => a - b); for (let i = 1; i < K.length; i++) if (K[i] >= s * 2 && K[i - 1] <= s * 2) return M.get(K[i - 1]) + (M.get(K[i]) - M.get(K[i - 1])) * (s * 2 - K[i - 1]) / (K[i] - K[i - 1]); return NaN; };
  const d = REFU.map((r) => at(H.E, r[0]) - at(H.W, r[0]));
  ok('上下線の段差(描いたレール)', REFU.every((r, k) => Math.abs(d[k] - r[1]) <= r[2]), REFU.map((r) => 's' + r[0] + ' ' + r[1] + '±' + r[2]).join('・') + 'm', d.map((v) => v.toFixed(2)).join('・') + 'm');
  let gm = 0, ga = 0; for (const M of [H.W, H.E]) for (let s = 1605; s <= 1985; s += 2) { const g = Math.abs(at(M, s + 10) - at(M, s - 5)) / 15 * 1000; if (g > gm) { gm = g; ga = s; } }      // 描いたレールの 15m ごとの勾配(上り・下り)
  ok('泉岳寺方の最急勾配(描いたレール・上りと下り)', gm > 20 && gm <= GRAD + 0.15, '≤' + GRAD + '‰', gm.toFixed(1) + '‰(s' + ga + ')');
  let e = 0, cl = 9; for (const t of X.trains) { const x0 = t.x; for (const x of [1800, 1860, 1905]) { t.x = x + (t.dir > 0 ? 60 : -60); X.placeTrain(t); for (const c of t.cars) { if (!c.visible) continue; const q = X.prjXY(c.position.x, c.position.z); if (q.s < 1700 || q.s > 1910) continue; e = Math.max(e, Math.abs(c.position.y - (X.railY(q.s) + 0.06 + (t.dir > 0 ? X.UPD(q.s) : 0)))); cl = Math.min(cl, Math.abs(q.off) - 1.39 - X.PULL.hw); } } t.x = x0; X.placeTrain(t); }
  ok('段差の上の列車・土台との離れ', e <= 0.05 && cl >= 0.4, '高さ ±0.05m・引上線の土台から車体まで ≥0.4m', e.toFixed(3) + 'm・' + cl.toFixed(2) + 'm');
}

/* ---- 4. 仙川の掘割(利用者指示 2026-10-11:仙川駅は左右の土地より7m 程度低い掘割の中の駅) ----------------
   擁壁・底・渡る床版・架線柱は登録簿(STRUCT の '擁壁'・'掘割の底'・'掘割を渡る床版'・'橋上駅舎'、POLES)で測る。
   要件は検証側が持つ:深さ・擁壁の内面の余裕(高架の高欄の内面と同じ=最外軌道+2.21m・ホームの外縁+0.36m)・
   床版の下端(き電ちょう架線 5.9m の上) */
{
  const CUT = { DEPTH: 4.0, CLEAR: 2.21, PLAT: 0.36, DECK: 6.2, BASE: 0.49, TOL: 0.03 };
  const depth = -(X.railY(X.DOM.x1 - 5) + X.RAIL_TOP);          // 泉岳寺方の端(トンネルの入口の手前)
  ok('泉岳寺方の端は地下', depth >= CUT.DEPTH, '基準面からレール面まで ≥' + CUT.DEPTH + 'm', depth.toFixed(2) + 'm');
  const W = X.STRUCT.filter((q) => q.tag === '擁壁'), F = X.STRUCT.filter((q) => q.tag === '掘割の底');
  const tracksAt = (s) => X.TRACKS.filter((t) => s >= t.x0 && s <= t.x1).map((t) => t.zf(s));
  // 擁壁の内面:登録簿の区間(6m 以下)ごとに、両端の必要な幅の小さい方より外。上端は地表より上・下端は道床より下
  const needAt = (s, sg) => { let n = Math.max(...tracksAt(s).map((o) => sg * o)) + CUT.CLEAR;
    for (const p of X.PLATS) if (s >= p.x0 && s <= p.x1 && sg * p.off > 0) n = Math.max(n, sg * p.off + p.hw + CUT.PLAT);
    return n; };
  let bW = null;
  for (const q of W) {
    const sg = (q.o0 + q.o1) > 0 ? 1 : -1, inner = sg > 0 ? q.o0 : -q.o1;
    const need = Math.min(needAt(q.s0, sg), needAt(q.s1, sg));
    if (inner < need - CUT.TOL && !bW) bW = ['s=' + q.s0.toFixed(0), sg > 0 ? '東' : '西', '内面' + inner.toFixed(2) + '<' + need.toFixed(2)];
    if (q.y1 < 0 && !bW) bW = ['s=' + q.s0.toFixed(0), '上端' + q.y1.toFixed(2)];
    if (q.y0 > Math.min(X.railY(q.s0), X.railY(q.s1)) - 0.5 && !bW) bW = ['s=' + q.s0.toFixed(0), '下端' + q.y0.toFixed(2)];
  }
  // 掘割(道床が地表より 1m 以上低い所)は 5m ごとに両側の擁壁と底がある
  let bC = null, nS = 0;
  for (let s = X.DECK_END + 2; s < X.DOM.x1 - 2; s += 5) {
    const y = X.railY(s); if (y > -1) continue; nS++;
    const offs = tracksAt(s), at = (L) => L.filter((q) => q.s0 <= s + 1e-6 && q.s1 >= s - 1e-6);
    for (const sg of [-1, 1]) if (!at(W).some((q) => sg * (q.o0 + q.o1) > 0) && !bC) bC = ['s=' + s.toFixed(0), (sg > 0 ? '東' : '西') + 'の擁壁が無い'];
    if (!at(F).some((q) => q.y1 < y && q.o0 < Math.min(...offs) - 1 && q.o1 > Math.max(...offs) + 1) && !bC) bC = ['s=' + s.toFixed(0), '底が無い'];
  }
  ok('掘割の擁壁が線路とホームを囲む', bW === null && W.length > 50, '内面が最外軌道+' + CUT.CLEAR + 'm・ホーム外縁+' + CUT.PLAT + 'm 以上・上端は地表より上', bW ? bW.join(' ') : W.length + '区間');
  ok('掘割の擁壁と底が続く', bC === null && nS > 50, '5m ごとに両側の擁壁と底', bC ? bC.join(' ') : nS + '断面');
  // 渡る床版(道路橋・西端の覆い・橋上駅舎)の下端はき電ちょう架線の上
  const D = X.STRUCT.filter((q) => q.tag === '掘割を渡る床版' || (q.tag === '橋上駅舎' && X.railY((q.s0 + q.s1) / 2) < -1));
  let bD = null;
  for (const q of D) for (const s of [q.s0, q.s1]) { const c = q.y0 - (X.railY(s) + X.RAIL_TOP); if (c < CUT.DECK && !bD) bD = [q.tag, 's=' + s.toFixed(0), c.toFixed(2) + 'm']; }
  ok('掘割を渡る床版はき電ちょう架線の上', bD === null && D.length > 0, 'レール面+' + CUT.DECK + 'm 以上', bD ? bD.join(' ') : D.length + '件');
  // 架線柱:根元は掘割の底(登録簿の底の高さ)・床版の下に立たない
  let bP = null, nP = 0;
  for (const p of X.POLES) {
    if (p.s < X.DECK_END + 1) continue;
    const f = F.find((q) => q.s0 <= p.s + 1e-6 && q.s1 >= p.s - 1e-6); if (!f) continue;
    nP++;
    // 底は西へ下る(区間の東端が上端 y1・西端が下端 y0)ので、柱の位置で補間する
    const fy = f.y1 + (f.y0 - f.y1) * (p.s - f.s0) / Math.max(1e-6, f.s1 - f.s0);
    if (Math.abs(p.y0 - CUT.BASE - fy) > 0.05 && !bP) bP = ['s=' + p.s.toFixed(1), '根元' + (p.y0 - CUT.BASE).toFixed(2) + '≠底' + fy.toFixed(2)];
    for (const q of D) if (p.s > q.s0 - 0.3 && p.s < q.s1 + 0.3 && q.y0 < p.y1 && !bP) bP = ['s=' + p.s.toFixed(1), q.tag + 'の下'];
  }
  ok('掘割の架線柱', bP === null && nP > 10, '根元=掘割の底・床版の下に無い', bP ? bP.join(' ') : nP + '本');
  // 床版の下の支持点は床版から吊る(床版の外は柱・ビーム)。床版の範囲は登録簿の s の範囲
  let bU = null, nU = 0;
  for (const u of X.SUPS) {
    if (u.s < X.DECK_END) continue;
    const under = D.some((q) => u.s > q.s0 && u.s < q.s1), deck = u.mount.indexOf('床版') === 0;
    if (deck) nU++;
    if (under !== deck && !bU) bU = ['s=' + u.s.toFixed(1), u.mount + (under ? '(床版の下)' : '(床版の外)')];
  }
  ok('床版の下の架線は床版から吊る', bU === null && nU > 0, '床版の下=床版から・外=柱/ビーム', bU ? bU.join(' ') : nU + 'か所');
  // 架空地線(柱の頂部どうし)は床版をはさむ柱の間に張らない(床版を突き抜ける)
  let bG = null, nG = 0;
  const segs = []; for (const C of X.VIA_CH) for (let i = 0; i + 5 < C.wl.length; i += 6) segs.push(C.wl.slice(i, i + 6));
  const topOf = (p) => { const f = X.frame(p.s, p.o); return [f.x, p.y1 + 0.06, f.z]; };
  const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.02;
  for (const sg of [-1, 1]) {
    const L = X.POLES.filter((p) => p.sg === sg && p.s > X.DECK_END).sort((a, b) => a.s - b.s);
    for (let i = 1; i < L.length; i++) {
      const a = L[i - 1], b = L[i];
      if (!D.some((q) => q.s1 > a.s && q.s0 < b.s && q.y0 < Math.max(a.y1, b.y1))) continue;
      nG++;
      const A = topOf(a), B = topOf(b);
      if (segs.some((g) => (near(g.slice(0, 3), A) && near(g.slice(3), B)) || (near(g.slice(0, 3), B) && near(g.slice(3), A))) && !bG)
        bG = ['s=' + a.s.toFixed(0) + '〜' + b.s.toFixed(0)];
    }
  }
  ok('架空地線は床版の下を通らない', bG === null, '床版をはさむ柱の間に張らない', bG ? bG.join(' ') : nG + 'か所');
}

/* ---- 5. 架線柱の間隔(品川版):直線 50m・曲線と分岐器 25m。大屋根の駅と掘割を渡る床版のそばは詰めてよい ---- */
{
  const P = X.POLE_S.slice().sort((a, b) => a - b), MAX = 50.5, MIN = 10; let hi = null, lo = null;
  for (let i = 1; i < P.length; i++) { const d = P[i] - P[i - 1]; if (d > MAX && !hi) hi = [P[i - 1].toFixed(0), d.toFixed(1)]; if (d < MIN && !lo) lo = [P[i - 1].toFixed(0), d.toFixed(1)]; }
  ok('架線柱の間隔', !hi && !lo && P.length > 40, MIN + '〜' + MAX + 'm', hi || lo ? 's=' + (hi || lo).join(' ') + 'm' : P.length + 'か所');
  const p = X.PULL.poles; let g = 0; for (let i = 1; i < p.length; i++) g = Math.max(g, p[i] - p[i - 1]);
  ok('引上線(地表)の架線柱', p.length >= 4 && g <= MAX, '≤' + MAX + 'm', p.length + '本・最大 ' + g + 'm');
}

/* ---- 出力 ---- */
const w = (s, n) => String(s) + ' '.repeat(Math.max(0, n -
  [...String(s)].reduce((a, c) => a + (c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)));
console.log('=== 高架橋の桁幅・架線の検証(全線 ' + REQ.STEP + 'm刻み) ===');
console.log('');
console.log(w('項目', 28) + w('要件', 18) + w('実測', 24) + '判定');
for (const r of rows) console.log(w(r[0], 28) + w(r[1], 18) + w(r[2], 24) + r[3]);
console.log('');
console.log('駅の桁半幅: ' + X.STA.filter((s) => s.x <= X.DECK_END)
  .map((s) => s.n + ' ' + X.deckHalf(s.x).toFixed(1)).join(' / '));
console.log('RESULT: ' + (ng ? 'FAIL(' + ng + '項目NG)' : 'PASS'));
process.exit(ng ? 1 : 0);

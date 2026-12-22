// 描画の負荷を測る(⑪)。駅・高架橋を作り込むときの"重さ"の物差し。
//
//   代表的な画(全体俯瞰・駅の俯瞰・運転モードの前面展望・列車追尾)を実際に描いて、
//     ・描画の呼び出し回数(calls)… 実機の重さに最も効く(CPU→GPUの往復)
//     ・三角形の数(tri)
//     ・GPU上のジオメトリ/テクスチャの数、シェーダの数
//     ・1枚を描く時間(ソフトウェアGLなので絶対値は参考。前後比較に使う)
//   と HTML のバイト数を出す。--budget を渡すと予算(JSON)と比べて超過で失敗する。
//
//   依存(リポジトリ外。capture.js と同じ):
//     --playwright <node_modules>  --three <three.min.js>  [--chromium <chrome>]
//     環境変数 K8_PW / K8_THREE でも渡せる
//   使い方: node tools/measure_load.js [--html keikyu_shinagawa_3d.html] [--budget tools/load_budget.json]
//           [--json 出力先]
const fs = require('fs');
const path = require('path');
const os = require('os');

const A = process.argv.slice(2);
const opt = (k, d) => { const i = A.indexOf('--' + k); return i < 0 ? d : A[i + 1]; };
const HTML = opt('html', 'keikyu_shinagawa_3d.html');
const PW = opt('playwright', process.env.K8_PW || '');
const THREEJS = opt('three', process.env.K8_THREE || '');
const BUDGET = opt('budget', '');
const JSON_OUT = opt('json', '');
const W = 1280, H = 720;

if (!PW || !THREEJS) {
  console.log('SKIP: Playwright / three.min.js の場所が渡されていない(--playwright --three か K8_PW K8_THREE)');
  process.exit(0);
}
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'kload-'));
const PAGE = path.join(OUT, 'page.html');
{
  let src = fs.readFileSync(HTML, 'utf8');
  src = src.replace(/<script src="https?:\/\/[^"]*three[^"]*"><\/script>/, '<script src="three.min.js"></script>');
  fs.writeFileSync(PAGE, src);
  fs.copyFileSync(THREEJS, path.join(OUT, 'three.min.js'));
  // 沿線の建物データ(別ファイル)。HTML の隣にあれば一緒に写す(無ければ模式の街で測る)
  for (const nm of ['plateau_bldg.js', 'plateau_land.js', 'plateau_tex.js', 'plateau_dem.js', 'gsi_rail.js', 'gsi_trees.js']) {   // 沿線の建物・道路(PLATEAU。あれば)
    const pl = path.join(path.dirname(HTML), nm);
    if (fs.existsSync(pl)) fs.copyFileSync(pl, path.join(OUT, nm));
  }
}
function findChromium() {
  if (opt('chromium')) return opt('chromium');
  for (const base of ['/opt/pw-browsers', process.env.PLAYWRIGHT_BROWSERS_PATH].filter(Boolean)) {
    if (!fs.existsSync(base)) continue;
    for (const d of fs.readdirSync(base)) {
      const p = path.join(base, d, 'chrome-linux', 'chrome');
      if (d.startsWith('chromium') && fs.existsSync(p)) return p;
    }
  }
  return undefined;
}

(async () => {
  const { chromium } = require(path.resolve(PW, 'playwright-core'));
  const b = await chromium.launch({ executablePath: findChromium(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
           '--disable-dev-shm-usage', '--no-sandbox'] });
  const p = await b.newPage({ viewport: { width: W, height: H } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  // 街並みの乱数を固定(capture.js と同じ種)。測るたびに建物の数が変わらないように
  await p.addInitScript(`(()=>{let a=20260701>>>0;Math.random=()=>{
    a|=0;a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);
    t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};})()`);
  /* 読み込み中の表示(2026-11):読み込み係が本体を「//@@PART n」の数+1の片に分けて実行し、片ごとに進み具合を出す。検証側で HTML から片の数を数え、
     全部の片が実行された(KEIO_LT の数)・KEIO_READY・表示が消える・見えた進み具合が減らない を見る(片の途中で例外なら止まって表示が残る) */
  const srcHtml = fs.readFileSync(HTML, 'utf8'), nParts = (srcHtml.match(/^\/\/@@PART\s+\d+/mg) || []).length + 1;
  const pctSeen = [];
  await p.exposeFunction('__pctSeen', (v) => { pctSeen.push(v); });
  await p.addInitScript(`(()=>{ const f=()=>{ const b=document.getElementById('loadPct'); if(!b){ if(document.readyState==='loading') setTimeout(f,5); return; }
    new MutationObserver(()=>window.__pctSeen(+b.textContent)).observe(b,{childList:true,characterData:true,subtree:true}); }; f(); })()`);
  const t0 = Date.now();
  await p.goto('file://' + PAGE, { timeout: 180000 });
  await p.waitForFunction('window.CINE!==undefined', { timeout: 180000 });
  await p.waitForFunction('window.KEIO_READY!==false&&!document.getElementById("loading")', { timeout: 180000 });   // 読み込み中の表示が消えるまで
  const loader = await p.evaluate(() => ({ ready: window.KEIO_READY, lt: (window.KEIO_LT || []).length, times: (window.KEIO_LT || []).map(Math.round), gone: !document.getElementById('loading') }));
  await p.waitForFunction('typeof PTX_READY==="undefined"||PTX_READY.all', { timeout: 180000 });   // 写真テクスチャの画像が読めるまで
  const loadMs = Date.now() - t0;
  const res = await p.evaluate(async ([W, H]) => {
    CINE.begin();                         // 実時間のループを止める(1枚ずつ自分で描く)
    renderer.setPixelRatio(1); renderer.setSize(W, H, false);
    camera.aspect = W / H; camera.updateProjectionMatrix();
    const gl = renderer.getContext();
    const px = new Uint8Array(4);
    const one = () => { CINE.render(); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    const ortho = typeof ORTHO_MGR !== 'undefined' && ORTHO_MGR;
    const measure = async (name, place) => {
      place();
      if (ortho) await ortho.settle(30000);   // 航空写真のタイルが揃ってから(読み込み中の書き込みを時間に入れない)
      one(); one();                       // 初回はシェーダのコンパイル等が乗るので捨てる
      const info = renderer.info;
      const calls = info.render.calls, tri = info.render.triangles;
      const N = 4, s = performance.now();
      for (let i = 0; i < N; i++) { place(); one(); }
      return { name: name, calls: calls, tri: tri, ms: (performance.now() - s) / N };
    };
    const out = [];
    // 1) 全体俯瞰(初期視点)
    out.push(await measure('全体俯瞰', () => { Object.assign(cam, OV); applyCam(); }));
    // 2) 駅の俯瞰(駅ボタンと同じ視点)。品川版:2面4線の品川(STA[2])と、相対式の北品川(STA[1])
    for (const i of [2, 1]) {
      const st = STA[i];
      out.push(await measure('駅俯瞰 ' + st.n, () => {
        const q = frame(st.x, 0);
        Object.assign(cam, { tx: q.x, ty: 8, tz: q.z, r: 470, th: Math.PI / 2 - .4, ph: .95 }); applyCam();
      }));
    }
    // 3) 運転モードの前面展望(撮影の前面展望と同じ視点。見通しは既定のまま=遠方面30km)
    //    駅の手前150m(ホームと上屋が正面に並ぶ)と、駅間の中ほど
    const drive = (s) => () => {
      const off = zDown(s), q = frame(s, off), qa = frame(s - 6, off), qb = frame(s + 6, off);
      let tx = qb.x - qa.x, tz = qb.z - qa.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const y = railY(s) + 3.2;
      camera.up.set(0, 1, 0); camera.position.set(q.x, y, q.z); camera.lookAt(q.x + tx * 200, y, q.z + tz * 200);
      cam.tx = q.x; cam.tz = q.z;
    };
    out.push(await measure('運転 品川の手前', drive(STA[2].x - 250)));
    out.push(await measure('運転 北品川の手前', drive(STA[1].x - 250)));
    out.push(await measure('運転 駅間(北品川〜品川・八ツ山)', drive((STA[1].x + STA[2].x) / 2)));
    out.push(await measure('運転 ホーム上(品川)', drive(STA[2].x - 60)));
    // 4) 列車追尾に近い中景(高架を斜め上から150m)
    out.push(await measure('中景 新馬場', () => {
      const st = STA[0], q = frame(st.x + 260, 0);
      camera.up.set(0, 1, 0);
      camera.position.set(q.x + 90, railY(st.x) + 60, q.z + 110);
      camera.lookAt(q.x, railY(st.x), q.z); cam.tx = q.x; cam.tz = q.z;
    }));
    /* 後処理(12b章。2026-11)の色の経路:接地の陰と光のにじみを 0 にした後処理の絵が、後処理を通さない絵(従来の1回の描画)と同じ色に
       なること(sRGB への変換の式・トーンマップの扱い)。縁は FXAA と MSAA で違うので、平らな所(後処理を通さない絵で周り 3×3 の
       RGB の和の幅が 12 以下の画素)で比べる。接地の陰を戻すと少し暗くなること(効いている)。
       2026-12 からレンズの癖と太陽(POST.lens)も 0 にして比べる(それぞれは下の「レンズと太陽」で測る) */
    let post = null;
    if (typeof POST !== 'undefined' && POST.on) {
      const st = STA[2], q = frame(st.x + 60, 0);   // 品川(島式2面4線)
      Object.assign(cam, { tx: q.x, ty: 8, tz: q.z, r: 260, th: Math.PI / 2 - .5, ph: .9 }); applyCam();
      if (ortho) await ortho.settle(30000);
      const full = () => { CINE.render(); const a = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
      const s0 = { ao: POST.ao, bd: POST.bloomD, bn: POST.bloomN, lz: POST.lens };
      POST.ao = 0; POST.bloomD = 0; POST.bloomN = 0; POST.lens = 0; full(); const A = full();
      POST.on = false; full(); const Bp = full(); POST.on = true;
      POST.ao = s0.ao; full(); const C = full(); POST.bloomD = s0.bd; POST.bloomN = s0.bn; POST.lens = s0.lz;
      let d = 0, big = 0, lA = 0, lC = 0, nf = 0; const sum = (i) => Bp[i] + Bp[i + 1] + Bp[i + 2];
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = (y * W + x) * 4;
        lA += A[i] + A[i + 1] + A[i + 2]; lC += C[i] + C[i + 1] + C[i + 2];
        let mn = 1e9, mx = -1e9; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const s = sum(((y + dy) * W + x + dx) * 4); mn = Math.min(mn, s); mx = Math.max(mx, s); }
        if (mx - mn > 12) continue; nf++;
        let e = 0; for (let k = 0; k < 3; k++) e += Math.abs(A[i + k] - Bp[i + k]); d += e; if (e > 24) big++; }
      const n = (W - 2) * (H - 2); post = { mean: d / Math.max(1, nf) / 3, big: big / Math.max(1, nf), flat: nf / n, dark: (lA - lC) / n / 3 };
    }
    const mem = Object.assign({}, renderer.info.memory), nProg = (renderer.info.programs || []).length;   // 下の試しの物を数えない
    /* レンズの癖と太陽(12b章 ⑤⑥。2026-12)。基準は検証側(下の LR):
       ・周辺減光:一様な灰の地(sRGB でちょうど 188/255 になる線形の値。中間の 8bit の画像で丸めの偏りが出ない)で、明るさの比が cos⁴ の法則を
         VIG だけ混ぜた値(画角はカメラの縦の画角と縦横比から)に ±0.012
       ・色収差:縦の白線の地で、線形に戻した値の重心が 緑は元の位置・赤は内・青は外へ CA·r² 倍ずれた所(r=画面の対角の端で 1)に ±0.05 画素
         (sRGB のままの重心は明るい側へ 0.09 画素ほど寄る)
       ・粒状:一様な灰で、世界時間を進めた2枚の差の標準偏差が三角分布 ±grain×(1.25−0.75L)/255 の √2 倍(と8bit の丸め)の ±25%・平均 0・
         同じ時間なら画素まで同じ
       ・太陽:夕方・晴れに空を見上げると、まぶしさ(あり−なし)の芯の重心が検証側で写した太陽の位置から 1.5 画素以内・見えている割合 0.97 以上・
         描画 +1回/太陽の前に箱を置くと割合 0・差 0/夜(月)と雨では差 0・描画も増えない */
    let lens = null;
    if (typeof POST !== 'undefined' && POST.on) {
      const LR = { CA: 0.0012, VIG: 0.25, GRAIN: 2.5 };
      const grab = () => { CINE.render(); const a = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
      // 地だけの試し(物を全部隠す)は後処理だけを通す(CINE.render は LOD で物を見せ直す)
      const grabP = () => { postRender(); const a = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
      const s2l = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
      const keep = { bg: scene.background, vis: scene.children.map((o) => o.visible), ao: POST.ao, bd: POST.bloomD, bn: POST.bloomN, lz: POST.lens, gr: POST.grain, gl: POST.glare };
      const asp = W / H, T = Math.tan(camera.fov * Math.PI / 360) * Math.sqrt(camera.aspect * camera.aspect + 1);
      const r2of = (u, v) => (((u - 0.5) * asp) ** 2 + (v - 0.5) ** 2) / (0.25 * (asp * asp + 1));
      scene.children.forEach((o) => { o.visible = false; });
      POST.ao = 0; POST.bloomD = 0; POST.bloomN = 0; POST.glare = 0;
      // 周辺減光
      const g0 = s2l(188); scene.background = new THREE.Color(g0, g0, g0); POST.grain = 0;
      POST.lens = 0; const V0 = grabP(); POST.lens = 1; const V1 = grabP();
      const patch = (a, u, v) => { const x0 = Math.round(u * (W - 1)), y0 = Math.round(v * (H - 1)); let s = 0, n = 0;
        for (let y = Math.max(0, y0 - 4); y <= Math.min(H - 1, y0 + 4); y++) for (let x = Math.max(0, x0 - 4); x <= Math.min(W - 1, x0 + 4); x++) { s += s2l(a[(y * W + x) * 4 + 1]); n++; } return s / n; };
      let vigErr = 0; const vig = [];
      for (const [u, v] of [[0.5, 0.5], [0.97, 0.5], [0.5, 0.97], [0.03, 0.03], [0.97, 0.97], [0.25, 0.75], [0.8, 0.2]]) {
        const t2 = 1 + r2of(u, v) * T * T, want = 1 - LR.VIG + LR.VIG / (t2 * t2), got = patch(V1, u, v) / patch(V0, u, v);
        vig.push([u, v, +want.toFixed(3), +got.toFixed(3)]); vigErr = Math.max(vigErr, Math.abs(got - want)); }
      // 色収差(縦の白線。線の中心 u=0.1〜0.9)
      const cv = document.createElement('canvas'); cv.width = 2560; cv.height = 64; const cx = cv.getContext('2d');
      cx.fillStyle = '#000'; cx.fillRect(0, 0, 2560, 64); cx.fillStyle = '#fff';
      const LINES = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]; for (const u of LINES) cx.fillRect(Math.round(u * 2560) - 4, 0, 8, 64);
      const tex = new THREE.CanvasTexture(cv); tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.magFilter = THREE.LinearFilter;
      scene.background = tex; POST.lens = 1; const L1 = grabP();
      // 出す画素 c=u−0.5 の色 k は元の 0.5+c·(1+s·CA·r²) を読む(s=+1 赤・0 緑・−1 青)→ 線 uL が写る u を解く
      const solve = (uL, v, sg) => { let lo = 0, hi = 1; for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2, src = 0.5 + (m - 0.5) * (1 + sg * LR.CA * r2of(m, v)); if (src < uL) lo = m; else hi = m; } return (lo + hi) / 2; };
      let caErr = 0, caMax = 0; const ca = [];
      for (const vRow of [0.5, 0.1]) { const y = Math.round(vRow * (H - 1));
        for (const uL of LINES) { const c0 = uL * W - 0.5; const cen = [0, 0, 0];
          for (let k = 0; k < 3; k++) { let s = 0, sw = 0; for (let x = Math.floor(c0 - 8); x <= Math.ceil(c0 + 8); x++) { const w = s2l(L1[(y * W + x) * 4 + k]); s += w * x; sw += w; } cen[k] = s / Math.max(sw, 1e-6); }
          for (let k = 0; k < 3; k++) { const want = solve(uL, (y + 0.5) / H, [1, 0, -1][k]) * W - 0.5; caErr = Math.max(caErr, Math.abs(cen[k] - want)); }
          const sep = (cen[2] - cen[0]) * Math.sign(uL - 0.5); caMax = Math.max(caMax, sep); ca.push([vRow, uL, +(cen[0] - c0).toFixed(2), +(cen[1] - c0).toFixed(2), +(cen[2] - c0).toFixed(2)]); } }
      tex.dispose();
      // 粒状
      scene.background = new THREE.Color(g0, g0, g0); POST.lens = 1; POST.grain = keep.gr;
      const G1 = grabP(), G1b = grabP(); CINE.tick(0.5); const G2 = grabP();
      let same = 0, dS = 0, dS2 = 0, nG = 0, lum = 0;
      for (let y = Math.round(H * 0.35); y < Math.round(H * 0.65); y++) for (let x = Math.round(W * 0.35); x < Math.round(W * 0.65); x++) { const i = (y * W + x) * 4;
        if (G1[i + 1] !== G1b[i + 1]) same++; const d = G2[i + 1] - G1[i + 1]; dS += d; dS2 += d * d; nG++; lum += (0.299 * G1[i] + 0.587 * G1[i + 1] + 0.114 * G1[i + 2]) / 255; }
      lum /= nG; const gMean = dS / nG, gSd = Math.sqrt(dS2 / nG - gMean * gMean), gA = LR.GRAIN * (1.25 - 0.75 * lum), gWant = Math.sqrt(2 * (gA * gA / 6) + 2 / 12);
      // 太陽
      scene.background = keep.bg; scene.children.forEach((o, i) => { o.visible = keep.vis[i]; });
      POST.ao = keep.ao; POST.bloomD = keep.bd; POST.bloomN = keep.bn; POST.lens = 1; POST.grain = 0;
      CINE.setTime('evening'); CINE.setWeather('clear', false); CINE.render();   // 光の位置は描くときに太陽の向きへ置き直される
      const Sd = sun.position.clone().sub(sun.target.position).normalize();   // 光の向き(場面の光から)
      const st5 = STA[1], q5 = frame(st5.x, 0), eye = new THREE.Vector3(q5.x, 600, q5.z);   // 品川版:高層ビル(〜135m)が太陽の暈けの下に写ると、暗い所ほど差が大きく重心が寄るので、上から見る
      const side = new THREE.Vector3(-Sd.z, 0, Sd.x).normalize();
      const aim = () => { camera.up.set(0, 1, 0); camera.position.copy(eye); camera.lookAt(eye.x + Sd.x * 100 + side.x * 14, eye.y + Sd.y * 100 - 9, eye.z + Sd.z * 100 + side.z * 14);
        cam.tx = eye.x; cam.tz = eye.z; camera.updateMatrixWorld(); };
      const sunPx = () => { const v = new THREE.Vector4(Sd.x, Sd.y, Sd.z, 0).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
        return [(v.x / v.w * 0.5 + 0.5) * W - 0.5, (v.y / v.w * 0.5 + 0.5) * H - 0.5]; };
      const svRead = () => { const b = new Uint8Array(4); renderer.readRenderTargetPixels(POST.sv, 0, 0, 1, 1, b); return b[0] / 255; };
      const glareDiff = () => { POST.glare = 0; grab(); const a0 = grab(), c0 = renderer.info.render.calls; POST.glare = 1; const a1 = grab(), c1 = renderer.info.render.calls, sv = svRead();
        let mx = 0; const d = new Float32Array(W * H); for (let i = 0; i < W * H; i++) { const e = a1[i * 4] + a1[i * 4 + 1] + a1[i * 4 + 2] - a0[i * 4] - a0[i * 4 + 1] - a0[i * 4 + 2]; d[i] = e; if (e > mx) mx = e; }
        let sx = 0, sy = 0, sw = 0; if (mx > 0) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const e = d[y * W + x]; if (e > 0.5 * mx) { sx += e * x; sy += e * y; sw += e; } }
        return { mx: mx, at: sw ? [sx / sw, sy / sw] : null, calls: c1 - c0, sv: sv }; };
      aim(); const want = sunPx(); const sunA = glareDiff();
      const box = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: 0x202020 }));
      box.position.set(eye.x + Sd.x * 60, eye.y + Sd.y * 60, eye.z + Sd.z * 60); scene.add(box);
      const sunB = glareDiff(); scene.remove(box); box.geometry.dispose(); box.material.dispose();
      CINE.setTime('night'); aim(); const sunN = glareDiff();
      CINE.setTime('evening'); CINE.setWeather('rain', false); aim(); const sunR = glareDiff();
      CINE.setWeather('clear', false); CINE.setTime('noon');
      POST.lens = keep.lz; POST.grain = keep.gr; POST.glare = keep.gl;
      lens = { vig: vig, vigErr: vigErr, ca: ca, caErr: caErr, caMax: caMax, same: same, gMean: gMean, gSd: gSd, gWant: gWant, lum: lum,
        want: want, sunA: sunA, sunB: sunB, sunN: sunN, sunR: sunR };
    }
    return { views: out, post: post, lens: lens, geometries: mem.geometries, textures: mem.textures,
             programs: nProg, ortho: ortho ? ortho.stat() : null };
  }, [W, H]);
  await b.close();
  const html = fs.statSync(HTML).size;
  const r = Object.assign({ html: html, loadMs: loadMs }, res);
  console.log('片ごとの時間[ms]: ' + (loader.times || []).join(' '));
  console.log('HTML ' + (html / 1024).toFixed(1) + ' KB  読み込み ' + (loadMs / 1000).toFixed(1) + ' 秒  '
    + 'ジオメトリ ' + r.geometries + ' / テクスチャ ' + r.textures + ' / シェーダ ' + r.programs);
  const pad = (s, n) => { s = String(s); let w = 0; for (const ch of s) w += ch.charCodeAt(0) > 255 ? 2 : 1; return s + ' '.repeat(Math.max(1, n - w)); };
  console.log(pad('画', 30) + pad('calls', 9) + pad('三角形', 12) + 'ms/枚(参考)');
  for (const v of r.views) console.log(pad(v.name, 30) + pad(v.calls, 9) + pad(v.tri.toLocaleString(), 12) + v.ms.toFixed(0));
  if (r.ortho) console.log('航空写真: ' + (r.ortho.on ? 'ON' : 'OFF') + '  書いたタイル ' + r.ortho.put + ' 枚・失敗 ' + r.ortho.fails + ' 枚' + (r.ortho.dead ? '(繋がらない=今の色で測った)' : ''));
  if (errs.length) console.log('ページのエラー:\n  ' + errs.slice(0, 5).join('\n  '));
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(r, null, 1));
  let ng = errs.length ? 1 : 0;
  if (BUDGET) {
    const B = JSON.parse(fs.readFileSync(BUDGET, 'utf8'));
    console.log('---- 予算(' + BUDGET + ') ----');
    const chk = (label, val, lim) => {
      const ok = val <= lim; if (!ok) ng++;
      console.log(pad(label, 36) + pad(val.toLocaleString(), 12) + '≦ ' + lim.toLocaleString() + '  ' + (ok ? 'OK' : 'NG'));
    };
  { const mono = pctSeen.every((v, i) => i === 0 || v >= pctSeen[i - 1]), okL = loader.ready === true && loader.lt === nParts && loader.gone && mono && pctSeen.length >= 3 && pctSeen[pctSeen.length - 1] === 100;
    if (!okL) ng++;
    console.log(pad('読み込み中の表示', 36) + pad('片 ' + loader.lt + '/' + nParts + '・READY ' + loader.ready + '・表示 ' + (loader.gone ? '消えた' : '残る') + '・進み具合 ' + pctSeen.join(' '), 52) + (okL ? 'OK' : 'NG')); }
    chk('HTML[バイト]', html, B.html);
    for (const v of r.views) {
      const lim = B.views && B.views[v.name];
      if (!lim) continue;
      chk(v.name + ' calls', v.calls, lim.calls);
      chk(v.name + ' 三角形', v.tri, lim.tri);
    }
    if (B.geometries) chk('ジオメトリ数', r.geometries, B.geometries);
    if (r.post) {   // 後処理の色の経路(上の説明)。基準は検証側:平らな所(5% 以上)で差の平均 1.0/255 以下・大きな差(各色 8 超)1% 以下・接地の陰で 0.2〜6/255 暗く
      const okP = r.post.flat >= 0.05 && r.post.mean <= 1.0 && r.post.big <= 0.01 && r.post.dark >= 0.2 && r.post.dark <= 6; if (!okP) ng++;
      console.log(pad('後処理の色の経路', 36) + pad('平らな所 ' + (r.post.flat * 100).toFixed(0) + '% で差 ' + r.post.mean.toFixed(2) + '/255・大 ' + (r.post.big * 100).toFixed(2) + '%・陰 ' + r.post.dark.toFixed(2) + '/255', 52) + (okP ? 'OK' : 'NG'));
    } else { ng++; console.log(pad('後処理の色の経路', 36) + '後処理が無い  NG'); }
    const L = r.lens;   // レンズと太陽(上の説明。基準は検証側)
    if (L) {
      const okV = L.vigErr <= 0.012 && L.vig.some((q) => q[3] < 0.9);
      console.log(pad('レンズ:周辺減光(cos⁴)', 36) + pad('ずれ最大 ' + L.vigErr.toFixed(4) + '・隅 ' + L.vig[3][3] + '(式 ' + L.vig[3][2] + ')', 52) + (okV ? 'OK' : 'NG')); if (!okV) ng++;
      const okC = L.caErr <= 0.05 && L.caMax >= 0.4;
      console.log(pad('レンズ:色収差(赤は内・青は外)', 36) + pad('式とのずれ最大 ' + L.caErr.toFixed(3) + '画素・赤と青の差 最大 ' + L.caMax.toFixed(2) + '画素', 52) + (okC ? 'OK' : 'NG')); if (!okC) ng++;
      const okG = L.same === 0 && Math.abs(L.gMean) <= 0.08 && Math.abs(L.gSd / L.gWant - 1) <= 0.25;
      console.log(pad('レンズ:粒状(世界時間で変わる)', 36) + pad('差の σ ' + L.gSd.toFixed(2) + '(式 ' + L.gWant.toFixed(2) + ')・平均 ' + L.gMean.toFixed(3) + '・同じ時間で違う画素 ' + L.same, 52) + (okG ? 'OK' : 'NG')); if (!okG) ng++;
      const A = L.sunA, dz = A.at ? Math.hypot(A.at[0] - L.want[0], A.at[1] - L.want[1]) : 1e9;
      const okS = A.mx > 60 && dz <= 1.5 && A.sv >= 0.97 && A.calls === 1;
      console.log(pad('太陽のまぶしさ(夕方・晴れ)', 36) + pad('芯 ' + (A.at ? A.at.map((v) => v.toFixed(1)).join(',') : '-') + '(写した太陽 ' + L.want.map((v) => v.toFixed(1)).join(',') + ')・見える ' + A.sv.toFixed(2) + '・描画 +' + A.calls, 52) + (okS ? 'OK' : 'NG')); if (!okS) ng++;
      const okB = L.sunB.sv === 0 && L.sunB.mx === 0 && L.sunN.mx === 0 && L.sunN.calls === 0 && L.sunR.mx === 0 && L.sunR.calls === 0;
      console.log(pad('太陽:遮る物・夜・雨では出ない', 36) + pad('箱 見える ' + L.sunB.sv.toFixed(2) + '・差 ' + L.sunB.mx + '/夜 差 ' + L.sunN.mx + '・描画 +' + L.sunN.calls + '/雨 差 ' + L.sunR.mx + '・描画 +' + L.sunR.calls, 52) + (okB ? 'OK' : 'NG')); if (!okB) ng++;
    } else { ng++; console.log(pad('レンズと太陽', 36) + '測れない  NG'); }
    if (B.textures) chk('テクスチャ数', r.textures, B.textures);
    if (B.textures) chk('テクスチャ数', r.textures, B.textures);
  }
  console.log(ng ? 'RESULT: FAIL' : 'RESULT: PASS');
  process.exit(ng ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

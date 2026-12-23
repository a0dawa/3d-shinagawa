# 実写に近い絵にするための AI・Blender 連携(品川版。2026-12-23)

京王版(3d-keio の reference/ai_realism)の手順を品川用に直したもの。調査の一覧と各サービスの比較は京王版の README にある。
検証ではなく、動画・サムネイル用の静止画を作るための道具。

## 使い方(1枚 約1〜2分。4コアの CPU)

```bash
cd .work && npm install three@0.128.0 && cd ..          # GLTFExporter を使う
python3 -m venv <venv> && <venv>/bin/pip install bpy     # 画面なしの Blender(5.2.6 で確認。約400MB)
node reference/ai_realism/export_glb.js kitashinagawa <出力フォルダ>
<venv>/bin/python reference/ai_realism/render_cycles.py <出力フォルダ> [--quick]
```

視点は export_glb.js の `VIEWS`(kitashinagawa・shinagawa・yatsuyama・saikaihatsu)。書き出す物:scene.glb・albedo.png(素の色の絵)・
three_ref.png(ビューアの絵)・meta.json(カメラ)→ cycles.png。明るさは環境変数 SUN(5)・SKY(0.06)・EXPO(0)。

## 京王版から変えた所

- **素の色の絵をカメラから投影する**:窓・車両の帯・航空写真はシェーダで塗っていて GLB に乗らない(京王版では白い箱になった)。
  光・影・映り込みを消して一様に照らした絵を2倍の大きさで描き、Blender で同じカメラから貼る。照り返しの計算には GLB の色を使う
- 列車・人も書き出す。木の樹冠の法線は描画用の細工があるので渡さない(渡すと真っ黒になる)
- **カメラを動かすと崩れる**(貼った色はその視点のもの)。動画にするなら1コマずつ書き出す

## できないこと・試していないこと

- 電線は太さの無い線なので、Cycles の絵では細い模様が物に写るだけ
- Muse・Gemini などの画像 AI での実写化は、アカウントが要るのでこの環境では試していない。cycles.png か three_ref.png を渡して
  「同じ構図・同じ建物の配置のまま実写の写真に。建物・線路・高架は変えない。人や車を足さない」と頼む形になる。
  公開するときは「AI 生成・非公式・計画は推定を含む」と明記する

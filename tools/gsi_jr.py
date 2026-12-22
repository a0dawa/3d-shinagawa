# -*- coding: utf-8 -*-
"""JR 等の線路の断片(国土地理院 ベクトルタイル「軌道の中心線」)をつないで、gsi_rail.js に lines を書き足す。

    cd data/raw && python3 -I ../../tools/gsi_jr.py --html ../../keikyu_shinagawa_3d.html --rail ../../gsi_rail.js

  gsi_rail.js の rails(tools/gsi_city.py が作る。京急の現況線を除いた断片)はそのまま残し、次を足す:
    lines: [{k:種類, p:[[x,z]…], b:[[i0,i1]…], u:[[i0,i1]…]}…]
       k … 0=本線など(ftCode 280x)・1=側線(284x)・2=新幹線(25000 レベルの路線コード …1888888 の中心線に沿う線路)
       b … 橋・高架(ftCode 2803・2843)の点の番号の範囲。u … 構造物の下(2802。駅の人工地盤や道路橋の下)の範囲
  つなぎ方:端点が 0.5m 内で一致する断片を、折れ角が 12°以内で最もまっすぐな相手とつなぐ(分岐では本線の側が続く)。
  ftCode の意味は国土地理院の仕様書を確かめたものではなく、属性 railState と図の並びから読んだ(側線・構造物の下は推定)。
"""
import argparse
import glob
import json
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gsi_city import dp  # noqa: E402
from plateau_import import html_projection  # noqa: E402

SHINKANSEN = '40201888888'


def parts(f):
    return [f['c']] if f['t'] == 'LineString' else (f['c'] if f['t'] == 'MultiLineString' else [])


# 列車を走らせる経路:[記号, 南の端の近く, 北の端の近く](世界座標。z は南が大きい)。並びは西から 山手線・京浜東北線・東海道線・横須賀線・新幹線
# (品川駅の番線の並びと、左側通行=西の線が北行き、から当てはめた。線路の名前はデータに無いので推定)。
# 端が2組あるものは間がトンネル(東海道・京浜東北:大崎方の線路の下/新幹線:八ツ山トンネル)
ROUTES = [
    ['山手内', [[(-701.2, -43.8), (73.3, -2540.6)]]], ['山手外', [[(-702.7, -39.8), (79.5, -2540.6)]]],
    ['京浜北', [[(-522.8, 431.8), (-395.5, -232.1)], [(-374.3, -343.9), (83.1, -2540.6)]]],
    ['京浜南', [[(-518.6, 431.8), (-390.6, -235.2)], [(-369.6, -347.0), (95.0, -2540.6)]]],
    ['東海上', [[(-514.5, 431.8), (-386.4, -238.0)], [(-365.1, -349.9), (99.9, -2540.6)]]],
    ['東海下', [[(-510.5, 431.8), (-381.8, -241.0)], [(-361.3, -352.3), (108.1, -2540.6)]]],
    ['横須上', [[(-711.6, -23.3), (-37.0, -1852.0)]]], ['横須下', [[(-712.7, -19.2), (-32.8, -1852.4)]]],
    ['新幹上', [[(-705.2, -13.8), (-277.8, -639.4)], [(-222.5, -910.0), (155.3, -2455.5)]]],
    ['新幹下', [[(-682.8, -13.8), (-273.0, -638.7)], [(-218.2, -909.0), (157.0, -2400.2)]]],
]


def dense(P):
    return [(u[0] + (v[0] - u[0]) * k / n, u[1] + (v[1] - u[1]) * k / n) for u, v in zip(P, P[1:])
            for n in [max(1, int(math.dist(u, v) / 5))] for k in range(n)]


def make_routes(S2, inc, out_dir):
    """断片の網の上で、折れ角 14°以内・(長さ+折れ角×8)が最も小さい道を選ぶ"""
    import heapq
    ends = [(i, e, (s[0][0] if e == 0 else s[0][-1])) for i, (s, _) in enumerate(S2) for e in (0, 1)]
    out = []
    for name, legs in ROUTES:
        R = []
        for a, b in legs:
            src = sorted(ends, key=lambda t: math.dist(t[2], a))[:3]
            dst = sorted(ends, key=lambda t: math.dist(t[2], b))[:3]
            goal = {(i, e) for i, e, p in dst if math.dist(p, b) < math.dist(dst[0][2], b) + 0.3}
            H, best, prev = [], {}, {}
            for i, e, p in src:
                if math.dist(p, a) < math.dist(src[0][2], a) + 0.3:
                    heapq.heappush(H, (0.0, i, e, None))      # 端 e から断片 i へ入る
            hit = None
            while H:
                c, i, e, pr = heapq.heappop(H)
                if (i, e) in best:
                    continue
                best[(i, e)] = c
                prev[(i, e)] = pr
                if (i, 1 - e) in goal:
                    hit = (i, e)
                    break
                P = S2[i][0][0]
                L = sum(math.dist(u, v) for u, v in zip(P, P[1:]))
                n = S2[i][1][1 - e]
                u = out_dir(i, 1 - e)
                for j, f in inc[n]:
                    if j == i:
                        continue
                    v = out_dir(j, f)
                    ang = math.degrees(math.acos(max(-1, min(1, -(u[0] * v[0] + u[1] * v[1])))))
                    if ang < 14 and (j, f) not in best:
                        heapq.heappush(H, (c + L + 8 * ang, j, f, (i, e)))
            if hit is None:
                print('経路が無い', name, a, b, src[0][2], dst[0][2])
                continue
            seq = []
            while hit is not None:
                seq.append(hit)
                hit = prev[hit]
            P = []
            for i, e in seq[::-1]:
                Q = S2[i][0][0] if e == 0 else S2[i][0][0][::-1]
                P += Q if not P else Q[1:]
            R.append([[round(x, 2), round(z, 2)] for x, z in dp(P, 0.05)])
        out.append({'n': name, 'legs': R})
        print(name, [round(sum(math.dist(u, v) for u, v in zip(r, r[1:]))) for r in R], [r[0] + r[-1] for r in R])
    return out


def tiles():
    """gsi/*.pbf の railway を読む。タイルの外へはみ出した分(重なり 約20m)はタイルの縁で切る(隣のタイルの端と同じ点になる)"""
    import mapbox_vector_tile as mvt
    out = []
    for fn in sorted(glob.glob('gsi/*_*.pbf')):
        tx, ty = map(int, os.path.basename(fn)[:-4].split('_'))
        lay = mvt.decode(open(fn, 'rb').read()).get('railway')
        if not lay:
            continue
        E = lay.get('extent', 4096)

        def cv(c):
            lon = (tx + c[0] / E) / 65536 * 360 - 180
            return [math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (ty + 1 - c[1] / E) / 65536)))), lon]
        for f in lay['features']:
            g = f['geometry']
            for l in ([g['coordinates']] if g['type'] == 'LineString' else g['coordinates'] if g['type'] == 'MultiLineString' else []):
                run = []
                for u, v in zip(l, l[1:]):
                    t0, t1, ok = 0.0, 1.0, True           # Liang–Barsky
                    for k in (0, 1):
                        dk = v[k] - u[k]
                        for lo, sg in ((0, 1), (E, -1)):
                            num, den = sg * (lo - u[k]), sg * dk
                            if den == 0:
                                ok = ok and num <= 0
                            elif den > 0:
                                t0 = max(t0, num / den)
                            else:
                                t1 = min(t1, num / den)
                    if not ok or t0 >= t1:
                        if run:
                            out.append({'p': f['properties'], 't': 'LineString', 'c': run})
                        run = []
                        continue
                    A, B = [[u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t] for t in (t0, t1)]
                    if not run:
                        run = [cv(A)]
                    run.append(cv(B))
                    if t1 < 1:
                        out.append({'p': f['properties'], 't': 'LineString', 'c': run})
                        run = []
                if run:
                    out.append({'p': f['properties'], 't': 'LineString', 'c': run})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--html', required=True)
    ap.add_argument('--rail', required=True)
    a = ap.parse_args()
    mlat, mlon, lat0, lon0, _ = html_projection(a.html)
    W = lambda c: ((c[1] - lon0) * mlon, -(c[0] - lat0) * mlat)
    txt = open(a.rail, encoding='utf-8').read()
    i0 = txt.index('{')
    GR = json.loads(txt[i0:txt.rindex('}') + 1])
    d = {'railway': tiles()}

    # 京急を除いた断片(rails)に載っているか:点から rails までの距離
    SEG = np.array([(*p, *q) for r in GR['rails'] for p, q in zip(r, r[1:])])

    def d_rails(x, z, S):
        dx, dz = S[:, 2] - S[:, 0], S[:, 3] - S[:, 1]
        t = np.clip(((x - S[:, 0]) * dx + (z - S[:, 1]) * dz) / np.maximum(dx * dx + dz * dz, 1e-9), 0, 1)
        return float(np.hypot(x - S[:, 0] - dx * t, z - S[:, 1] - dz * t).min())
    SK = np.array([(*W(p), *W(q)) for f in d['railway'] if f['p'].get('rtCode') == SHINKANSEN
                   for l in parts(f) for p, q in zip(l, l[1:])])

    segs = []                                             # [点列, 種類, 状態]
    for f in d['railway']:
        p = f['p']
        c = p['ftCode']
        if p.get('orgGILvl') != '2500' or c in (2804, 2814, 2844):
            continue
        st = {3: 'b', 2: 'u'}.get(c % 10, '')
        for l in parts(f):
            q, run = [W(t) for t in l], []
            for s, e in zip(q, q[1:]):                    # 区間ごとに京急を除く
                if d_rails((s[0] + e[0]) / 2, (s[1] + e[1]) / 2, SEG) < 0.6:
                    run = run or [s]
                    run.append(e)
                elif run:
                    segs.append([run, c // 10 == 284, st])
                    run = []
            if run:
                segs.append([run, c // 10 == 284, st])
    # 端点をまとめる
    ends = []

    def node(p):
        for i, q in enumerate(ends):
            if math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5:
                return i
        ends.append(p)
        return len(ends) - 1
    seen, S2 = set(), []
    for s in segs:                                        # タイルの境で重なって入っている断片を1つに
        k = (node(s[0][0]), node(s[0][-1]), round(sum(math.dist(u, v) for u, v in zip(s[0], s[0][1:]))))
        if k in seen or (k[1], k[0], k[2]) in seen or k[0] == k[1]:
            continue
        seen.add(k)
        S2.append((s, k))
    inc = {}
    for i, (s, k) in enumerate(S2):
        inc.setdefault(k[0], []).append((i, 0))
        inc.setdefault(k[1], []).append((i, 1))

    def out_dir(i, e):                                    # 端から外へ向かう向き(8m 先で見る)
        P = S2[i][0][0] if e == 0 else S2[i][0][0][::-1]
        L, q = 0, P[0]
        for u, v in zip(P, P[1:]):
            L += math.dist(u, v)
            q = v
            if L > 8:
                break
        n = math.dist(P[0], q) or 1
        return ((q[0] - P[0][0]) / n, (q[1] - P[0][1]) / n)
    pair = {}
    for n, L in inc.items():                              # 節点ごとに、まっすぐな組から順に結ぶ
        C = []
        for x in range(len(L)):
            for y in range(x + 1, len(L)):
                u, v = out_dir(*L[x]), out_dir(*L[y])
                ang = math.degrees(math.acos(max(-1, min(1, -(u[0] * v[0] + u[1] * v[1])))))
                side = (S2[L[x][0]][0][1] != S2[L[y][0]][0][1])
                if ang < 12:
                    C.append((ang + (4 if side else 0), L[x], L[y]))
        for _, x, y in sorted(C):
            if x not in pair and y not in pair and x[0] != y[0]:
                pair[x], pair[y] = y, x
    routes = make_routes(S2, inc, out_dir)
    YK = [dense(leg) for r in routes if r['n'][:2] == '横須' for leg in r['legs']]     # 横須賀線(新幹線のすぐ西に並ぶ)
    used, lines = set(), []

    def walk(i, e):                                       # 断片 i を端 e から入って先へ
        out = []
        while i not in used:
            used.add(i)
            P = S2[i][0][0] if e == 0 else S2[i][0][0][::-1]
            out.append((P, S2[i][0][1], S2[i][0][2]))
            nx = pair.get((i, 1 - e))
            if nx is None:
                break
            i, e = nx
        return out
    order = [(i, e) for i in range(len(S2)) for e in (0, 1) if (i, e) not in pair] + [(i, 0) for i in range(len(S2))]
    for i, e in order:
        ch = walk(i, e)
        if not ch:
            continue
        P, stt, side, tot = [], [], 0.0, 0.0
        for Q, sd, st in ch:
            L = sum(math.dist(u, v) for u, v in zip(Q, Q[1:]))
            tot += L
            side += L * sd
            keep = dp(Q, 0.05)
            if P:
                stt[-1] = stt[-1] | {st}
                keep = keep[1:]
            for q in keep:
                P.append(q)
                stt.append({st})
        if tot < 6:
            continue
        if P[0][1] < P[-1][1]:                            # 向きをそろえる:南(z 大)から北へ
            P, stt = P[::-1], stt[::-1]
        mid = [P[len(P) * k // 8] for k in range(1, 8)]
        sk = sum(d_rails(*q, SK) < 14 for q in mid) >= 4 and not any(
            sum(min(math.dist(q, r) for r in ln) < 6 for q in mid) >= 4 for ln in YK)
        rng = lambda ch_: (lambda I: [[g[0], g[-1]] for g in np.split(I, np.where(np.diff(I) > 1)[0] + 1)] if len(I) else [])(
            np.array([j for j, t in enumerate(stt) if ch_ in t], int))
        lines.append({'k': 2 if sk else (1 if side > tot / 2 else 0), 'L': round(tot),
                      'p': [[round(x, 2), round(z, 2)] for x, z in P],
                      'b': [[int(u), int(v)] for u, v in rng('b') if v > u], 'u': [[int(u), int(v)] for u, v in rng('u') if v > u]})
    lines.sort(key=lambda t: -t['L'])
    GR['lines'] = lines
    GR['routes'] = routes
    with open(a.rail, 'w', encoding='utf-8') as fo:
        fo.write(txt[:i0].rstrip('=').rsplit('globalThis', 1)[0] + 'globalThis.GSI_RAIL=' + json.dumps(GR, separators=(',', ':')) + ';\n')
    print('lines', len(lines), 'total', sum(t['L'] for t in lines), [sum(1 for t in lines if t['k'] == k) for k in range(3)])
    for t in lines[:34]:
        print(t['L'], t['k'], t['p'][0], t['p'][-1], 'b', len(t['b']), 'u', len(t['u']))


if __name__ == '__main__':
    main()

# -*- coding: utf-8 -*-
"""plateau_import.py が作った建物から、JR 等の線路の上にある物(ホームの上屋・駅舎・人工地盤)を除いて plateau_bldg.js にする。

    python3 -I tools/plateau_filter_jr.py <plateau_import の出力.js> gsi_rail.js plateau_bldg.js [<plateau_tex の出力.js> plateau_tex.js]
    (後の2つを渡すと、写真テクスチャの建物の番号も付け替える。押し出しに戻した建物の写真は除く)

  線路の中心から 1.7m 以内に足跡が掛かる建物を除く(線路上空の建物とホームの上屋は、gsi_rail.js の decks・roofs と 8a章が描く)。
  並び(PLT1・PL2A・use64・str64)は plateau_import.py の encode / encode_lod2 と同じ。
"""
import base64
import json
import struct
import sys

import numpy as np


def load(p):
    t = open(p, encoding='utf-8').read()
    return json.loads(t[t.index('{'):t.rindex('}') + 1])


def main():
    src, rail, out = sys.argv[1:4]
    tex = sys.argv[4:6]
    d, g = load(src), load(rail)
    b = base64.b64decode(d['b64'])
    n, o, items = struct.unpack('<I', b[4:8])[0], 8, []
    for _ in range(n):
        a, k = o, b[o]
        x, z = struct.unpack('<ii', b[o + 4:o + 12])
        p, q = [(x / 10, z / 10)], o + 12
        for _ in range(k - 1):
            dx, dz = struct.unpack('<hh', b[q:q + 4])
            x, z, q = x + dx, z + dz, q + 4
            p.append((x / 10, z / 10))
        items.append((b[a:q], p))
        o = q
    T = []
    for ln in g['lines']:
        for (x0, z0), (x1, z1) in zip(ln['p'], ln['p'][1:]):
            m = max(1, int(np.hypot(x1 - x0, z1 - z0) / 2))
            T += [(x0 + (x1 - x0) * i / m, z0 + (z1 - z0) * i / m) for i in range(m)]
    T = np.array(T)

    def hit(p):
        P = np.array(p)
        c = T[(T[:, 0] > P[:, 0].min() - 2) & (T[:, 0] < P[:, 0].max() + 2) & (T[:, 1] > P[:, 1].min() - 2) & (T[:, 1] < P[:, 1].max() + 2)]
        for x, z in c:
            ins, dm = False, 9.0
            for i in range(len(P)):
                (ax, az), (bx, bz) = P[i - 1], P[i]
                if (az > z) != (bz > z) and x < (bx - ax) * (z - az) / (bz - az) + ax:
                    ins = not ins
                dx, dz = bx - ax, bz - az
                t = min(1, max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz + 1e-9)))
                dm = min(dm, np.hypot(x - ax - dx * t, z - az - dz * t))
            if ins or dm < 1.7:
                return True
        return False
    keep = [not hit(p) for _, p in items]
    new = np.cumsum(keep) - 1
    d['b64'] = base64.b64encode(b[:4] + struct.pack('<I', sum(keep)) + b''.join(r for (r, _), k in zip(items, keep) if k)).decode()
    for k in ('use64', 'str64'):
        v = base64.b64decode(d[k])
        d[k] = base64.b64encode(bytes(c for c, q in zip(v, keep) if q)).decode()
    # LOD2:{建物の番号 uint32・以下は encode_lod2 の並び}。番号だけ付け替える
    L, bad = base64.b64decode(d['lod2b64']), []
    d['lod2b64'], d['lod2'] = relink(L, keep, new, [p for _, p in items], bad)
    d['count'] = sum(keep)
    with open(out, 'w', encoding='utf-8') as f:
        f.write('// 沿線の建物(足跡+高さ+LOD2)。出典:%s(CC BY 4.0)を加工。tools/plateau_import.py → plateau_filter_jr.py が作る。手で直さない\n' % d['source'])
        f.write('globalThis.PLATEAU_BLDG=' + json.dumps(d, ensure_ascii=False) + ';\n')
    if tex:
        retex(tex[0], tex[1], keep, new, set(bad), base64.b64decode(load(src)['lod2b64']))
    print('建物', n, '→', d['count'], ' LOD2', d['lod2'], ' 面が閉じていないので足跡の押し出しに戻した LOD2', len(bad))


def retex(src, out, keep, new, bad, L):
    """PTX1(plateau_tex.py)の建物の番号を付け替える。面ごとの点の数は LOD2 の並び L から"""
    n, o, nv = struct.unpack('<I', L[4:8])[0], 8, {}
    for _ in range(n):
        bi, ns = struct.unpack('<IH', L[o:o + 6])
        o += 6
        nv[bi] = []
        for _ in range(ns):
            nv[bi].append(L[o + 1])
            o += 2 + 6 * L[o + 1]
    t = open(src, encoding='utf-8').read()
    i = t.index('{')
    d = json.loads(t[i:t.rindex('}') + 1])
    b = base64.b64decode(d['uv64'])
    n, o, r, m = struct.unpack('<I', b[4:8])[0], 8, bytearray(), 0
    for _ in range(n):
        a, (bi, ns) = o, struct.unpack('<IH', b[o:o + 6])
        o += 9
        for j in range(ns):
            o += 1 if b[o] == 255 else 1 + 4 * nv[bi][j]
        if keep[bi] and bi not in bad:
            r += struct.pack('<I', int(new[bi])) + b[a + 4:o]
            m += 1
    assert o == len(b)
    d['uv64'] = base64.b64encode(b[:4] + struct.pack('<I', m) + bytes(r)).decode()
    open(out, 'w', encoding='utf-8').write(t[:i] + json.dumps(d, ensure_ascii=False) + t[t.rindex('}') + 1:])
    print('写真のある建物', n, '→', m)


def closed(S, foot):
    """LOD2 の面が閉じているか:壁の面積ベクトルの和が 0(どこかの壁が欠けると 0 にならない)・屋根の投影が足跡の 85〜115%・
    向かい合う壁がそろって欠けていないか(壁の投影の幅が屋根の外接の幅の 90% 以上)"""
    v, tot, roof, wx, wz = np.zeros(2), 0.0, 0.0, [], []
    for t, P in S:
        P = np.array(P, float)
        Q = np.roll(P, -1, 0)
        n = np.cross(P, Q).sum(0) / 2                      # 面積ベクトル (x, y, z)
        if t == 1:
            roof += abs(n[1])
        else:
            v += n[[0, 2]]
            tot += float(np.hypot(n[0], n[2]))
    A = np.array(foot)
    a = 0.5 * abs(np.dot(A[:, 0], np.roll(A[:, 1], 1)) - np.dot(A[:, 1], np.roll(A[:, 0], 1)))
    H = max(q[1] for t, P in S for q in P)
    per = np.hypot(*(np.roll(A, -1, 0) - A).T).sum()
    return tot > 0 and np.hypot(*v) / tot < 0.04 and 0.85 < roof / a < 1.15 and tot > 0.45 * per * H


def relink(L, keep, new, foots, bad):
    n, o, out, m = struct.unpack('<I', L[4:8])[0], 8, bytearray(), 0
    for _ in range(n):
        a, (bi, ns) = o, struct.unpack('<IH', L[o:o + 6])
        o += 6
        S = []
        for _ in range(ns):
            t, k = L[o], L[o + 1]
            S.append((t, [(x / 10, h / 10, z / 10) for x, z, h in struct.iter_unpack('<hhH', L[o + 2:o + 2 + 6 * k])]))
            o += 2 + 6 * k
        if keep[bi] and not closed(S, foots[bi]):
            bad.append(bi)
        elif keep[bi]:
            out += struct.pack('<I', int(new[bi])) + L[a + 4:o]
            m += 1
    return base64.b64encode(L[:4] + struct.pack('<I', m) + bytes(out)).decode(), m


if __name__ == '__main__':
    main()

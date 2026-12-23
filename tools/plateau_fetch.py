# -*- coding: utf-8 -*-
"""PLATEAU の CityGML の zip(1つ 0.4〜1GB)から、要るファイルだけを HTTP の範囲指定で取り出す。

  HANDOVER_NEW_LINE.md 5-2 の 3(「この道具はリポジトリに無い。作るなら tools/plateau_fetch.py」)。
  zip 全体は落とさない:末尾(中央ディレクトリ=目次)を読み、名前が合うファイルの位置だけを取り、
  ローカルヘッダ → 圧縮データの順に範囲指定で読んで deflate を解く。

  使い方:
    python3 -I tools/plateau_fetch.py <zip の URL> --list [--grep udx/bldg/]        … 目次を見る
    python3 -I tools/plateau_fetch.py <zip の URL> --out <空のフォルダ> --mesh 53393516 53393517 … \
        --kind bldg tran                                                                  … 取り出す
    python3 -I tools/plateau_fetch.py <zip の URL> --out <空のフォルダ> --name udx/luse/533935_luse_6697_op.gml

  ・取り出した物は外部のデータ。新しい空のフォルダへ置き(既にあるファイルは上書きしない)、読む道具は python3 -I で動かす
  ・ファイル名に .. や絶対パスを含む項目は取り出さない(フォルダの外へ書かない)
  ・ZIP64(大きい zip・項目の多い zip)の目次にも対応する
"""
import argparse
import os
import struct
import sys
import urllib.request
import zlib

CHUNK = 4 << 20


def get_range(url, a, b):
    """url の [a, b](両端を含む)を読む"""
    req = urllib.request.Request(url, headers={'Range': 'bytes=%d-%d' % (a, b)})
    with urllib.request.urlopen(req, timeout=120) as r:
        if r.status != 206:
            sys.exit('NG: 範囲指定に応じない(HTTP %d)' % r.status)
        return r.read()


def size_of(url):
    req = urllib.request.Request(url, headers={'Range': 'bytes=0-0'})
    with urllib.request.urlopen(req, timeout=60) as r:
        cr = r.headers.get('Content-Range', '')          # bytes 0-0/12345
        if '/' not in cr:
            sys.exit('NG: 大きさが分からない(Content-Range が無い)')
        return int(cr.split('/')[-1])


def read_dir(url):
    """中央ディレクトリを読み、[(名前, 圧縮方式, 圧縮後, 圧縮前, ローカルヘッダの位置)] を返す"""
    n = size_of(url)
    tail = get_range(url, max(0, n - 70000), n - 1)
    k = tail.rfind(b'PK\x05\x06')
    if k < 0:
        sys.exit('NG: zip の終わりの印が無い')
    _, _, _, _, cnt, cd_size, cd_off, _ = struct.unpack('<IHHHHIIH', tail[k:k + 22])
    if cd_off == 0xFFFFFFFF or cnt == 0xFFFF:              # ZIP64:手前の locator から ZIP64 の終わりの記録へ
        j = tail.rfind(b'PK\x06\x07', 0, k)
        z64 = struct.unpack('<Q', tail[j + 8:j + 16])[0]
        rec = get_range(url, z64, z64 + 55)
        cnt, cd_size, cd_off = struct.unpack('<QQQ', rec[32:56])
    cd = get_range(url, cd_off, cd_off + cd_size - 1)
    out, p = [], 0
    for _ in range(cnt):
        if cd[p:p + 4] != b'PK\x01\x02':
            sys.exit('NG: 目次が壊れている')
        (meth, csz, usz, nl, el, cl, lho) = (struct.unpack('<H', cd[p + 10:p + 12])[0],
            *struct.unpack('<II', cd[p + 20:p + 28]), *struct.unpack('<HHH', cd[p + 28:p + 34]),
            struct.unpack('<I', cd[p + 42:p + 46])[0])
        name = cd[p + 46:p + 46 + nl].decode('utf-8', 'replace')
        ex = cd[p + 46 + nl:p + 46 + nl + el]
        q = 0
        while q + 4 <= len(ex):                            # ZIP64 の拡張欄(値が 0xFFFFFFFF の物だけ順に入る)
            hid, hl = struct.unpack('<HH', ex[q:q + 4])
            if hid == 1:
                vals, r = [], q + 4
                for need in (usz == 0xFFFFFFFF, csz == 0xFFFFFFFF, lho == 0xFFFFFFFF):
                    if need:
                        vals.append(struct.unpack('<Q', ex[r:r + 8])[0]); r += 8
                    else:
                        vals.append(None)
                usz = vals[0] if vals[0] is not None else usz
                csz = vals[1] if vals[1] is not None else csz
                lho = vals[2] if vals[2] is not None else lho
            q += 4 + hl
        out.append((name, meth, csz, usz, lho))
        p += 46 + nl + el + cl
    return out


def extract(url, ent, out_dir):
    name, meth, csz, usz, lho = ent
    if name.startswith('/') or '..' in name.split('/'):
        print('SKIP(危ない名前)', name); return
    dst = os.path.join(out_dir, name)
    if os.path.exists(dst):
        print('SKIP(既にある)', name); return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    lh = get_range(url, lho, lho + 29)
    nl, el = struct.unpack('<HH', lh[26:30])
    a = lho + 30 + nl + el
    dec = zlib.decompressobj(-15) if meth == 8 else None
    if meth not in (0, 8):
        print('SKIP(圧縮方式 %d)' % meth, name); return
    got = 0
    with open(dst + '.part', 'wb') as f:
        for s in range(a, a + csz, CHUNK):
            buf = get_range(url, s, min(a + csz, s + CHUNK) - 1)
            data = dec.decompress(buf) if dec else buf
            f.write(data); got += len(data)
        if dec:
            rest = dec.flush(); f.write(rest); got += len(rest)
    if got != usz:
        os.remove(dst + '.part'); sys.exit('NG: 大きさが合わない %s(%d != %d)' % (name, got, usz))
    os.rename(dst + '.part', dst)
    print('OK', name, usz)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('url')
    ap.add_argument('--list', action='store_true')
    ap.add_argument('--grep', default='')
    ap.add_argument('--out')
    ap.add_argument('--mesh', nargs='*', default=[])
    ap.add_argument('--kind', nargs='*', default=['bldg'], help='bldg tran luse wtr など(udx/<kind>/)')
    ap.add_argument('--name', nargs='*', default=[])
    a = ap.parse_args()
    ents = read_dir(a.url)
    if a.list:
        for e in ents:
            if a.grep in e[0]:
                print('%12d %s' % (e[3], e[0]))
        return
    if not a.out:
        sys.exit('NG: --out が無い')
    os.makedirs(a.out, exist_ok=True)
    want = []
    for e in ents:
        nm = e[0]
        if nm in a.name:
            want.append(e)
        elif a.mesh and any(('udx/%s/' % k) in nm for k in a.kind) and nm.endswith('.gml') \
                and any(os.path.basename(nm).startswith(m + '_') for m in a.mesh):
            want.append(e)
    if not want:
        sys.exit('NG: 合うファイルが無い')
    print('取り出す: %d ファイル・圧縮後 %.1f MB' % (len(want), sum(e[2] for e in want) / 1e6))
    for e in want:
        extract(a.url, e, a.out)


if __name__ == '__main__':
    main()

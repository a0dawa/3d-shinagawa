# -*- coding: utf-8 -*-
"""全チェックポイント(品川版 ①〜⑰。京王の verify_all.py を取り込み)を実行する。既定は並べて走らせる(2026-12)。

   使い方: python3 tools/verify_all.py [keikyu_shinagawa_3d.html] [--jobs N] [--only 6,11-13] [--failfast] [--keep]
           (bash tools/verify_all.sh は同じ引数でこれを呼ぶ)

   - ① 構文を先に走らせ、通ったら②〜⑭を同時に N 本ずつ走らせる(既定は環境変数 VERIFY_JOBS、無ければコアの数。4 まで)。
     メモリは走らせながら見る(同時に走る段の目安の和が、始めたときの空きの 85% を超えるなら次の段を待つ)。
     ② と長くかかる段から先に始める(全体の時間は最も長い段より短くならない)。
   - ② スタブ実行が落ちたら(HTML が初期化の途中で止まる=ほかの段も全部落ちる)走っている段を止めて先へ進まない。
     --failfast はどの段が落ちても止める。既定はほかの段を最後まで走らせて、落ちた段を全部見せる。
   - 途中は終わった段を1行ずつ出し、最後に各段の出力を段の番号の順にまとめて出す(順に走らせたときと同じ見出し)。
     最後の行は全部通れば「==== ALL CHECKPOINTS PASSED ====」、--only なら「==== CHECKPOINTS PASSED(一部:…)====」、
     落ちれば「==== FAILED: … ====」で終了コード 1。
   - 一時ファイルは実行ごとの一時ディレクトリ(段ごとに TMPDIR を差し替える)。2つの検証を同時に走らせてもぶつからない。
     全部通れば消す(--keep で残す)。落ちたら残して場所を出す(⑩⑮の描いた画像など)。
   - --jobs 1 は順に走らせる(どれかが落ちたらそこで止まる=2026-11 までの verify_all.sh と同じ)。
"""
import argparse
import os
import shutil
import signal
import subprocess
import sys
import tempfile
import threading
import time

# (番号, 見出し, コマンド({html} が HTML), 目安の秒, 目安のメモリ GB)
# 目安は概算。長い段から先に始める順と、同時に走らせる数を決めるのに使う。
STEPS = [
    (1, 'JS構文チェック', ['python3', 'tools/check_syntax.py', '{html}'], 3, 0.2),
    (2, 'スタブ実行(ReferenceError・初期化順序バグの検出)', ['node', 'tools/harness.js', '{html}'], 10, 0.7),
    (3, '線形・縦断・構造(曲線半径・勾配・構造の縁・JR と道路の桁下離隔・柱・停止位置・架線柱・距離標)', ['node', 'tools/verify_geom.js', '{html}'], 15, 1.0),
    (4, '京急2100形(車体・扉と窓・パンタ・編成)', ['node', 'tools/verify_car21.js', '{html}'], 15, 1.0),
    (5, '自動運転(停車駅・停止位置・停車時間・曲線の制限速度・扉とホームドア)', ['node', 'tools/verify_run21.js', '{html}'], 20, 1.0),
    (6, '軌道と分岐器(軌間=標準軌・まくらぎ・締結装置・分岐器の部品・車止め)', ['node', 'tools/verify_track.js', '{html}'], 15, 1.0),
    (7, '照明と影', ['node', 'tools/verify_light.js', '{html}'], 15, 1.0),
    (8, '駅(建築限界・階段とEV・案内と発車標・駅名標・時計・2面4線・ホームドア・ホームの人・乗り降り)', ['node', 'tools/verify_station.js', '{html}'], 60, 1.6),
    (9, '撮影モード(時刻・季節・天候・夜の灯り・カメラ・到着と発車)', ['node', 'tools/verify_cine.js', '{html}'], 40, 2.0),
    # ⑩⑪⑫ は実際に描いた画素を測る(ブラウザ=Playwright と three.min.js r128。無ければ各段が SKIP と出す)
    (10, '描画の負荷 ⇄ 予算・後処理とレンズの式', ['node', 'tools/measure_load.js', '--html', '{html}', '--budget', 'tools/load_budget.json'], 90, 1.0),
    (11, '航空写真の描画(地理院タイルとの位置合わせ・繋がらないとき・ON/OFF)', ['node', 'tools/verify_ortho.js', '--html', '{html}'], 60, 1.0),
    (12, '建物の外装(シェーダ ⇄ 検証用の式)', ['node', 'tools/verify_facade.js', '--html', '{html}'], 40, 1.0),
    (13, '路面標示(交差点・横断歩道・停止線・信号の周期・ガードパイプ)', ['node', 'tools/verify_marks.js', '{html}'], 15, 1.0),
    # 地理院のサーバーに繋がらなければ SKIP
    (14, '地形の標高 ⇄ 国土地理院 DEM5A(基準面のずれ・RMSE・95%点)', ['bash', '-c', 'node tools/terrain_points.js "$1" --n 800 > "$TMPDIR/p.json" && python3 -I tools/terrain_vs_gsi.py "$TMPDIR/p.json" --bin 100 --check', '-', '{html}'], 20, 1.0),
    (15, 'JR 等の線路・分岐器・道路橋・ホームと人・架線柱・列車', ['node', 'tools/verify_jr.js', '{html}'], 10, 1.0),
    (16, '高架の桁幅・架線・架線柱・掘割', ['node', 'tools/verify_line21.js', '{html}'], 10, 1.0),
    (17, '街並み・自動車・歩く人・再開発・現況の重ね', ['node', 'tools/verify_city21.js', '{html}'], 10, 1.0),
]
GATE = (1, 2)          # 落ちたらほかも全部落ちる段(構文・スタブ実行)
N_ALL = len(STEPS)
MARK = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰'


def fmt(sec):
    sec = int(round(sec))
    return '%d分%02d秒' % (sec // 60, sec % 60) if sec >= 60 else '%d秒' % sec


def parse_only(txt):
    if not txt:
        return None
    out = set()
    for part in txt.split(','):
        part = part.strip()
        if not part:
            continue
        if '-' in part:
            a, b = part.split('-', 1)
            out.update(range(int(a), int(b) + 1))
        else:
            out.add(int(part))
    bad = [n for n in out if not 1 <= n <= N_ALL]
    if bad:
        sys.exit('--only の番号が範囲外: %s' % bad)
    return out


def mem_available_gb():
    try:
        with open('/proc/meminfo') as f:
            for line in f:
                if line.startswith('MemAvailable:'):
                    return int(line.split()[1]) / 1048576.0
    except OSError:
        pass
    return None


def default_jobs():
    env = os.environ.get('VERIFY_JOBS')
    if env:
        return max(1, int(env))
    # コアの数まで(4 を上限:最も長い段より短くならないので、それより多く並べても全体は縮まない)。
    # メモリは走らせながら見る(Runner.fits:走っている段の目安の和+次の段が、始めたときの空きの 85% を超えるなら待つ)
    return max(1, min(os.cpu_count() or 1, 4))


class Runner:
    def __init__(self, html, steps, jobs, failfast, keep):
        self.html = html
        self.steps = steps
        self.jobs = jobs
        self.failfast = failfast
        self.keep = keep
        self.dir = tempfile.mkdtemp(prefix='keio-verify-')
        self.res = {}            # 番号 → dict(rc, sec, rss, log)
        self.running = {}        # pid → (step, t0, logfile)
        self.min_avail = None
        avail = mem_available_gb()
        self.budget = avail * 0.85 if avail else None   # 同時に走る段のメモリの目安の和の上限
        self._stop = False
        self._sampler = threading.Thread(target=self._sample, daemon=True)

    # 空きメモリの最小(並べて走らせても足りていたかを残す)
    def _sample(self):
        while not self._stop:
            a = mem_available_gb()
            if a is not None and (self.min_avail is None or a < self.min_avail):
                self.min_avail = a
            time.sleep(0.5)

    def start(self, st):
        no, name, cmd = st[0], st[1], st[2]
        d = os.path.join(self.dir, '%02d' % no)
        os.makedirs(d, exist_ok=True)
        log_path = os.path.join(d, 'out.log')
        logf = open(log_path, 'wb')
        env = dict(os.environ, TMPDIR=d)
        argv = [a.replace('{html}', self.html) for a in cmd]
        p = subprocess.Popen(argv, stdout=logf, stderr=subprocess.STDOUT, env=env, start_new_session=True)
        self.running[p.pid] = (st, time.time(), logf, log_path, p)

    def kill_group(self, pid, sig=signal.SIGKILL):
        try:
            os.killpg(pid, sig)
        except (ProcessLookupError, PermissionError):
            pass

    def stop_all(self):
        for pid in list(self.running):
            self.kill_group(pid, signal.SIGTERM)
        t_end = time.time() + 5
        while self.running and time.time() < t_end:
            try:
                pid, status, _ = os.wait4(-1, os.WNOHANG)
            except ChildProcessError:
                break
            if pid == 0:
                time.sleep(0.1)
                continue
            if pid in self.running:
                self._finish(pid, status, None, killed=True)
        for pid in list(self.running):
            self.kill_group(pid)
            try:
                os.waitpid(pid, 0)
            except ChildProcessError:
                pass
            st, t0, logf, log_path, p = self.running.pop(pid)
            p.returncode = -9
            logf.close()
            self.res[st[0]] = dict(rc=-9, sec=time.time() - t0, rss=0.0, log=log_path, killed=True)

    def _finish(self, pid, status, ru, killed=False):
        st, t0, logf, log_path, p = self.running.pop(pid)
        logf.close()
        rc = os.waitstatus_to_exitcode(status)
        p.returncode = rc
        self.kill_group(pid)    # 段が残したブラウザなどの子を片付ける
        self.res[st[0]] = dict(rc=rc, sec=time.time() - t0, rss=(ru.ru_maxrss / 1048576.0 if ru else 0.0),
                               log=log_path, killed=killed)
        return st, rc

    # 次の段を今始めてよいか(メモリの目安。何も走っていなければ必ず始める)
    def fits(self, st):
        if self.budget is None or not self.running:
            return True
        used = sum(v[0][4] for v in self.running.values())
        return used + st[4] <= self.budget

    def wait_one(self):
        while True:
            pid, status, ru = os.wait4(-1, 0)
            if pid in self.running:
                return self._finish(pid, status, ru)

    def note(self, st, rc):
        r = self.res[st[0]]
        print('  … [%d/%d] %s: %s  %s・最大 %.1fGB  (実行中 %d)' % (
            st[0], N_ALL, st[1], 'OK' if rc == 0 else 'FAIL(%d)' % rc, fmt(r['sec']), r['rss'], len(self.running)), flush=True)

    def run(self):
        self._sampler.start()
        t0 = time.time()
        order = list(self.steps)
        halted = False
        try:
            if self.jobs == 1:
                # 順に(落ちたらそこで止まる)
                for st in sorted(order, key=lambda s: s[0]):
                    self.start(st)
                    st_, rc = self.wait_one()
                    self.note(st_, rc)
                    if rc != 0:
                        halted = True
                        break
            else:
                first = [s for s in order if s[0] == 1]
                # ② スタブ実行も落ちればほかが全部落ちるので最初の組に入れ(早く止められる)、あとは長い段から
                rest = sorted([s for s in order if s[0] != 1], key=lambda s: (s[0] not in GATE, -s[3]))
                for st in first:      # ① 構文は先に(数秒。落ちればほかを走らせても無駄)
                    self.start(st)
                    st_, rc = self.wait_one()
                    self.note(st_, rc)
                    if rc != 0:
                        halted = True
                        rest = []
                while rest or self.running:
                    while len(self.running) < self.jobs:
                        k = next((i for i, s in enumerate(rest) if self.fits(s)), None)   # 長い段から、メモリに収まる物を
                        if k is None:
                            break
                        self.start(rest.pop(k))
                    st, rc = self.wait_one()
                    self.note(st, rc)
                    if rc != 0 and (st[0] in GATE or self.failfast):
                        print('  ※ [%d/%d] が落ちたので、ほかの段を止めます' % (st[0], N_ALL), flush=True)
                        halted = True
                        rest = []
                        self.stop_all()
        except BaseException:
            self.stop_all()
            raise
        finally:
            self._stop = True
        return time.time() - t0, halted

    def report(self, wall, halted, only):
        print('')
        print('==== 各段の出力(段の番号の順) ====')
        for st in sorted(self.steps, key=lambda s: s[0]):
            print('[%d/%d] %s ...' % (st[0], N_ALL, st[1]))
            r = self.res.get(st[0])
            if r is None:
                print('(走らせなかった)')
                continue
            with open(r['log'], 'rb') as f:
                txt = f.read().decode('utf-8', 'replace')
            sys.stdout.write(txt if txt.endswith('\n') or not txt else txt + '\n')
            if r.get('killed'):
                print('(途中で止めた)')
        total = sum(r['sec'] for r in self.res.values())
        print('')
        print('==== 各段の時間(同時に %d 本・全体 %s・各段の和 %s) ====' % (self.jobs, fmt(wall), fmt(total)))
        for st in sorted(self.steps, key=lambda s: -self.res.get(s[0], {'sec': -1})['sec']):
            r = self.res.get(st[0])
            if r is None:
                print('  %s  —          走らせなかった  %s' % (MARK[st[0] - 1], st[1]))
                continue
            state = 'OK' if r['rc'] == 0 else ('止めた' if r.get('killed') else 'FAIL')
            print('  %s  %-8s  %4.1fGB  %-6s %s' % (MARK[st[0] - 1], fmt(r['sec']), r['rss'], state, st[1]))
        if self.min_avail is not None:
            print('  空きメモリの最小 %.1fGB' % self.min_avail)
        failed = [st for st in sorted(self.steps, key=lambda s: s[0])
                  if st[0] in self.res and self.res[st[0]]['rc'] != 0 and not self.res[st[0]].get('killed')]
        cut = [st for st in self.steps if st[0] not in self.res or self.res[st[0]].get('killed')]
        print('')
        if failed or halted:
            print('一時ディレクトリ(残した): %s' % self.dir)
            print('==== FAILED: %s%s ====' % (' '.join('%s %s' % (MARK[s[0] - 1], s[1].split('(')[0]) for s in failed),
                                           '(止めた・走らせなかった段 %d)' % len(cut) if cut else ''))
            return 1
        if self.keep:
            print('一時ディレクトリ(残した): %s' % self.dir)
        else:
            shutil.rmtree(self.dir, ignore_errors=True)
        if only:
            print('==== CHECKPOINTS PASSED(一部:%s)====' % ''.join(MARK[n - 1] for n in sorted(only)))
        else:
            print('==== ALL CHECKPOINTS PASSED ====')
        return 0


def main():
    ap = argparse.ArgumentParser(description='全チェックポイントを実行する(既定は並べて)')
    ap.add_argument('html', nargs='?', default='keikyu_shinagawa_3d.html')
    ap.add_argument('--jobs', type=int, default=None, help='同時に走らせる数(1 は順に。既定は VERIFY_JOBS かコアの数とメモリから)')
    ap.add_argument('--only', default=None, help='走らせる段の番号(例 1,2,6 や 10-12)。最後の行は「一部」になる')
    ap.add_argument('--failfast', action='store_true', help='どれかが落ちたら残りを止める')
    ap.add_argument('--keep', action='store_true', help='全部通っても一時ディレクトリを残す')
    a = ap.parse_args()
    os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))   # HTML の相対パスはリポジトリの根から(従来と同じ)
    # ブラウザで描く段の道具:環境変数が無ければ見つかる場所を使う
    if not os.environ.get('K8_PW') and os.path.isdir('/opt/node-tools/node_modules/playwright-core'):
        os.environ['K8_PW'] = '/opt/node-tools/node_modules'
    t3 = os.path.abspath('.work/node_modules/three/build/three.min.js')
    if not os.environ.get('K8_THREE') and os.path.exists(t3):
        os.environ['K8_THREE'] = t3
    only = parse_only(a.only)
    steps = [s for s in STEPS if only is None or s[0] in only]
    jobs = a.jobs if a.jobs else default_jobs()
    if not os.path.exists(a.html):
        sys.exit('HTML が無い: %s' % a.html)

    def on_term(signum, frame):
        raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, on_term)

    print('検証 %d段・同時に %d 本(コア %d)・%s' % (len(steps), jobs, os.cpu_count() or 1, a.html), flush=True)
    r = Runner(a.html, steps, jobs, a.failfast, a.keep)
    try:
        wall, halted = r.run()
    except KeyboardInterrupt:
        print('中断しました(走っていた段は止めた)。一時ディレクトリ: %s' % r.dir, flush=True)
        sys.exit(130)
    sys.exit(r.report(wall, halted, only))


if __name__ == '__main__':
    main()

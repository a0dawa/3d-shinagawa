#!/usr/bin/env bash
# 全チェックポイントを通しで実行する(品川版)。中身は tools/verify_all.py(並べて走らせる。引数も同じ)。
#   使い方: bash tools/verify_all.sh [keikyu_shinagawa_3d.html] [--jobs N] [--only 3,6-8] [--failfast] [--keep]
#   未移植(京王の駅・車両・交差鉄道・公表パースに依存。走らせない):auto_check.py・verify_car.js・verify_k8render.js・
#   verify_car9.js・verify_k9render.js・verify_line.js・verify_city.js
exec python3 "$(dirname "$0")/verify_all.py" "$@"

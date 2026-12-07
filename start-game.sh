#!/usr/bin/env bash
cd "$(dirname "$0")"
echo "游戏地址: http://127.0.0.1:5173/index.html"
python3 -m http.server 5173

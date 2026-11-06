#!/bin/bash
# iOS シミュレータでそなえ帳を起動し、自己診断（tools/sim-selfcheck.js）の結果を確かめ、画面を撮る。
# GitHub Actions（.github/workflows/ios-sim-check.yml）で使う。手元の Mac では Xcode があるときだけ動く。
#
# 使い方: bash tools/sim-run.sh <App.app のパス> <出力フォルダ> <名前:端末名の正規表現> [<名前:正規表現> ...]
#   例: bash tools/sim-run.sh build/App.app out "iphone:^iPhone [0-9]+ Pro Max$" "ipad:^iPad Pro 13-inch"
# 出力: <名前>-<画面>.png（画面ごとのスクリーンショット）、<名前>-selfcheck.txt（自己診断の結果）、ログ
# 終了コード: どれかの端末で自己診断が通らなければ 1
set -uo pipefail
APP="$1"; OUT="$2"; shift 2
BID=work.ltv.sonaecho
mkdir -p "$OUT"
FAIL=0
SUMMARY="$OUT/summary.md"
echo "| 端末 | 結果 | 撮った画面 |" > "$SUMMARY"; echo "|---|---|---|" >> "$SUMMARY"

# 正規表現に合う端末のうち、iOS が一番新しく、名前が一番後ろのものを選ぶ（例: iPhone 17 Pro Max）
pick() {
  xcrun simctl list devices available -j | python3 -c '
import json, re, sys
pat = re.compile(sys.argv[1]); best = None
for rt, devs in json.load(sys.stdin)["devices"].items():
    m = re.search(r"iOS-(\d+)-(\d+)", rt)
    if not m: continue
    ver = (int(m.group(1)), int(m.group(2)))
    for d in devs:
        if pat.search(d["name"]):
            key = (ver, d["name"])
            if best is None or key > best[0]: best = (key, d["udid"], d["name"], "%d.%d" % ver)
print("" if best is None else "|".join(best[1:]))
' "$1"
}

markers() { # 3つの出どころ（アプリの標準出力・システムのログ・アプリが書くファイル）から SC| の行を集める
  local tag="$1"
  cat "$OUT/$tag-console.log" "$OUT/$tag-system.log" "$DATA/Library/Caches/selfcheck.log" 2>/dev/null | grep -o 'SC|[A-Z]*|\{0,1\}[^"]*' | sed 's/[[:space:]]*$//' | awk '!s[$0]++'
}

for spec in "$@"; do
  TAG="${spec%%:*}"; PAT="${spec#*:}"
  SEL="$(pick "$PAT")"
  if [ -z "$SEL" ]; then echo "::warning::$TAG: 端末が見つかりません（$PAT）"; echo "| $TAG | 端末なし | |" >> "$SUMMARY"; continue; fi
  IFS='|' read -r UDID NAME IOS <<< "$SEL"
  echo "=== $TAG: $NAME (iOS $IOS) $UDID"
  xcrun simctl boot "$UDID" 2>/dev/null || true
  xcrun simctl bootstatus "$UDID" -b >/dev/null 2>&1 || true
  xcrun simctl ui "$UDID" appearance light >/dev/null 2>&1 || true
  xcrun simctl status_bar "$UDID" override --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 \
    --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100 >/dev/null 2>&1 || true
  xcrun simctl uninstall "$UDID" "$BID" >/dev/null 2>&1 || true
  xcrun simctl install "$UDID" "$APP" || { echo "::error::$TAG: インストールに失敗"; FAIL=1; continue; }
  # アプリのデータの場所（毎回たずねると遅いので最初に1回だけ）。撮り終えた返事（ack-名前）もここに置く
  DATA=""
  for i in $(seq 1 50); do DATA="$(xcrun simctl get_app_container "$UDID" "$BID" data 2>/dev/null)"; [ -n "$DATA" ] && break; sleep 0.5; done
  [ -n "$DATA" ] || { echo "::error::$TAG: アプリのデータの場所がわかりません"; FAIL=1; continue; }
  mkdir -p "$DATA/Library/Caches"
  xcrun simctl spawn "$UDID" log stream --style compact --level debug --predicate 'process == "App"' > "$OUT/$TAG-system.log" 2>&1 &
  LSP=$!
  xcrun simctl launch --console-pty --terminate-running-process "$UDID" "$BID" > "$OUT/$TAG-console.log" 2>&1 &
  LP=$!
  SEEN=" "; DONE=0
  for i in $(seq 1 2400); do   # 0.2秒ごと、最大8分あまり（アプリは撮り終えた返事を待って次へ進むので、遅くても画面はずれない）
    sleep 0.2
    M="$(markers "$TAG")"
    for n in $(printf '%s\n' "$M" | grep '^SC|SHOT|' | cut -d'|' -f3); do
      case "$SEEN" in *" $n "*) ;; *)
        xcrun simctl io "$UDID" screenshot --type=png "$OUT/$TAG-$n.png" >/dev/null 2>&1 && echo "  撮影: $n"
        echo ok > "$DATA/Library/Caches/ack-$n"
        SEEN="$SEEN$n ";;
      esac
    done
    if printf '%s\n' "$M" | grep -q '^SC|DONE'; then DONE=1; break; fi
  done
  sleep 1
  markers "$TAG" > "$OUT/$TAG-selfcheck.txt"
  kill "$LP" "$LSP" 2>/dev/null || true
  xcrun simctl terminate "$UDID" "$BID" >/dev/null 2>&1 || true
  xcrun simctl shutdown "$UDID" >/dev/null 2>&1 || true
  echo "  自己診断:"; sed 's/^/    /' "$OUT/$TAG-selfcheck.txt"
  R="OK"
  [ "$DONE" = 1 ] || { echo "::error::$TAG: 自己診断が最後まで進みませんでした（SC|DONE が無い）"; R="NG"; }
  grep -q '^SC|INFO|native=true' "$OUT/$TAG-selfcheck.txt" || { echo "::error::$TAG: ネイティブとして動いていません"; R="NG"; }
  for k in preferences filesystem save-to-preferences statusbar-dark layout; do
    grep -q "^SC|OK|$k" "$OUT/$TAG-selfcheck.txt" || { echo "::error::$TAG: $k の確認が通りません"; R="NG"; }
  done
  if grep -q '^SC|INFO|shot-timeout' "$OUT/$TAG-selfcheck.txt"; then echo "::warning::$TAG: 撮り終えた返事が届かなかった画面があります（その画像は別の画面になっている可能性）"; fi
  if grep -q '^SC|ERR|' "$OUT/$TAG-selfcheck.txt"; then echo "::error::$TAG: 自己診断にエラーがあります"; grep '^SC|ERR|' "$OUT/$TAG-selfcheck.txt"; R="NG"; fi
  [ "$R" = OK ] || FAIL=1
  echo "| $NAME (iOS $IOS) | $R |$SEEN|" >> "$SUMMARY"
done
echo; cat "$SUMMARY"
exit $FAIL

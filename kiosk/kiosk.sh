#!/bin/sh
# Launched by cage, or by xsession.sh on the X11 fallback (see session.sh).
# Waits for the WaLs server, then runs Chromium full-screen. When Chromium
# exits, the display server exits too and systemd restarts the whole kiosk.

URL="${WALS_URL:-http://127.0.0.1:3000}"
PROFILE="${HOME}/.config/wals-kiosk"

# Wait (up to ~2 min) for the local server so we never show an error page.
i=0
until curl -fs "$URL/healthz" >/dev/null 2>&1; do
  i=$((i + 1))
  [ "$i" -ge 120 ] && break
  sleep 1
done

# Wayland (cage) or X11 fallback?
if [ -n "${WAYLAND_DISPLAY:-}" ]; then PLATFORM=wayland; else PLATFORM=x11; fi

# Optional screen rotation (set WALS_ROTATE in /etc/default/wals: 90, 180, 270)
if [ -n "${WALS_ROTATE:-}" ] && [ "${WALS_ROTATE}" != "normal" ]; then
  if [ "$PLATFORM" = wayland ] && command -v wlr-randr >/dev/null 2>&1; then
    for out in $(wlr-randr | awk '/^[^ ]/{print $1}'); do
      wlr-randr --output "$out" --transform "$WALS_ROTATE" || true
    done
  elif [ "$PLATFORM" = x11 ] && command -v xrandr >/dev/null 2>&1; then
    case "$WALS_ROTATE" in 90) R=left ;; 180) R=inverted ;; 270) R=right ;; *) R=normal ;; esac
    for out in $(xrandr | awk '/ connected/{print $1}'); do
      xrandr --output "$out" --rotate "$R" || true
    done
  fi
fi

# X11 fallback has no window manager, so Chromium doesn't always fill the screen
# by itself: give it the screen's real size (after any rotation above).
SIZE_FLAGS=""
if [ "$PLATFORM" = x11 ] && command -v xrandr >/dev/null 2>&1; then
  SCREEN="$(xrandr --current 2>/dev/null | sed -n 's/.*current \([0-9]*\) x \([0-9]*\).*/\1,\2/p' | head -n1)"
  [ -n "$SCREEN" ] && SIZE_FLAGS="--window-size=$SCREEN --force-device-scale-factor=1"
fi

# Pretend the last session exited cleanly so Chromium never shows "Restore pages?".
PREFS="$PROFILE/Default/Preferences"
if [ -f "$PREFS" ]; then
  sed -i 's/"exited_cleanly":false/"exited_cleanly":true/; s/"exit_type":"[^"]*"/"exit_type":"Normal"/' "$PREFS"
fi

# Clear a stale profile lock. Chromium stamps it with the hostname, so after a
# hostname change (or a hard power-off) it thinks "another computer" owns the
# profile and refuses to start. Only when no Chromium is using this profile.
if ! pgrep -f -- "--user-data-dir=$PROFILE" >/dev/null 2>&1; then
  rm -f "$PROFILE/SingletonLock" "$PROFILE/SingletonCookie" "$PROFILE/SingletonSocket"
fi

# GPU: off by default (WALS_GPU in /etc/default/wals). Chromium on the Pi's GPU
# can glitch (flickering panels); the page is light enough to draw on the CPU.
if [ "${WALS_GPU:-off}" = "on" ]; then
  GPU_FLAGS="--enable-gpu-rasterization --ignore-gpu-blocklist"
else
  GPU_FLAGS="--disable-gpu --disable-gpu-compositing"
fi

BROWSER="$(command -v chromium-browser || command -v chromium)"
PAGE="$URL/?cursor=${WALS_CURSOR:-hidden}"

exec "$BROWSER" \
  --kiosk "$PAGE" \
  --ozone-platform="$PLATFORM" \
  --start-fullscreen \
  $SIZE_FLAGS \
  --window-position=0,0 \
  --user-data-dir="$PROFILE" \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --no-default-browser-check \
  --disable-session-crashed-bubble \
  --disable-features=Translate,TranslateUI,OverscrollHistoryNavigation \
  --overscroll-history-navigation=0 \
  --disable-pinch \
  --password-store=basic \
  --check-for-update-interval=31536000 \
  $GPU_FLAGS

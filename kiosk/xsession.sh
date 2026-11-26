#!/bin/sh
# X11 fallback session (see session.sh): no window manager, no desktop —
# just Chromium full-screen.
xset s off s noblank -dpms 2>/dev/null
exec "$(dirname "$0")/kiosk.sh"

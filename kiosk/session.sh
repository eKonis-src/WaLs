#!/bin/sh
# Started by wals-kiosk.service on tty1 (settings come from /etc/default/wals).
#
# WALS_STACK  – wayland: cage, a compositor that runs exactly one full-screen app
#               x11:     a bare X server running only Chromium (older releases
#                        where cage isn't available). Chosen by install.sh.
# WALS_CURSOR – hidden: never show a mouse pointer (touchscreen only)  [default]
#               auto:   hide it while you use the touchscreen, show it when a
#                       real mouse moves
DIR="$(dirname "$0")"

if [ "${WALS_STACK:-wayland}" = "x11" ]; then
  NOCURSOR=""
  [ "${WALS_CURSOR:-hidden}" = "hidden" ] && NOCURSOR="-nocursor"
  # -keeptty: we are started by systemd on tty1; -s 0 -dpms: never blank
  exec /usr/bin/xinit "$DIR/xsession.sh" -- :0 vt1 -keeptty -nolisten tcp -s 0 -dpms $NOCURSOR
fi

if [ "${WALS_CURSOR:-hidden}" = "hidden" ]; then
  # fully transparent cursor theme created by install.sh
  export XCURSOR_THEME=wals-invisible
  export XCURSOR_SIZE=24
fi
# -d: no decorations. No -s, so Ctrl+Alt+Fx can't switch to a console.
exec /usr/bin/cage -d -- "$DIR/kiosk.sh"

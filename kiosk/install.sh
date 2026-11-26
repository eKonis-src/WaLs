#!/usr/bin/env bash
# =============================================================================
#  WaLs kiosk installer for Raspberry Pi OS (Bookworm / Trixie recommended;
#  Bullseye / Buster work with an X11 fallback), 64-bit or 32-bit
#
#  Recommended base image: Raspberry Pi OS **Lite** (no desktop at all).
#  Works on the desktop image too — the desktop is disabled, never started.
#
#  What it does:
#    1. installs Node.js, Chromium and cage (a Wayland compositor that runs
#       exactly one full-screen app — there is no desktop, panel or menu).
#       Where cage doesn't exist, a bare X server runs Chromium instead.
#    2. copies the app to /opt/wals and installs its npm dependencies
#    3. creates two systemd services:
#         wals.service        – the Node server (weather + Hue)
#         wals-kiosk.service  – cage + Chromium on tty1, restarted if it dies
#    4. disables the desktop / login prompt on tty1
#    5. silences the boot: no rainbow square, no Raspberry Pi logos, no splash,
#       no boot text, no blinking cursor
#
#  Usage (on the Pi, from the project folder):
#      sudo ./kiosk/install.sh
#  Options (environment variables):
#      KIOSK_USER=pi        user that runs the kiosk (default: the sudo user)
#      WALS_DIR=/opt/wals   install location
#      SKIP_BOOT_TWEAKS=1   don't touch cmdline.txt / config.txt
# =============================================================================
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  exec sudo -E bash "$0" "$@"
fi

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
KIOSK_USER="${KIOSK_USER:-${SUDO_USER:-pi}}"
WALS_DIR="${WALS_DIR:-/opt/wals}"
PORT=3000

say()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
warn() { printf '\033[1;33m[!] %s\033[0m\n' "$*"; }
die()  { printf '\033[1;31m[x] %s\033[0m\n' "$*" >&2; exit 1; }

id "$KIOSK_USER" >/dev/null 2>&1 || die "User '$KIOSK_USER' does not exist (set KIOSK_USER=...)."
[[ "$KIOSK_USER" != "root" ]] || die "Don't run the kiosk as root. Run with sudo from a normal user, or set KIOSK_USER."
KIOSK_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6)"

# apt's output is translated (e.g. "Candidat :" in French): parse it in English
pkg_available() { LC_ALL=C apt-cache policy "$1" 2>/dev/null | grep -q 'Candidate: [^(]'; }
pkg_installed() { LC_ALL=C dpkg-query -W -f='${Status}' "$1" 2>/dev/null | grep -q 'install ok installed'; }

# -----------------------------------------------------------------------------
. /etc/os-release
say "System: ${PRETTY_NAME:-unknown} ($(dpkg --print-architecture))"
case "${VERSION_CODENAME:-}" in
  stretch|buster) warn "This is an old release (${VERSION_CODENAME}). It works, but Raspberry Pi OS Bookworm or newer is recommended." ;;
esac

say "Updating package lists"
# A failed update (no network, or the clock is wrong on first boot) leaves old
# package lists behind, and then packages look like they "don't exist".
if ! LC_ALL=C apt-get update 2>&1 | tee /tmp/wals-apt-update.log || grep -qE '^(E:|Err:)' /tmp/wals-apt-update.log; then
  if grep -qi 'not valid yet\|invalid for another' /tmp/wals-apt-update.log; then
    die "apt-get update failed because the Pi's clock is wrong ($(date)). Wait a minute for it to sync with the internet (or run: sudo timedatectl set-ntp true), then re-run this script."
  fi
  die "apt-get update failed (see the errors above). Check the network connection, then re-run this script."
fi

say "Installing packages"
# Chromium: keep the one already installed, otherwise install whichever package exists
CHROMIUM_PKG=""
if pkg_installed chromium-browser || pkg_installed chromium || command -v chromium-browser >/dev/null || command -v chromium >/dev/null; then
  echo "  Chromium already installed: $(command -v chromium-browser || command -v chromium || echo package)"
elif pkg_available chromium-browser; then CHROMIUM_PKG=chromium-browser
elif pkg_available chromium; then CHROMIUM_PKG=chromium
else
  die "No Chromium found on ${PRETTY_NAME:-this system}, and no Chromium package in its apt sources. Install it first (sudo apt install chromium-browser), then re-run. Diagnostics: LC_ALL=C apt-cache policy chromium-browser chromium"
fi

# Display stack: cage (Wayland, one full-screen app) where available; otherwise a
# bare X server running only Chromium (older releases such as Buster).
if [[ "${WALS_STACK:-}" == "x11" ]] || ! pkg_available cage; then
  WALS_STACK=x11
  warn "'cage' is not available on ${VERSION_CODENAME:-this release} — using a minimal X11 kiosk instead (still no desktop)."
  STACK_PKGS=(xserver-xorg-core xserver-xorg-input-libinput xserver-xorg-legacy xinit x11-xserver-utils)
else
  WALS_STACK=wayland
  STACK_PKGS=(cage)
  pkg_available wlr-randr && STACK_PKGS+=(wlr-randr)
fi

# Node.js: use the distro's if it is 18+, otherwise the official build from nodejs.org
apt_major() { LC_ALL=C apt-cache policy "$1" 2>/dev/null | awk '/Candidate:/{print $2}' | sed -E 's/^[0-9]+://; s/[^0-9].*//'; }
NODE_PKGS=()
if [[ "$(apt_major nodejs)" =~ ^[0-9]+$ ]] && (( $(apt_major nodejs) >= 18 )); then
  NODE_PKGS=(nodejs npm)
fi

DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
  "${NODE_PKGS[@]}" xz-utils ${CHROMIUM_PKG:+"$CHROMIUM_PKG"} curl rsync ca-certificates fonts-noto-core libnss-mdns python3 sudo \
  "${STACK_PKGS[@]}"
# Nicer UI font, if the distro has it
pkg_available fonts-inter && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends fonts-inter || true
# Geometric typeface for the "Atmos" theme (URW Gothic), if the distro has it
pkg_available fonts-urw-base35 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends fonts-urw-base35 || true
# Touch sensor support: GPIO access from Python, and a tool to read pin levels
for p in python3-rpi.gpio raspi-gpio; do
  pkg_available "$p" && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends "$p" || true
done

if [[ "$WALS_STACK" == "x11" ]]; then
  # let the kiosk user start X from the systemd service on tty1
  [[ -f /etc/X11/Xwrapper.config && ! -f /etc/X11/Xwrapper.config.wals-backup ]] && cp /etc/X11/Xwrapper.config /etc/X11/Xwrapper.config.wals-backup
  printf 'allowed_users=anybody\nneeds_root_rights=yes\n' > /etc/X11/Xwrapper.config
  # no Ctrl+Alt+Fx / Ctrl+Alt+Backspace, never blank the screen
  mkdir -p /etc/X11/xorg.conf.d
  cat > /etc/X11/xorg.conf.d/10-wals-kiosk.conf <<'EOF'
Section "ServerFlags"
    Option "DontVTSwitch" "true"
    Option "DontZap"      "true"
    Option "BlankTime"    "0"
    Option "StandbyTime"  "0"
    Option "SuspendTime"  "0"
    Option "OffTime"      "0"
EndSection
EOF
fi

node_major() { command -v node >/dev/null 2>&1 && node -p 'process.versions.node.split(".")[0]' || echo 0; }
if (( $(node_major) < 18 )); then
  say "Installing Node.js 22 LTS from nodejs.org (${VERSION_CODENAME:-this release} only ships an old version)"
  case "$(dpkg --print-architecture)" in
    arm64) NARCH=arm64 ;;
    armhf)
      # 32-bit Raspbian runs on ARMv6 boards too (Pi 1, Zero, Zero W): no official build there
      if [[ "$(uname -m)" == armv6* ]]; then
        die "This Pi has an ARMv6 CPU (Pi 1 / Zero / Zero W): nodejs.org has no Node.js 22 build for it, and Chromium would be very slow. Use a Pi 2 or newer (Pi 3/4/5 recommended)."
      fi
      NARCH=armv7l ;;
    amd64) NARCH=x64 ;;
    *) die "No official Node.js build for $(dpkg --print-architecture). Install Node.js 18+ yourself, then re-run." ;;
  esac
  BASE=https://nodejs.org/dist/latest-v22.x
  TMP="$(mktemp -d)"
  curl -fsSL "$BASE/SHASUMS256.txt" -o "$TMP/SHASUMS256.txt" || die "Could not reach nodejs.org."
  TARBALL="$(awk -v a="linux-$NARCH.tar.xz" '$2 ~ a"$" {print $2}' "$TMP/SHASUMS256.txt" | head -n1)"
  [[ -n "$TARBALL" ]] || die "No Node.js 22 build for linux-$NARCH on nodejs.org."
  curl -fSL "$BASE/$TARBALL" -o "$TMP/$TARBALL" || die "Node.js download failed."
  # verify the download against nodejs.org's published checksum
  (cd "$TMP" && grep " $TARBALL\$" SHASUMS256.txt | sha256sum -c -) || die "Node.js checksum mismatch — download corrupted, try again."
  tar -xJf "$TMP/$TARBALL" -C /usr/local --strip-components=1 --no-same-owner
  rm -rf "$TMP"
  hash -r
fi
(( $(node_major) >= 18 )) || die "Node.js 18+ is still missing."
echo "  Node.js $(node -v) at $(command -v node)"

# -----------------------------------------------------------------------------
say "Installing WaLs into $WALS_DIR"
mkdir -p "$WALS_DIR"
# keep config.json and paired Hue key (data/) on re-install
rsync -a --delete \
  --exclude node_modules --exclude .git --exclude .claude --exclude enclosure \
  --exclude config.json --exclude data/ \
  "$SRC_DIR"/ "$WALS_DIR"/
mkdir -p "$WALS_DIR/data"
if [[ ! -f "$WALS_DIR/config.json" ]]; then
  if [[ -f "$SRC_DIR/config.json" ]]; then
    cp "$SRC_DIR/config.json" "$WALS_DIR/config.json"
  else
    cp "$WALS_DIR/config.example.json" "$WALS_DIR/config.json"
    warn "Created $WALS_DIR/config.json from the example — edit your location in it."
  fi
fi
chmod +x "$WALS_DIR/kiosk/"*.sh
chown -R "$KIOSK_USER:$KIOSK_USER" "$WALS_DIR"

say "Installing npm dependencies"
sudo -u "$KIOSK_USER" -H bash -c "cd '$WALS_DIR' && npm ci --omit=dev --no-audit --no-fund"

# -----------------------------------------------------------------------------
say "Giving $KIOSK_USER access to the display and input devices"
for g in video render input tty; do
  getent group "$g" >/dev/null && usermod -aG "$g" "$KIOSK_USER"
done

# -----------------------------------------------------------------------------
say "Allowing the kiosk to exit / restart itself (on-screen menu)"
# A tiny root-owned helper that can only do these two things, and a sudoers rule
# that lets the kiosk user run exactly it — nothing else.
cat > /usr/local/sbin/wals-kiosk-ctl <<'EOF'
#!/bin/sh
# Called by the WaLs server when you choose Exit / Restart in the hidden menu.
case "$1" in
  exit)
    systemctl stop wals-kiosk.service
    # until the next reboot: desktop if one is installed, otherwise a login prompt
    if systemctl cat lightdm.service >/dev/null 2>&1; then
      systemctl start lightdm.service
    else
      systemctl start getty@tty1.service
    fi ;;
  restart)
    systemctl restart wals-kiosk.service ;;
  *)
    echo "usage: wals-kiosk-ctl exit|restart" >&2; exit 2 ;;
esac
EOF
chown root:root /usr/local/sbin/wals-kiosk-ctl
chmod 755 /usr/local/sbin/wals-kiosk-ctl
cat > /tmp/wals-sudoers <<EOF
$KIOSK_USER ALL=(root) NOPASSWD: /usr/local/sbin/wals-kiosk-ctl exit, /usr/local/sbin/wals-kiosk-ctl restart
EOF
if visudo -cf /tmp/wals-sudoers >/dev/null; then
  install -m 440 -o root -g root /tmp/wals-sudoers /etc/sudoers.d/wals-kiosk
else
  warn "Could not validate the sudoers rule — the on-screen Exit menu won't work."
fi
rm -f /tmp/wals-sudoers

# -----------------------------------------------------------------------------
say "Creating systemd services"

[[ -f /etc/default/wals ]] || cat > /etc/default/wals <<'EOF'
# WaLs kiosk options (read by wals-kiosk.service)
# Rotate the screen: normal | 90 | 180 | 270 | flipped | flipped-90 ...
WALS_ROTATE=
WALS_URL=http://127.0.0.1:3000
EOF
grep -q '^WALS_TOUCH_GPIO=' /etc/default/wals || cat >> /etc/default/wals <<'EOF'
# Touch sensor that turns the screen off/on. BCM GPIO number of its signal wire
# (find it with: sudo wals-touch find, set it with: sudo wals-touch set <GPIO>). Empty = off.
WALS_TOUCH_GPIO=
# high: sensor outputs 1 while touched (TTP223 default) | low
WALS_TOUCH_ACTIVE=high
EOF
grep -q '^WALS_GPU=' /etc/default/wals || cat >> /etc/default/wals <<'EOF'
# Chromium GPU acceleration: off (drawn by the CPU, avoids GPU glitches) | on
WALS_GPU=off
EOF
if grep -q '^WALS_STACK=' /etc/default/wals; then
  sed -i "s/^WALS_STACK=.*/WALS_STACK=$WALS_STACK/" /etc/default/wals
else
  printf '# Display stack chosen by install.sh: wayland (cage) or x11\nWALS_STACK=%s\n' "$WALS_STACK" >> /etc/default/wals
fi
grep -q '^WALS_CURSOR=' /etc/default/wals || cat >> /etc/default/wals <<'EOF'
# Mouse pointer: hidden (never shown, touchscreen only) | auto (shown only when a mouse moves)
WALS_CURSOR=hidden
EOF

# -----------------------------------------------------------------------------
say "Creating an invisible cursor theme (hides the pointer on the touchscreen)"
python3 - <<'PY'
import os, struct
root = "/usr/share/icons/wals-invisible"
cur = os.path.join(root, "cursors")
os.makedirs(cur, exist_ok=True)
# Xcursor file holding one fully transparent 1x1 image
IMG = 0xFFFD0002
header = struct.pack("<4sIII", b"Xcur", 16, 0x10000, 1)
toc = struct.pack("<III", IMG, 1, 16 + 12)
chunk = struct.pack("<9I", 36, IMG, 1, 1, 1, 1, 0, 0, 0) + struct.pack("<I", 0)
with open(os.path.join(cur, "left_ptr"), "wb") as f:
    f.write(header + toc + chunk)
names = """default arrow top_left_arrow pointer hand hand1 hand2 pointing_hand text xterm ibeam
wait watch progress left_ptr_watch crosshair cross move fleur grab grabbing all-scroll
not-allowed no-drop help question_arrow context-menu cell copy alias col-resize row-resize
n-resize s-resize e-resize w-resize ne-resize nw-resize se-resize sw-resize ew-resize ns-resize
nesw-resize nwse-resize sb_h_double_arrow sb_v_double_arrow zoom-in zoom-out vertical-text""".split()
for n in names:
    p = os.path.join(cur, n)
    if not os.path.lexists(p):
        os.symlink("left_ptr", p)
with open(os.path.join(root, "index.theme"), "w") as f:
    f.write("[Icon Theme]\nName=wals-invisible\nComment=Transparent cursor for the WaLs kiosk\n")
PY

# -----------------------------------------------------------------------------
say "Allowing $KIOSK_USER to set the screen backlight (auto-brightness)"
cat > /etc/udev/rules.d/99-wals-backlight.rules <<'EOF'
SUBSYSTEM=="backlight", RUN+="/bin/chgrp video /sys%p/brightness /sys%p/bl_power", RUN+="/bin/chmod g+w /sys%p/brightness /sys%p/bl_power"
EOF
udevadm control --reload-rules || true
udevadm trigger --subsystem-match=backlight || true
if ! ls /sys/class/backlight/* >/dev/null 2>&1; then
  warn "No backlight device found (HDMI screen?). Auto-brightness will dim the page in software instead."
fi

cat > /etc/systemd/system/wals.service <<EOF
[Unit]
Description=WaLs server (weather + Hue)
Wants=network-online.target
After=network-online.target time-sync.target

[Service]
Type=simple
User=$KIOSK_USER
WorkingDirectory=$WALS_DIR
Environment=NODE_ENV=production
Environment=PORT=$PORT
ExecStart=$(command -v node) $WALS_DIR/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF

cat > /etc/systemd/system/wals-kiosk.service <<EOF
[Unit]
Description=WaLs kiosk (Chromium full-screen on tty1)
After=systemd-user-sessions.service plymouth-quit-wait.service wals.service
Wants=wals.service
Conflicts=getty@tty1.service
After=getty@tty1.service

[Service]
User=$KIOSK_USER
PAMName=login
WorkingDirectory=$KIOSK_HOME
EnvironmentFile=-/etc/default/wals
Environment=XDG_SESSION_TYPE=wayland
# Run on tty1 with its own logind session (gives cage access to the GPU/input)
TTYPath=/dev/tty1
TTYReset=yes
TTYVHangup=yes
TTYVTDisallocate=yes
StandardInput=tty-fail
StandardOutput=journal
StandardError=journal
UtmpIdentifier=tty1
UtmpMode=user
# session.sh starts cage (Wayland) or a bare X server, depending on WALS_STACK
ExecStart=$WALS_DIR/kiosk/session.sh
Restart=always
RestartSec=2

[Install]
WantedBy=graphical.target
EOF

cat > /etc/systemd/system/wals-touch.service <<EOF
[Unit]
Description=WaLs touch sensor (screen off / on)
After=multi-user.target

[Service]
EnvironmentFile=-/etc/default/wals
ExecStart=/usr/bin/python3 $WALS_DIR/kiosk/touch-screen-off.py
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
EOF

# "wals-touch" command to set up the touch sensor (find / set / test / status / off)
sed "s|@WALS_DIR@|$WALS_DIR|" "$WALS_DIR/kiosk/wals-touch" > /usr/local/bin/wals-touch
chmod 755 /usr/local/bin/wals-touch

# -----------------------------------------------------------------------------
say "Disabling the desktop and the tty1 login prompt"
if systemctl list-unit-files display-manager.service >/dev/null 2>&1; then
  systemctl disable display-manager.service 2>/dev/null || true
fi
for dm in lightdm gdm3 sddm; do
  systemctl disable "$dm.service" 2>/dev/null || true
done
systemctl disable getty@tty1.service 2>/dev/null || true
systemctl set-default graphical.target

systemctl daemon-reload
systemctl enable wals.service wals-kiosk.service wals-touch.service

# -----------------------------------------------------------------------------
if [[ "${SKIP_BOOT_TWEAKS:-0}" != "1" ]]; then
  say "Silencing the boot (no logos, splash or text)"

  BOOT=/boot/firmware
  [[ -f $BOOT/cmdline.txt ]] || BOOT=/boot
  CMDLINE="$BOOT/cmdline.txt"
  CONFIG="$BOOT/config.txt"

  if [[ -f "$CMDLINE" ]]; then
    [[ -f "$CMDLINE.wals-backup" ]] || cp "$CMDLINE" "$CMDLINE.wals-backup"
    line="$(head -n1 "$CMDLINE")"
    # kernel messages to tty3 instead of the screen; no plymouth splash
    line="$(sed -E 's/(^| )console=tty1( |$)/\1console=tty3\2/; s/(^| )splash( |$)/ /g' <<<"$line")"
    for opt in quiet loglevel=0 logo.nologo vt.global_cursor_default=0 consoleblank=0 \
               plymouth.enable=0 systemd.show_status=false rd.udev.log_level=0 udev.log_priority=0; do
      key="${opt%%=*}"
      grep -qE "(^| )${key//./\\.}(=| |$)" <<<"$line" || line="$line $opt"
    done
    tr -s ' ' <<<"$line" > "$CMDLINE"
    echo "  updated $CMDLINE (backup: $CMDLINE.wals-backup)"
  else
    warn "cmdline.txt not found — skipped."
  fi

  if [[ -f "$CONFIG" ]]; then
    [[ -f "$CONFIG.wals-backup" ]] || cp "$CONFIG" "$CONFIG.wals-backup"
    sed -i '/^# >>> wals kiosk/,/^# <<< wals kiosk/d' "$CONFIG"
    cat >> "$CONFIG" <<'EOF'
# >>> wals kiosk
[all]
# no rainbow square at power-on, no under-voltage / throttling icons
disable_splash=1
avoid_warnings=1
# <<< wals kiosk
EOF
    if ! grep -qE '^\s*dtoverlay=vc4-(f)?kms-v3d' "$CONFIG"; then
      warn "No 'dtoverlay=vc4-kms-v3d' in $CONFIG — cage needs the KMS graphics driver. Add it if the screen stays black."
    fi
    echo "  updated $CONFIG (backup: $CONFIG.wals-backup)"
  else
    warn "config.txt not found — skipped."
  fi

  # Hide the login banner / motd on the (now unused) consoles
  touch "$KIOSK_HOME/.hushlogin" && chown "$KIOSK_USER:$KIOSK_USER" "$KIOSK_HOME/.hushlogin"
fi

# -----------------------------------------------------------------------------
say "Done"
cat <<EOF

  App:        $WALS_DIR   (config: $WALS_DIR/config.json)
  Services:   wals.service, wals-kiosk.service
  Logs:       journalctl -u wals -u wals-kiosk -f
  Display:    $WALS_STACK
  Options:    /etc/default/wals   (screen rotation, mouse pointer, GPU)
  Sensor:     flash esp32/ and set sensor.url in $WALS_DIR/config.json

  Hue: on first start the screen shows a "Pair" button. Press the round
  link button on your Hue bridge, then tap Pair.

  Leave the kiosk: hold the clock for 5 s, or press Ctrl+Alt+Q (keyboard).
  Touch sensor:   sudo wals-touch find   then   sudo wals-touch set <GPIO>
  SSH stays enabled for maintenance. To get back to a normal system:
      sudo $WALS_DIR/kiosk/uninstall.sh

  Reboot now to start the kiosk:  sudo reboot
EOF

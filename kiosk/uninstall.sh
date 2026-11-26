#!/usr/bin/env bash
# Removes the WaLs kiosk services and restores the boot files backed up by install.sh.
set -euo pipefail
[[ $EUID -eq 0 ]] || exec sudo -E bash "$0" "$@"

systemctl disable --now wals-kiosk.service wals.service wals-touch.service 2>/dev/null || true
rm -f /etc/systemd/system/wals.service /etc/systemd/system/wals-kiosk.service /etc/systemd/system/wals-touch.service
rm -f /etc/udev/rules.d/99-wals-backlight.rules
rm -f /etc/sudoers.d/wals-kiosk /usr/local/sbin/wals-kiosk-ctl /usr/local/bin/wals-touch
rm -rf /usr/share/icons/wals-invisible
# X11 fallback leftovers
rm -f /etc/X11/xorg.conf.d/10-wals-kiosk.conf
if [[ -f /etc/X11/Xwrapper.config.wals-backup ]]; then
  mv /etc/X11/Xwrapper.config.wals-backup /etc/X11/Xwrapper.config
fi
systemctl daemon-reload
systemctl enable getty@tty1.service

for BOOT in /boot/firmware /boot; do
  for f in cmdline.txt config.txt; do
    [[ -f "$BOOT/$f.wals-backup" ]] && mv "$BOOT/$f.wals-backup" "$BOOT/$f" && echo "restored $BOOT/$f"
  done
done

# Bring the desktop back if one is installed
if [[ -e /usr/sbin/lightdm ]]; then
  systemctl enable lightdm.service
  systemctl set-default graphical.target
else
  systemctl set-default multi-user.target
fi

echo "Kiosk removed. The app files are still in /opt/wals (delete them with: sudo rm -rf /opt/wals)."
echo "Reboot to apply: sudo reboot"

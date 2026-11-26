#!/usr/bin/env python3
"""
WaLs touch sensor: touch once -> screen brightness 0, touch again -> back on.

Runs as wals-touch.service (root). Settings come from /etc/default/wals:
    WALS_TOUCH_GPIO=17        BCM GPIO number of the sensor's signal wire
    WALS_TOUCH_ACTIVE=high    'high' if the sensor outputs 1 while touched (TTP223 default), else 'low'

Find out which GPIO your sensor is on:   sudo wals-touch find

The WaLs auto-brightness leaves the screen alone while brightness is 0, and takes
over again once this script turns it back on.
"""
import glob
import os
import re
import shutil
import subprocess
import sys
import time

SAVE_FILE = "/run/wals-saved-brightness"
DEBOUNCE_S = 0.4


# ---------------------------------------------------------------- backlight
def backlight_dir():
    devs = sorted(glob.glob("/sys/class/backlight/*"))
    return devs[0] if devs else None


def read_int(path, default=None):
    try:
        with open(path) as f:
            return int(f.read().strip())
    except (OSError, ValueError):
        return default


def write_int(path, value):
    with open(path, "w") as f:
        f.write(str(int(value)))


def toggle_screen():
    bl = backlight_dir()
    if not bl:
        log("no backlight device in /sys/class/backlight - can't turn the screen off")
        return
    cur = read_int(os.path.join(bl, "brightness"), 0)
    mx = read_int(os.path.join(bl, "max_brightness"), 255)
    if cur > 0:
        write_int(SAVE_FILE, cur)
        write_int(os.path.join(bl, "brightness"), 0)
        log(f"screen off (was {cur}/{mx})")
    else:
        restore = read_int(SAVE_FILE) or mx
        write_int(os.path.join(bl, "brightness"), max(1, min(mx, restore)))
        log(f"screen on ({restore}/{mx})")


# ---------------------------------------------------------------- GPIO levels
def read_all_levels():
    """Read every GPIO level without changing pin modes (raspi-gpio / pinctrl)."""
    tool = shutil.which("pinctrl") or shutil.which("raspi-gpio")
    if not tool:
        sys.exit("Neither 'pinctrl' nor 'raspi-gpio' is installed (sudo apt install raspi-gpio).")
    out = subprocess.run([tool, "get"], capture_output=True, text=True).stdout
    levels = {}
    for line in out.splitlines():
        # raspi-gpio: "GPIO 17: level=1 fsel=0 func=INPUT"   pinctrl: "17: ip    pn | hi // GPIO17 = input"
        m = re.match(r"\s*GPIO\s*(\d+):\s*level=(\d)", line)
        if m:
            levels[int(m.group(1))] = int(m.group(2))
            continue
        m = re.match(r"\s*(\d+):.*\|\s*(hi|lo)\b", line)
        if m:
            levels[int(m.group(1))] = 1 if m.group(2) == "hi" else 0
    return levels


def watch_changes(seconds, on_change=None):
    """Count level changes per GPIO over `seconds`."""
    before = read_all_levels()
    if not before:
        sys.exit("Could not read GPIO levels.")
    counts = {}
    end = time.time() + seconds
    while time.time() < end:
        now = read_all_levels()
        for pin, lvl in now.items():
            if before.get(pin) != lvl:
                counts[pin] = counts.get(pin, 0) + 1
                if on_change:
                    on_change(pin, lvl)
        before = now
        time.sleep(0.05)
    return counts


def find_mode(quiet_s=6, touch_s=20):
    # 1. pins that change on their own (screen, I2C, other hardware) are ignored
    print(f"Step 1/2 - DON'T touch the sensor for {quiet_s} s (learning which pins change by themselves)...")
    noisy = set(watch_changes(quiet_s))
    if noisy:
        print(f"  ignoring pins that change on their own: {', '.join(f'GPIO {p}' for p in sorted(noisy))}")

    # 2. now the touches
    print(f"\nStep 2/2 - now TOUCH the sensor 4-5 times, about once a second ({touch_s} s)...")
    def show(pin, lvl):
        if pin not in noisy:
            print(f"  GPIO {pin} -> {'HIGH' if lvl else 'LOW'}")
    counts = {p: c for p, c in watch_changes(touch_s, show).items() if p not in noisy}

    if not counts:
        print("\nNo pin reacted to the touches. Check the sensor's power (3.3 V + GND) and signal wire,"
              "\nand that nothing else on the Pi is driving it.")
        return
    ranked = sorted(counts.items(), key=lambda kv: -kv[1])
    best, n = ranked[0]
    if len(ranked) > 1:
        print("\nPins that reacted: " + ", ".join(f"GPIO {p} ({c} changes)" for p, c in ranked))
    print(f"\nYour sensor is most likely on GPIO {best} ({n} changes). Set it with:\n"
          f"    sudo wals-touch set {best}")


# ---------------------------------------------------------------- run
def wait_for_touches(gpio, active_high):
    """Call toggle_screen() on each touch. RPi.GPIO when available, else polling."""
    try:
        import RPi.GPIO as GPIO  # Raspberry Pi OS ships python3-rpi.gpio

        GPIO.setmode(GPIO.BCM)
        GPIO.setup(gpio, GPIO.IN, pull_up_down=GPIO.PUD_DOWN if active_high else GPIO.PUD_UP)
        edge = GPIO.RISING if active_high else GPIO.FALLING
        log(f"watching GPIO {gpio} (RPi.GPIO, active {'high' if active_high else 'low'})")
        last = 0.0
        while True:
            if GPIO.wait_for_edge(gpio, edge, timeout=60_000) is None:
                continue
            if time.time() - last >= DEBOUNCE_S:
                last = time.time()
                toggle_screen()
    except ImportError:
        log(f"watching GPIO {gpio} (polling, RPi.GPIO not installed)")
        on = 1 if active_high else 0
        prev = read_all_levels().get(gpio)
        last = 0.0
        while True:
            lvl = read_all_levels().get(gpio)
            if lvl == on and prev != on and time.time() - last >= DEBOUNCE_S:
                last = time.time()
                toggle_screen()
            prev = lvl
            time.sleep(0.05)


def log(msg):
    print(f"[wals-touch] {msg}", flush=True)


def main():
    if "--find" in sys.argv:
        return find_mode()
    if "--toggle" in sys.argv:  # handy for testing without touching the sensor
        return toggle_screen()
    gpio = os.environ.get("WALS_TOUCH_GPIO", "").strip()
    if not gpio:
        log("WALS_TOUCH_GPIO is not set in /etc/default/wals - nothing to do. "
            "Find your pin with: sudo wals-touch find")
        return
    active_high = os.environ.get("WALS_TOUCH_ACTIVE", "high").strip().lower() != "low"
    wait_for_touches(int(gpio), active_high)


if __name__ == "__main__":
    main()

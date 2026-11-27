# WaLs — Weather & Lights kiosk

A full-screen Raspberry Pi kiosk with a glass UI showing:

* **Weather** from [Open-Meteo](https://open-meteo.com) (no API key): current
  conditions, a 24-hour temperature/rain chart and a 7-day forecast.
  **Tap a day** in the forecast row to see that day (high/low, rain chance, max
  wind, sunrise/sunset and its hour-by-hour chart); tap **Today** or wait 60 s to
  return to the live view.
  **Tap or drag across the chart** to see one hour: the big temperature area switches
  to that hour (feels like, humidity, wind, rain chance) and a card marks it on the
  chart. Both go back after 10 s.
  Refreshes **every 30 seconds**, plus a refresh at
  **midnight on the system clock** every day.
* **Philips Hue** controls: rooms and zones (on/off, brightness, scenes) and
  individual lights (on/off, brightness, colour / white temperature).
* **Room sensor** (optional ESP32 + DHT22 + BH1750, see [`esp32/`](../esp32/README.md)):
  indoor temperature/humidity on the dashboard, a small warning when the room is
  too dark for your eyes, and automatic screen brightness from the room light.

## Install on the Pi

1. Flash **Raspberry Pi OS Lite** (Bookworm or newer) with Raspberry Pi Imager,
   set your user, Wi-Fi and enable SSH.
2. Copy this folder to the Pi, e.g. `scp -r WaLs pi@raspberrypi.local:~/`
3. Set your location (and optionally the Hue bridge IP):
   ```bash
   cd ~/WaLs
   cp config.example.json config.json
   nano config.json
   ```
4. Install and reboot:
   ```bash
   sudo ./kiosk/install.sh
   sudo reboot
   ```

**Which Raspberry Pi OS?** Bookworm or newer is best: the kiosk runs in `cage`, a
display server made for exactly one full-screen app. On **Bullseye or older**
(`cage` doesn't exist there) the installer automatically uses a bare X server running
only Chromium instead, and installs Node.js 22 from nodejs.org because those
releases ship a Node.js that's too old. Both look the same on screen. Check yours with
`cat /etc/os-release`.

On boot the Pi goes straight from a black screen into the kiosk: no rainbow
square, no Raspberry Pi logo/splash, no boot text, no desktop, no login prompt.
Ctrl+Alt+F-keys are disabled; use SSH for maintenance.

## Hue pairing

The first time, the Lights panel shows **Pair**. Press the round link button on
your Hue bridge, then tap Pair within 30 seconds. The key is saved in
`/opt/wals/data/hue.json`. The bridge is found automatically
(via discovery.meethue.com); if that fails set `hue.bridgeIp` in `config.json`.

## Themes

Two looks, same features. Switch with the **palette button** (next to the place name
in Glass, next to the clock in Atmos) or from the hold-the-clock menu. The choice is
saved on the Pi (`data/ui.json`) and applies to every screen showing the kiosk.

* **Glass**: frosted panels over a soft coloured background, Lights always visible.
* **Atmos**: dark editorial layout over an atmospheric backdrop tinted by the weather
  (raindrops on the glass when it rains, stars at night). The sidebar shows today,
  your indoor sensor, the next 24 hours, automatic **weather alerts** (storms, heavy
  rain, snow, frost, strong wind) and daylight. Tap a day to see it; the Lights open in
  a drawer (the **Lights** button or the **›** on the right edge).

The default before anyone picks one is `"ui": { "theme": "glass" }` in `config.json`.

## Screen brightness

Tap the **☀ button** (next to the palette button) for a brightness slider.
Moving it sets a fixed level and pauses auto-brightness; tap **Auto** to follow the
room light again (shown only when the room sensor is set up). The choice is saved
on the Pi. The touch sensor still turns the screen off and on as before.

## Room sensor & auto-brightness

Flash the ESP32 (wiring and steps in [esp32/README.md](../esp32/README.md)), then set
`sensor.url` in `config.json` (default `http://wals-sensor.local`).

* The screen follows the room light on a log scale between `display.minPercent`
  (dark room) and `display.maxPercent` (at `display.luxForMax` lux and above).
* **Your screen-off button wins:** when the backlight is at 0 (or `bl_power` is off),
  auto-brightness does nothing; it picks up again when the screen is turned back on.
  Auto-brightness itself never goes below `minPercent`, so it never turns the screen off.
* Screens with a backlight in `/sys/class/backlight` (official Pi touchscreens, most DSI
  panels) are dimmed in hardware. HDMI screens without one are dimmed in software
  (a dark overlay on the page).
* The "too dark" warning appears below `sensor.darkLux` lux.
* **If the sensor stops answering** (3 missed polls, ~10–20 s), the indoor chip turns
  into "Sensor offline since HH:MM". Auto-brightness stops adjusting straight away, so
  any brightness you set yourself is left alone. After `display.offlineFallbackMinutes`
  (default 5) it returns the screen once to normal brightness, so a screen dimmed at
  night doesn't stay dim, then stays hands-off. Everything resumes by itself when the
  sensor is back.

## Touch sensor (screen off / on)

A touch sensor (e.g. TTP223) on a GPIO pin turns the screen off: **touch → brightness
0, touch again → back on**. While the screen is off, **tapping the screen** also wakes
it; that tap only wakes the screen and never presses anything underneath.
Auto-brightness leaves the screen alone while it's off and takes over again afterwards.

1. Find the GPIO the sensor's signal wire is on. It first watches for a few seconds
   **without** touching (pins that change by themselves, e.g. the screen's, are
   ignored), then asks you to touch the sensor a few times:
   ```bash
   sudo wals-touch find
   ```
2. Use the pin it reports (add `low` if your sensor outputs 0 while touched):
   ```bash
   sudo wals-touch set 17
   ```
3. Other commands: `sudo wals-touch test` (turn the screen off/on once),
   `sudo wals-touch status`, `sudo wals-touch off`.

Power the sensor from **3.3 V** (pin 1 or 17), never 5 V.

## Mouse pointer

Set in `/etc/default/wals`, then `sudo systemctl restart wals-kiosk`:

* `WALS_CURSOR=hidden` (default): never shown — uses an invisible cursor theme, so the
  pointer doesn't even appear while the page loads.
* `WALS_CURSOR=auto`: hidden while you use the touchscreen, shown when a real mouse moves.

## GPU acceleration

Chromium's GPU acceleration is **off** by default (`WALS_GPU=off` in
`/etc/default/wals`): the Pi's GPU drivers can make panels flicker, and the page is
light enough for the CPU. If the screen ever feels sluggish, first try
`"ui": { "animations": false }` in `config.json`; to try the GPU again set
`WALS_GPU=on` and `sudo systemctl restart wals-kiosk`.

## config.json

| key | meaning |
| --- | --- |
| `location.name` / `latitude` / `longitude` | shown name and coordinates for the forecast |
| `locale` | date/time format, e.g. `"fr-FR"` |
| `hue.bridgeIp` | fixed bridge IP (optional) |
| `ui.liveBlur` | `true` = real-time blur behind the glass panels. Off by default: it looks the same and avoids panel flicker on the Pi |
| `ui.animations` | `false` to turn off background motion (helps older Pis) |
| `sensor.url` / `pollMs` / `darkLux` | ESP32 address, poll interval, "too dark" threshold (lux) |
| `display.autoBrightness` | `false` to disable auto-brightness |
| `display.mode` | `auto` (backlight if available, else software), `backlight`, `software`, `off` |
| `display.minPercent` / `maxPercent` / `luxForMax` | brightness curve |
| `display.offlineFallbackMinutes` / `offlinePercent` | when the sensor is gone this long, go once to this brightness (default 5 min / `maxPercent`; `-1` = never) |
| `display.backlight` | backlight device name if you have several (default: first found) |
| `port` / `host` | server listen address (default `0.0.0.0:3000`: reachable from other devices on your network at `http://<pi-ip>:3000`; there is no login, so anyone on your Wi-Fi can control the lights. Use `127.0.0.1` to keep it local only) |

After editing on the Pi: `sudo systemctl restart wals wals-kiosk`

## Leaving the kiosk

Hidden menu: **hold the clock for 5 seconds** (a thin bar fills under it after 1 s),
or press **Ctrl+Alt+Q** on a keyboard. Choose:

* **Exit kiosk**: stops the kiosk and shows the desktop (if installed) or a login
  prompt, until the next reboot.
* **Restart kiosk**: reloads the screen.

The menu closes by itself after 15 s. Over SSH: `sudo systemctl stop wals-kiosk`.

## Maintenance

```bash
journalctl -u wals -u wals-kiosk -f      # logs
sudo nano /etc/default/wals              # screen rotation, mouse pointer, GPU
sudo /opt/wals/kiosk/uninstall.sh        # remove kiosk, restore boot files
```

## Run on a computer (development)

```bash
npm install
npm start      # http://localhost:3000
```

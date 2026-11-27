# WaLs — Weather & Lights

A full-screen Raspberry Pi kiosk for the weather and your Philips Hue lights, with two
themes you can switch on screen.

![Glass theme](docs/glass.jpg)

| Atmos theme | Atmos theme, lights open |
| --- | --- |
| ![Atmos theme](docs/atmos.jpg) | ![Atmos lights drawer](docs/atmos-lights.jpg) |

## Features

- **Weather** from [Open-Meteo](https://open-meteo.com), no API key needed:
  - now, the next 24 hours and 7 days;
  - tap a day or an hour for details;
  - refreshed every 30 s and at midnight.
- **Philips Hue**: rooms, scenes and single lights (brightness and colour).
- **Room sensor** (optional): an ESP32 with a DHT22 and a BH1750 gives:
  - the indoor temperature;
  - a warning when the room is too dark;
  - automatic screen brightness.
- **Screen brightness** slider, plus an optional touch sensor to turn the screen off and on.
- **Kiosk install** for Raspberry Pi OS (Bullseye or newer): the Pi boots straight into
  the app.

## Quick start

On a computer, to try it:

```bash
cp config.example.json config.json   # set your city and latitude / longitude
npm install
npm start                            # http://localhost:3000, or http://<this-ip>:3000 from your phone
```

On a Raspberry Pi:

```bash
cp config.example.json config.json
sudo ./kiosk/install.sh
sudo reboot
```

## Project layout

| Folder | Contents |
| --- | --- |
| `server.js`, `lib/` | Node.js server: weather, Hue, room sensor, screen brightness |
| `public/` | The kiosk page (Glass and Atmos themes) |
| `kiosk/` | Raspberry Pi install / uninstall scripts and the touch-sensor helper |
| `esp32/` | Firmware and wiring for the room sensor |
| `enclosure/` | 3D-printable sensor stand (JSCAD source and STL files) |

The full setup guide covers Hue pairing, the sensor, brightness, the touch sensor, leaving
the kiosk and maintenance. It is in [docs/SETUP.md](docs/SETUP.md).

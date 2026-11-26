# WaLs sensor stand (3D print)

A slim tower for the ESP32 room sensor: **ESP32 at the bottom, DHT22 in the middle,
BH1750 on top**, USB-C plugged in from below and the cable hidden in a channel
under the foot.

![exploded](preview-exploded.png) ![cut-away](preview-section.png)

Assembled: **82 mm foot, 36.8 × 40.8 mm tower, 174 mm tall** (plus the BH1750 dome on top).

Modelled for: ESP32 DevKit with USB-C (28.5 mm wide), DHT22 on the small black
"V182" breakout (3 pins + / out / −), and the round BH1750 "light ball" with the
white dome and 5-wire plug.

## Files (`stl/`)

| Part | Print orientation | Notes |
| --- | --- | --- |
| `wals-base.stl`  | as exported (foot flat on the bed) | the cable channel underneath bridges 7 mm, no supports |
| `wals-tower.stl` | as exported (standing up) | the internal divider bridges 32 mm; vents bridge 20 mm. No supports needed on most printers |
| `wals-cap.stl`   | as exported (lid flat on the bed) | the BH1750 dome sticks out through the round hole |
| `wals-fit-gauge.stl` | flat | **print this first** if you can't measure your parts (see below) |

### Elegoo Centauri Carbon 2 (ElegooSlicer / OrcaSlicer)

* **PLA**, 0.4 mm nozzle, profile *0.20 mm Standard*; textured PEI plate.
* Walls 3, top/bottom 4, infill 15 % gyroid. **Supports: off.**
* **Tower:** it is tall and narrow (162 mm on a 37 × 41 mm footprint) and the CC2
  moves fast — add a **5 mm brim** and keep the outer-wall speed at the profile
  default or lower. Put the seam at the *back* so the front stays clean.
* All three parts fit on the plate together (~5 h at standard speed); or print the
  **cap first** (~25 min) to check the BH1750 fit before committing to the tower.
* PETG also works (better near a sunny window); use the matching CC2 PETG profile.

## Assembly

1. **Cable:** lay the USB-C cable in the channel under the foot (from the back) and
   push the plug up through the well until it sticks out of the top of the base.
2. **ESP32:** wire the sensors' Dupont leads to the ESP32 first (see
   `esp32/wiring.svg`), then plug the USB-C cable into the ESP32 and lower the board
   into the slot on top of the base — **USB end down, ESP32 module facing the
   front** (the front is the side the cable channel points away from).
3. **Tower:** thread the sensor leads up through the hole in the divider, then slide
   the tower down over the base. The top guides inside the tower keep the board
   upright.
4. **DHT22:** push its Dupont plugs on, then slide it down into the front pocket —
   **grille to the front, pins down**. The white sensor rests on the small step in
   the rails; the black breakout and the plugs hang below it, and the wires drop
   through the front hole in the divider.
5. **BH1750 light ball:** push the dome up through the round hole in the cap from
   underneath; the red PCB sits in the ring under the lid (a dot of hot glue holds
   it). Its wires go down the back of the tower, through the rear divider hole.
6. **Cap:** push the cap in with the **small dot at the front**.

### No caliper? Print the fit gauge first

`stl/wals-fit-gauge.stl` is a thin plate (146 × 204 × 1.6 mm, about 35 min and
45 g of PLA on the CC2) with labelled holes and slots. Push each part through and
note **the smallest opening it goes through**. Because it comes off your own
printer, it also accounts for how your printer prints holes.

![fit gauge](preview-gauge.png)

| Row | Try this | Note |
| --- | --- | --- |
| **A / B** (Ø 21–28) | the BH1750's **white dome**, then its **red round board** | two numbers, e.g. dome 23, board 26 |
| **C** slots (27–31) | the **USB-C end of the ESP32 board**, edge-on | the smallest slot it slides into |
| **C** rectangles (13–16) | the **USB-C cable's plug** — the plastic body, not just the metal tip | |
| **D** first three (14.5–16.5) | the **white DHT22 body**, end first | |
| **D** last three (11.5–13.5) | the **black breakout board** of the DHT22, end first | |
| **E** (9.5–12.5) | the whole **DHT22 + board**, sideways (the thickness) | |

Send those numbers back and the STLs get regenerated to fit. They map to these
parameters in `build.js`:

| Gauge | Parameter(s) | Default |
| --- | --- | --- |
| A/B dome | `bhDomeD` | 23 |
| A/B board | `bhPcbD` | 25 |
| C slot | `pcbW` (slot length) | 29.5 |
| C plug | `plugW`, `plugT` | 15 × 9.5 |
| D body / board | `dhtW`, `dhtPcbW` | 15.1 / 12.2 |
| E | `dhtT` | 10.8 |

Parts are a friction fit (0.25 mm clearance). If your printer prints tight, raise
`fit` in `build.js`; if loose, a drop of glue on the base boss holds the tower.

Why the divider? The ESP32 warms up by 1-3 °C. The solid divider and the ESP32's
own vents at the back keep that heat away from the DHT22, which gets fresh room air
through front and back vents. If the temperature still reads high, set
`TEMP_OFFSET_C` in `esp32/wals-sensor/config.h`.

## Changing the dimensions

All sizes are parameters at the top of `build.js` (board size, USB plug size, cable
width, tower size, clearances…). Regenerate the STLs with:

```bash
npm install
npm run build
```

# WaLs sensor stand (3D print)

A slim tower for the ESP32 room sensor: **ESP32 at the bottom, DHT22 in the middle,
BH1750 on top**, USB-C plugged in from below and the cable hidden in a channel
under the foot.

![exploded](preview-exploded.png) ![cut-away](preview-section.png)

Assembled: **82 mm foot, 36.8 × 46.8 mm tower, 159 mm tall** (plus the BH1750 dome on top).

Sized from caliper measurements of the real modules:

| Module | Measured | Room in the stand |
| --- | --- | --- |
| ESP32 DevKit (USB-C) | 28 wide, 51 long (+3 USB-C), 5 thick, 21 with the pins | 29.5 mm slot; 32 mm behind the board for pins, Dupont plugs and wire bends |
| DHT22 | 16 wide, 43 long with pins, 7 thick | 16.6 × 8.1 mm pocket |
| BH1750 light ball | 28 mm dome, 17 tall (25 with pins) | 28.6 mm hole in the lid; the dome rests on a funnel narrowing to 22 mm, about 14 mm sticks out |


## Files (`stl/`)

| Part | Print orientation | Notes |
| --- | --- | --- |
| `wals-base.stl`  | as exported (foot flat on the bed) | the cable channel underneath bridges 7 mm, no supports |
| `wals-tower.stl` | as exported (standing up) | the internal divider bridges 32 mm; vents bridge 20 mm. No supports needed on most printers |
| `wals-cap.stl`   | as exported (lid flat on the bed) | the BH1750 dome sticks out through the round hole |

### Elegoo Centauri Carbon 2 (ElegooSlicer / OrcaSlicer)

* **PLA**, 0.4 mm nozzle, profile *0.20 mm Standard*; textured PEI plate.
* Walls 3, top/bottom 4, infill 15 % gyroid. **Supports: off.**
* **Tower:** it is tall and narrow (147 mm on a 37 × 47 mm footprint) and the CC2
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
5. **BH1750 light ball:** thread its plug and wires down through the round hole
   in the cap from the top, then drop the dome in. Its rim rests on the funnel
   under the lid and about 14 mm of dome sticks out (a dot of hot glue holds it).
   The wires go down the back of the tower, through the rear divider hole.
6. **Cap:** push the cap in with the **small dot at the front**.

### Changing the sizes

All sizes are parameters at the top of `build.js` (`innerW`, `innerD`, `pcbW`,
`pcbH`, `dhtW`, `dhtT`, `bhD`, `bhSeat`…). Edit them, then run
`npm install && npm run build` in this folder to regenerate the STL files.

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

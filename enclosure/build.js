// WaLs room-sensor stand — parametric model (JSCAD).
//   npm install && npm run build   → writes stl/*.stl
//
// Three parts, printed separately:
//   base   – round foot, hidden cable channel underneath, a well for the USB plug
//            and a slot the ESP32 board stands in
//   tower  – ESP32 chamber (bottom), solid divider, vented DHT22 chamber (top)
//   cap    – closes the tower, holds the BH1750 (GY-302) under a light window
//
// Coordinates: X = width (left/right), Y = depth (+Y = front, faces the room),
// Z = up. All sizes in mm.

import fs from "node:fs";
import jscad from "@jscad/modeling";

const { cuboid, cylinder, roundedRectangle } = jscad.primitives;
const { subtract, union } = jscad.booleans;
const { translate, rotateX, rotateZ } = jscad.transforms;
const { extrudeLinear } = jscad.extrusions;
const { hull } = jscad.hulls;
const { generalize } = jscad.modifiers;

// ---------------------------------------------------------------- parameters
const P = {
  // tower
  innerW: 32,          // 28 mm ESP32 in a 29.5 mm slot; the 28.6 mm dome hole just fits the cap plug
  innerD: 42,          // board, 16 mm of header pins + Dupont plugs and wire bends behind it
  wall: 2.4,
  corner: 4,
  fit: 0.25,           // clearance per side between mating parts

  // base
  baseD: 82,           // foot diameter
  baseH: 9,
  bossH: 32,           // height of the plug well (USB plug + strain relief)
  cableW: 7,           // cable channel width (USB-C cables are ~3.5-5 mm)
  cableH: 6,           // cable channel depth
  plugW: 15,           // USB plug overmold opening (X)
  plugT: 9.5,          // USB plug overmold opening (Y)

  // ESP32 DevKit
  pcbW: 29.5,          // slot length (board measured 28 wide)
  pcbT: 2.2,           // slot width (board 1.6 thick)
  pcbH: 51,            // board length measured 51 (USB-C sticks out 3 more, into the plug well)
  usbY: 14.5,          // Y of the USB connector centre (on the front face of the board)
  slotDepth: 3,

  // chambers (heights measured from the bottom of the tower)
  divider: 2,
  dhtChamberH: 62,     // DHT22 (pins + plugs below it); the BH1750 plug hangs beside it, in the middle

  // DHT22 on a "V182" breakout: white sensor lying on a small black PCB with
  // 3 pins (+ out -) at one end. Stands upright, grille to the front, pins down.
  dhtW: 16,            // measured width
  dhtT: 7.5,           // measured 7 mm thick + 0.5
  dhtL: 31,            // sensor body length incl. mounting ear
  dhtPcbW: 12.2,       // breakout PCB width (narrower than the sensor)
  dhtLedge: 28,        // sensor rests here; pins + Dupont plugs hang below it

  // cap
  capPlug: 6,
  capLid: 3,
  // BH1750 "light ball": the board sits inside a white dome, pins underneath
  bhD: 28,             // dome diameter (measured)
  bhH: 17,             // dome height; 25 with the pins
  bhSeat: 22,          // the dome's rim rests on a funnel narrowing to this; pins + plug pass through
};

const SEG = 48;
const outerW = P.innerW + 2 * P.wall;
const outerD = P.innerD + 2 * P.wall;
const pcbFront = P.usbY - 1.6;          // USB-C receptacle is 3.2 mm tall
const pcbY = pcbFront - 0.8;            // centre plane of the 1.6 mm board

// tower bottom sits on the base top; chamber heights relative to that
const espChamberH = P.bossH + P.pcbH - P.slotDepth + 3; // board + 3 mm head room
const towerH = espChamberH + P.divider + P.dhtChamberH;

// ---------------------------------------------------------------- helpers
const rbox = (w, d, h, r, z = 0) =>
  translate([0, 0, z], extrudeLinear({ height: h }, roundedRectangle({ size: [w, d], roundRadius: Math.min(r, w / 2 - 0.01, d / 2 - 0.01), segments: SEG })));
const box = (x0, x1, y0, y1, z0, z1) =>
  cuboid({ size: [x1 - x0, y1 - y0, z1 - z0], center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2] });

// horizontal vent slots through the front (+Y) or back (-Y) wall
function vents(side, z0, z1, width = 20, slotH = 2, pitch = 4.5) {
  const out = [];
  const y = side > 0 ? P.innerD / 2 + P.wall / 2 : -(P.innerD / 2 + P.wall / 2);
  for (let z = z0; z + slotH <= z1; z += pitch) {
    out.push(box(-width / 2, width / 2, y - P.wall, y + P.wall, z, z + slotH));
  }
  return out;
}

// ---------------------------------------------------------------- base
function base() {
  const bossW = P.innerW - 2 * P.fit;
  const bossD = P.innerD - 2 * P.fit;
  const top = P.baseH + P.bossH;

  let b = union(
    cylinder({ radius: P.baseD / 2, height: P.baseH, center: [0, 0, P.baseH / 2], segments: 96 }),
    rbox(bossW, bossD, P.bossH + 1, P.corner - P.wall, P.baseH - 1), // overlaps the foot (no coplanar union)
  );

  const cuts = [];

  // USB plug well, straight down through the boss
  cuts.push(box(-P.plugW / 2, P.plugW / 2, P.usbY - P.plugT / 2, P.usbY + P.plugT / 2, P.cableH, top + 1));

  // cable channel on the underside, from the well to the back edge
  cuts.push(box(-P.cableW / 2, P.cableW / 2, -P.baseD / 2 - 1, P.usbY, -1, P.cableH));

  // smooth bend: ramp from the bottom of the well into the channel
  cuts.push(
    hull(
      box(-P.cableW / 2, P.cableW / 2, P.usbY - P.plugT / 2, P.usbY + P.plugT / 2, P.cableH + 12, P.cableH + 13),
      box(-P.cableW / 2, P.cableW / 2, P.usbY - P.plugT / 2 - 14, P.usbY - P.plugT / 2 - 13, -1, P.cableH),
    ),
  );

  // slot the ESP32 board stands in (USB end down, components facing front)
  cuts.push(box(-P.pcbW / 2, P.pcbW / 2, pcbY - P.pcbT / 2, pcbY + P.pcbT / 2, top - P.slotDepth, top + 1));

  return subtract(b, ...cuts);
}

// ---------------------------------------------------------------- tower
function tower() {
  const zDiv = espChamberH;                 // divider bottom
  const zDht = zDiv + P.divider;            // DHT chamber floor
  let t = subtract(
    rbox(outerW, outerD, towerH, P.corner),
    rbox(P.innerW, P.innerD, towerH + 2, P.corner - P.wall, -1),
  );

  const add = [];
  // divider between the warm ESP32 and the DHT22 (keeps ESP heat away from the sensor)
  add.push(box(-P.innerW / 2 - 1, P.innerW / 2 + 1, -P.innerD / 2 - 1, P.innerD / 2 + 1, zDiv, zDht)); // sunk 1 mm into the walls

  // top guides that keep the board upright (antenna end has no pins)
  const gz0 = zDiv - 14, gz1 = zDiv;
  const gx = P.pcbW / 2 - 1.4; // ribs reach ~0.6 mm past the board edge
  for (const s of [-1, 1]) {
    const x0 = s > 0 ? gx : -P.innerW / 2 - 1, x1 = s > 0 ? P.innerW / 2 + 1 : -gx;
    add.push(box(x0, x1, pcbY + P.pcbT / 2, pcbY + P.pcbT / 2 + 2, gz0, gz1)); // in front of the board
    add.push(box(x0, x1, pcbY - P.pcbT / 2 - 2, pcbY - P.pcbT / 2, gz0, gz1)); // behind the board
  }

  // DHT22 pocket, against the front wall. Below the ledge the rails leave room
  // for the narrower breakout PCB and its Dupont plugs; the sensor body rests on
  // the step. Rails run from the divider up, so nothing overhangs while printing.
  const front = P.innerD / 2;
  const py0 = front - P.dhtT - 0.6;             // back face of the sensor
  const zLedge = zDht + P.dhtLedge;
  const zTop = zLedge + P.dhtL + 2;
  const gapUp = P.dhtW / 2 + 0.3, gapLow = P.dhtPcbW / 2 + 0.3;
  for (const s of [-1, 1]) {
    const xo = s * (P.innerW / 2 + 1);
    const span = (xi) => [Math.min(s * xi, xo), Math.max(s * xi, xo)];
    add.push(box(...span(gapLow), py0, front + 1, zDht - 0.5, zLedge));          // below the ledge
    add.push(box(...span(gapUp), py0, front + 1, zLedge - 0.5, zTop));           // beside the sensor
    add.push(box(...span(gapUp - 2.5), py0 - 1.6, py0 + 0.5, zLedge - 0.5, zTop)); // rear lips
  }
  t = union(t, ...add);

  const cuts = [];
  // wire pass-throughs in the divider: DHT leads under the pocket, BH1750 leads at the back
  cuts.push(box(-gapLow + 0.3, gapLow - 0.3, py0 + 0.5, front - 1.5, zDiv - 1, zDht + 1));
  cuts.push(box(-8, 8, -front + 3, -3, zDiv - 1, zDht + 1));
  // DHT chamber: vents in front of the sensor and at the back, so room air flows across it
  cuts.push(...vents(+1, zLedge - 2, zTop - 2, 2 * gapLow - 1));
  cuts.push(...vents(-1, zLedge - 2, zTop - 2, 20));
  // ESP32 chamber: vents at the back only, low and high, so its heat leaves backwards
  cuts.push(...vents(-1, P.bossH + 4, P.bossH + 18, 18));
  cuts.push(...vents(-1, zDiv - 18, zDiv - 3, 18));
  return subtract(t, ...cuts);
}

// ---------------------------------------------------------------- cap
// Modelled lid-down, ready to print.
function cap() {
  const plugW = P.innerW - 2 * P.fit, plugD = P.innerD - 2 * P.fit;
  let c = union(
    rbox(outerW, outerD, P.capLid, P.corner),
    subtract(
      rbox(plugW, plugD, P.capPlug + 0.5, P.corner - P.wall, P.capLid - 0.5),
      rbox(plugW - 3.2, plugD - 3.2, P.capPlug + 2, P.corner - P.wall - 1, P.capLid - 1),
    ),
  );
  // the dome drops into the lid from above; its rim rests on a 45° funnel under
  // the lid (printable without supports) and the pins and plug pass down through it
  const hole = P.bhD + 0.6, seat = P.bhSeat, fH = (hole - seat) / 2;
  c = union(c, cylinder({ radius: hole / 2 + 1.2, height: fH + 0.5, center: [0, 0, P.capLid - 0.5 + (fH + 0.5) / 2], segments: 96 }));
  c = subtract(c,
    cylinder({ radius: hole / 2, height: P.capLid + 1, center: [0, 0, (P.capLid - 1) / 2], segments: 96 }),
    cylinder({ radius: seat / 2, height: 50, center: [0, 0, 0], segments: 96 }),
    jscad.primitives.cylinderElliptic({ startRadius: [hole / 2, hole / 2], endRadius: [seat / 2, seat / 2], height: fH, center: [0, 0, P.capLid + fH / 2], segments: 96 }),
  );
  // small dot on the top face marking the FRONT (side with the DHT22)
  c = subtract(c, cylinder({ radius: 1.5, height: 1.2, center: [0, -(outerD / 2 - 4), 0.1], segments: 24 }));
  return c;
}

// ---------------------------------------------------------------- mesh repair
// CSG leaves hairline seams (vertices 0.01 mm apart, T-junctions). Weld close
// vertices and split triangles at T-junctions so every edge is shared by
// exactly two triangles — a watertight mesh slicers accept without repair.
function toMesh(geom, tol = 0.01) {
  const polys = jscad.geometries.geom3.toPolygons(generalize({ snap: true, triangulate: true }, geom));
  const pts = [], grid = new Map();
  const cell = (v) => v.map((c) => Math.floor(c / tol));
  const vid = (p) => {
    const [cx, cy, cz] = cell(p);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
      for (const i of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) {
        if (Math.hypot(pts[i][0] - p[0], pts[i][1] - p[1], pts[i][2] - p[2]) <= tol) return i;
      }
    }
    pts.push(p);
    const k = `${cx},${cy},${cz}`;
    (grid.get(k) || grid.set(k, []).get(k)).push(pts.length - 1);
    return pts.length - 1;
  };
  let tris = [];
  for (const poly of polys) {
    const v = poly.vertices.map(vid);
    for (let i = 1; i + 1 < v.length; i++) tris.push([v[0], v[i], v[i + 1]]);
  }
  tris = tris.filter((t) => t[0] !== t[1] && t[1] !== t[2] && t[0] !== t[2]);

  const ekey = (a, b) => (a < b ? `${a}_${b}` : `${b}_${a}`);
  for (let pass = 0; pass < 20; pass++) {
    const count = new Map();
    for (const t of tris) for (let j = 0; j < 3; j++) { const k = ekey(t[j], t[(j + 1) % 3]); count.set(k, (count.get(k) || 0) + 1); }
    let changed = false;
    const out = [];
    for (const t of tris) {
      let split = null;
      for (let j = 0; j < 3 && !split; j++) {
        const a = t[j], b = t[(j + 1) % 3], c = t[(j + 2) % 3];
        if (count.get(ekey(a, b)) !== 1) continue;
        const A = pts[a], B = pts[b], AB = B.map((x, i) => x - A[i]), L2 = AB.reduce((s, x) => s + x * x, 0);
        const on = [];
        pts.forEach((P, i) => {
          if (i === a || i === b) return;
          const u = ((P[0] - A[0]) * AB[0] + (P[1] - A[1]) * AB[1] + (P[2] - A[2]) * AB[2]) / L2;
          if (u <= 1e-6 || u >= 1 - 1e-6) return;
          const d = Math.hypot(...[0, 1, 2].map((k) => A[k] + u * AB[k] - P[k]));
          if (d < tol) on.push([u, i]);
        });
        if (on.length) {
          on.sort((x, y) => x[0] - y[0]);
          const chain = [a, ...on.map((x) => x[1]), b];
          split = [];
          for (let k = 0; k + 1 < chain.length; k++) split.push([chain[k], chain[k + 1], c]);
        }
      }
      if (split) { out.push(...split); changed = true; } else out.push(t);
    }
    tris = out;
    if (!changed) break;
  }
  return { pts, tris };
}

function stlBinary({ pts, tris }) {
  const buf = Buffer.alloc(84 + tris.length * 50);
  buf.write("WaLs sensor stand", 0);
  buf.writeUInt32LE(tris.length, 80);
  tris.forEach((t, i) => {
    const o = 84 + i * 50;
    const [A, B, C] = t.map((k) => pts[k]);
    const u = B.map((x, k) => x - A[k]), v = C.map((x, k) => x - A[k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    n.forEach((x, k) => buf.writeFloatLE(x / l, o + k * 4));
    [A, B, C].forEach((p, j) => p.forEach((x, k) => buf.writeFloatLE(x, o + 12 + j * 12 + k * 4)));
  });
  return buf;
}

// ---------------------------------------------------------------- export
fs.mkdirSync(new URL("./stl/", import.meta.url), { recursive: true });
const parts = { "wals-base": base(), "wals-tower": tower(), "wals-cap": cap() };
for (const [name, geom] of Object.entries(parts)) {
  const meshes = (Array.isArray(geom) ? geom : [geom]).map((g) => toMesh(g));
  // every body must be watertight: each edge shared by exactly two triangles
  let openEdges = 0;
  for (const m of meshes) {
    const count = new Map();
    for (const t of m.tris) for (let j = 0; j < 3; j++) {
      const a = t[j], b = t[(j + 1) % 3], k = a < b ? `${a}_${b}` : `${b}_${a}`;
      count.set(k, (count.get(k) || 0) + 1);
    }
    for (const c of count.values()) if (c !== 2) openEdges++;
  }
  const merged = { pts: [], tris: [] };
  for (const m of meshes) {
    const off = merged.pts.length;
    merged.pts.push(...m.pts);
    merged.tris.push(...m.tris.map((t) => t.map((i) => i + off)));
  }
  const buf = stlBinary(merged);
  fs.writeFileSync(new URL(`./stl/${name}.stl`, import.meta.url), buf);
  console.log(`${name}.stl  ${(buf.length / 1024).toFixed(0)} KB, ${meshes.length} bod${meshes.length > 1 ? "ies" : "y"}, ${openEdges ? openEdges + " OPEN EDGES" : "watertight"}`);
}
console.log(`tower ${outerW.toFixed(1)} x ${outerD.toFixed(1)} x ${towerH.toFixed(1)} mm, assembled height ${(P.baseH + towerH + P.capLid).toFixed(1)} mm`);

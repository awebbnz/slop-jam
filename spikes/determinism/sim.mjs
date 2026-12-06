// Whole-number sim spike. No floats in state, no Math.sqrt/random, stable iteration order.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0; // uint32, no float division
  };
}

// floor(sqrt(n)) for 0 <= n <= 2^31, bitwise digit-by-digit.
export function isqrt(n) {
  let r = 0;
  for (let bit = 1 << 15; bit > 0; bit >>= 1) {
    const t = r | bit;
    if (t * t <= n) r = t;
  }
  return r;
}

const W = 12000, H = 16000, N = 24, HP0 = 400, FIELDS = ['id', 'x', 'y', 'hp', 'vx', 'vy'];
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function assertInts(units, tick) {
  for (const u of units)
    for (const f of FIELDS)
      if (!Number.isInteger(u[f])) throw new Error(`non-integer ${f}=${u[f]} unit ${u.id} tick ${tick}`);
}

export function runSim(seed, ticks, stats) {
  const rng = mulberry32(seed);
  const units = [];
  for (let id = 0; id < N; id++)
    units.push({ id, x: rng() % W, y: rng() % H, hp: HP0, vx: 0, vy: 0 });
  for (let t = 0; t < ticks; t++) {
    for (let i = 0; i < N; i++) { // sorted by id
      const u = units[i];
      if (u.hp <= 0) continue;
      let best = -1, bestD2 = 0x7fffffff, bdx = 0, bdy = 0;
      for (let j = 0; j < N; j++) {
        const o = units[j];
        if (j === i || o.hp <= 0) continue;
        const dx = o.x - u.x, dy = o.y - u.y, d2 = dx * dx + dy * dy;
        if (d2 < bestD2) { bestD2 = d2; best = j; bdx = dx; bdy = dy; }
      }
      if (best < 0) { u.vx = 0; u.vy = 0; continue; }
      const dist = isqrt(bestD2);
      const step = 30 + (rng() % 30);
      if (dist > 0) {
        u.vx = Math.trunc((bdx * step) / dist);
        u.vy = Math.trunc((bdy * step) / dist);
      } else { u.vx = 0; u.vy = 0; }
      u.x = clamp(u.x + u.vx + ((rng() % 21) - 10), 0, W - 1);
      u.y = clamp(u.y + u.vy + ((rng() % 21) - 10), 0, H - 1);
      if (dist < 1500) {
        let dmg = 8 + (rng() % 12);
        dmg = Math.floor((dmg * (u.id % 2 === 0 ? 11500 : 9000)) / 10000); // basis points
        units[best].hp -= dmg;
      }
    }
    assertInts(units, t);
  }
  if (stats) stats.dead = units.filter((u) => u.hp <= 0).length;
  let h = 0x811c9dc5;
  for (const u of units)
    for (const f of FIELDS) {
      const v = u[f] | 0;
      for (let b = 0; b < 4; b++) {
        h ^= (v >>> (b * 8)) & 0xff;
        h = Math.imul(h, 16777619) >>> 0;
      }
    }
  return h >>> 0;
}

import * as THREE from 'three';
import { afterAll, describe, expect, it } from 'vitest';
import { chamferBox, cyl, cylX, cylZ, disposeKitCache, ico, paletteFor, TEAM_HEX, TEAM_SHADE } from '../src/render/models/kit';
import { buildPip } from '../src/render/models/pip';

function hsl(c: THREE.Color): { h: number; s: number; l: number } {
  const o = { h: 0, s: 0, l: 0 };
  c.getHSL(o);
  return o;
}

function meshes(root: THREE.Object3D, includeHidden = false): THREE.Mesh[] {
  const out: THREE.Mesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && (includeHidden || o.visible)) out.push(o as THREE.Mesh);
  });
  return out;
}

function litMaterial(root: THREE.Object3D): THREE.MeshStandardMaterial {
  const m = meshes(root).find((x) => (x.material as THREE.Material).type === 'MeshStandardMaterial');
  if (!m) throw new Error('no lit mesh');
  return m.material as THREE.MeshStandardMaterial;
}

describe('paletteFor', () => {
  it('uses team colours and the team shade', () => {
    const a = paletteFor('A', false);
    const b = paletteFor('B', false);
    expect(a.team.getHex()).toBe(TEAM_HEX.A);
    expect(b.team.getHex()).toBe(TEAM_HEX.B);
    for (const k of ['r', 'g', 'b'] as const) expect(a.teamDk[k]).toBeCloseTo(a.team[k] * TEAM_SHADE, 5);
    expect(paletteFor('A', false, 0x123456).team.getHex()).toBe(0x123456);
  });
  it('wrecked is darker and less saturated', () => {
    const ok = paletteFor('A', false);
    const wr = paletteFor('A', true);
    expect(hsl(wr.team).l).toBeLessThan(hsl(ok.team).l);
    expect(hsl(wr.team).s).toBeLessThan(hsl(ok.team).s);
    expect(hsl(wr.teamDk).l).toBeLessThan(hsl(ok.teamDk).l);
    expect(wr.metal.r).toBeLessThan(ok.metal.r);
  });
});

describe('geometry cache', () => {
  it('returns the same instance for equal args', () => {
    expect(chamferBox(1, 2, 3, 0.1)).toBe(chamferBox(1, 2, 3, 0.1));
    expect(chamferBox(1, 2, 3, 0.1)).not.toBe(chamferBox(1, 2, 3, 0.2));
    expect(cyl(0.3, 0.2, 8, 0.26)).toBe(cyl(0.3, 0.2, 8, 0.26));
    expect(cylX(0.1, 0.5)).toBe(cylX(0.1, 0.5, 8));
    expect(cylZ(0.1, 0.5)).toBe(cylZ(0.1, 0.5, 8));
    expect(ico(0.12, 0)).toBe(ico(0.12));
  });
});

describe('buildPip', () => {
  for (const side of ['A', 'B'] as const) {
    for (const wrecked of [false, true]) {
      it(`builds ${side} wrecked=${wrecked}`, () => {
        const m = buildPip(side, wrecked);
        expect(m.footprint).toBeGreaterThan(0);
        expect(meshes(m.object).filter((x) => x.geometry.type !== 'IcosahedronGeometry').length).toBeLessThanOrEqual(12);
        m.update(0.016, 1, { moving: true, recoil: 0, flash: 0, shieldFrac: 0 });
        m.dispose();
      });
    }
  }

  it('shares geometry but not lit materials between instances', () => {
    const a = buildPip('A', false);
    const b = buildPip('A', false);
    const ga = meshes(a.object).map((m) => m.geometry);
    const gb = meshes(b.object).map((m) => m.geometry);
    expect(ga.length).toBeGreaterThan(0);
    expect(ga).toEqual(gb);
    ga.forEach((g, i) => expect(g).toBe(gb[i]));
    expect(litMaterial(a.object)).not.toBe(litMaterial(b.object));
    const c = buildPip('B', false);
    expect(meshes(c.object)[0]?.geometry).not.toBe(ga[0]);
  });

  it('stands on the ground and points along +x', () => {
    const m = buildPip('A', false);
    m.object.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m.object);
    const size = box.getSize(new THREE.Vector3());
    expect(Math.abs(box.min.y)).toBeLessThan(0.05);
    expect(size.x).toBeGreaterThan(size.z);
  });

  it('shows a muzzle flash and sets the hit flash', () => {
    const m = buildPip('A', false, { emissive: 0.2 });
    const muzzles = meshes(m.object, true).filter((x) => x.geometry.type === 'IcosahedronGeometry');
    expect(muzzles.length).toBe(1);
    expect(muzzles[0]?.visible).toBe(false);
    m.update(0.016, 1, { moving: true, recoil: 1, flash: 1, shieldFrac: 0 });
    expect(muzzles[0]?.visible).toBe(true);
    expect(litMaterial(m.object).emissive.r).toBeGreaterThan(0.5);
    m.update(0.016, 1, { moving: false, recoil: 0, flash: 0, shieldFrac: 0 });
    expect(muzzles[0]?.visible).toBe(false);
    expect(litMaterial(m.object).emissive.r).toBe(0);
    m.dispose();
  });

  afterAll(() => {
    expect(() => disposeKitCache()).not.toThrow();
  });
});

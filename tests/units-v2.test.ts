import { afterEach, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { generateTerrain } from '../src/sim/terrain';
import { UNIT_KINDS } from '../src/sim/types';
import type { Side } from '../src/sim/types';
import { createUnitLayer } from '../src/render/units';
import type { UnitPose } from '../src/render/units';
import { setRenderStyleForTests, setShadowsEnabled } from '../src/render/style';
import { modelYaw } from '../src/render/models/types';

afterEach(() => {
  setRenderStyleForTests(null);
  setShadowsEnabled(true);
});

const pose = (headingYaw: number): UnitPose => ({
  cx: 3.5, cy: 4.5, groundY: 0.4, headingYaw, visible: true, moving: true, flash: 0.5, recoil: 1, hpFrac: 0.6, shieldFrac: 0.4,
});

function isHolderWith(o: THREE.Object3D): boolean {
  return o.type === 'Group' && o.children.length === 1 && o.children[0]!.type === 'Group';
}

describe('unit layer, visual v2', () => {
  it('adds, poses and updates every kind without throwing', () => {
    setRenderStyleForTests('v2');
    const layer = createUnitLayer(generateTerrain(1));
    let id = 1;
    for (const kind of UNIT_KINDS) {
      for (const side of ['A', 'B'] as Side[]) layer.add({ id: id++, kind, side, x: 2, y: 2, facing: 1 });
    }
    layer.add({ id: id++, kind: 'bruno', side: 'A', x: 3, y: 3, facing: 0, wrecked: true });
    for (let i = 1; i < id; i++) layer.setPose(i, pose(0.7));
    layer.update(1, 0);
    layer.update(1.05, 0);
    layer.remove(1);
    layer.clear();
    layer.dispose();
  });

  it('rotates the model holder with the heading', () => {
    setRenderStyleForTests('v2');
    const layer = createUnitLayer(generateTerrain(1));
    layer.add({ id: 1, kind: 'zippy', side: 'A', x: 2, y: 2, facing: 0 });
    layer.setPose(1, pose(1.2));
    layer.update(0.5, 0);
    const group = layer.object.children[0]!;
    const holder = group.children.find(isHolderWith);
    expect(holder).toBeDefined();
    expect(holder!.rotation.y).toBeCloseTo(modelYaw(1.2), 9);
    layer.dispose();
  });

  it('shows the blob shadow only when real shadows are off', () => {
    setRenderStyleForTests('v2');
    const layer = createUnitLayer(generateTerrain(1));
    const shadowOf = (): THREE.Object3D => layer.object.children[0]!.children[0]!;
    setShadowsEnabled(true);
    layer.add({ id: 1, kind: 'pip', side: 'B', x: 2, y: 2, facing: 0 });
    expect(shadowOf().visible).toBe(false);
    setShadowsEnabled(false);
    layer.add({ id: 1, kind: 'pip', side: 'B', x: 2, y: 2, facing: 0 });
    expect(shadowOf().visible).toBe(true);
    layer.dispose();
  });

  it.skipIf(typeof document === 'undefined')('keeps the sprite in the classic style (needs a DOM for sprite art)', () => {
    setRenderStyleForTests('classic');
    const layer = createUnitLayer(generateTerrain(1));
    layer.add({ id: 1, kind: 'zippy', side: 'A', x: 2, y: 2, facing: 0 });
    layer.setPose(1, pose(0.3));
    layer.update(1, 0);
    const group = layer.object.children[0]!;
    expect(group.children.some((c) => (c as THREE.Sprite).isSprite)).toBe(true);
    expect(group.children.some(isHolderWith)).toBe(false);
    layer.dispose();
  });
});

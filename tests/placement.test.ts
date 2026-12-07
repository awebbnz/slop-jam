import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { HeightMap } from '../src/sim/types';
import { tileCenterX, tileCenterZ, tileTopY } from '../src/render/layout';
import { blockOriginFor, createPlacementController, worldToTile } from '../src/render/placement';

function flatMap(w = 36, h = 24, height = 0): HeightMap {
  return { width: w, height: h, heights: new Int8Array(w * h).fill(height) };
}
const map = flatMap();

describe('blockOriginFor', () => {
  it('centre of a block: cursor between four tiles', () => {
    // Tile-centre coords (10.5, 4.5) is the centre of the block with origin (10, 4).
    expect(blockOriginFor(map, 'A', 10.5, 4.5)).toEqual({ x: 10, y: 4 });
  });
  it('clamps to the board edges', () => {
    expect(blockOriginFor(map, 'A', -3, 0)).toEqual({ x: 0, y: 0 });
    expect(blockOriginFor(map, 'A', 35, 3)).toEqual({ x: 34, y: 3 });
    expect(blockOriginFor(map, 'B', 35, 23)).toEqual({ x: 34, y: 22 });
  });
  it('never crosses the midline', () => {
    for (let cy = -2; cy < 26; cy += 0.25) {
      expect(blockOriginFor(map, 'A', 5, cy).y).toBeLessThanOrEqual(10);
      expect(blockOriginFor(map, 'A', 5, cy).y).toBeGreaterThanOrEqual(0);
      expect(blockOriginFor(map, 'B', 5, cy).y).toBeGreaterThanOrEqual(12);
      expect(blockOriginFor(map, 'B', 5, cy).y).toBeLessThanOrEqual(22);
    }
    expect(blockOriginFor(map, 'A', 5, 20)).toEqual({ x: 5 - 0, y: 10 });
    expect(blockOriginFor(map, 'B', 5, 2).y).toBe(12);
  });
});

describe('worldToTile', () => {
  it('round-trips tileCenterX/Z', () => {
    for (const [x, y] of [[0, 0], [17, 11], [35, 23], [3.5, 9.25]] as const) {
      const r = worldToTile(map, tileCenterX(map, x), tileCenterZ(map, y));
      expect(r.cx).toBeCloseTo(x, 9);
      expect(r.cy).toBeCloseTo(y, 9);
    }
  });
});

describe('createPlacementController picking', () => {
  it('picks the tile under a straight-down ray and reports clicks', () => {
    const hm = flatMap();
    hm.heights[5 * hm.width + 7] = 2; // a raised tile at (7, 5)
    const listeners: Record<string, ((e: unknown) => void)[]> = {};
    const add = (t: string, f: (e: unknown) => void): void => void (listeners[t] ??= []).push(f);
    const dom = {
      addEventListener: add,
      removeEventListener: vi.fn(),
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    } as unknown as HTMLElement;
    (globalThis as { window?: unknown }).window = {
      addEventListener: add,
      removeEventListener: vi.fn(),
    };
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    // Looks steeply down at the tile top (offset in z to avoid a degenerate up vector).
    const topY = tileTopY(hm, 7, 5);
    camera.position.set(tileCenterX(hm, 7), 10, tileCenterZ(hm, 5) - 1);
    camera.lookAt(tileCenterX(hm, 7), topY, tileCenterZ(hm, 5));
    camera.updateMatrixWorld();
    expect(tileTopY(hm, 7, 5)).toBeGreaterThan(0);

    const clicks: { x: number; y: number; tileX: number; tileY: number }[] = [];
    const ctl = createPlacementController(hm, camera, dom, {
      onClick: (p) => clicks.push(p),
      onHover: () => {},
      onCancel: () => {},
    });
    ctl.setSide('A');
    const fire = (type: string, e: object): void => listeners[type]!.forEach((f) => f(e));
    fire('pointerdown', { target: dom, button: 0, clientX: 50, clientY: 50, timeStamp: 0, shiftKey: false });
    fire('pointerup', { target: dom, button: 0, clientX: 50, clientY: 50, timeStamp: 100, shiftKey: false });
    expect(clicks).toHaveLength(1);
    expect(clicks[0]!.tileX).toBe(7);
    expect(clicks[0]!.tileY).toBe(5);
    ctl.dispose();
    delete (globalThis as { window?: unknown }).window;
  });
});

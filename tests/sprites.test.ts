import { describe, expect, it } from 'vitest';
import { facingToYaw } from '../src/render/layout';
import { barFillWidth, chooseFrame, getFlashFrames, getUnitFrames, unitPortrait, unitScale } from '../src/render/sprites';
import { UNIT_KINDS } from '../src/sim/types';
import type { Facing } from '../src/sim/types';

const PI = Math.PI;
const FACINGS: Facing[] = [0, 1, 2, 3];

describe('chooseFrame', () => {
  // expected[cameraYaw index][facing]
  const cams = [0, PI / 2, PI, -PI / 2];
  const expected: Array<Array<{ view: string; mirror: boolean }>> = [
    // cam 0: facing 0 away, 1 (-PI/2) side mirrored, 2 toward, 3 (+PI/2) side
    [
      { view: 'back', mirror: false },
      { view: 'side', mirror: true },
      { view: 'front', mirror: false },
      { view: 'side', mirror: false },
    ],
    // cam PI/2: rel = h - PI/2 -> 0:-PI/2, 1:-PI, 2:PI/2, 3:0
    [
      { view: 'side', mirror: true },
      { view: 'front', mirror: false },
      { view: 'side', mirror: false },
      { view: 'back', mirror: false },
    ],
    // cam PI: rel -> 0:-PI, 1:-3PI/2=PI/2, 2:0, 3:-PI/2
    [
      { view: 'front', mirror: false },
      { view: 'side', mirror: false },
      { view: 'back', mirror: false },
      { view: 'side', mirror: true },
    ],
    // cam -PI/2: rel -> 0:PI/2, 1:0, 2:3PI/2=-PI/2, 3:PI
    [
      { view: 'side', mirror: false },
      { view: 'back', mirror: false },
      { view: 'side', mirror: true },
      { view: 'front', mirror: false },
    ],
  ];
  for (let c = 0; c < cams.length; c++) {
    for (const f of FACINGS) {
      it(`camera yaw ${cams[c]!.toFixed(2)}, facing ${f}`, () => {
        expect(chooseFrame(facingToYaw(f), cams[c]!)).toEqual(expected[c]![f]);
      });
    }
  }

  it('unit facing screen-right (world -x) uses unmirrored side', () => {
    expect(chooseFrame(PI / 2, 0)).toEqual({ view: 'side', mirror: false });
  });

  it('wraps around +-PI', () => {
    expect(chooseFrame(PI - 0.1, -PI + 0.1).view).toBe('back'); // rel = 2PI - 0.2 -> -0.2
    expect(chooseFrame(-PI + 0.1, PI - 0.1).view).toBe('back');
    expect(chooseFrame(PI - 0.1, 0).view).toBe('front');
    expect(chooseFrame(-PI + 0.1, 0).view).toBe('front');
    expect(chooseFrame(3 * PI, 0).view).toBe('front');
    expect(chooseFrame(-4 * PI, 0).view).toBe('back');
  });

  it('thresholds', () => {
    expect(chooseFrame(PI / 4 - 0.01, 0)).toEqual({ view: 'back', mirror: false });
    expect(chooseFrame(PI / 4 + 0.01, 0)).toEqual({ view: 'side', mirror: false });
    expect(chooseFrame(-PI / 4 - 0.01, 0)).toEqual({ view: 'side', mirror: true });
    expect(chooseFrame(3 * PI / 4 - 0.01, 0)).toEqual({ view: 'side', mirror: false });
    expect(chooseFrame(3 * PI / 4 + 0.01, 0)).toEqual({ view: 'front', mirror: false });
    expect(chooseFrame(-3 * PI / 4 - 0.01, 0)).toEqual({ view: 'front', mirror: false });
  });
});

describe('unitScale', () => {
  it('is positive for all kinds, stompy largest and zippy smallest', () => {
    for (const k of UNIT_KINDS) expect(unitScale(k)).toBeGreaterThan(0);
    const vals = UNIT_KINDS.map(unitScale);
    expect(unitScale('stompy')).toBe(Math.max(...vals));
    expect(unitScale('zippy')).toBe(Math.min(...vals));
    expect(vals.filter((v) => v === unitScale('stompy')).length).toBe(1);
    expect(vals.filter((v) => v === unitScale('zippy')).length).toBe(1);
  });
});

describe('barFillWidth', () => {
  it('clamps and scales', () => {
    expect(barFillWidth(0.5, 0.6)).toBeCloseTo(0.3);
    expect(barFillWidth(2, 0.6)).toBeCloseTo(0.6);
    expect(barFillWidth(-1, 0.6)).toBe(0);
    expect(barFillWidth(NaN, 0.6)).toBe(0);
  });
});

describe('wrecked / portrait without a DOM', () => {
  it('unitPortrait returns an empty string and does not throw when document is undefined', () => {
    expect(typeof document).toBe('undefined');
    for (const k of UNIT_KINDS) {
      expect(unitPortrait(k, 'A')).toBe('');
      expect(unitPortrait(k, 'B', true)).toBe('');
    }
  });

  it('frame getters keep their optional wrecked argument', () => {
    expect(getUnitFrames.length).toBeLessThanOrEqual(3);
    expect(getFlashFrames.length).toBeLessThanOrEqual(3);
  });
});

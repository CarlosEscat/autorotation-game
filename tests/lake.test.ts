import { describe, expect, it } from 'vitest';
import { LAKE, createWorld } from '../src/world/world';

const world = createWorld();

/** Ground height above the lake's surface, by bearing and distance from its centre. */
const above = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return world.heightAt(LAKE.x + Math.cos(a) * r, LAKE.z + Math.sin(a) * r) - world.waterLevel;
};

describe('lake shore', () => {
  it('has dry ground all the way round, before the sheet of water fades out', () => {
    for (let deg = 0; deg < 360; deg++) {
      for (let r = LAKE.r * 1.06; r <= LAKE.r * 1.15; r += 2) expect(above(deg, r), `${deg}° at ${r.toFixed(0)} m`).toBeGreaterThan(0.3);
    }
  });

  it('is still a lake inside the shore', () => {
    for (let deg = 0; deg < 360; deg++) expect(above(deg, LAKE.r * 0.7)).toBeLessThan(-2);
  });

  it('leaves the landing areas flat at their own level', () => {
    for (const a of world.areas) {
      if (a.deckHeight !== undefined) continue;
      const c = Math.cos(a.rotation), s = Math.sin(a.rotation);
      for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) {
        const lx = u * a.halfWidth, lz = v * a.halfLength;
        expect(world.heightAt(a.cx + lx * c + lz * s, a.cz - lx * s + lz * c)).toBeCloseTo(a.elevation, 0);
      }
    }
  });
});

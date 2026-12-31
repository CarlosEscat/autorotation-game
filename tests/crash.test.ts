import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { FlightSession } from '../src/game/session';
import { CrashFx, cutGeometry } from '../src/render/crashFx';
import { neutralControls } from '../src/sim/state';
import { createWorld } from '../src/world/world';

const world = createWorld();
/** Stands in for the helicopter model, which needs a browser. */
const body = new THREE.Group();
body.add(new THREE.Mesh(new THREE.BoxGeometry(2, 2, 10, 1, 1, 10), new THREE.MeshStandardMaterial()));

function crashFrom(height: number, speed: number, water = false) {
  const session = new FlightSession(world, { difficulty: 'real', altitudeFt: 500, airspeedKt: 0, windKt: 0, windFromDeg: 0, failureDelay: 1e9 } as never);
  const s = session.state;
  s.vel = { x: 0, y: 0, z: 0 };
  s.pos.y = s.aircraft.skidHeight;
  const fx = new CrashFx();
  const blasts: { at: number; size: number; water: boolean }[] = [];
  let t = 0;
  fx.onBlast = (size, wet) => blasts.push({ at: t, size, water: wet });
  fx.start({ state: s, exterior: body, paint: new THREE.Color(), impact: { y: s.pos.y + height, vy: 0, speed }, wind: { x: 0, z: 0 }, night: false, calm: false, floorAt: () => 0, isWater: () => water });
  const run = (seconds: number) => {
    for (const end = t + seconds; t < end; t += 1 / 60) fx.update(1 / 60, s, body);
  };
  return { fx, s, session, blasts, run };
}

describe('crash effect', () => {
  it('blows up at once on a hard impact, and again when the fuel goes', () => {
    const { fx, s, blasts, run } = crashFrom(0, 25);
    run(0.1);
    expect(fx.wrecked(s)).toBe(true);
    run(5);
    expect(blasts.map((b) => b.size)).toEqual([1, 0.55]);
  });

  it('lets a gentle roll-over tip before it blows up', () => {
    const { fx, s, run } = crashFrom(0, 2);
    run(0.4);
    expect(fx.wrecked(s)).toBe(false);
    run(0.6);
    expect(fx.wrecked(s)).toBe(true);
  });

  it('falls burning from a mid-air break-up and explodes again on the ground', () => {
    const { fx, blasts, run } = crashFrom(80, 25);
    run(1.5);
    expect(fx.focus.y).toBeGreaterThan(40);
    run(10);
    expect(fx.focus.y).toBeLessThan(2);
    expect(blasts.map((b) => b.size)).toEqual([1, 1, 0.55]);
  });

  it('does not burn or blow up a second time in the lake', () => {
    const { blasts, run } = crashFrom(0, 25, true);
    run(8);
    expect(blasts).toHaveLength(1);
    expect(blasts[0].water).toBe(true);
  });

  it('is over as soon as another flight is on screen', () => {
    const { fx, run } = crashFrom(0, 25);
    run(1);
    const next = crashFrom(0, 25).s;
    fx.update(1 / 60, next, body);
    expect(fx.wrecked(next)).toBe(false);
    expect(fx.group.visible).toBe(false);
  });

  it('cuts a model in two exactly at the plane', () => {
    const geo = new THREE.BoxGeometry(1, 1, 8); // each side is one long face, so the cut goes through triangles
    const zero = new THREE.Vector3();
    const range = (behind: boolean) => {
      const g = cutGeometry(geo, 1, behind, zero);
      g.computeBoundingBox();
      return [g.boundingBox!.min.z, g.boundingBox!.max.z];
    };
    expect(range(false)).toEqual([-4, 1]);
    expect(range(true)).toEqual([1, 4]);
  });
});

describe('crash of a flight', () => {
  it('remembers where in the air the rotor came off', () => {
    const { session } = crashFrom(0, 0);
    const s = session.state;
    s.pos.y = world.heightAt(s.pos.x, s.pos.z) + 150;
    s.omega = s.aircraft.rotorOmega0 * 0.3;
    session.step(neutralControls(), 1 / 120);
    expect(session.crashed).toBe(true);
    expect(session.impact!.y).toBeGreaterThan(s.pos.y + 100);
  });
});

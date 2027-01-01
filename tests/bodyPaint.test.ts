import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COLOUR_IDS } from '../src/game/progress';
import { bodyMaterial, clearGrey, greyOut, paintBody } from '../src/render/bodyPaint';
import { CrashFx } from '../src/render/crashFx';
import { EXTERIORS, HELI } from '../src/render/helicopterModel';
import { PAINTS } from '../src/render/materials';
import { trimmedState } from '../src/sim/flightModel';
import { v3 } from '../src/sim/vec';
import { AIRCRAFT_IDS, AIRCRAFT_TYPES } from '../src/sim/aircraft';

const colours = () => AIRCRAFT_IDS.map((id) => bodyMaterial(id).color.getHex());

describe('body paint', () => {
  it('is a material of its own on each helicopter, and the model wears it', () => {
    expect(new Set([...AIRCRAFT_IDS.map(bodyMaterial), HELI.red]).size).toBe(AIRCRAFT_IDS.length + 1);
    for (const id of AIRCRAFT_IDS) {
      const worn = new Set<unknown>();
      EXTERIORS[id](AIRCRAFT_TYPES[id].spec).exterior.traverse((o) => o instanceof THREE.Mesh && worn.add(o.material));
      expect(AIRCRAFT_IDS.filter((other) => worn.has(bodyMaterial(other)))).toEqual([id]);
    }
  });

  it('changes one helicopter only, and comes off again', () => {
    const before = colours(), stripes = HELI.red.color.getHex();
    paintBody('light', 'green');
    expect(colours()).toEqual([PAINTS.green, ...before.slice(1)]);
    expect(HELI.red.color.getHex()).toBe(stripes);
    for (const id of AIRCRAFT_IDS) for (const c of COLOUR_IDS) paintBody(id, c);
    for (const id of AIRCRAFT_IDS) paintBody(id, null);
    expect(colours()).toEqual(before);
  });

  it('leaves no colour on a locked helicopter, and comes back', () => {
    const all = () => Object.values(HELI).map((m) => m.color.getHex()), before = all();
    for (const id of AIRCRAFT_IDS) {
      greyOut(id);
      EXTERIORS[id](AIRCRAFT_TYPES[id].spec).exterior.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.MeshStandardMaterial)) return;
        const { r, g, b } = o.material.color;
        expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(0.06);
      });
      clearGrey();
      paintBody(id, null);
      expect(all()).toEqual(before);
    }
  });

  it('shows on a wreck that was built before the paint changed', () => {
    const fx = new CrashFx(), { exterior } = EXTERIORS.light(AIRCRAFT_TYPES.light.spec);
    fx.prepare(AIRCRAFT_TYPES.light.spec, exterior);
    const burnt = () => {
      const all = new Set<string>();
      fx.group.traverse((o) => o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial && all.add(o.material.color.getHexString()));
      return [...all].sort();
    };
    const red = burnt();
    paintBody('light', 'green');
    fx.repaint(bodyMaterial('light'));
    expect(burnt()).not.toEqual(red);
    paintBody('light', null);
    fx.repaint(bodyMaterial('light'));
    expect(burnt()).toEqual(red);
  });

  it('colours the debris thrown clear', () => {
    const fx = new CrashFx(), { spec } = AIRCRAFT_TYPES.light, { exterior } = EXTERIORS.light(spec);
    const debris = (body: THREE.Color) => {
      fx.start({
        state: trimmedState({ x: 0, y: 5, z: 0, yaw: 0, airspeed: 0, wind: v3() }), impact: { y: 5, vy: -5, speed: 30 }, wind: { x: 0, z: 0 }, exterior, paint: body, night: false, calm: false, floorAt: () => 0, isWater: () => false,
      });
      const shards = fx.group.children.find((o) => o instanceof THREE.InstancedMesh) as THREE.InstancedMesh, c = new THREE.Color();
      shards.getColorAt(0, c);
      return c;
    };
    const green = debris(new THREE.Color(0, 1, 0)), red = debris(new THREE.Color(1, 0, 0));
    expect([green.g > green.r, red.r > red.g]).toEqual([true, true]);
  });
});

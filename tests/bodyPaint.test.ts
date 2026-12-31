import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { COLOUR_IDS } from '../src/game/progress';
import { bodyMaterial, paintBody } from '../src/render/bodyPaint';
import { CrashFx } from '../src/render/crashFx';
import { EXTERIORS, HELI } from '../src/render/helicopterModel';
import { PAINTS } from '../src/render/materials';
import { AIRCRAFT_IDS, AIRCRAFT_TYPES } from '../src/sim/aircraft';

const colours = () => AIRCRAFT_IDS.map((id) => bodyMaterial(id).color.getHex());

describe('body paint', () => {
  it('is a material of its own on each helicopter, and the model wears it', () => {
    expect(new Set([...AIRCRAFT_IDS.map(bodyMaterial), HELI.red]).size).toBe(5);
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
});

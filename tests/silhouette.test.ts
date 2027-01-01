import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EXTERIORS } from '../src/render/helicopterModel';
import { silhouette } from '../src/render/silhouette';
import { UFO } from '../src/sim/aircraft';

describe('the black shape in the hangar', () => {
  const { exterior } = EXTERIORS.ufo(UFO);
  const materials = () => {
    const out: THREE.Material[] = [];
    exterior.traverse((o) => o instanceof THREE.Mesh && out.push(o.material as THREE.Material));
    return out;
  };

  it('hides every part, can light only the lamps, and gives back the real look', () => {
    const own = materials();
    silhouette(exterior, 'dark');
    expect(new Set(materials()).size).toBe(1);
    silhouette(exterior, 'lit');
    const lit = materials();
    expect(new Set(lit).size).toBe(2);
    expect(lit.filter((m, i) => m !== lit[0] !== (own[i] instanceof THREE.MeshBasicMaterial !== own[0] instanceof THREE.MeshBasicMaterial))).toEqual([]);
    silhouette(exterior, null);
    expect(materials()).toEqual(own);
  });
});

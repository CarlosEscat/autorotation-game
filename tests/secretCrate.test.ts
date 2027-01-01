import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CRATE, SecretCrate } from '../src/render/secretCrate';

describe('the crate in the hangar', () => {
  const crate = new SecretCrate();
  const inside = () => (crate.group.children[2] as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.getHex();

  it('stands on the ground, a plain box as wide as it is deep', () => {
    const box = new THREE.Box3().setFromObject(crate.group), size = box.getSize(new THREE.Vector3());
    expect(box.min.y).toBeCloseTo(0);
    expect(size.x).toBeCloseTo(size.z);
    expect(Math.abs(size.x - CRATE.width)).toBeLessThan(0.5);
  });

  it('is dark inside until something in it glows, steadily when calm', () => {
    crate.update('shut', 1, false);
    const dark = inside();
    crate.update('shut', 2, false);
    expect(inside()).toBe(dark);
    crate.update('glowing', 0, false);
    const first = inside();
    expect(first).not.toBe(dark);
    crate.update('glowing', 0.5, false);
    expect(inside()).not.toBe(first);
    crate.update('glowing', 0, true);
    const calm = inside();
    crate.update('glowing', 0.5, true);
    expect(inside()).toBe(calm);
  });
});

import * as THREE from 'three';
import { mulberry32 } from '../world/rng';

export interface Puff {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** s */
  life: number;
  /** Radius at birth and at the end of its life, m. */
  from: number; to: number;
  /** How hot it is at birth: 0 = plain smoke, 1 = flame, above 1 = white-hot. It cools into smoke of `color`. */
  heat: number;
  /** How quickly it cools: heat falls as (1 - age)^cooling, so 0 keeps it hot to the end. */
  cooling: number;
  color: THREE.Color;
  opacity: number;
  /** Downward pull, m/s²; negative for hot gas that rises. */
  gravity: number;
  /** How quickly the air takes its speed away, 1/s. */
  drag: number;
}

const TEXTURE = 64;

/** A lumpy round puff: red is its density, green the billows inside it. */
function puffTexture(): THREE.DataTexture {
  const rnd = mulberry32(77);
  const lattice = Array.from({ length: 17 * 17 }, () => rnd());
  const noise = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), fx = THREE.MathUtils.smoothstep(x - xi, 0, 1), fy = THREE.MathUtils.smoothstep(y - yi, 0, 1);
    const at = (i: number, j: number) => lattice[(j % 17) * 17 + (i % 17)];
    return THREE.MathUtils.lerp(THREE.MathUtils.lerp(at(xi, yi), at(xi + 1, yi), fx), THREE.MathUtils.lerp(at(xi, yi + 1), at(xi + 1, yi + 1), fx), fy);
  };
  const data = new Uint8Array(TEXTURE * TEXTURE * 4);
  for (let j = 0; j < TEXTURE; j++) {
    for (let i = 0; i < TEXTURE; i++) {
      const u = (i + 0.5) / TEXTURE, v = (j + 0.5) / TEXTURE;
      const billow = noise(u * 4, v * 4) * 0.55 + noise(u * 8, v * 8) * 0.3 + noise(u * 16, v * 16) * 0.15;
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      const density = THREE.MathUtils.clamp((1 - r) * 1.25 + (billow - 0.5) * 2.2 * (1 - r * r * 0.6), 0, 1) * (1 - THREE.MathUtils.smoothstep(r, 0.8, 1));
      data.set([density * 255, billow * 255, 0, 255], (j * TEXTURE + i) * 4);
    }
  }
  const t = new THREE.DataTexture(data, TEXTURE, TEXTURE);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

const VERTEX = `
attribute vec3 at;
attribute vec4 look; // radius, turn, heat, opacity
attribute vec3 tint;
varying vec2 vUv;
varying vec3 vTint;
varying float vHeat;
varying float vOpacity;
void main() {
  vUv = uv;
  vTint = tint;
  vHeat = look.z;
  vOpacity = look.w;
  float c = cos(look.y), s = sin(look.y);
  vec4 mv = viewMatrix * vec4(at, 1.0);
  // Puffs about to swallow the camera thin out instead of filling the screen.
  vOpacity *= smoothstep(look.x * 0.6 + 1.0, look.x * 2.0 + 7.0, -mv.z);
  mv.xy += mat2(c, s, -s, c) * position.xy * 2.0 * look.x;
  gl_Position = projectionMatrix * mv;
  // Tested as if half a radius nearer, so the ground does not cut a puff off in a straight line.
  vec4 nearer = projectionMatrix * vec4(mv.xy, min(mv.z + look.x * 0.5, -0.1), 1.0);
  gl_Position.z = nearer.z / nearer.w * gl_Position.w;
}`;

const FRAGMENT = `
uniform sampler2D map;
uniform float light;
varying vec2 vUv;
varying vec3 vTint;
varying float vHeat;
varying float vOpacity;
void main() {
  vec2 puff = texture2D(map, vUv).rg;
  float a = smoothstep(0.02, 0.75, puff.r) * vOpacity;
  if (a < 0.004) discard;
  float heat = vHeat * (0.35 + 0.65 * puff.r + 0.9 * (puff.g - 0.4));
  float fire = smoothstep(0.08, 0.38, heat);
  vec3 flame = mix(vec3(0.75, 0.09, 0.01), vec3(1.25, 0.42, 0.04), smoothstep(0.1, 0.5, heat));
  flame = mix(flame, vec3(1.35, 0.8, 0.2), smoothstep(0.5, 1.0, heat));
  flame = mix(flame, vec3(1.8, 1.5, 0.95), smoothstep(1.2, 2.0, heat));
  vec3 smoke = vTint * light * (0.1 + 2.0 * puff.g);
  gl_FragColor = vec4(mix(smoke, flame, fire), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Premultiplied, so one draw holds both: flames add a little light, smoke covers what is behind it.
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * mix(1.0, 0.8, fire));
}`;

/** A pool of soft billboards for fire, smoke, dust and spray, drawn in one call. The oldest are reused when it is full. */
export class FxParticles {
  readonly mesh: THREE.Mesh;
  private at: THREE.InstancedBufferAttribute;
  private look: THREE.InstancedBufferAttribute;
  private tint: THREE.InstancedBufferAttribute;
  private puffs: (Puff | null)[];
  private age: Float32Array;
  private turn: Float32Array;
  private next = 0;
  private material: THREE.ShaderMaterial;

  constructor(private count: number) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    const attr = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    geo.setAttribute('at', (this.at = attr(3)));
    geo.setAttribute('look', (this.look = attr(4)));
    geo.setAttribute('tint', (this.tint = attr(3)));
    geo.instanceCount = count;
    this.puffs = new Array(count).fill(null);
    this.age = new Float32Array(count);
    this.turn = new Float32Array(count);
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: { map: { value: puffTexture() }, light: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  /** How brightly smoke is lit: 1 by day, much less by moonlight. Flames make their own light. */
  set light(v: number) {
    this.material.uniforms.light.value = v;
  }

  clear() {
    this.puffs.fill(null);
    this.next = 0;
    (this.look.array as Float32Array).fill(0);
    this.look.needsUpdate = true;
  }

  add(p: Puff) {
    const i = this.next;
    this.next = (i + 1) % this.count;
    this.puffs[i] = p;
    this.age[i] = 0;
    this.turn[i] = Math.random() * Math.PI * 2;
    this.tint.setXYZ(i, p.color.r, p.color.g, p.color.b);
    this.tint.needsUpdate = true;
  }

  /** `wind` is what moving air carries the puffs towards, m/s. */
  update(dt: number, wind: { x: number; z: number }) {
    if (dt <= 0) return;
    for (let i = 0; i < this.count; i++) {
      const p = this.puffs[i];
      if (!p) continue;
      const age = (this.age[i] += dt) / p.life;
      if (age >= 1) {
        this.puffs[i] = null;
        this.look.setXYZW(i, 0, 0, 0, 0);
        continue;
      }
      const keep = Math.exp(-p.drag * dt);
      p.vx = wind.x + (p.vx - wind.x) * keep;
      p.vz = wind.z + (p.vz - wind.z) * keep;
      p.vy = p.vy * keep - p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      this.at.setXYZ(i, p.x, p.y, p.z);
      // Swells fast, then slowly; fades in over an instant and out over the second half of its life.
      const size = p.from + (p.to - p.from) * (1 - (1 - age) * (1 - age));
      const fade = Math.min(1, age * 14 + 0.3) * (1 - THREE.MathUtils.smoothstep(age, 0.45, 1));
      this.look.setXYZW(i, size, this.turn[i] + age * (i % 2 ? 0.7 : -0.7), p.heat * Math.pow(1 - age, p.cooling), p.opacity * fade);
    }
    this.at.needsUpdate = this.look.needsUpdate = true;
  }
}

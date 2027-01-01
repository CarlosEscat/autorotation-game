import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine } from '../src/audio/audio';

/** Just enough WebAudio to follow every level to where it is heading. */
class Param {
  value = 0;
  setTargetAtTime(v: number) {
    this.value = v;
  }
}
class Node {
  gain = new Param();
  frequency = new Param();
  connect = (to: unknown) => to;
  start() {}
}
class Context {
  currentTime = 0;
  sampleRate = 10;
  destination = new Node();
  createGain = () => new Node();
  createOscillator = () => new Node();
  createBiquadFilter = () => new Node();
  createBufferSource = () => new Node();
  createBuffer = () => ({ getChannelData: () => new Float32Array(20) });
  resume = async () => {};
  suspend = async () => {};
}

type Inside = Record<'rotorGain' | 'rotorChop' | 'humGain', Node>;
const levels = (a: AudioEngine) => {
  const { rotorGain, rotorChop, humGain } = a as unknown as Inside;
  return { rotor: rotorGain.gain.value, chop: rotorChop.gain.value, hum: humGain.gain.value };
};

describe('the sound of the rotor', () => {
  let audio: AudioEngine;
  beforeEach(() => {
    vi.stubGlobal('window', { AudioContext: Context });
    audio = new AudioEngine();
    audio.start();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('is heard in a helicopter, and not at all in the UFO, which hums', () => {
    audio.update(100, false, 0);
    expect(levels(audio)).toEqual({ rotor: 0.28, chop: 0.22, hum: 0 });
    audio.update(100, false, 0, 1, 0.5);
    expect(levels(audio)).toEqual({ rotor: 0, chop: 0, hum: 0.2 });
  });

  it('is silent before a flight, with the wreck, and once a flight is left', () => {
    const silent = { rotor: 0, chop: 0, hum: 0 };
    expect(levels(audio)).toEqual(silent);
    audio.update(100, false, 0);
    audio.update(0, false, 0);
    expect(levels(audio)).toEqual(silent);
    audio.update(100, false, 0);
    audio.suspend();
    expect(levels(audio)).toEqual(silent);
  });
});

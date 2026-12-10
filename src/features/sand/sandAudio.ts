import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';

import type { SandTypeId } from './sandTypes';

/**
 * The sand tray's sound: looping textures that swell gently with finger speed
 * and fade when it stops, plus one-shots for landings, splashes and scoops.
 * Sounds are synthesised by scripts/generate-sand-sounds.mjs and all sit at
 * the same quiet loudness; MASTER keeps everything soft.
 *
 * Call `drive()` whenever a loop should be heard (every move event is fine)
 * and `update()` once per animation frame; loops fade out on their own once
 * they are no longer driven.
 */

export type LoopId = SandTypeId | 'wet' | 'pour' | 'trickle' | 'gush';
export type OneShotId = 'thud' | 'plop' | 'scoop';

const LOOP_SOURCES: Record<LoopId, number> = {
  silk: require('../../../assets/sounds/sand-silk.wav'),
  desert: require('../../../assets/sounds/sand-desert.wav'),
  beach: require('../../../assets/sounds/sand-beach.wav'),
  rose: require('../../../assets/sounds/sand-rose.wav'),
  volcanic: require('../../../assets/sounds/sand-volcanic.wav'),
  wet: require('../../../assets/sounds/sand-wet.wav'),
  pour: require('../../../assets/sounds/sand-pour.wav'),
  trickle: require('../../../assets/sounds/water-trickle.wav'),
  gush: require('../../../assets/sounds/water-pour.wav'),
};

const ONE_SHOT_SOURCES: Record<OneShotId, number> = {
  thud: require('../../../assets/sounds/thud.wav'),
  plop: require('../../../assets/sounds/plop.wav'),
  scoop: require('../../../assets/sounds/scoop.wav'),
};

/** Overall loudness. Calm, never startling. */
const MASTER = 0.5;
/** A loop keeps playing this long after its last drive() before fading. */
const HOLD_MS = 110;
/** Fraction of the remaining distance to the target volume covered per frame. */
const FADE = 0.14;
const VOICES = 3;

type Loop = { player: AudioPlayer; level: number; target: number; drivenAt: number; playing: boolean };
type Voices = { players: AudioPlayer[]; next: number };

export class SandAudio {
  private loops = new Map<LoopId, Loop>();
  private shots = new Map<OneShotId, Voices>();
  private started = false;
  private enabled = true;

  setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (!enabled) this.silence();
  }

  private start() {
    if (this.started) return;
    this.started = true;
    // Play alongside the user's own music or podcast, even with the ringer off.
    setAudioModeAsync({ playsInSilentMode: true, interruptionMode: 'mixWithOthers' }).catch(() => {});
  }

  private loop(id: LoopId): Loop {
    let loop = this.loops.get(id);
    if (!loop) {
      const player = createAudioPlayer(LOOP_SOURCES[id]);
      player.loop = true;
      player.volume = 0;
      loop = { player, level: 0, target: 0, drivenAt: 0, playing: false };
      this.loops.set(id, loop);
    }
    return loop;
  }

  /** Ask for a loop at `level` (0..1) right now. */
  drive(id: LoopId, level: number, now: number) {
    if (!this.enabled) return;
    this.start();
    const loop = this.loop(id);
    // Several sources may drive the same loop in one frame; keep the loudest.
    const fresh = now - loop.drivenAt > 16;
    loop.target = fresh ? level : Math.max(loop.target, level);
    loop.target = Math.min(1, Math.max(0, loop.target));
    loop.drivenAt = now;
  }

  /** Play a one-shot at `volume` (0..1). */
  play(id: OneShotId, volume: number) {
    if (!this.enabled) return;
    this.start();
    let voices = this.shots.get(id);
    if (!voices) {
      voices = { players: [], next: 0 };
      this.shots.set(id, voices);
    }
    if (voices.players.length < VOICES) voices.players.push(createAudioPlayer(ONE_SHOT_SOURCES[id]));
    const player = voices.players[voices.next % voices.players.length];
    voices.next++;
    player.volume = Math.min(1, Math.max(0.05, volume)) * MASTER;
    player.seekTo(0).catch(() => {});
    player.play();
  }

  /** Advance fades by one frame. Returns true while any loop is still audible. */
  update(now: number): boolean {
    let busy = false;
    for (const loop of this.loops.values()) {
      const target = now - loop.drivenAt < HOLD_MS ? loop.target : 0;
      loop.level += (target - loop.level) * FADE;
      if (target === 0 && loop.level < 0.01) loop.level = 0;
      if (loop.level > 0) {
        busy = true;
        if (!loop.playing) {
          loop.playing = true;
          loop.player.play();
        }
        const volume = loop.level * MASTER;
        if (Math.abs(loop.player.volume - volume) > 0.01) loop.player.volume = volume;
      } else if (loop.playing) {
        loop.playing = false;
        loop.player.volume = 0;
        loop.player.pause();
      }
    }
    return busy;
  }

  silence() {
    for (const loop of this.loops.values()) {
      loop.level = 0;
      loop.target = 0;
      if (loop.playing) {
        loop.playing = false;
        loop.player.pause();
      }
    }
  }

  dispose() {
    for (const loop of this.loops.values()) loop.player.remove();
    for (const voices of this.shots.values()) voices.players.forEach((p) => p.remove());
    this.loops.clear();
    this.shots.clear();
  }
}

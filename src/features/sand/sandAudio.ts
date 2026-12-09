import { AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';

/**
 * The sand tray's sound: looping friction textures that swell with finger
 * speed and fade when it stops, plus a one-shot thump when things land.
 * Sounds are synthesised by scripts/generate-sand-sounds.mjs.
 *
 * Call `drive()` whenever a sound should be heard (every move event is fine)
 * and `update()` once per animation frame; loops fade out on their own once
 * they are no longer driven.
 */

export type LoopId = 'fine' | 'medium' | 'coarse' | 'wet' | 'pour' | 'water';

const LOOP_SOURCES: Record<LoopId, number> = {
  fine: require('../../../assets/sounds/sand-fine.wav'),
  medium: require('../../../assets/sounds/sand-medium.wav'),
  coarse: require('../../../assets/sounds/sand-coarse.wav'),
  wet: require('../../../assets/sounds/sand-wet.wav'),
  pour: require('../../../assets/sounds/sand-pour.wav'),
  water: require('../../../assets/sounds/water.wav'),
};
const THUD_SOURCE: number = require('../../../assets/sounds/thud.wav');

/** A loop keeps playing this long after its last drive() before fading. */
const HOLD_MS = 90;
/** Fraction of the remaining distance to the target volume covered per frame. */
const FADE = 0.2;
const THUD_VOICES = 3;

type Loop = { player: AudioPlayer; level: number; target: number; drivenAt: number; playing: boolean };

export class SandAudio {
  private loops = new Map<LoopId, Loop>();
  private thuds: AudioPlayer[] = [];
  private nextThud = 0;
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
    loop.target = Math.min(1, Math.max(0, level));
    loop.drivenAt = now;
  }

  /** Something landed in the sand. */
  thud(volume: number) {
    if (!this.enabled) return;
    this.start();
    if (this.thuds.length < THUD_VOICES) this.thuds.push(createAudioPlayer(THUD_SOURCE));
    const player = this.thuds[this.nextThud % this.thuds.length];
    this.nextThud++;
    player.volume = Math.min(1, Math.max(0.05, volume));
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
        if (Math.abs(loop.player.volume - loop.level) > 0.015) loop.player.volume = loop.level;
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
    for (const player of this.thuds) player.remove();
    this.loops.clear();
    this.thuds = [];
  }
}

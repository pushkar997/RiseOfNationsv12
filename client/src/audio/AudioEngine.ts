import type { AgeIndex, NationId } from '../../../shared/types';
import { NATIONS } from '../../../shared/gameData';
import { ageToMusicEra, OPTIONAL_MUSIC_MANIFEST, OptionalMusicLoader, type MusicEra, type MusicMood } from './musicLoader';

export type SfxEvent =
  | 'ui_click'
  | 'unit_select'
  | 'move_order'
  | 'attack_order'
  | 'escort_order'
  | 'rally_order'
  | 'carrier_launch'
  | 'start_rotor'
  | 'start_engine'
  | 'start_sail'
  | 'build_start'
  | 'build_hammer'
  | 'build_complete'
  | 'caravan_income'
  | 'tech_complete'
  | 'age_up'
  | 'melee_hit'
  | 'arrow_shot'
  | 'musket_shot'
  | 'cannon_boom'
  | 'building_destroy'
  | 'city_alarm'
  | 'missile_launch'
  | 'machine_gun'
  | 'flak_burst'
  | 'jet_flyby'
  | 'bomb_explosion'
  | 'nuke_detonation';

const STORAGE_KEY = 'eod_audio_settings_v1';

export interface AudioSettingsState {
  muted: boolean;
  musicVolume: number; // 0..1
  sfxVolume: number;   // 0..1
}

function loadSettings(): AudioSettingsState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<AudioSettingsState>;
      return {
        muted: Boolean(p.muted),
        musicVolume: typeof p.musicVolume === 'number' ? Math.max(0, Math.min(1, p.musicVolume)) : 0.45,
        sfxVolume: typeof p.sfxVolume === 'number' ? Math.max(0, Math.min(1, p.sfxVolume)) : 0.65,
      };
    }
  } catch {
    // ignore
  }
  return { muted: false, musicVolume: 0.45, sfxVolume: 0.65 };
}

// Grand, traditional era-authentic musical profiles ("developing times, rising times")
interface EraMusicProfile {
  stepMs: number;
  droneFreq: number;
  droneCutoff: number;
  melody: number[];
  bass: number[];
  chords: number[][]; // warm sustained choir/string chord voicings per era
  timbreOverride?: 'lyre' | 'oud' | 'brass' | 'flute';
  percussionDensity: number;
  brassPad: boolean;
  reverbWet: number;
}

const ERA_PROFILES: EraMusicProfile[] = [
  // 0: Ancient — open modal lyre/oud & deep temple drone in D Dorian
  {
    stepMs: 360, droneFreq: 73.42, droneCutoff: 190,
    melody: [293.66, 329.63, 392.0, 440.0, 587.33, 440.0, 392.0],
    bass: [73.42, 73.42, 110.0, 98.0],
    chords: [[146.83, 220.0, 293.66], [130.81, 196.0, 261.63], [146.83, 220.0, 349.23], [110.0, 164.81, 220.0]],
    percussionDensity: 0.25, brassPad: false, reverbWet: 0.34,
  },
  // 1: Classical — noble Hellenic/Roman fifths & warm strings
  {
    stepMs: 320, droneFreq: 73.42, droneCutoff: 220,
    melody: [293.66, 349.23, 440.0, 493.88, 587.33, 523.25, 440.0],
    bass: [146.83, 130.81, 146.83, 110.0],
    chords: [[146.83, 220.0, 349.23], [130.81, 196.0, 329.63], [116.54, 174.61, 293.66], [110.0, 164.81, 261.63]],
    percussionDensity: 0.35, brassPad: true, reverbWet: 0.36,
  },
  // 2: Medieval — cathedral fifths, frame drum & regal horn calls
  {
    stepMs: 295, droneFreq: 82.41, droneCutoff: 250,
    melody: [329.63, 392.0, 440.0, 493.88, 587.33, 659.25, 493.88],
    bass: [164.81, 146.83, 130.81, 146.83],
    chords: [[164.81, 246.94, 329.63], [146.83, 220.0, 293.66], [130.81, 196.0, 261.63], [146.83, 220.0, 329.63]],
    percussionDensity: 0.5, brassPad: true, reverbWet: 0.4,
  },
  // 3: Gunpowder — martial rising brass fanfare & deep timpani
  {
    stepMs: 270, droneFreq: 87.31, droneCutoff: 280,
    melody: [349.23, 440.0, 523.25, 587.33, 659.25, 587.33],
    bass: [174.61, 164.81, 146.83, 130.81],
    chords: [[174.61, 261.63, 349.23], [164.81, 246.94, 329.63], [146.83, 220.0, 349.23], [130.81, 196.0, 329.63]],
    timbreOverride: 'brass', percussionDensity: 0.65, brassPad: true, reverbWet: 0.35,
  },
  // 4: Enlightenment — regal baroque harmony & court horns
  {
    stepMs: 250, droneFreq: 98.0, droneCutoff: 300,
    melody: [392.0, 440.0, 493.88, 587.33, 659.25, 783.99, 659.25],
    bass: [196.0, 146.83, 164.81, 130.81],
    chords: [[196.0, 246.94, 293.66, 392.0], [146.83, 220.0, 293.66], [164.81, 246.94, 329.63], [130.81, 196.0, 261.63]],
    percussionDensity: 0.65, brassPad: true, reverbWet: 0.36,
  },
  // 5: Industrial — grand iron march, bold brass & driving drums
  {
    stepMs: 230, droneFreq: 73.42, droneCutoff: 330,
    melody: [293.66, 349.23, 440.0, 523.25, 587.33, 698.46, 523.25],
    bass: [146.83, 146.83, 130.81, 164.81],
    chords: [[146.83, 220.0, 293.66], [130.81, 196.0, 293.66], [116.54, 174.61, 261.63], [164.81, 220.0, 329.63]],
    timbreOverride: 'brass', percussionDensity: 0.85, brassPad: true, reverbWet: 0.3,
  },
  // 6: Modern — sweeping cinematic minor orchestral chords
  {
    stepMs: 214, droneFreq: 65.41, droneCutoff: 360,
    melody: [261.63, 311.13, 392.0, 466.16, 523.25, 622.25, 523.25],
    bass: [130.81, 130.81, 116.54, 155.56],
    chords: [[130.81, 196.0, 311.13], [116.54, 174.61, 293.66], [103.83, 155.56, 261.63], [155.56, 233.08, 311.13]],
    timbreOverride: 'brass', percussionDensity: 0.92, brassPad: true, reverbWet: 0.34,
  },
  // 7: Information — heroic high-horizon orchestral climax
  {
    stepMs: 200, droneFreq: 65.41, droneCutoff: 410,
    melody: [261.63, 329.63, 392.0, 493.88, 523.25, 659.25, 783.99],
    bass: [130.81, 146.83, 164.81, 196.0],
    chords: [[130.81, 196.0, 329.63], [146.83, 220.0, 349.23], [164.81, 246.94, 392.0], [196.0, 293.66, 392.0]],
    timbreOverride: 'brass', percussionDensity: 1.0, brassPad: true, reverbWet: 0.38,
  },
];

const URGENT_STRINGS = [220.0, 233.08, 220.0, 196.0];

interface ActiveExternalTrack {
  source: AudioBufferSourceNode;
  gain: GainNode;
  mood: MusicMood;
  trackKey: string;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private peaceGain: GainNode | null = null;
  private warGain: GainNode | null = null;
  private alertGain: GainNode | null = null;
  private hallSend: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private brownBuffer: AudioBuffer | null = null;
  private caravanLoopBuffer: AudioBuffer | null = null;
  private caravanLoopSource: AudioBufferSourceNode | null = null;
  private caravanLoopGain: GainNode | null = null;
  private movingCaravanCount = 0;

  private unlocked = false;
  private settings: AudioSettingsState = loadSettings();
  private mood: MusicMood = 'PEACE_START';
  private nation: NationId = 'aurelia';
  private age: AgeIndex = 0;
  private musicTimer: number | null = null;
  private stepIdx = 0;
  private activeSfxCount = 0;
  private maxPolyphony = 14;
  private lastCaravanAt = 0;
  private lastAlarmAt = 0;
  private lastHammerAt = 0;
  private lastSfxByKind = new Map<SfxEvent, number>();
  private droneOsc: OscillatorNode | null = null;
  private droneFilter: BiquadFilterNode | null = null;
  private moodHoldUntil = 0;
  private warDecayTimer: number | null = null;
  private optionalMusic = new OptionalMusicLoader();
  private externalTrack: ActiveExternalTrack | null = null;
  private externalLoadStarted = false;

  getSettings(): AudioSettingsState {
    return { ...this.settings };
  }

  getMood(): MusicMood {
    return this.mood;
  }

  setNation(nation: NationId) {
    this.nation = nation;
  }

  setAge(age: AgeIndex) {
    if (this.age === age) return;
    const prevEra = ageToMusicEra(this.age);
    this.age = age;
    const nextEra = ageToMusicEra(age);
    const profile = ERA_PROFILES[age] ?? ERA_PROFILES[0];
    if (this.ctx && this.droneOsc && this.droneFilter) {
      const t = this.ctx.currentTime;
      this.droneOsc.frequency.setTargetAtTime(profile.droneFreq, t, 1.2);
      this.droneFilter.frequency.setTargetAtTime(profile.droneCutoff, t, 1.2);
    }
    if (this.unlocked) {
      this.startMusicSequencer();
      if (prevEra !== nextEra) {
        this.applyMoodMusic(this.mood);
      }
    }
  }

  updateSettings(patch: Partial<AudioSettingsState>) {
    this.settings = { ...this.settings, ...patch };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore
    }
    this.applyGains();
  }

  toggleMute(): boolean {
    this.updateSettings({ muted: !this.settings.muted });
    return this.settings.muted;
  }

  unlock() {
    if (this.unlocked) {
      if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.musicGain = this.ctx.createGain();
    this.sfxGain = this.ctx.createGain();
    this.peaceGain = this.ctx.createGain();
    this.warGain = this.ctx.createGain();
    this.alertGain = this.ctx.createGain();

    this.peaceGain.gain.value = 1;
    this.warGain.gain.value = 0.0001;
    this.alertGain.gain.value = 0.0001;

    this.peaceGain.connect(this.musicGain);
    this.warGain.connect(this.musicGain);
    this.alertGain.connect(this.musicGain);
    // Gentle hall-delay bus for ceremonial space without heavy convolution buffers
    const hallDelay = this.ctx.createDelay(1.0);
    hallDelay.delayTime.value = 0.28;
    const hallFeedback = this.ctx.createGain();
    hallFeedback.gain.value = 0.32;
    const hallFilter = this.ctx.createBiquadFilter();
    hallFilter.type = 'lowpass';
    hallFilter.frequency.value = 1400;
    this.hallSend = this.ctx.createGain();
    this.hallSend.gain.value = 0.35;
    this.hallSend.connect(hallDelay);
    hallDelay.connect(hallFilter);
    hallFilter.connect(hallFeedback);
    hallFeedback.connect(hallDelay);
    hallFilter.connect(this.musicGain);
    this.peaceGain.connect(this.hallSend);
    this.warGain.connect(this.hallSend);
    this.musicGain.connect(this.masterGain);
    this.sfxGain.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    // Pre-build reusable noise buffers
    const sr = this.ctx.sampleRate;
    const white = this.ctx.createBuffer(1, sr * 1.0, sr);
    const wd = white.getChannelData(0);
    for (let i = 0; i < wd.length; i++) wd[i] = Math.random() * 2 - 1;
    this.noiseBuffer = white;

    const brown = this.ctx.createBuffer(1, sr * 1.2, sr);
    const bd = brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bd.length; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.04 * w) / 1.04;
      bd[i] = last * 3.0;
    }
    this.brownBuffer = brown;
    this.caravanLoopBuffer = this.createCaravanLoopBuffer();

    this.applyGains();
    this.startDrone();
    this.startMusicSequencer();
    this.unlocked = true;
    this.applyMoodMusic(this.mood);
    this.preloadExternalMusic();
    this.syncCaravanLoop();
  }

  setCaravanMovingCount(count: number) {
    const nextCount = Math.max(0, Math.floor(count));
    if (nextCount === this.movingCaravanCount) return;
    this.movingCaravanCount = nextCount;
    this.syncCaravanLoop();
  }

  private createCaravanLoopBuffer(): AudioBuffer | null {
    if (!this.ctx) return null;
    const duration = 2.4;
    const sampleRate = this.ctx.sampleRate;
    const sampleCount = Math.floor(sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, sampleCount, sampleRate);
    const samples = buffer.getChannelData(0);
    let lowNoise = 0;
    for (let i = 0; i < sampleCount; i++) {
      const time = i / sampleRate;
      const whiteNoise = Math.random() * 2 - 1;
      lowNoise += (whiteNoise - lowNoise) * 0.018;
      const wheelRumble = Math.sin(time * Math.PI * 2 * 1.25) * 0.03 + Math.sin(time * Math.PI * 2 * 2.5) * 0.012;
      let clop = 0;
      for (let beat = 0; beat < 4; beat++) {
        const age = time - (0.3 + beat * 0.6);
        if (age >= 0 && age < 0.075) {
          const envelope = Math.exp(-age * 56);
          clop += (Math.sin(age * Math.PI * 2 * 190) * 0.7 + (Math.random() * 2 - 1) * 0.28) * envelope;
        }
      }
      samples[i] = lowNoise * 0.16 + wheelRumble + clop * 0.1;
    }
    return buffer;
  }

  private syncCaravanLoop() {
    if (!this.unlocked || !this.ctx || !this.sfxGain || !this.caravanLoopBuffer) return;
    const now = this.ctx.currentTime;
    if (this.movingCaravanCount > 0) {
      const targetGain = Math.min(0.16, 0.075 + Math.min(4, this.movingCaravanCount - 1) * 0.018);
      if (this.caravanLoopSource && this.caravanLoopGain) {
        this.caravanLoopGain.gain.setTargetAtTime(targetGain, now, 0.25);
        return;
      }
      const source = this.ctx.createBufferSource();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      source.buffer = this.caravanLoopBuffer;
      source.loop = true;
      filter.type = 'lowpass';
      filter.frequency.value = 1500;
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(targetGain, now + 0.45);
      source.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      source.onended = () => {
        if (this.caravanLoopSource === source) {
          this.caravanLoopSource = null;
          this.caravanLoopGain = null;
        }
      };
      source.start(now);
      this.caravanLoopSource = source;
      this.caravanLoopGain = gain;
      return;
    }

    const source = this.caravanLoopSource;
    const gain = this.caravanLoopGain;
    if (!source || !gain) return;
    gain.gain.cancelAndHoldAtTime(now);
    gain.gain.linearRampToValueAtTime(0.0001, now + 0.5);
    this.caravanLoopSource = null;
    this.caravanLoopGain = null;
    try {
      source.stop(now + 0.55);
    } catch {
      // The loop may already be stopping.
    }
  }

  private applyGains() {
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.setTargetAtTime(this.settings.muted ? 0 : 1, now, 0.04);
    this.musicGain.gain.setTargetAtTime(this.settings.musicVolume * 0.4, now, 0.08);
    this.sfxGain.gain.setTargetAtTime(this.settings.sfxVolume * 0.7, now, 0.04);
  }

  private startDrone() {
    if (!this.ctx || !this.peaceGain || this.droneOsc) return;
    const profile = ERA_PROFILES[this.age] ?? ERA_PROFILES[0];
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.value = profile.droneFreq;
    filter.type = 'lowpass';
    filter.frequency.value = profile.droneCutoff;
    g.gain.value = 0.09;
    osc.connect(filter);
    filter.connect(g);
    g.connect(this.peaceGain);
    osc.start();
    this.droneOsc = osc;
    this.droneFilter = filter;
  }

  setMood(nextMood: MusicMood, holdSeconds = 0) {
    const nowMs = performance.now();
    if (this.mood === 'VICTORY' || this.mood === 'DEFEAT') {
      if (nextMood !== 'PEACE_START') return;
    }
    if (nextMood !== 'VICTORY' && nextMood !== 'DEFEAT' && nextMood !== 'UNDER_ATTACK' && nowMs < this.moodHoldUntil) {
      return;
    }
    if (nextMood === 'WAR_ATTACK' || nextMood === 'UNDER_ATTACK') {
      const decaySec = Math.max(9, Math.min(13, holdSeconds || 11));
      this.moodHoldUntil = nowMs + decaySec * 1000;
      if (this.warDecayTimer !== null) window.clearTimeout(this.warDecayTimer);
      this.warDecayTimer = window.setTimeout(() => {
        this.warDecayTimer = null;
        if (this.mood === 'WAR_ATTACK' || this.mood === 'UNDER_ATTACK') {
          this.moodHoldUntil = 0;
          this.setMood('PEACE_START');
        }
      }, decaySec * 1000 + 80);
    } else {
      if (this.warDecayTimer !== null) {
        window.clearTimeout(this.warDecayTimer);
        this.warDecayTimer = null;
      }
      if (holdSeconds > 0) this.moodHoldUntil = nowMs + holdSeconds * 1000;
    }
    if (this.mood === nextMood) return;
    this.mood = nextMood;

    this.applyMoodMusic(nextMood);
  }

  private applyMoodMusic(mood: MusicMood) {
    if (!this.ctx || !this.peaceGain || !this.warGain || !this.alertGain) return;
    const t = this.ctx.currentTime;
    const era = ageToMusicEra(this.age);

    // For WAR_ATTACK and UNDER_ATTACK, keep the calm peace bed softly underneath and layer
    // light rhythmic war drums instead of heavy blaring war/alarm loops.
    if (mood === 'PEACE_START') {
      const trackKey = this.optionalMusic.getTrackKey(mood, era);
      const buffer = this.optionalMusic.getBuffer(mood, era);
      if (buffer && trackKey) {
        this.startExternalTrack(mood, trackKey, era, buffer, t);
        this.fadeProceduralLayers(t);
        return;
      }
      this.fadeExternalTrack(t);
      this.peaceGain.gain.setTargetAtTime(1.0, t, 0.9);
      this.warGain.gain.setTargetAtTime(0.0001, t, 0.9);
      this.alertGain.gain.setTargetAtTime(0.0001, t, 0.8);
    } else if (mood === 'WAR_ATTACK') {
      if (this.externalTrack) {
        this.externalTrack.gain.gain.setTargetAtTime(0.5, t, 0.8);
      }
      this.peaceGain.gain.setTargetAtTime(this.externalTrack ? 0.0001 : 0.6, t, 0.8);
      this.warGain.gain.setTargetAtTime(0.36, t, 0.7);
      this.alertGain.gain.setTargetAtTime(0.0001, t, 0.5);
    } else if (mood === 'UNDER_ATTACK') {
      if (this.externalTrack) {
        this.externalTrack.gain.gain.setTargetAtTime(0.42, t, 0.6);
      }
      this.peaceGain.gain.setTargetAtTime(this.externalTrack ? 0.0001 : 0.5, t, 0.6);
      this.warGain.gain.setTargetAtTime(0.42, t, 0.5);
      this.alertGain.gain.setTargetAtTime(0.16, t, 0.4);
    } else {
      this.peaceGain.gain.setTargetAtTime(0.0001, t, 0.4);
      this.warGain.gain.setTargetAtTime(0.0001, t, 0.4);
      this.alertGain.gain.setTargetAtTime(0.0001, t, 0.4);
      this.playEndFanfare(mood === 'VICTORY');
    }
  }

  private preloadExternalMusic() {
    if (!this.ctx || this.externalLoadStarted) return;
    this.externalLoadStarted = true;
    const context = this.ctx;
    const tryActivateCurrentTrack = () => {
      if (this.ctx !== context || !this.unlocked) return;
      const era = ageToMusicEra(this.age);
      const trackKey = this.optionalMusic.getTrackKey(this.mood, era);
      const buffer = this.optionalMusic.getBuffer(this.mood, era);
      if (buffer && trackKey && this.externalTrack?.trackKey !== trackKey) {
        const t = context.currentTime;
        this.startExternalTrack(this.mood, trackKey, era, buffer, t);
        this.fadeProceduralLayers(t);
      }
    };
    void this.optionalMusic.preload(context, OPTIONAL_MUSIC_MANIFEST, tryActivateCurrentTrack).then(tryActivateCurrentTrack);
  }

  private startExternalTrack(mood: MusicMood, trackKey: string, era: MusicEra, buffer: AudioBuffer, now: number) {
    if (!this.ctx || !this.musicGain || this.externalTrack?.trackKey === trackKey) return;
    this.fadeExternalTrack(now);
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    source.buffer = buffer;
    source.loop = this.optionalMusic.getLoop(mood, era);
    const targetGain = mood === 'UNDER_ATTACK' ? 0.42 : mood === 'WAR_ATTACK' ? 0.55 : 1;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(targetGain, now + 2.5);
    source.connect(gain);
    gain.connect(this.musicGain);
    source.start(now);
    this.externalTrack = { source, gain, mood, trackKey };
  }

  private fadeExternalTrack(now: number) {
    const track = this.externalTrack;
    if (!track) return;
    track.gain.gain.cancelAndHoldAtTime(now);
    track.gain.gain.linearRampToValueAtTime(0.0001, now + 2.5);
    try {
      track.source.stop(now + 2.55);
    } catch {
      // The source may already have completed.
    }
    this.externalTrack = null;
  }

  private fadeProceduralLayers(now: number) {
    if (!this.peaceGain || !this.warGain || !this.alertGain) return;
    for (const gain of [this.peaceGain, this.warGain, this.alertGain]) {
      gain.gain.cancelAndHoldAtTime(now);
      gain.gain.linearRampToValueAtTime(0.0001, now + 2.5);
    }
  }

  private startMusicSequencer() {
    if (this.musicTimer) window.clearInterval(this.musicTimer);
    const profile = ERA_PROFILES[this.age] ?? ERA_PROFILES[0];
    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || this.ctx.state !== 'running' || this.settings.muted) return;
      if (this.externalTrack?.mood === this.mood && this.mood === 'PEACE_START') return;
      if (this.mood === 'VICTORY' || this.mood === 'DEFEAT') return;

      const s = this.stepIdx++;
      const now = this.ctx.currentTime;
      const activeProfile = ERA_PROFILES[this.age] ?? ERA_PROFILES[0];
      const timbre = activeProfile.timbreOverride ?? NATIONS[this.nation]?.timbre ?? 'lyre';

      // Update hall ambience wetness per era
      if (this.hallSend) {
        this.hallSend.gain.setTargetAtTime(activeProfile.reverbWet, now, 0.8);
      }

      // Rising era layer: layered ceremonial chords + traditional melody + era drums
      if (this.peaceGain) {
        if (s % 8 === 0 && activeProfile.chords.length > 0) {
          const chordIdx = Math.floor(s / 8) % activeProfile.chords.length;
          const chord = activeProfile.chords[chordIdx];
          const chordDur = (activeProfile.stepMs * 8) / 1000 * 1.15;
          chord.forEach((freq, idx) => {
            const type: OscillatorType = activeProfile.brassPad && idx === 0 ? 'sawtooth' : 'triangle';
            this.musicTone(freq, freq, chordDur, type, activeProfile.brassPad ? 0.042 : 0.036, now + idx * 0.025, this.peaceGain!, 580 + this.age * 80);
          });
        }
        if (s % 3 === 0 && Math.random() < (this.age >= 3 ? 0.84 : 0.72)) {
          const freq = activeProfile.melody[(s * 2 + Math.floor(Math.random() * 2)) % activeProfile.melody.length];
          this.playNationPluck(freq, now, timbre, this.peaceGain, this.age >= 5 ? 0.19 : 0.16);
        }
        if (s % 4 === 0 && Math.random() < activeProfile.percussionDensity * 0.75) {
          this.playDrum(this.age >= 5 ? 64 : 82, now, this.peaceGain, 0.11 + this.age * 0.012);
        }
        if (activeProfile.brassPad && s % 16 === 0) {
          const root = activeProfile.bass[0];
          this.musicTone(root * 2, root * 2, 1.5, 'sawtooth', 0.055, now, this.peaceGain, 640 + this.age * 60);
          this.musicTone(root * 3, root * 3, 1.4, 'sawtooth', 0.04, now + 0.05, this.peaceGain, 740 + this.age * 60);
        }
      }

      // WAR layer: light, rhythmic frame/taiko war drums (no heavy chaos bass)
      if (this.warGain && (this.mood === 'WAR_ATTACK' || this.mood === 'UNDER_ATTACK')) {
        if (s % 4 === 0) {
          this.playDrum(86, now, this.warGain, 0.18);
        } else if (s % 4 === 2) {
          this.playDrum(118, now, this.warGain, 0.11);
        } else if (s % 8 === 7) {
          this.playDrum(132, now, this.warGain, 0.08);
        }
      }

      // UNDER_ATTACK layer: subtle double-tap drum accent instead of harsh alarm strings
      if (this.alertGain && this.mood === 'UNDER_ATTACK') {
        if (s % 8 === 0) {
          this.playDrum(74, now, this.alertGain, 0.16);
          this.playDrum(98, now + 0.14, this.alertGain, 0.11);
        }
      }
    }, profile.stepMs);
  }

  private musicTone(
    f0: number,
    f1: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    t: number,
    dest: AudioNode,
    lpFreq?: number,
  ) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.18);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (lpFreq) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lpFreq;
      osc.connect(f);
      f.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private playNationPluck(freq: number, t: number, timbre: 'lyre' | 'oud' | 'brass' | 'flute', dest: AudioNode, vol: number) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = timbre === 'brass' ? 'sawtooth' : timbre === 'flute' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(timbre === 'flute' ? 1200 : timbre === 'brass' ? 780 : 1800, t);
    filter.frequency.exponentialRampToValueAtTime(320, t + 1.1);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + (timbre === 'flute' ? 0.08 : 0.015));
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    osc.connect(filter);
    filter.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 1.35);
  }

  private playDrum(freq: number, t: number, dest: AudioNode, vol: number) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * 1.4, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.45, t + 0.16);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  private playBassNote(freq: number, t: number, dest: AudioNode, vol: number) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(freq, t);
    filter.type = 'lowpass';
    filter.frequency.value = 360;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36);
    osc.connect(filter);
    filter.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.38);
  }

  private playStaccatoString(freq: number, t: number, dest: AudioNode, vol: number) {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 950;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
    osc.connect(f);
    f.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.16);
  }

  private playEndFanfare(victory: boolean) {
    if (!this.ctx || !this.musicGain) return;
    const t = this.ctx.currentTime;
    const chord = victory ? [293.66, 369.99, 440, 587.33] : [220, 261.63, 329.63, 196];
    chord.forEach((freq, idx) => {
      const osc = this.ctx!.createOscillator();
      const filter = this.ctx!.createBiquadFilter();
      const g = this.ctx!.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, t + idx * 0.14);
      filter.type = 'lowpass';
      filter.frequency.value = victory ? 1600 : 650;
      g.gain.setValueAtTime(0.0001, t + idx * 0.14);
      g.gain.linearRampToValueAtTime(0.2, t + idx * 0.14 + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 4.8);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.musicGain!);
      osc.start(t + idx * 0.14);
      osc.stop(t + 5.0);
    });
  }

  // ===== Procedural SFX with +/-6% pitch variation & polyphony limit =====
  play(kind: SfxEvent) {
    if (!this.unlocked || !this.ctx || !this.sfxGain || this.settings.muted) return;
    if (this.ctx.state !== 'running') return;

    const nowMs = performance.now();
    // Per-event throttling so large battles never clip
    if (kind === 'caravan_income' && nowMs - this.lastCaravanAt < 4000) return;
    if (kind === 'city_alarm' && nowMs - this.lastAlarmAt < 15000) return;
    if (kind === 'build_hammer' && nowMs - this.lastHammerAt < 460) return;
    const last = this.lastSfxByKind.get(kind) ?? 0;
    const minGap =
      kind === 'start_rotor' || kind === 'start_engine' || kind === 'start_sail'
        ? 3500
        : kind === 'melee_hit' || kind === 'arrow_shot'
        ? 95
        : kind === 'musket_shot'
        ? 85
        : kind === 'cannon_boom'
        ? 160
        : 40;
    if (nowMs - last < minGap) return;
    if (this.activeSfxCount >= this.maxPolyphony) return;

    this.lastSfxByKind.set(kind, nowMs);
    if (kind === 'caravan_income') this.lastCaravanAt = nowMs;
    if (kind === 'build_hammer') this.lastHammerAt = nowMs;
    if (kind === 'city_alarm') {
      this.lastAlarmAt = nowMs;
      this.setMood('UNDER_ATTACK', 18);
    }

    const t = this.ctx.currentTime;
    const pitch = 0.94 + Math.random() * 0.12; // +/-6%
    this.activeSfxCount++;
    window.setTimeout(() => {
      this.activeSfxCount = Math.max(0, this.activeSfxCount - 1);
    }, 350);

    switch (kind) {
      case 'ui_click':
        this.tone(520 * pitch, 340 * pitch, 0.055, 'triangle', 0.22, t);
        break;
      case 'unit_select':
        this.tone(680 * pitch, 820 * pitch, 0.065, 'sine', 0.2, t);
        break;
      case 'move_order':
        this.tone(420 * pitch, 540 * pitch, 0.075, 'triangle', 0.18, t);
        break;
      case 'attack_order':
        this.tone(250 * pitch, 145 * pitch, 0.11, 'sawtooth', 0.2, t);
        this.noise(0.07, 1300 * pitch, 'bandpass', 0.14, t);
        break;
      case 'escort_order':
        this.tone(520 * pitch, 580 * pitch, 0.06, 'sine', 0.15, t);
        this.tone(660 * pitch, 720 * pitch, 0.07, 'sine', 0.14, t + 0.065);
        break;
      case 'rally_order':
        this.tone(392 * pitch, 587 * pitch, 0.08, 'triangle', 0.16, t);
        this.tone(784 * pitch, 740 * pitch, 0.09, 'sine', 0.11, t + 0.06);
        break;
      case 'carrier_launch':
        this.noise(0.22, 950 * pitch, 'bandpass', 0.16, t);
        this.tone(220 * pitch, 520 * pitch, 0.2, 'sawtooth', 0.09, t);
        break;
      case 'start_rotor':
        // Faint, brief helicopter rotor chop startup (never constant)
        for (let i = 0; i < 4; i++) {
          this.noise(0.032, 340 + i * 55, 'bandpass', 0.075, t + i * 0.055);
        }
        this.tone(92 * pitch, 118 * pitch, 0.2, 'triangle', 0.055, t);
        break;
      case 'start_engine':
        // Faint, brief engine hum startup for planes/tanks/vehicles
        this.tone(88 * pitch, 132 * pitch, 0.18, 'sawtooth', 0.05, t);
        this.noise(0.14, 520 * pitch, 'bandpass', 0.055, t + 0.02);
        break;
      case 'start_sail':
        // Faint sail snap / water rush when ship gets underway
        this.noise(0.16, 780 * pitch, 'bandpass', 0.065, t);
        this.tone(180 * pitch, 135 * pitch, 0.1, 'sine', 0.04, t);
        break;
      case 'build_start':
        this.tone(190 * pitch, 120 * pitch, 0.09, 'square', 0.16, t);
        this.tone(360 * pitch, 210 * pitch, 0.07, 'triangle', 0.18, t + 0.05);
        break;
      case 'build_hammer': {
        // Procedural "took-took-took" hammering & tool clatter (+ light machinery in Industrial+)
        const hits = this.age >= 5 ? 3 : 2;
        for (let i = 0; i < hits; i++) {
          const dt = i * (this.age >= 5 ? 0.12 : 0.155) + Math.random() * 0.025;
          const hp = 0.9 + Math.random() * 0.22;
          this.tone((this.age >= 5 ? 410 : 280) * hp, 115 * hp, 0.048, 'triangle', 0.14, t + dt);
          this.noise(0.04, (this.age >= 5 ? 2400 : 1450) * hp, 'bandpass', 0.12, t + dt);
        }
        break;
      }
      case 'build_complete': {
        // Subtle, understated warm chime (short ~0.35s)
        this.tone(110 * pitch, 86 * pitch, 0.09, 'sine', 0.04, t, 240);
        this.orchChime(392.0 * pitch, 0.26, 0.045, t, 1400);         // G4
        this.orchChime(493.88 * pitch, 0.28, 0.04, t + 0.045, 1500); // B4
        this.orchChime(587.33 * pitch, 0.34, 0.055, t + 0.09, 1700); // D5
        break;
      }
      case 'caravan_income':
        this.orchChime(1046.5 * pitch, 0.13, 0.035, t, 2200);
        this.orchChime(1318.5 * pitch, 0.17, 0.035, t + 0.055, 2400);
        break;
      case 'tech_complete': {
        // Subtle 4-note harp chime (no brass swell, ~0.48s)
        const notes = [293.66, 369.99, 440.0, 587.33];
        notes.forEach((freq, i) => {
          const dt = i * 0.055;
          const dur = i === notes.length - 1 ? 0.42 : 0.26;
          const vol = i === notes.length - 1 ? 0.055 : 0.04;
          this.orchChime(freq, dur, vol, t + dt, 1650 + i * 100);
        });
        break;
      }
      case 'age_up': {
        // Understated warm horn triad + soft chime (~0.75s)
        this.tone(110, 82, 0.16, 'sine', 0.05, t, 240);
        this.orchBrass(293.66, 0.42, 0.045, t, 900);          // D4
        this.orchBrass(369.99, 0.55, 0.045, t + 0.12, 1000);  // F#4
        this.orchBrass(440.0, 0.65, 0.05, t + 0.22, 1100);    // A4
        this.orchChime(587.33, 0.62, 0.055, t + 0.24, 1800);  // D5 soft bell
        break;
      }
      case 'melee_hit':
        this.noise(0.06, 2200 * pitch, 'highpass', 0.14, t);
        this.tone(280 * pitch, 120 * pitch, 0.06, 'triangle', 0.12, t);
        break;
      case 'arrow_shot':
        this.noise(0.09, 1700 * pitch, 'bandpass', 0.15, t);
        break;
      case 'musket_shot':
        this.noise(0.11, 900 * pitch, 'lowpass', 0.26, t);
        this.tone(180 * pitch, 65 * pitch, 0.09, 'sawtooth', 0.16, t);
        break;
      case 'cannon_boom':
        this.tone(135 * pitch, 34 * pitch, 0.42, 'sine', 0.4, t);
        this.brownNoise(0.45, 0.36, t);
        break;
      case 'building_destroy':
        this.brownNoise(0.7, 0.42, t);
        this.tone(95 * pitch, 28, 0.55, 'sawtooth', 0.26, t, 320);
        break;
      case 'city_alarm':
        this.tone(420, 310, 0.28, 'sawtooth', 0.22, t, 900);
        this.tone(420, 310, 0.28, 'sawtooth', 0.22, t + 0.38, 900);
        break;
      case 'missile_launch':
        this.tone(220, 980, 0.85, 'sawtooth', 0.2, t, 1800);
        this.brownNoise(0.85, 0.24, t);
        break;
      case 'machine_gun':
        // Rapid 4-round staccato filtered burst
        for (let i = 0; i < 4; i++) {
          const bt = t + i * 0.055;
          const bp = pitch * (0.96 + (i % 2) * 0.06);
          this.noise(0.042, 1950 * bp, 'bandpass', 0.22, bt);
          this.tone(240 * bp, 85 * bp, 0.04, 'sawtooth', 0.14, bt, 1100);
        }
        break;
      case 'flak_burst':
        // Sharp metallic anti-air airburst pop + shrapnel crackle
        this.noise(0.075, 2800 * pitch, 'bandpass', 0.28, t);
        this.tone(520 * pitch, 140 * pitch, 0.09, 'square', 0.14, t, 1400);
        this.brownNoise(0.22, 0.18, t + 0.02);
        this.noise(0.18, 1900 * pitch, 'highpass', 0.13, t + 0.055);
        break;
      case 'jet_flyby':
        // Doppler-swept filtered jet roar + subtle turbine whine
        this.sweptNoise(0.85, 420 * pitch, 1650 * pitch, 280 * pitch, 0.24, t);
        this.tone(620 * pitch, 240 * pitch, 0.75, 'sawtooth', 0.075, t, 1400);
        break;
      case 'bomb_explosion':
        // Brief whistle into deep low-pass impact thump & debris rumble
        this.tone(640 * pitch, 210 * pitch, 0.1, 'sine', 0.07, t);
        this.tone(125 * pitch, 28, 0.55, 'sine', 0.44, t + 0.05);
        this.brownNoise(0.68, 0.42, t + 0.05);
        this.noise(0.32, 650 * pitch, 'lowpass', 0.24, t + 0.07);
        break;
      case 'nuke_detonation':
        // Blinding flash crack, massive sub-bass shockwave, and prolonged rolling blast
        this.noise(0.16, 1200, 'bandpass', 0.36, t);
        this.tone(92, 22, 1.4, 'sine', 0.55, t);
        this.tone(64, 20, 1.8, 'triangle', 0.38, t + 0.04, 260);
        this.brownNoise(2.2, 0.52, t + 0.05);
        this.brownNoise(1.6, 0.34, t + 0.55);
        break;
    }
  }

  /** Warm orchestral harp/celesta chime note with soft attack, octave harmonic, and low-pass bloom. */
  private orchChime(freq: number, dur: number, vol: number, start: number, cutoff = 2200) {
    if (!this.ctx || !this.sfxGain) return;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(cutoff, start);
    lp.frequency.exponentialRampToValueAtTime(Math.max(400, cutoff * 0.45), start + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.014);
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);

    const o1 = this.ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.setValueAtTime(freq, start);

    const o2 = this.ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(freq * 2, start);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.28, start);
    g2.gain.exponentialRampToValueAtTime(0.01, start + dur * 0.65);

    o1.connect(lp);
    o2.connect(g2);
    g2.connect(lp);
    lp.connect(g);
    g.connect(this.sfxGain);

    o1.start(start);
    o2.start(start);
    o1.stop(start + dur + 0.03);
    o2.stop(start + dur + 0.03);
  }

  /** Warm filtered French-horn / brass swell with gentle detune and smooth attack. */
  private orchBrass(freq: number, dur: number, vol: number, start: number, cutoff = 1100) {
    if (!this.ctx || !this.sfxGain) return;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 0.8;
    lp.frequency.setValueAtTime(cutoff * 0.6, start);
    lp.frequency.linearRampToValueAtTime(cutoff, start + Math.min(0.14, dur * 0.35));
    lp.frequency.exponentialRampToValueAtTime(cutoff * 0.45, start + dur);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + Math.min(0.075, dur * 0.25));
    g.gain.exponentialRampToValueAtTime(0.0008, start + dur);

    for (const detune of [-4, 4]) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);
      osc.detune.setValueAtTime(detune, start);
      osc.connect(lp);
      osc.start(start);
      osc.stop(start + dur + 0.03);
    }
    lp.connect(g);
    g.connect(this.sfxGain);
  }

  private tone(
    f0: number,
    f1: number,
    dur: number,
    type: OscillatorType,
    vol: number,
    t: number,
    lpFreq?: number,
  ) {
    if (!this.ctx || !this.sfxGain) return;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (lpFreq) {
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = lpFreq;
      osc.connect(f);
      f.connect(g);
    } else {
      osc.connect(g);
    }
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private noise(dur: number, freq: number, fType: BiquadFilterType, vol: number, t: number) {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = fType;
    f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  private brownNoise(dur: number, vol: number, t: number) {
    if (!this.ctx || !this.sfxGain || !this.brownBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.brownBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 340;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  private sweptNoise(
    dur: number,
    fStart: number,
    fPeak: number,
    fEnd: number,
    vol: number,
    t: number,
  ) {
    if (!this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.6;
    f.frequency.setValueAtTime(Math.max(40, fStart), t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, fPeak), t + dur * 0.35);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, fEnd), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.32);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + dur + 0.03);
  }

  dispose() {
    if (this.musicTimer) window.clearInterval(this.musicTimer);
    if (this.ctx) this.fadeExternalTrack(this.ctx.currentTime);
    this.droneOsc?.stop();
    this.ctx?.close().catch(() => {});
  }
}

export const audioEngine = new AudioEngine();

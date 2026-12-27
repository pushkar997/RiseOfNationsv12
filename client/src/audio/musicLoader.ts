// Era-aware royalty-free .ogg / .mp3 loop loader with graceful fallback to
// mood-only tracks and procedural Web Audio synthesis.

export type MusicMood = 'PEACE_START' | 'WAR_ATTACK' | 'UNDER_ATTACK' | 'VICTORY' | 'DEFEAT';

export type MusicEra =
  | 'ancient'
  | 'medieval'
  | 'gunpowder'
  | 'enlightenment'
  | 'industrial'
  | 'modern';

export function ageToMusicEra(age: number): MusicEra {
  if (age <= 1) return 'ancient';
  if (age === 2) return 'medieval';
  if (age === 3) return 'gunpowder';
  if (age === 4) return 'enlightenment';
  if (age === 5) return 'industrial';
  return 'modern';
}

export interface ExternalTrackManifest {
  mood: MusicMood;
  era?: MusicEra;
  url: string;
  loop?: boolean;
}

export const OPTIONAL_MUSIC_MANIFEST: ExternalTrackManifest[] = [
  // Era-specific Peace tracks
  { mood: 'PEACE_START', era: 'ancient', url: '/audio/ancient_peace.ogg', loop: true },
  { mood: 'PEACE_START', era: 'medieval', url: '/audio/medieval_peace.ogg', loop: true },
  { mood: 'PEACE_START', era: 'gunpowder', url: '/audio/gunpowder_peace.ogg', loop: true },
  { mood: 'PEACE_START', era: 'enlightenment', url: '/audio/enlightenment_peace.ogg', loop: true },
  { mood: 'PEACE_START', era: 'industrial', url: '/audio/industrial_peace.ogg', loop: true },
  { mood: 'PEACE_START', era: 'modern', url: '/audio/modern_peace.ogg', loop: true },

  // Era-specific War tracks
  { mood: 'WAR_ATTACK', era: 'ancient', url: '/audio/ancient_war.ogg', loop: true },
  { mood: 'WAR_ATTACK', era: 'medieval', url: '/audio/medieval_war.ogg', loop: true },
  { mood: 'WAR_ATTACK', era: 'gunpowder', url: '/audio/gunpowder_war.ogg', loop: true },
  { mood: 'WAR_ATTACK', era: 'enlightenment', url: '/audio/enlightenment_war.ogg', loop: true },
  { mood: 'WAR_ATTACK', era: 'industrial', url: '/audio/industrial_war.ogg', loop: true },
  { mood: 'WAR_ATTACK', era: 'modern', url: '/audio/modern_war.ogg', loop: true },

  // Shared mood tracks across all eras
  { mood: 'UNDER_ATTACK', url: '/audio/alarm.ogg', loop: true },
  { mood: 'VICTORY', url: '/audio/victory.ogg', loop: true },
  { mood: 'DEFEAT', url: '/audio/defeat.ogg', loop: true },
];

function makeTrackKey(mood: MusicMood, era?: MusicEra): string {
  return era ? `${mood}:${era}` : `${mood}:*`;
}

export class OptionalMusicLoader {
  private buffers = new Map<string, AudioBuffer>();
  private loops = new Map<string, boolean>();

  async preload(
    ctx: AudioContext,
    manifest: ExternalTrackManifest[],
    onTrackLoaded?: (entry: ExternalTrackManifest) => void,
  ): Promise<void> {
    await Promise.all(
      manifest.map(async (entry) => {
        try {
          const res = await fetch(entry.url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(arr);
          const key = makeTrackKey(entry.mood, entry.era);
          this.buffers.set(key, buf);
          this.loops.set(key, entry.loop ?? true);
          onTrackLoaded?.(entry);
        } catch {
          // Silently fall back to mood-only track or procedural synthesis
        }
      }),
    );
  }

  getTrackKey(mood: MusicMood, era?: MusicEra): string | undefined {
    if (era) {
      const eraKey = makeTrackKey(mood, era);
      if (this.buffers.has(eraKey)) return eraKey;
    }
    const fallbackKey = makeTrackKey(mood);
    if (this.buffers.has(fallbackKey)) return fallbackKey;
    return undefined;
  }

  getBuffer(mood: MusicMood, era?: MusicEra): AudioBuffer | undefined {
    const key = this.getTrackKey(mood, era);
    return key ? this.buffers.get(key) : undefined;
  }

  getLoop(mood: MusicMood, era?: MusicEra): boolean {
    const key = this.getTrackKey(mood, era);
    return key ? (this.loops.get(key) ?? true) : true;
  }
}

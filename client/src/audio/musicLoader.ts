// Optional royalty-free .ogg / .mp3 loop loader hook (used in Version A or user-supplied tracks).
// In Version B (0 kB external assets), AudioEngine uses pure procedural Web Audio synthesis.

export type MusicMood = 'PEACE_START' | 'WAR_ATTACK' | 'UNDER_ATTACK' | 'VICTORY' | 'DEFEAT';

export interface ExternalTrackManifest {
  mood: MusicMood;
  url: string;
  loop?: boolean;
}

export const OPTIONAL_MUSIC_MANIFEST: ExternalTrackManifest[] = [
  { mood: 'PEACE_START', url: '/audio/peace.ogg', loop: true },
  { mood: 'WAR_ATTACK', url: '/audio/war.ogg', loop: true },
  { mood: 'UNDER_ATTACK', url: '/audio/alarm.ogg', loop: true },
  { mood: 'VICTORY', url: '/audio/victory.ogg', loop: true },
  { mood: 'DEFEAT', url: '/audio/defeat.ogg', loop: true },
];

export class OptionalMusicLoader {
  private buffers = new Map<MusicMood, AudioBuffer>();
  private loops = new Map<MusicMood, boolean>();

  async preload(ctx: AudioContext, manifest: ExternalTrackManifest[]): Promise<void> {
    await Promise.all(
      manifest.map(async (entry) => {
        try {
          const res = await fetch(entry.url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(arr);
          this.buffers.set(entry.mood, buf);
          this.loops.set(entry.mood, entry.loop ?? true);
        } catch {
          // Silently fall back to procedural synthesis
        }
      }),
    );
  }

  getBuffer(mood: MusicMood): AudioBuffer | undefined {
    return this.buffers.get(mood);
  }

  getLoop(mood: MusicMood): boolean {
    return this.loops.get(mood) ?? true;
  }
}

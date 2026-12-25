// Optional royalty-free .ogg / .mp3 loop loader hook (used in Version A or user-supplied tracks).
// In Version B (0 kB external assets), AudioEngine uses pure procedural Web Audio synthesis.

export type MusicMood = 'PEACE_START' | 'WAR_ATTACK' | 'UNDER_ATTACK' | 'VICTORY' | 'DEFEAT';

export interface ExternalTrackManifest {
  mood: MusicMood;
  url: string;
  loop?: boolean;
}

export class OptionalMusicLoader {
  private buffers = new Map<MusicMood, AudioBuffer>();

  async preload(ctx: AudioContext, manifest: ExternalTrackManifest[]): Promise<void> {
    await Promise.all(
      manifest.map(async (entry) => {
        try {
          const res = await fetch(entry.url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(arr);
          this.buffers.set(entry.mood, buf);
        } catch {
          // Silently fall back to procedural synthesis
        }
      }),
    );
  }

  getBuffer(mood: MusicMood): AudioBuffer | undefined {
    return this.buffers.get(mood);
  }
}

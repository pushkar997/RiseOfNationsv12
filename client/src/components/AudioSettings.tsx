import { useState } from 'react';
import { audioEngine } from '../audio/AudioEngine';

export function AudioSettings({ onClose }: { onClose: () => void }) {
  const [st, setSt] = useState(() => audioEngine.getSettings());

  const update = (patch: Partial<typeof st>) => {
    audioEngine.unlock();
    audioEngine.updateSettings(patch);
    setSt(audioEngine.getSettings());
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-3" onClick={onClose}>
      <div className="hud-panel rounded-2xl w-full max-w-xs p-4 space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-stone-700/70 pb-2">
          <span className="font-bold text-sm text-amber-200">Audio Mixer</span>
          <button onClick={onClose} className="hud-btn px-2 py-0.5 rounded text-xs">✕</button>
        </div>

        <label className="flex items-center justify-between text-xs text-stone-200">
          <span>Master Mute</span>
          <input
            type="checkbox"
            checked={st.muted}
            onChange={(e) => update({ muted: e.target.checked })}
            className="accent-amber-500 w-4 h-4"
          />
        </label>

        <div className="space-y-1">
          <div className="flex justify-between text-xs text-stone-300">
            <span>Dynamic Music</span>
            <span className="tabular-nums">{Math.round(st.musicVolume * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={st.musicVolume}
            onChange={(e) => update({ musicVolume: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
        </div>

        <div className="space-y-1">
          <div className="flex justify-between text-xs text-stone-300">
            <span>Procedural SFX</span>
            <span className="tabular-nums">{Math.round(st.sfxVolume * 100)}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={st.sfxVolume}
            onChange={(e) => update({ sfxVolume: Number(e.target.value) })}
            className="w-full accent-amber-500"
          />
        </div>

        <div className="text-[10px] text-stone-400 text-center">
          Active Mood: <span className="text-amber-300 font-semibold">{audioEngine.getMood()}</span>
        </div>
      </div>
    </div>
  );
}

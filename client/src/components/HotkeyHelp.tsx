interface HotkeyHelpProps {
  onClose: () => void;
}

const SECTIONS: Array<{ title: string; items: Array<[string, string]> }> = [
  {
    title: 'Navigation & Selection',
    items: [
      ['.', 'Cycle & jump to Idle Citizen'],
      [',', 'Cycle & jump to Idle Military'],
      ['Space / Home', 'Jump to Capital / cycle Cities'],
      ['T', 'Open / toggle Research & Tech'],
      ['M', 'Cycle Military (Infantry → Ranged → Cav → Siege → Air → Navy)'],
      ['N / V', 'Cycle Navy / Air Force'],
      ['B', 'Cycle Unfinished Buildings'],
      ['H', 'Toggle Hand Pan / Box Select'],
      ['Arrows / WASD', 'Pan camera'],
    ],
  },
  {
    title: 'Control Groups',
    items: [
      ['Ctrl + 1–9', 'Assign selection to Control Group'],
      ['1–9', 'Select group (double-tap to center)'],
    ],
  },
  {
    title: 'Citizens (Build Menu)',
    items: [
      ['Tab', 'Switch Civic / Military build tab'],
      ['Civic keys', 'C City · F Farm · W Wood · M Mine · O Oil · I Library · U Uni · K Market · E Temple · G/L/S/R Econ'],
      ['Military keys', 'B Barracks · S Stable · G Siege · T Tower · F Fort · D Dock · A Airbase · M Silo'],
    ],
  },
  {
    title: 'Buildings & Units',
    items: [
      ['Q W E R F G Z', 'Train unit in slot 1–7 (building selected)'],
      ['A / X / P', 'Attack-Move / Stop / Air Patrol'],
      ['Delete', 'Disband selected unit(s) or non-capital building'],
      ['Esc', 'Cancel mode / close panel / deselect'],
      ['? or F1', 'Toggle this Hotkey Help'],
    ],
  },
];

export function HotkeyHelp({ onClose }: HotkeyHelpProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3"
      onClick={onClose}
    >
      <div
        className="hud-panel rounded-2xl max-w-lg w-full p-4 space-y-3 max-h-[85vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-stone-700/60 pb-2">
          <div>
            <h2 className="text-sm font-black text-amber-200 tracking-wide">Keyboard Shortcuts</h2>
            <p className="text-[11px] text-stone-400">Press ? or F1 anytime to toggle · Esc to close</p>
          </div>
          <button
            onClick={onClose}
            className="hud-btn px-2.5 py-1 rounded-lg text-xs font-bold text-stone-200"
          >
            ✕
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          {SECTIONS.map((sec) => (
            <div key={sec.title} className="bg-stone-900/60 border border-stone-700/50 rounded-xl p-2.5 space-y-1.5">
              <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">{sec.title}</div>
              <div className="space-y-1">
                {sec.items.map(([key, desc]) => (
                  <div key={key} className="flex items-baseline justify-between gap-3 text-[11px]">
                    <kbd className="shrink-0 px-1.5 py-0.5 rounded bg-stone-800 border border-stone-600/80 text-amber-200 font-mono text-[10px] font-bold">
                      {key}
                    </kbd>
                    <span className="text-stone-300 text-right leading-tight">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

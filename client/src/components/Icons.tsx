import type { BuildingType, ResourceId, UnitType } from '../../../shared/types';

export function ResourceIcon({ id, size = 20 }: { id: ResourceId; size?: number }) {
  switch (id) {
    case 'food':
      // Wheat sheaf
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path d="M12 21V5" stroke="#eab308" strokeWidth="2" strokeLinecap="round" />
          <path d="M12 16C9 16 7 14 7 11.5C9.5 11.5 12 13 12 16Z" fill="#facc15" />
          <path d="M12 16C15 16 17 14 17 11.5C14.5 11.5 12 13 12 16Z" fill="#eab308" />
          <path d="M12 11C9.5 11 7.8 9 7.8 7C10 7 12 8.6 12 11Z" fill="#fde047" />
          <path d="M12 11C14.5 11 16.2 9 16.2 7C14 7 12 8.6 12 11Z" fill="#facc15" />
          <path d="M12 6.5C10.8 5 10.8 3.2 12 2.5C13.2 3.2 13.2 5 12 6.5Z" fill="#fef08a" />
        </svg>
      );
    case 'timber':
      // Stacked logs
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <rect x="4" y="13" width="16" height="6" rx="3" fill="#92400e" stroke="#451a03" strokeWidth="1.2" />
          <rect x="6" y="7" width="14" height="6" rx="3" fill="#b45309" stroke="#451a03" strokeWidth="1.2" />
          <circle cx="9" cy="10" r="2" fill="#d97706" />
          <circle cx="7" cy="16" r="2" fill="#d97706" />
        </svg>
      );
    case 'metal':
      // Ore ingot
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path d="M5 17L8 9H16L19 17H5Z" fill="#94a3b8" stroke="#334155" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M8 9L12 12L16 9" stroke="#e2e8f0" strokeWidth="1.4" />
          <path d="M9.5 17L12 12L14.5 17" fill="#64748b" />
        </svg>
      );
    case 'oil':
      // Barrel & drop
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <rect x="6" y="5" width="12" height="14" rx="2" fill="#334155" stroke="#0f172a" strokeWidth="1.2" />
          <path d="M6 9.5H18M6 14.5H18" stroke="#94a3b8" strokeWidth="1.5" />
          <path d="M12 10.5C12 10.5 10 12.8 10 14C10 15.1 10.9 16 12 16C13.1 16 14 15.1 14 14C14 12.8 12 10.5 12 10.5Z" fill="#0f172a" stroke="#38bdf8" strokeWidth="0.9" />
        </svg>
      );
    case 'wealth':
      // Gold coin pouch
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path d="M8 8L10 4H14L16 8" fill="#d97706" stroke="#78350f" strokeWidth="1.2" />
          <path d="M7 8C5 10 4.5 14 6 17.5C7 19.5 9.5 20.5 12 20.5C14.5 20.5 17 19.5 18 17.5C19.5 14 19 10 17 8H7Z" fill="#f59e0b" stroke="#78350f" strokeWidth="1.3" />
          <circle cx="12" cy="14" r="3" fill="#fef08a" stroke="#b45309" strokeWidth="1" />
        </svg>
      );
    case 'knowledge':
      // Open quill / flask
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
          <path d="M9 4H15V7L19 16.5C19.5 17.8 18.6 19.5 17 19.5H7C5.4 19.5 4.5 17.8 5 16.5L9 7V4Z" fill="#0ea5e9" stroke="#e0f2fe" strokeWidth="1.2" />
          <path d="M7.5 14.5H16.5" stroke="#bae6fd" strokeWidth="1.5" />
          <circle cx="10.5" cy="16.5" r="1" fill="#fff" />
          <circle cx="13.5" cy="17.2" r="0.8" fill="#e0f2fe" />
        </svg>
      );
  }
}

export function BuildingIcon({ type, size = 24 }: { type: BuildingType; size?: number }) {
  const s = size;
  const common = { stroke: '#f5f0e6', strokeWidth: 1.5, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  switch (type) {
    case 'city':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M4 20V11L9 7L14 11V20M14 20V9L20 13V20M2 20H22" {...common} /><path d="M9 7V3M9 3L13 4.5L9 6" stroke="#fbbf24" strokeWidth="1.6" /></svg>;
    case 'farm':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M3 18H21M5 14H19M7 10H17" stroke="#eab308" strokeWidth="2" strokeLinecap="round" /><path d="M6 6H12V9H6Z" fill="#993a2b" stroke="#f5f0e6" strokeWidth="1" /></svg>;
    case 'woodcutter':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M5 19L12 5L19 19H5Z" fill="#2f6f3b" stroke="#a3e635" strokeWidth="1.2" /><rect x="10.5" y="16" width="3" height="4" fill="#7c4a21" /></svg>;
    case 'mine':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M4 19C4 12 8 6 12 6C16 6 20 12 20 19H4Z" fill="#64748b" stroke="#cbd5e1" strokeWidth="1.2" /><path d="M9 19V14C9 12.3 10.3 11 12 11C13.7 11 15 12.3 15 14V19" fill="#0f172a" /></svg>;
    case 'oil_well':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M7 20L12 4L17 20M5 10H19" stroke="#f59e0b" strokeWidth="1.8" strokeLinecap="round" /></svg>;
    case 'granary':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M6 19V12C6 8.5 8.7 6 12 6C15.3 6 18 8.5 18 12V19H6Z" fill="#b45309" stroke="#fde047" strokeWidth="1.4" /></svg>;
    case 'lumber_mill':
      // Spinning sawblade + timber roof
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
          <path d="M4 20V11L12 6L20 11V20H4Z" fill="#78350f" stroke="#fde68a" strokeWidth="1.2" strokeLinejoin="round" />
          <circle cx="12" cy="14" r="3.8" fill="#cbd5e1" stroke="#334155" strokeWidth="1.3" strokeDasharray="2 1.2" />
          <circle cx="12" cy="14" r="1.2" fill="#451a03" />
        </svg>
      );
    case 'smelter':
      // Molten crucible furnace with glowing orange pour
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
          <path d="M5 20L7 8H17L19 20H5Z" fill="#44403c" stroke="#cbd5e1" strokeWidth="1.3" strokeLinejoin="round" />
          <path d="M9 12H15V17C15 18.6 13.7 19.5 12 19.5C10.3 19.5 9 18.6 9 17V12Z" fill="#f97316" stroke="#fde047" strokeWidth="1" />
          <path d="M9 5C10 7 11 4 12 6.5C13 4 14 7 15 5" stroke="#fb923c" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    case 'refinery':
      // Twin distillation towers & connecting pipes
      return (
        <svg width={s} height={s} viewBox="0 0 24 24" fill="none">
          <rect x="4" y="6" width="5" height="14" rx="1" fill="#334155" stroke="#94a3b8" strokeWidth="1.2" />
          <rect x="13" y="9" width="6" height="11" rx="1" fill="#475569" stroke="#cbd5e1" strokeWidth="1.2" />
          <path d="M9 10H13M9 14H13M6.5 6V3.5M16 9V6.5" stroke="#38bdf8" strokeWidth="1.4" strokeLinecap="round" />
          <path d="M10.5 16.5C10.5 16.5 9.3 17.8 9.3 18.5C9.3 19.2 9.8 19.7 10.5 19.7C11.2 19.7 11.7 19.2 11.7 18.5C11.7 17.8 10.5 16.5 10.5 16.5Z" fill="#f59e0b" />
        </svg>
      );
    case 'temple':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M3 10L12 4L21 10H3ZM5 10V18M10 10V18M14 10V18M19 10V18M3 19H21" stroke="#fde047" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
    case 'market':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M4 10L6 5H18L20 10M4 10H20V19H4V10Z" stroke="#f59e0b" strokeWidth="1.6" strokeLinejoin="round" /><path d="M9 19V14H15V19" stroke="#fef3c7" strokeWidth="1.3" /></svg>;
    case 'library':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M4 6C7 6 10 7 12 9C14 7 17 6 20 6V18C17 18 14 19 12 20C10 19 7 18 4 18V6Z" fill="#1d4ed8" stroke="#93c5fd" strokeWidth="1.4" /><path d="M12 9V20" stroke="#e0f2fe" strokeWidth="1.4" /></svg>;
    case 'university':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M2 10L12 5L22 10L12 15L2 10Z" fill="#0284c7" stroke="#bae6fd" strokeWidth="1.3" /><path d="M6 12.5V17.5C6 17.5 8.5 19.5 12 19.5C15.5 19.5 18 17.5 18 17.5V12.5" stroke="#e0f2fe" strokeWidth="1.4" /></svg>;
    case 'barracks':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M6 19L18 5M18 19L6 5" stroke="#f87171" strokeWidth="2.2" strokeLinecap="round" /></svg>;
    case 'stable':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M6 18V10L12 5L18 10V18H6Z" fill="#92400e" stroke="#fbbf24" strokeWidth="1.4" /></svg>;
    case 'siege_factory':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><circle cx="9" cy="16" r="4" stroke="#cbd5e1" strokeWidth="1.6" /><path d="M9 12L19 7L20 10L11 15" fill="#64748b" stroke="#e2e8f0" strokeWidth="1.2" /></svg>;
    case 'tower':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M8 20V8H6V5H9V7H11V5H13V7H15V5H18V8H16V20H8Z" fill="#78716c" {...common} /></svg>;
    case 'fort':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M12 3L19 6V12C19 16.5 15.8 19.8 12 21C8.2 19.8 5 16.5 5 12V6L12 3Z" fill="#7f1d1d" stroke="#fca5a5" strokeWidth="1.5" /></svg>;
    case 'dock':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M3 16C5 14 7 14 9 16C11 18 13 18 15 16C17 14 19 14 21 16" stroke="#38bdf8" strokeWidth="1.8" strokeLinecap="round" /><path d="M5 13V8H19V13M12 8V4M12 4L16 6L12 8" stroke="#fbbf24" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
    case 'airbase':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M3 13L21 5L17 19L12 13L3 13Z" fill="#64748b" stroke="#38bdf8" strokeWidth="1.4" strokeLinejoin="round" /></svg>;
    case 'missile_silo':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8" stroke="#ef4444" strokeWidth="2" /><circle cx="12" cy="12" r="3" fill="#ef4444" /><path d="M12 2V6M12 18V22M2 12H6M18 12H22" stroke="#fca5a5" strokeWidth="1.5" /></svg>;
    case 'wonder':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M12 3L19 20H5L12 3Z" fill="#d97706" stroke="#fef08a" strokeWidth="1.5" /><path d="M8 14H16" stroke="#fef08a" strokeWidth="1.5" /></svg>;
  }
}

export function UnitIcon({ type, size = 22 }: { type: UnitType; size?: number }) {
  const s = size;
  switch (type) {
    case 'citizen':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="3.5" fill="#fde68a" /><path d="M6 20C6 15.5 8.7 13 12 13C15.3 13 18 15.5 18 20" stroke="#fde68a" strokeWidth="2" strokeLinecap="round" /></svg>;
    case 'merchant':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M7 20L8.5 9H15.5L17 20Z" fill="#7c3aed" stroke="#ddd6fe" strokeWidth="1.2" /><circle cx="12" cy="6" r="3" fill="#fcd9b0" /><rect x="15" y="11" width="5" height="6" rx="1" fill="#b45309" /><circle cx="6" cy="16" r="2.2" fill="#facc15" /></svg>;
    case 'caravan':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><rect x="4" y="9" width="16" height="8" rx="2" fill="#f59e0b" stroke="#78350f" strokeWidth="1.3" /><circle cx="8" cy="18.5" r="2" fill="#fef3c7" /><circle cx="16" cy="18.5" r="2" fill="#fef3c7" /></svg>;
    case 'scholar':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="8" r="3.5" fill="#38bdf8" /><path d="M5 19H19L15 13H9L5 19Z" fill="#0284c7" /></svg>;
    case 'scout':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7" stroke="#93c5fd" strokeWidth="1.6" /><path d="M12 12L17 7" stroke="#fef08a" strokeWidth="2" strokeLinecap="round" /></svg>;
    case 'light_infantry':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M7 18L17 6M13 6H17V10" stroke="#f8fafc" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
    case 'heavy_infantry':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M12 4L18 7V13C18 16.5 15 19.2 12 20.5C9 19.2 6 16.5 6 13V7L12 4Z" fill="#dc2626" stroke="#fecaca" strokeWidth="1.4" /></svg>;
    case 'ranged':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M6 19C14 17 17 12 17 5" stroke="#eab308" strokeWidth="2" strokeLinecap="round" /><path d="M6 5L19 18" stroke="#f8fafc" strokeWidth="1.5" /></svg>;
    case 'light_cavalry':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M3 15H18L20 11H13L10 8H6L3 15Z" fill="#0ea5e9" stroke="#e0f2fe" strokeWidth="1.3" /><path d="M13 10H21" stroke="#facc15" strokeWidth="1.8" strokeLinecap="round" /><circle cx="7" cy="17.5" r="2" fill="#e2e8f0" /><circle cx="16" cy="17.5" r="2" fill="#e2e8f0" /></svg>;
    case 'cavalry':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><rect x="3" y="13" width="17" height="5.5" rx="2.5" fill="#475569" stroke="#e2e8f0" strokeWidth="1.2" /><path d="M6 13L8 8.5H15L16.5 13H6Z" fill="#d97706" stroke="#fef3c7" strokeWidth="1.2" /><path d="M14 10H22" stroke="#f8fafc" strokeWidth="2.2" strokeLinecap="round" /></svg>;
    case 'general':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M12 3L14.4 8.2L20 8.9L15.9 12.8L17 18.4L12 15.6L7 18.4L8.1 12.8L4 8.9L9.6 8.2L12 3Z" fill="#facc15" stroke="#fef9c3" strokeWidth="1.3" /></svg>;
    case 'spy':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M12 4C8 4 5 8 5 13V19H19V13C19 8 16 4 12 4Z" fill="#312e81" stroke="#c084fc" strokeWidth="1.4" /><path d="M8.5 11.5H15.5" stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" /></svg>;
    case 'siege':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M4 15L18 8L20 12L6 19L4 15Z" fill="#94a3b8" stroke="#f8fafc" strokeWidth="1.2" /><circle cx="9" cy="18" r="2.5" fill="#475569" stroke="#e2e8f0" strokeWidth="1.2" /></svg>;
    case 'supply_wagon':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><rect x="4" y="8" width="16" height="10" rx="2" fill="#166534" stroke="#86efac" strokeWidth="1.4" /><path d="M12 10V16M9 13H15" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" /></svg>;
    case 'anti_air':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><rect x="5" y="15" width="14" height="5" rx="1.5" fill="#475569" stroke="#e2e8f0" strokeWidth="1.2" /><path d="M9 15L15 6M12 15L18 7" stroke="#facc15" strokeWidth="2" strokeLinecap="round" /><circle cx="11" cy="14" r="2.2" fill="#334155" stroke="#f8fafc" strokeWidth="1.1" /></svg>;
    case 'fighter':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M12 3L15 11L21 15L14 15L12 21L10 15L3 15L9 11L12 3Z" fill="#38bdf8" stroke="#e0f2fe" strokeWidth="1.2" /></svg>;
    case 'bomber':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M12 4L14 10L22 14V16L14 15L13 20H11L10 15L2 16V14L10 10L12 4Z" fill="#94a3b8" stroke="#fbbf24" strokeWidth="1.2" /></svg>;
    case 'light_ship':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M4 15L7 18H17L20 15H4Z" fill="#0284c7" stroke="#bae6fd" strokeWidth="1.2" /><path d="M11 15V7L16 11L11 13" fill="#f8fafc" stroke="#e0f2fe" strokeWidth="1.1" /></svg>;
    case 'warship':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M3 14L6 18H18L21 14H3Z" fill="#92400e" stroke="#fef3c7" strokeWidth="1.2" /><path d="M11 14V6L17 9L11 12" fill="#e2e8f0" stroke="#e2e8f0" strokeWidth="1.2" /></svg>;
    case 'bombard_ship':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M2 15L5 19H19L22 15H2Z" fill="#334155" stroke="#cbd5e1" strokeWidth="1.2" /><rect x="7" y="10" width="6" height="5" fill="#475569" stroke="#f8fafc" strokeWidth="1" /><path d="M13 11.5L19 9.5M13 13.5L19 11.5" stroke="#fbbf24" strokeWidth="1.6" strokeLinecap="round" /></svg>;
    case 'submarine':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><ellipse cx="12" cy="14" rx="9" ry="3.5" fill="#1e293b" stroke="#38bdf8" strokeWidth="1.3" /><path d="M10 11V8H13V11M12 8V5.5H14" stroke="#94a3b8" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>;
    case 'helicopter':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M4 6H20" stroke="#e2e8f0" strokeWidth="1.8" strokeLinecap="round" /><path d="M12 6V10" stroke="#cbd5e1" strokeWidth="1.5" /><ellipse cx="11" cy="13" rx="6" ry="3.5" fill="#4d7c0f" stroke="#d9f99d" strokeWidth="1.2" /><path d="M17 13H22L21 10" stroke="#84cc16" strokeWidth="1.5" strokeLinecap="round" /><path d="M7 18H15" stroke="#94a3b8" strokeWidth="1.5" strokeLinecap="round" /></svg>;
    case 'recon_plane':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M12 3L14 11L22 13L14 14L13 20H11L10 14L2 13L10 11L12 3Z" fill="#64748b" stroke="#e2e8f0" strokeWidth="1.2" /><circle cx="12" cy="11" r="1.5" fill="#38bdf8" /></svg>;
    case 'fishing_boat':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M4 15L7 19H17L20 15H4Z" fill="#92400e" stroke="#fde68a" strokeWidth="1.2" /><path d="M12 15V6L17 11H12" fill="#fef3c7" stroke="#fde68a" strokeWidth="1.1" /></svg>;
    case 'aircraft_carrier':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M2 14L5 18H19L22 13H2V14Z" fill="#475569" stroke="#e2e8f0" strokeWidth="1.2" /><path d="M4 13L20 12" stroke="#f8fafc" strokeWidth="1.2" strokeDasharray="2 2" /><rect x="14" y="8" width="4" height="4" fill="#334155" stroke="#cbd5e1" strokeWidth="1" /></svg>;
    case 'transport_ship':
      return <svg width={s} height={s} viewBox="0 0 24 24" fill="none"><path d="M3 15L6 19H18L21 15H3Z" fill="#78350f" stroke="#fde68a" strokeWidth="1.2" /><rect x="7" y="10" width="10" height="5" rx="1" fill="#b45309" stroke="#fef3c7" strokeWidth="1" /></svg>;
  }
}

import type { AgeIndex, BuildingType, TerrainType, UnitType } from '../../../shared/types';

export type EraTier = 'ancient-medieval' | 'gunpowder-enlightenment' | 'industrial-modern';

interface SpriteDescription {
  src: string;
  scale?: number;
}

type SpriteEntry = string | SpriteDescription;
type EraEntries = SpriteEntry | Partial<Record<EraTier | 'default' | 'information', SpriteEntry>>;

interface AssetManifest {
  terrain?: Partial<Record<TerrainType, SpriteEntry>>;
  buildings?: Partial<Record<BuildingType, EraEntries>>;
  units?: Partial<Record<UnitType, EraEntries>>;
  /** Map-site sprites (rare resources, merchant stall, ocean sites, ruins), keyed by sprite name. */
  resources?: Record<string, SpriteEntry>;
}

export interface LoadedSprite {
  image: HTMLImageElement;
  scale: number;
}

function eraTierForAge(age: AgeIndex): EraTier {
  if (age <= 2) return 'ancient-medieval';
  if (age <= 4) return 'gunpowder-enlightenment';
  return 'industrial-modern';
}

function normalizeDescription(entry: SpriteEntry): SpriteDescription {
  return typeof entry === 'string' ? { src: entry } : entry;
}

function resolveAssetUrl(src: string): string | undefined {
  if (!/\.(png|webp)(?:[?#].*)?$/i.test(src)) return undefined;
  if (src.startsWith('/')) return src;
  return `/assets/${src.replace(/^\.\//, '')}`;
}

/** Optional, cached image assets. Missing or invalid files resolve to the canvas fallback. */
export class GameAssets {
  private terrainSprites = new Map<TerrainType, LoadedSprite>();
  private buildingSprites = new Map<BuildingType, Map<EraTier | 'default', LoadedSprite>>();
  private unitSprites = new Map<UnitType, Map<EraTier | 'default' | 'information', LoadedSprite>>();
  private resourceSprites = new Map<string, LoadedSprite>();
  private loading: Promise<void> | null = null;

  load(): Promise<void> {
    if (this.loading) return this.loading;
    this.loading = this.loadManifest();
    return this.loading;
  }

  private async loadManifest(): Promise<void> {
    let manifest: AssetManifest;
    try {
      const response = await fetch('/assets/manifest.json');
      if (!response.ok) return;
      manifest = await response.json() as AssetManifest;
    } catch {
      return;
    }

    const requests: Array<Promise<void>> = [];
    const schedule = (scope: 'terrain' | 'building' | 'unit' | 'resource', type: string, tier: string, entry: SpriteEntry | undefined) => {
      if (!entry) return;
      const description = normalizeDescription(entry);
      const url = resolveAssetUrl(description.src);
      if (!url) return;
      requests.push(new Promise<void>((resolve) => {
        const image = new Image();
        image.onload = () => {
          const sprite = { image, scale: description.scale && description.scale > 0 ? description.scale : 1 };
          if (scope === 'terrain') {
            this.terrainSprites.set(type as TerrainType, sprite);
          } else if (scope === 'building') {
            const buildingType = type as BuildingType;
            let variants = this.buildingSprites.get(buildingType);
            if (!variants) {
              variants = new Map();
              this.buildingSprites.set(buildingType, variants);
            }
            variants.set(tier as EraTier | 'default', sprite);
          } else if (scope === 'resource') {
            this.resourceSprites.set(type, sprite);
          } else {
            const unitType = type as UnitType;
            let variants = this.unitSprites.get(unitType);
            if (!variants) {
              variants = new Map();
              this.unitSprites.set(unitType, variants);
            }
            variants.set(tier as EraTier | 'default' | 'information', sprite);
          }
          resolve();
        };
        image.onerror = () => resolve();
        image.src = url;
      }));
    };

    for (const [type, entry] of Object.entries(manifest.terrain ?? {})) {
      schedule('terrain', type, 'default', entry);
    }
    for (const [type, entries] of Object.entries(manifest.buildings ?? {})) {
      if (!entries) continue;
      if (typeof entries === 'string' || 'src' in entries) {
        schedule('building', type, 'default', entries as SpriteEntry);
      } else {
        for (const [tier, entry] of Object.entries(entries)) {
          schedule('building', type, tier, entry);
        }
      }
    }
    for (const [type, entries] of Object.entries(manifest.units ?? {})) {
      if (!entries) continue;
      if (typeof entries === 'string' || 'src' in entries) {
        schedule('unit', type, 'default', entries as SpriteEntry);
      } else {
        for (const [tier, entry] of Object.entries(entries)) {
          schedule('unit', type, tier, entry);
        }
      }
    }
    for (const [key, entry] of Object.entries(manifest.resources ?? {})) {
      schedule('resource', key, 'default', entry);
    }
    await Promise.all(requests);
  }

  getTerrain(type: TerrainType): LoadedSprite | undefined {
    return this.terrainSprites.get(type);
  }

  getBuilding(type: BuildingType, age: AgeIndex): LoadedSprite | undefined {
    const tier = eraTierForAge(age);
    const variants = this.buildingSprites.get(type);
    return variants?.get(tier) ?? variants?.get('default');
  }

  getUnit(type: UnitType, age: AgeIndex): LoadedSprite | undefined {
    const variants = this.unitSprites.get(type);
    // Information Age (7) override, e.g. bomber "Orbital Wing"; falls back to the era sprite.
    if (age >= 7) {
      const info = variants?.get('information');
      if (info) return info;
    }
    const tier = eraTierForAge(age);
    return variants?.get(tier) ?? variants?.get('default');
  }

  /** Map-site sprite from the manifest "resources" section, or undefined (caller draws its canvas fallback). */
  getResource(key: string): LoadedSprite | undefined {
    return this.resourceSprites.get(key);
  }
}

export const gameAssets = new GameAssets();

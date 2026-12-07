import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type {
  ContentCatalog, GameMapV2, PlaceKind, WorldV2,
} from '@empire/studio-shared';
import { createMapV2From, nextId } from '@empire/studio-shared';

export type SelectionKind = 'object' | 'mob' | 'prop' | 'portal';
export interface Selection { kind: SelectionKind; index: number }

export type { PlaceKind };

export interface StudioStore {
  world: WorldV2 | null;
  mapIndex: number;
  brush: number;
  erase: boolean;
  place: PlaceKind | null;
  placeRef: number | null;
  selection: Selection | null;
  dirty: boolean;

  init: (world: WorldV2) => void;
  replaceWorld: (world: WorldV2) => void;
  markSaved: () => void;
  selectMap: (index: number) => void;
  updateWorld: (recipe: (world: WorldV2) => void) => void;
  updateMap: (recipe: (map: GameMapV2) => void) => void;
  updateCatalog: (recipe: (catalog: ContentCatalog) => void) => void;
  addMap: () => void;
  duplicateMap: (index: number) => void;
  deleteMap: (index: number) => void;
  setBrush: (value: number) => void;
  setErase: (value: boolean) => void;
  setPlace: (kind: PlaceKind | null, ref?: number | null) => void;
  setSelection: (selection: Selection | null) => void;
}

export const useWorldStore = create<StudioStore>()(
  immer(set => ({
    world: null,
    mapIndex: 0,
    brush: 0,
    erase: false,
    place: null,
    placeRef: null,
    selection: null,
    dirty: false,

    init: world => set(state => {
      state.world = world;
      state.mapIndex = 0;
      state.brush = 0;
      state.erase = false;
      state.place = null;
      state.placeRef = null;
      state.selection = null;
      state.dirty = false;
    }),

    replaceWorld: world => set(state => {
      state.world = world;
      state.mapIndex = Math.min(state.mapIndex, Math.max(0, world.maps.length - 1));
      state.dirty = false;
    }),

    markSaved: () => set(state => { state.dirty = false; }),

    selectMap: index => set(state => {
      state.mapIndex = index;
      state.place = null;
      state.selection = null;
    }),

    updateWorld: recipe => set(state => {
      if (!state.world) return;
      recipe(state.world);
      state.dirty = true;
    }),

    updateMap: recipe => set(state => {
      const map = state.world?.maps[state.mapIndex];
      if (!map) return;
      recipe(map);
      state.dirty = true;
    }),

    updateCatalog: recipe => set(state => {
      if (!state.world) return;
      recipe(state.world.catalogs);
      state.dirty = true;
    }),

    addMap: () => set(state => {
      const base = state.world?.maps[state.mapIndex];
      if (!state.world || !base) return;
      const map = createMapV2From(base, nextId(state.world.maps));
      state.world.maps.push(map);
      state.mapIndex = state.world.maps.length - 1;
      state.dirty = true;
      state.place = null;
    }),

    duplicateMap: index => set(state => {
      const src = state.world?.maps[index];
      if (!state.world || !src) return;
      const copy = structuredClone(src);
      copy.id = nextId(state.world.maps);
      copy.name = `${src.name || '地图'} 副本`;
      state.world.maps.push(copy);
      state.mapIndex = state.world.maps.length - 1;
      state.dirty = true;
    }),

    deleteMap: index => set(state => {
      if (!state.world || state.world.maps.length <= 1) return;
      state.world.maps.splice(index, 1);
      state.mapIndex = Math.max(0, Math.min(state.mapIndex, state.world.maps.length - 1));
      state.dirty = true;
    }),

    setBrush: value => set(state => { state.brush = value; }),
    setErase: value => set(state => { state.erase = value; }),
    setPlace: (kind, ref) => set(state => {
      state.place = kind;
      state.placeRef = ref ?? state.placeRef;
      if (kind) state.selection = null;
    }),
    setSelection: selection => set(state => { state.selection = selection; }),
  })),
);

export function useCurrentMap(): GameMapV2 | null {
  return useWorldStore(state => state.world?.maps[state.mapIndex] ?? null);
}

export function useMapList(): GameMapV2[] {
  return useWorldStore(state => state.world?.maps ?? []);
}

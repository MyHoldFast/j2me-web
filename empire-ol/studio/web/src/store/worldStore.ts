import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type { GameMap, PlaceKind, WorldState } from '@empire/studio-shared';
import { createMapFrom, nextId } from '@empire/studio-shared';

export interface StudioStore {
  world: WorldState | null;
  mapIndex: number;
  brush: number;
  erase: boolean;
  place: PlaceKind | null;
  dirty: boolean;

  init: (world: WorldState) => void;
  replaceWorld: (world: WorldState) => void;
  markSaved: () => void;
  selectMap: (index: number) => void;
  updateMap: (recipe: (map: GameMap) => void) => void;
  addMap: () => void;
  duplicateMap: (index: number) => void;
  deleteMap: (index: number) => void;
  setBrush: (value: number) => void;
  setErase: (value: boolean) => void;
  setPlace: (kind: PlaceKind | null) => void;
}

export const useWorldStore = create<StudioStore>()(
  immer(set => ({
    world: null,
    mapIndex: 0,
    brush: 0,
    erase: false,
    place: null,
    dirty: false,

    init: world => set(state => {
      state.world = world;
      state.mapIndex = 0;
      state.brush = 0;
      state.erase = false;
      state.place = null;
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
    }),

    updateMap: recipe => set(state => {
      const map = state.world?.maps[state.mapIndex];
      if (!map) return;
      recipe(map);
      state.dirty = true;
    }),

    addMap: () => set(state => {
      const base = state.world?.maps[state.mapIndex];
      if (!state.world || !base) return;
      const map = createMapFrom(base, nextId(state.world.maps));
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
    setPlace: kind => set(state => { state.place = kind; }),
  })),
);

export function useCurrentMap(): GameMap | null {
  return useWorldStore(state => state.world?.maps[state.mapIndex] ?? null);
}

export function useMapList(): GameMap[] {
  return useWorldStore(state => state.world?.maps ?? []);
}

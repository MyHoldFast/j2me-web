import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import type {
  ActorDef, ContentCatalog, GameMapV2, PlaceKind, WorldV2,
} from '@empire/studio-shared';
import { compileActors, createMapV2From, nextId, syncActorsFromLegacy } from '@empire/studio-shared';

export type SelectionKind = 'object' | 'npc' | 'mob' | 'prop' | 'portal';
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
  /** 载入/上次保存时的服务端文件指纹；保存时回传做乐观并发控制。 */
  baseEtag: string | null;
  /** 服务端文件已被其他会话修改（409）。 */
  conflict: boolean;
  savedAt: string | null;
  past: WorldV2[];
  future: WorldV2[];
  historyKey: string;
  historyAt: number;

  init: (world: WorldV2, stamp?: { etag: string } | null) => void;
  replaceWorld: (world: WorldV2, stamp?: { etag: string } | null) => void;
  replaceMaps: (maps: GameMapV2[]) => void;
  applyPgImport: (maps: GameMapV2[], patch?: Partial<ContentCatalog>) => void;
  markSaved: (stamp?: { etag: string } | null) => void;
  markConflict: (current?: { etag: string } | null) => void;
  restoreDraft: (world: WorldV2, baseEtag: string | null) => void;
  selectMap: (index: number) => void;
  updateWorld: (recipe: (world: WorldV2) => void) => void;
  updateMap: (recipe: (map: GameMapV2) => void, historyKey?: string) => void;
  updateCatalog: (recipe: (catalog: ContentCatalog) => void) => void;
  updateActors: (recipe: (actors: ActorDef[]) => void) => void;
  addMap: (opts?: { name?: string; width?: number; height?: number }) => void;
  duplicateMap: (index: number) => void;
  deleteMap: (index: number) => void;
  setBrush: (value: number) => void;
  setErase: (value: boolean) => void;
  setPlace: (kind: PlaceKind | null, ref?: number | null) => void;
  setSelection: (selection: Selection | null) => void;
  undo: () => void;
  redo: () => void;
  clearHistory: () => void;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * 编辑器撤销栈。连续同类操作（画画/拖拽）在 700ms 内合并成一步，
 * 避免一次刷格子产生几十个撤销点。
 */
function pushHistory(state: StudioStore, key = ''): void {
  if (!state.world) return;
  const now = Date.now();
  if (key && state.historyKey === key && now - state.historyAt < 700) {
    state.historyAt = now;
    return;
  }
  state.historyKey = key;
  state.historyAt = now;
  state.past.push(clone(state.world));
  if (state.past.length > 60) state.past.shift();
  state.future = [];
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
    baseEtag: null,
    conflict: false,
    savedAt: null,
    past: [],
    future: [],
    historyKey: '',
    historyAt: 0,

    init: (world, stamp) => set(state => {
      state.world = world;
      state.mapIndex = 0;
      state.brush = 0;
      state.erase = false;
      state.place = null;
      state.placeRef = null;
      state.selection = null;
      state.dirty = false;
      state.baseEtag = stamp?.etag ?? null;
      state.conflict = false;
      state.savedAt = new Date().toISOString();
      state.past = [];
      state.future = [];
      state.historyKey = '';
      state.historyAt = 0;
    }),

    replaceWorld: (world, stamp) => set(state => {
      state.world = world;
      state.mapIndex = Math.min(state.mapIndex, Math.max(0, world.maps.length - 1));
      state.dirty = false;
      state.baseEtag = stamp?.etag ?? state.baseEtag;
      state.conflict = false;
      state.savedAt = new Date().toISOString();
      state.past = [];
      state.future = [];
    }),

    replaceMaps: maps => set(state => {
      if (!state.world) return;
      pushHistory(state);
      state.world.maps = maps;
      state.mapIndex = 0;
      state.selection = null;
      state.place = null;
      state.dirty = true;
    }),

    applyPgImport: (maps, patch) => set(state => {
      if (!state.world) return;
      pushHistory(state);
      const c = state.world.catalogs;
      const keys = [
        'tiles', 'props', 'npcs', 'objects', 'monsters', 'monsterGroups',
        'items', 'equipment', 'skills', 'shops', 'portals', 'quests', 'activities',
      ] as const;
      for (const k of keys) {
        const add = patch?.[k];
        if (!Array.isArray(add)) continue;
        const dst = c[k] as Array<{ id: number }>;
        for (const def of add as Array<{ id: number }>) {
          if (!dst.some(x => Number(x.id) === Number(def.id))) dst.push(def);
        }
      }
      if (patch?.levelCurve?.length && !c.levelCurve?.length) c.levelCurve = patch.levelCurve;
      // 补进来的 npcs/monsters 也要进入 Actor Core。
      syncActorsFromLegacy(c);
      compileActors(c);
      state.world.maps = maps;
      state.mapIndex = 0;
      state.selection = null;
      state.place = null;
      state.dirty = true;
    }),

    markSaved: stamp => set(state => {
      state.dirty = false;
      state.conflict = false;
      state.savedAt = new Date().toISOString();
      if (stamp?.etag) state.baseEtag = stamp.etag;
    }),

    markConflict: current => set(state => {
      state.conflict = true;
      if (current?.etag) state.baseEtag = current.etag;
    }),

    restoreDraft: (world, baseEtag) => set(state => {
      state.world = world;
      state.mapIndex = Math.min(state.mapIndex, Math.max(0, world.maps.length - 1));
      state.baseEtag = baseEtag;
      state.dirty = true;
      state.conflict = false;
      state.past = [];
      state.future = [];
      state.selection = null;
      state.place = null;
    }),

    selectMap: index => set(state => {
      state.mapIndex = index;
      state.place = null;
      state.selection = null;
    }),

    updateWorld: recipe => set(state => {
      if (!state.world) return;
      pushHistory(state);
      recipe(state.world);
      state.dirty = true;
    }),

    updateMap: (recipe, historyKey = '') => set(state => {
      const map = state.world?.maps[state.mapIndex];
      if (!map) return;
      pushHistory(state, historyKey);
      recipe(map);
      state.dirty = true;
    }),

    updateCatalog: recipe => set(state => {
      if (!state.world) return;
      pushHistory(state);
      recipe(state.world.catalogs);
      // 旧页面仍在编辑 npcs/monsters：同步成 actors 后再投影，保持单一作者源。
      syncActorsFromLegacy(state.world.catalogs);
      compileActors(state.world.catalogs);
      state.dirty = true;
    }),

    updateActors: recipe => set(state => {
      if (!state.world) return;
      pushHistory(state);
      state.world.catalogs.actors ??= [];
      recipe(state.world.catalogs.actors);
      // Actor 页面直接改作者源：只投影，不从旧目录反向覆盖。
      compileActors(state.world.catalogs);
      state.dirty = true;
    }),

    addMap: (opts) => set(state => {
      const base = state.world?.maps[state.mapIndex];
      if (!state.world || !base) return;
      pushHistory(state);
      const map = createMapV2From(base, nextId(state.world.maps));
      if (opts?.name?.trim()) map.name = opts.name.trim();
      if (opts?.width || opts?.height) {
        const width = Math.max(5, Math.min(64, Math.round(opts.width ?? map.width)));
        const height = Math.max(5, Math.min(64, Math.round(opts.height ?? map.height)));
        map.width = width;
        map.height = height;
        map.grid = Array.from({ length: height }, (_, y) =>
          Array.from({ length: width }, (_, x) => map.grid[y]?.[x] ?? 0));
        // 只有显式编辑过碰撞的地图才保留 walk；否则继续由图块组 walk 推导。
        if (map.walk) {
          map.walk = Array.from({ length: height }, (_, y) =>
            Array.from({ length: width }, (_, x) => map.walk?.[y]?.[x] ?? true));
        }
      }
      state.world.maps.push(map);
      state.mapIndex = state.world.maps.length - 1;
      state.dirty = true;
      state.place = null;
      state.selection = null;
    }),

    duplicateMap: index => set(state => {
      const src = state.world?.maps[index];
      if (!state.world || !src) return;
      pushHistory(state);
      const copy = JSON.parse(JSON.stringify(src)) as GameMapV2;
      copy.id = nextId(state.world.maps);
      copy.name = `${src.name || '地图'} 副本`;
      state.world.maps.push(copy);
      state.mapIndex = state.world.maps.length - 1;
      state.dirty = true;
    }),

    deleteMap: index => set(state => {
      if (!state.world || state.world.maps.length <= 1) return;
      pushHistory(state);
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

    undo: () => set(state => {
      if (!state.world || !state.past.length) return;
      const prev = state.past.pop()!;
      state.future.unshift(clone(state.world));
      if (state.future.length > 60) state.future.pop();
      state.world = prev;
      state.mapIndex = Math.min(state.mapIndex, Math.max(0, prev.maps.length - 1));
      state.selection = null;
      state.place = null;
      state.dirty = true;
      state.historyKey = '';
      state.historyAt = 0;
    }),

    redo: () => set(state => {
      if (!state.world || !state.future.length) return;
      const next = state.future.shift()!;
      state.past.push(clone(state.world));
      if (state.past.length > 60) state.past.shift();
      state.world = next;
      state.mapIndex = Math.min(state.mapIndex, Math.max(0, next.maps.length - 1));
      state.selection = null;
      state.place = null;
      state.dirty = true;
      state.historyKey = '';
      state.historyAt = 0;
    }),

    clearHistory: () => set(state => {
      state.past = [];
      state.future = [];
      state.historyKey = '';
      state.historyAt = 0;
    }),
  })),
);

export function useCurrentMap(): GameMapV2 | null {
  return useWorldStore(state => state.world?.maps[state.mapIndex] ?? null);
}

export function useMapList(): GameMapV2[] {
  return useWorldStore(state => state.world?.maps ?? []);
}

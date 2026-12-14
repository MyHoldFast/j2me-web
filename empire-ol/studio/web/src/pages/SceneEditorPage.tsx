import { useEffect, useMemo, useState } from 'react';
import {
  App, Button, Drawer, Empty, Input, InputNumber, Modal, Select, Space, Switch, Tag, Tooltip,
} from 'antd';
import {
  AimOutlined, AppstoreAddOutlined, BgColorsOutlined, BlockOutlined, BorderOutlined, ClearOutlined,
  CopyOutlined, DeleteOutlined, DragOutlined, EnvironmentOutlined, EyeOutlined, GlobalOutlined,
  HighlightOutlined, PictureOutlined, PlusOutlined, RedoOutlined, SettingOutlined,
  SnippetsOutlined, TeamOutlined, UndoOutlined,
} from '@ant-design/icons';
import type {
  ContentCatalog, GameMapV2, MonsterGroup, NpcDef, PlaceKind, PropCatalogEntry, TileGroup,
} from '@empire/studio-shared';
import { bakeAutotile, M6K_TILE_INDEX, nextId, TILE_CATALOG } from '@empire/studio-shared';
import { MapCanvas, DEFAULT_LAYERS, type MapLayers, type MapTool } from '@/components/MapCanvas';
import { useCurrentMap, useMapList, useWorldStore, type Selection } from '@/store/worldStore';
import { useMetaQuery } from '@/hooks/queries';
import type { PageKey } from '@/navigation';

interface Props {
  onNavigate: (page: PageKey) => void;
}

type PaletteTab = 'terrain' | 'props' | 'npc' | 'mob' | 'portal';

const MINI_LAYERS: MapLayers = {
  terrain: true, props: false, actors: false, portals: false, collision: false, grid: false,
};

type ClipEntry =
  | { kind: 'object'; data: GameMapV2['placements']['objects'][number] }
  | { kind: 'npc'; data: GameMapV2['placements']['npcs'][number] }
  | { kind: 'mob'; data: GameMapV2['placements']['mobs'][number] }
  | { kind: 'prop'; data: GameMapV2['placements']['props'][number] }
  | { kind: 'portal'; data: GameMapV2['placements']['portals'][number] };

/** 场景内复制板；跨地图切换时仍保留，粘贴按当前地图处理。 */
let sceneClipboard: ClipEntry[] = [];

function assetUrl(file: string): string {
  return '/studio/assets/server/' + file.split('/').map(encodeURIComponent).join('/');
}
function descUrl(desc: number, face = 0, partCode = 0, scale = 2): string {
  return `/studio/api/art/desc.png?desc=${desc}&face=${face}&partCode=${partCode}&frame=0&scale=${scale}`;
}
function propPreview(def?: PropCatalogEntry | null): string | null {
  const file = def?.files?.[0];
  return file ? assetUrl(file) : null;
}
function npcPreview(def?: NpcDef | null): string | null {
  if (!def) return null;
  const raw = def as NpcDef & { face?: number; partCode?: number };
  return descUrl(Number(def.sprite ?? 212), Number(raw.face ?? 0), Number(raw.partCode ?? 0));
}

function resizeMap(m: GameMapV2, key: 'width' | 'height', value: number): void {
  const size = Math.max(5, Math.min(64, Math.round(value)));
  m[key] = size;
  m.grid = Array.from({ length: m.height }, (_, y) =>
    Array.from({ length: m.width }, (_, x) => m.grid[y]?.[x] ?? 0));
  if (m.walk) {
    m.walk = Array.from({ length: m.height }, (_, y) =>
      Array.from({ length: m.width }, (_, x) => m.walk?.[y]?.[x] ?? true));
  }
  m.placements.objects = m.placements.objects.filter(o => o.x < m.width && o.y < m.height);
  m.placements.mobs = m.placements.mobs.filter(o => o.x < m.width && o.y < m.height);
  m.placements.props = m.placements.props.filter(o => o.gx < m.width && o.gy < m.height);
  m.placements.portals = m.placements.portals.filter(o => o.x < m.width && o.y < m.height);
}

const LAYER_ITEMS: Array<{ key: keyof MapLayers; label: string; color: string }> = [
  { key: 'terrain', label: '地形', color: '#5f8c45' },
  { key: 'props', label: '装饰', color: '#e7b75e' },
  { key: 'actors', label: '角色', color: '#6fa8dc' },
  { key: 'portals', label: '传送门', color: '#e06a35' },
  { key: 'collision', label: '碰撞', color: '#e06b62' },
  { key: 'grid', label: '网格', color: '#9d8972' },
];

export function SceneEditorPage({ onNavigate }: Props) {
  const { message, modal } = App.useApp();
  const map = useCurrentMap();
  const maps = useMapList();
  const worldCatalog = useWorldStore(s => s.world?.catalogs) as ContentCatalog | undefined;
  const meta = useMetaQuery();
  const catalog = useMemo(
    () => (worldCatalog ? { ...worldCatalog, props: meta.data?.props ?? worldCatalog.props } : undefined),
    [worldCatalog, meta.data],
  );
  const mapIndex = useWorldStore(s => s.mapIndex);
  const brush = useWorldStore(s => s.brush);
  const erase = useWorldStore(s => s.erase);
  const place = useWorldStore(s => s.place);
  const placeRef = useWorldStore(s => s.placeRef);
  const selection = useWorldStore(s => s.selection);
  const canUndo = useWorldStore(s => s.past.length > 0);
  const canRedo = useWorldStore(s => s.future.length > 0);
  const {
    selectMap, updateMap, addMap, duplicateMap, deleteMap, setBrush, setErase, setPlace,
    setSelection, undo, redo,
  } = useWorldStore();

  const [tool, setTool] = useState<MapTool>('select');
  const [layers, setLayers] = useState<MapLayers>(DEFAULT_LAYERS);
  const [autoTile, setAutoTile] = useState(true);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [paletteTab, setPaletteTab] = useState<PaletteTab>('terrain');
  const [multi, setMulti] = useState<Selection[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [addTileId, setAddTileId] = useState<number | null>(null);
  const [newMapOpen, setNewMapOpen] = useState(false);
  const [newMapName, setNewMapName] = useState('');
  const [newMapW, setNewMapW] = useState(16);
  const [newMapH, setNewMapH] = useState(12);

  // 深链接选中： #/scene?select=npc:1 或 ?multi=npc:0,npc:1,prop:2
  useEffect(() => {
    const apply = () => {
    const query = (window.location.hash.split('?')[1] ?? '');
    const params = new URLSearchParams(query);
    const parseSel = (raw: string): Selection | null => {
      const [kind, index] = raw.split(':');
      if (!['object', 'npc', 'mob', 'prop', 'portal'].includes(kind) || !Number.isFinite(Number(index))) return null;
      return { kind: kind as Selection['kind'], index: Number(index) };
    };
    const mapRaw = params.get('map');
    if (mapRaw) {
      const list = useWorldStore.getState().world?.maps ?? [];
      const index = list.findIndex(m => String(m.id) === mapRaw);
      if (index >= 0) selectMap(index);
    }
    const multiRaw = params.get('multi');
    if (multiRaw) {
      const next = multiRaw.split(',').map(parseSel).filter((x): x is Selection => !!x);
      if (next.length) { setMulti(next); setSelection(next[0]); }
      return;
    }
    const raw = params.get('select');
    if (!raw) return;
    const next = parseSel(raw);
    if (next) { setSelection(next); setMulti([next]); }
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, [setSelection, selectMap]);

  const tileGroups = useMemo(() => {
    if (!map) return [];
    let base = 0;
    return (map.tiles ?? []).map(t => {
      const count = Math.max(1, (t.cols || 1) * (t.rows || 1));
      const def = TILE_CATALOG.find(c => Number(c.id) === Number(t.id));
      const res = (map.resources ?? []).find(r => Number(r.id) === Number(t.id));
      const tileIdx = M6K_TILE_INDEX[Number(t.id)];
      const item = {
        key: `${t.id}`,
        id: Number(t.id),
        base,
        count,
        label: t.desc || def?.desc || t.kind || `tile ${t.id}`,
        thumb: res?.file ? assetUrl(res.file) : tileIdx !== undefined
          ? `/studio/api/art/preview?template=tile:${tileIdx}&scale=2`
          : null,
        color: def?.kind ? ({ grass: '#5f8c45', water: '#345f92', road: '#8b8271', sand: '#bda76d', sandstone: '#a98f63', brick: '#9b6b57' } as Record<string, string>)[def.kind] : '#6b7d5a',
        sub: `${t.cols || 1}×${t.rows || 1}`,
      };
      base += count;
      return item;
    });
  }, [map]);

  const propItems = useMemo(
    () => (catalog?.props ?? []).filter(p => p.files?.length && !p.unsupported),
    [catalog],
  );
  const npcItems = useMemo(() => catalog?.npcs ?? [], [catalog]);
  const mobItems = useMemo(() => (catalog?.monsterGroups ?? []).map(g => {
    const first = g.members?.[0]?.id;
    const def = catalog?.monsters.find(m => Number(m.id) === Number(first));
    return { group: g, def };
  }), [catalog]);
  const portalItems = useMemo(() => catalog?.portals ?? [], [catalog]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (!selection) return;
        e.preventDefault();
        if (multi.length > 1) deleteMulti(); else removeSelection();
        return;
      }
      if (mod && key === 'c') { e.preventDefault(); copySelection(); return; }
      if (mod && key === 'v') { e.preventDefault(); pasteClipboard(); return; }
      if (mod && key === 'd') { e.preventDefault(); duplicateSelection(); return; }
      if (mod && key === 'a') { e.preventDefault(); selectAllPlacements(); return; }
      if (e.key === 'Escape') { setSelection(null); setMulti([]); return; }
      if (e.key.startsWith('Arrow')) {
        if (!selection) return;
        e.preventDefault();
        const step = e.shiftKey ? 5 : 1;
        translateSelection(e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0,
          e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0);
        return;
      }
      if (mod || e.altKey) return;
      if (key === 'v') setTool('select');
      else if (key === 'm') setTool('marquee');
      else if (key === 'b') setTool('terrain');
      else if (key === 'c') setTool('collision');
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  if (!map || !catalog) return <Empty description="还没有地图，请先新建一张" style={{ padding: 60 }} />;

  const maxIndex = Math.max(0, (map.tiles ?? []).reduce((n, t) => n + (t.cols || 1) * (t.rows || 1), 0) - 1);

  const paint = (x: number, y: number) => {
    updateMap(m => {
      // 398 是 48x48 的 2x2 原生无缝草地，必须按图像位置铺四格才能跨块连续。
      const g = tileGroups.find(t => t.base === brush);
      const seamless = g && Number(g.id) === 398 && g.count >= 4;
      m.grid[y][x] = erase ? 0 : seamless
        ? brush + (y % 2) * 2 + (x % 2)
        : Math.min(brush, maxIndex);
      if (autoTile) bakeAutotile(m);
    }, 'paint');
  };

  const defaultWalkable = (m: GameMapV2, x: number, y: number): boolean => {
    const idx = m.grid?.[y]?.[x];
    if (idx == null) return false;
    let base = 0;
    for (const t of m.tiles ?? []) {
      const count = Math.max(1, (t.cols || 1) * (t.rows || 1));
      if (idx >= base && idx < base + count) return t.walk !== false;
      base += count;
    }
    return true;
  };

  const toggleCollision = (x: number, y: number) => {
    updateMap(m => {
      if (!m.walk) {
        m.walk = Array.from({ length: m.height }, (_, yy) =>
          Array.from({ length: m.width }, (_, xx) => defaultWalkable(m, xx, yy)));
      }
      const row = m.walk[y];
      if (row) row[x] = row[x] === false;
    }, 'collision');
  };

  const placeItem = (kind: PlaceKind, ref: number, x: number, y: number) => {
    updateMap(m => {
      const pl = m.placements;
      if (kind === 'npc' || kind === 'object') {
        const instanceId = Math.max(500000, ...pl.objects.map(o => o.instanceId ?? 0)) + 1;
        pl.objects.push({ kind, refId: Number(ref), x, y, instanceId });
      } else if (kind === 'mob') {
        const g = catalog.monsterGroups.find(x2 => Number(x2.id) === Number(ref));
        const d = g ? catalog.monsters.find(x2 => Number(x2.id) === Number(g.members?.[0]?.id)) : null;
        const instanceId = Math.max(0, ...pl.mobs.map(o => o.instanceId)) + 1;
        pl.mobs.push({
          instanceId, groupId: Number(ref), x, y, range: 1, w: 1,
          model: d?.bz ?? 401, level: d?.level ?? 1,
        });
      } else if (kind === 'prop') {
        pl.props.push({ propId: Number(ref), gx: x, gy: y, frame: 1, anim: true });
      } else if (kind === 'portal') {
        const target = maps.find(m2 => m2.id !== m.id) ?? m;
        pl.portals.push({
          portalId: Number(ref), x, y,
          targetMapId: target.id, targetX: target.entry.x, targetY: target.entry.y,
        });
        const def = catalog.portals.find(p => Number(p.id) === Number(ref));
        if (def && !pl.props.some(p => Number(p.propId) === Number(def.gatePropId) && p.gx === x && p.gy === y)) {
          pl.props.push({ propId: def.gatePropId, gx: x, gy: y, frame: 1, anim: def.animation === 'pulse' });
        }
      }
    }, 'place');
  };

  const placeAt = (x: number, y: number, keep: boolean) => {
    if (!place) return;
    const ref = placeRef ?? (place === 'npc' ? npcItems[0]?.id
      : place === 'mob' ? mobItems[0]?.group.id
        : place === 'prop' ? propItems[0]?.id
          : portalItems[0]?.id);
    if (ref == null) return;
    placeItem(place, Number(ref), x, y);
    if (!keep) setPlace(null);
  };

  const startDrag = (e: React.DragEvent, data: unknown) => {
    e.dataTransfer.setData('text/plain', JSON.stringify(data));
    e.dataTransfer.effectAllowed = 'copy';
  };

  const handleDrop = (cell: { x: number; y: number }, payload: string) => {
    try {
      const data = JSON.parse(payload) as { type: 'terrain'; base: number } | { type: 'place'; kind: PlaceKind; ref: number };
      if (data.type === 'terrain') {
        setErase(false);
        setBrush(data.base);
        setTool('terrain');
        updateMap(m => {
          m.grid[cell.y][cell.x] = data.base;
          if (autoTile) bakeAutotile(m);
        }, 'drop');
      } else if (data.type === 'place') {
        placeItem(data.kind, data.ref, cell.x, cell.y);
        setPlace(data.kind, data.ref);
        setTool('place');
      }
    } catch { /* 忽略非本应用的拖拽 */ }
  };

  function removeSelection() {
    if (!selection) return;
    updateMap(m => {
      if (selection.kind === 'object') m.placements.objects.splice(selection.index, 1);
      else if (selection.kind === 'npc') m.placements.npcs.splice(selection.index, 1);
      else if (selection.kind === 'mob') m.placements.mobs.splice(selection.index, 1);
      else if (selection.kind === 'prop') m.placements.props.splice(selection.index, 1);
      else if (selection.kind === 'portal') {
        const portal = m.placements.portals[selection.index];
        const def = portal ? catalog?.portals.find(p => Number(p.id) === Number(portal.portalId)) : null;
        if (portal && def) {
          m.placements.props = m.placements.props.filter(p =>
            !(Number(p.propId) === Number(def.gatePropId) && p.gx === portal.x && p.gy === portal.y));
        }
        m.placements.portals.splice(selection.index, 1);
      }
    });
    setSelection(null);
    setMulti([]);
  }

  const sameSel = (a: Selection, b: Selection) => a.kind === b.kind && a.index === b.index;

  const setPrimary = (hit: Selection | null, additive = false) => {
    if (additive && hit) {
      const exists = multi.some(s => sameSel(s, hit));
      const next = exists ? multi.filter(s => !sameSel(s, hit)) : [...multi, hit];
      setMulti(next);
      setSelection(next[0] ?? null);
      return;
    }
    // 点中的对象已在多选里：保留多选，方便整体拖动。
    if (hit && multi.length > 1 && multi.some(s => sameSel(s, hit))) {
      setSelection(hit);
      return;
    }
    setSelection(hit);
    setMulti(hit ? [hit] : []);
  };

  const marqueeSelect = (r: { x1: number; y1: number; x2: number; y2: number }) => {
    const next: Selection[] = [];
    const inside = (x: number, y: number) => x >= r.x1 && x <= r.x2 && y >= r.y1 && y <= r.y2;
    (map.placements.objects ?? []).forEach((o, i) => { if (inside(Number(o.x), Number(o.y))) next.push({ kind: 'object', index: i }); });
    (map.placements.npcs ?? []).forEach((p, i) => {
      if (inside(Math.floor(Number(p.x) / 24), Math.floor(Number(p.y) / 24))) next.push({ kind: 'npc', index: i });
    });
    (map.placements.mobs ?? []).forEach((p, i) => { if (inside(Number(p.x), Number(p.y))) next.push({ kind: 'mob', index: i }); });
    (map.placements.props ?? []).forEach((p, i) => { if (inside(Number(p.gx), Number(p.gy))) next.push({ kind: 'prop', index: i }); });
    (map.placements.portals ?? []).forEach((p, i) => { if (inside(Number(p.x), Number(p.y))) next.push({ kind: 'portal', index: i }); });
    setMulti(next);
    setSelection(next[0] ?? null);
  };

  const deleteMulti = () => {
    if (!multi.length) return;
    updateMap(m => {
      const gates = multi.filter(s => s.kind === 'portal').map(s => {
        const p = m.placements.portals[s.index];
        if (!p) return null;
        const def = catalog.portals.find(d => Number(d.id) === Number(p.portalId));
        return { p, def };
      }).filter(Boolean) as Array<{ p: { x: number; y: number }; def?: { gatePropId: number } }>;
      for (const sel of [...multi].sort((a, b) => b.index - a.index)) {
        if (sel.kind === 'object') m.placements.objects.splice(sel.index, 1);
        else if (sel.kind === 'npc') m.placements.npcs.splice(sel.index, 1);
        else if (sel.kind === 'mob') m.placements.mobs.splice(sel.index, 1);
        else if (sel.kind === 'prop') m.placements.props.splice(sel.index, 1);
        else if (sel.kind === 'portal') m.placements.portals.splice(sel.index, 1);
      }
      for (const { p, def } of gates) {
        if (def) m.placements.props = m.placements.props.filter(x => !(Number(x.propId) === Number(def.gatePropId) && x.gx === p.x && x.gy === p.y));
      }
    });
    setMulti([]);
    setSelection(null);
  };

  const currentSelections = (): Selection[] => (multi.length ? multi : selection ? [selection] : []);

  const copySelection = (notify = true) => {
    const sels = currentSelections();
    if (!sels.length) return 0;
    const next: ClipEntry[] = [];
    for (const sel of sels) {
      if (sel.kind === 'object') {
        const d = map.placements.objects[sel.index];
        if (d) next.push({ kind: 'object', data: structuredClone(d) });
      } else if (sel.kind === 'npc') {
        const d = map.placements.npcs[sel.index];
        if (d) next.push({ kind: 'npc', data: structuredClone(d) });
      } else if (sel.kind === 'mob') {
        const d = map.placements.mobs[sel.index];
        if (d) next.push({ kind: 'mob', data: structuredClone(d) });
      } else if (sel.kind === 'prop') {
        const d = map.placements.props[sel.index];
        if (d) next.push({ kind: 'prop', data: structuredClone(d) });
      } else {
        const d = map.placements.portals[sel.index];
        if (d) next.push({ kind: 'portal', data: structuredClone(d) });
      }
    }
    sceneClipboard = next;
    if (notify) message.success(`已复制 ${next.length} 个对象`);
    return next.length;
  };

  const pasteClipboard = (dx = 1, dy = 1, notify = true) => {
    if (!sceneClipboard.length) return;
    updateMap(m => {
      let nextObject = Math.max(500000, ...m.placements.objects.map(o => o.instanceId ?? 0)) + 1;
      let nextMob = Math.max(0, ...m.placements.mobs.map(o => o.instanceId)) + 1;
      let nextProp = Math.max(0, ...m.placements.props.map(o => o.instanceId ?? 0)) + 1;
      const clampX = (v: number) => Math.max(0, Math.min(m.width - 1, v));
      const clampY = (v: number) => Math.max(0, Math.min(m.height - 1, v));
      for (const entry of sceneClipboard) {
        if (entry.kind === 'object') {
          const o = structuredClone(entry.data);
          m.placements.objects.push({ ...o, x: clampX(Number(o.x) + dx), y: clampY(Number(o.y) + dy), instanceId: nextObject++ });
        } else if (entry.kind === 'npc') {
          const o = structuredClone(entry.data);
          m.placements.npcs.push({
            ...o,
            x: clampX(Math.floor(Number(o.x) / 24) + dx) * 24,
            y: clampY(Math.floor(Number(o.y) / 24) + dy) * 24,
          });
        } else if (entry.kind === 'mob') {
          const o = structuredClone(entry.data);
          m.placements.mobs.push({ ...o, x: clampX(Number(o.x) + dx), y: clampY(Number(o.y) + dy), instanceId: nextMob++ });
        } else if (entry.kind === 'prop') {
          const o = structuredClone(entry.data);
          m.placements.props.push({ ...o, gx: clampX(Number(o.gx) + dx), gy: clampY(Number(o.gy) + dy), instanceId: nextProp++ });
        } else {
          const o = structuredClone(entry.data);
          const x = clampX(Number(o.x) + dx);
          const y = clampY(Number(o.y) + dy);
          m.placements.portals.push({ ...o, x, y });
          const def = catalog.portals.find(p => Number(p.id) === Number(o.portalId));
          if (def && !m.placements.props.some(p => Number(p.propId) === Number(def.gatePropId) && p.gx === x && p.gy === y)) {
            m.placements.props.push({ propId: def.gatePropId, gx: x, gy: y, frame: 1, anim: def.animation === 'pulse' });
          }
        }
      }
    }, 'paste');
    setSelection(null);
    setMulti([]);
    if (notify) message.success(`已粘贴 ${sceneClipboard.length} 个对象（偏移 ${dx},${dy}）`);
  };

  const duplicateSelection = () => {
    const n = copySelection(false);
    if (!n) return;
    // 不能依赖 copy 后立刻读状态；这里直接把复制板按 +1,+1 粘贴。
    pasteClipboard(1, 1, false);
    message.success(`已原位复制 ${n} 个对象`);
  };

  const translateSelection = (dx: number, dy: number) => {
    if (!dx && !dy) return;
    const sels = currentSelections();
    if (!sels.length) return;
    updateMap(m => {
      const clampX = (v: number) => Math.max(0, Math.min(m.width - 1, v));
      const clampY = (v: number) => Math.max(0, Math.min(m.height - 1, v));
      for (const sel of sels) {
        if (sel.kind === 'object') {
          const o = m.placements.objects[sel.index];
          if (o) { o.x = clampX(Number(o.x) + dx); o.y = clampY(Number(o.y) + dy); }
        } else if (sel.kind === 'npc') {
          const o = m.placements.npcs[sel.index];
          if (o) {
            o.x = clampX(Math.floor(Number(o.x) / 24) + dx) * 24;
            o.y = clampY(Math.floor(Number(o.y) / 24) + dy) * 24;
          }
        } else if (sel.kind === 'mob') {
          const o = m.placements.mobs[sel.index];
          if (o) { o.x = clampX(Number(o.x) + dx); o.y = clampY(Number(o.y) + dy); }
        } else if (sel.kind === 'prop') {
          const o = m.placements.props[sel.index];
          if (o) { o.gx = clampX(Number(o.gx) + dx); o.gy = clampY(Number(o.gy) + dy); }
        } else {
          const o = m.placements.portals[sel.index];
          if (o) {
            const nx = clampX(Number(o.x) + dx);
            const ny = clampY(Number(o.y) + dy);
            const def = catalog.portals.find(p => Number(p.id) === Number(o.portalId));
            const gate = def ? m.placements.props.find(p => Number(p.propId) === Number(def.gatePropId))
              : null;
            if (gate) {
              // 只移动与旧门位重合的那一个门资源，避免误动其它门。
              if (Number(gate.gx) === Number(o.x) && Number(gate.gy) === Number(o.y)) { gate.gx = nx; gate.gy = ny; }
            }
            o.x = nx; o.y = ny;
          }
        }
      }
    }, 'move');
  };

  const selectAllPlacements = () => {
    const next: Selection[] = [];
    (map.placements.objects ?? []).forEach((_o, i) => next.push({ kind: 'object', index: i }));
    (map.placements.npcs ?? []).forEach((_o, i) => next.push({ kind: 'npc', index: i }));
    (map.placements.mobs ?? []).forEach((_o, i) => next.push({ kind: 'mob', index: i }));
    (map.placements.props ?? []).forEach((_o, i) => next.push({ kind: 'prop', index: i }));
    (map.placements.portals ?? []).forEach((_o, i) => next.push({ kind: 'portal', index: i }));
    setMulti(next);
    setSelection(next[0] ?? null);
  };

  const pickTerrain = (item: { base: number }) => {
    setErase(false);
    setBrush(item.base);
    setTool('terrain');
  };
  const pickProp = (p: PropCatalogEntry) => { setPlace('prop', p.id); setTool('place'); };
  const pickNpc = (n: NpcDef) => { setPlace('npc', n.id); setTool('place'); };
  const pickMob = (g: MonsterGroup) => { setPlace('mob', g.id); setTool('place'); };
  const pickPortal = (id: number) => { setPlace('portal', id); setTool('place'); };

  const activeTile = tileGroups.find(g => g.base === brush);
  const activePlaceLabel = place === 'npc'
    ? npcItems.find(n => Number(n.id) === Number(placeRef))?.name ?? `NPC ${placeRef}`
    : place === 'mob'
      ? `怪物组 ${placeRef}`
      : place === 'prop'
        ? propItems.find(p => Number(p.id) === Number(placeRef))?.desc ?? `装饰 ${placeRef}`
        : place === 'portal'
          ? portalItems.find(p => Number(p.id) === Number(placeRef))?.name ?? `传送门 ${placeRef}`
          : null;

  const counts = {
    npcs: (map.placements.npcs?.length ?? 0) + (map.placements.objects?.filter(o => o.kind === 'npc').length ?? 0),
    mobs: map.placements.mobs?.length ?? 0,
    props: map.placements.props?.length ?? 0,
    portals: map.placements.portals?.length ?? 0,
  };

  return (
    <div className="sve-root">
      <div className="sve-top">
        <div className="sve-scene-title">
          <GlobalOutlined />
          <b>{map.name || '未命名场景'}</b>
          <Tag className="mono">#{map.id}</Tag>
          <span className="sve-dim">{map.width}×{map.height}</span>
        </div>
        <div className="sve-layer-chips">
          {LAYER_ITEMS.map(l => (
            <button
              key={l.key}
              className={`sve-chip ${layers[l.key] ? 'on' : ''}`}
              onClick={() => setLayers(v => ({ ...v, [l.key]: !v[l.key] }))}
              title={`${layers[l.key] ? '隐藏' : '显示'}${l.label}`}
            >
              <i style={{ background: l.color }} />
              {l.label}
            </button>
          ))}
        </div>
        <div className="sve-top-actions">
          <label className="sve-switch"><Switch size="small" checked={autoTile} onChange={setAutoTile} />自动拼贴</label>
          <Tooltip title="橡皮擦：地形笔刷擦回空格（B 切换地形）">
            <Button size="small" type={erase ? 'primary' : 'text'} icon={<ClearOutlined />} onClick={() => setErase(!erase)}>橡皮</Button>
          </Tooltip>
          <Tooltip title="撤销 (⌘Z)"><Button size="small" type="text" icon={<UndoOutlined />} disabled={!canUndo} onClick={undo} /></Tooltip>
          <Tooltip title="重做 (⇧⌘Z)"><Button size="small" type="text" icon={<RedoOutlined />} disabled={!canRedo} onClick={redo} /></Tooltip>
          <Button size="small" icon={<SettingOutlined />} onClick={() => setSettingsOpen(true)}>场景设置</Button>
        </div>
      </div>

      <div className="sve-body">
        <aside className="sve-left">
          <div className="sve-maps-head">
            <span>场景</span>
            <Space size={2}>
              <Tooltip title="新建场景"><Button size="small" type="text" icon={<PlusOutlined />} onClick={() => {
                setNewMapName('');
                setNewMapW(16);
                setNewMapH(12);
                setNewMapOpen(true);
              }} /></Tooltip>
            </Space>
          </div>
          <div className="sve-maps">
            {maps.map((m, i) => (
              <button
                key={m.id}
                className={`sve-map-card ${i === mapIndex ? 'active' : ''}`}
                onClick={() => selectMap(i)}
              >
                <span className="sve-map-mini">
                  <MapCanvas map={m} catalog={catalog} tool="select" place={null} mini realTiles layers={MINI_LAYERS} />
                </span>
                <span className="sve-map-meta">
                  <b>{m.name || '未命名'}</b>
                  <span>#{m.id} · {m.width}×{m.height}</span>
                </span>
                <span className="sve-map-actions">
                  <Tooltip title="复制"><Button size="small" type="text" icon={<CopyOutlined />} onClick={e => { e.stopPropagation(); selectMap(i); duplicateMap(i); }} /></Tooltip>
                  <Tooltip title="删除"><Button size="small" type="text" danger icon={<DeleteOutlined />} disabled={maps.length <= 1} onClick={e => {
                    e.stopPropagation();
                    modal.confirm({ title: `删除场景「${m.name || m.id}」？`, onOk: () => deleteMap(i), okButtonProps: { danger: true } });
                  }} /></Tooltip>
                </span>
              </button>
            ))}
          </div>

          <div className="sve-palette">
            <div className="sve-palette-tabs">
              <button className={paletteTab === 'terrain' ? 'active' : ''} onClick={() => setPaletteTab('terrain')} title="地形"><BgColorsOutlined /><span>地形</span></button>
              <button className={paletteTab === 'props' ? 'active' : ''} onClick={() => setPaletteTab('props')} title="装饰"><PictureOutlined /><span>装饰</span></button>
              <button className={paletteTab === 'npc' ? 'active' : ''} onClick={() => setPaletteTab('npc')} title="NPC"><TeamOutlined /><span>NPC</span></button>
              <button className={paletteTab === 'mob' ? 'active' : ''} onClick={() => setPaletteTab('mob')} title="怪物"><HighlightOutlined /><span>怪物</span></button>
              <button className={paletteTab === 'portal' ? 'active' : ''} onClick={() => setPaletteTab('portal')} title="传送门"><EnvironmentOutlined /><span>门</span></button>
            </div>
            <div className="sve-palette-scroll">
              {paletteTab === 'terrain' && (
                <div className="sve-palette-grid">
                  {tileGroups.map(g => (
                    <button
                      key={g.key}
                      className={`sve-pal-item ${activeTile?.key === g.key && tool === 'terrain' ? 'active' : ''}`}
                      onClick={() => pickTerrain(g)}
                      draggable
                      onDragStart={e => startDrag(e, { type: 'terrain', base: g.base })}
                      title={`${g.label} · ${g.sub} · 起点 #${g.base} · 可拖到画布`}
                    >
                      <span className="sve-pal-thumb" style={{ background: g.color }}>
                        {g.thumb ? <img src={g.thumb} alt="" onError={e => { (e.target as HTMLImageElement).style.display = 'none'; }} /> : null}
                      </span>
                      <span className="sve-pal-name">{g.label}</span>
                      <span className="sve-pal-sub">{g.sub}</span>
                    </button>
                  ))}
                  {!tileGroups.length && <div className="sve-empty">这张图还没有图块组，去「场景设置」添加。</div>}
                </div>
              )}
              {paletteTab === 'props' && (
                <div className="sve-palette-grid">
                  {propItems.map(p => (
                    <button
                      key={p.id}
                      className={`sve-pal-item ${place === 'prop' && Number(placeRef) === Number(p.id) ? 'active' : ''}`}
                      onClick={() => pickProp(p)}
                      draggable
                      onDragStart={e => startDrag(e, { type: 'place', kind: 'prop', ref: p.id })}
                      title={`${p.id} · ${p.desc} · 可拖到画布`}
                    >
                      <span className="sve-pal-thumb">
                        {propPreview(p) ? <img src={propPreview(p)!} alt="" /> : <PictureOutlined />}
                      </span>
                      <span className="sve-pal-name">{p.desc || `装饰 ${p.id}`}</span>
                      <span className="sve-pal-sub">{p.w && p.h ? `${p.w}×${p.h}` : p.id}</span>
                    </button>
                  ))}
                  {!propItems.length && <div className="sve-empty">没有已切片的装饰。</div>}
                </div>
              )}
              {paletteTab === 'npc' && (
                <div className="sve-palette-grid">
                  {npcItems.map(n => (
                    <button
                      key={n.id}
                      className={`sve-pal-item ${place === 'npc' && Number(placeRef) === Number(n.id) ? 'active' : ''}`}
                      onClick={() => pickNpc(n)}
                      draggable
                      onDragStart={e => startDrag(e, { type: 'place', kind: 'npc', ref: n.id })}
                      title={`${n.id} · ${n.name} · 可拖到画布`}
                    >
                      <span className="sve-pal-thumb">
                        {npcPreview(n) ? <img src={npcPreview(n)!} alt="" /> : <TeamOutlined />}
                      </span>
                      <span className="sve-pal-name">{n.name}</span>
                      <span className="sve-pal-sub">#{n.id}</span>
                    </button>
                  ))}
                </div>
              )}
              {paletteTab === 'mob' && (
                <div className="sve-palette-grid">
                  {mobItems.map(({ group, def }) => (
                    <button
                      key={group.id}
                      className={`sve-pal-item ${place === 'mob' && Number(placeRef) === Number(group.id) ? 'active' : ''}`}
                      onClick={() => pickMob(group)}
                      draggable
                      onDragStart={e => startDrag(e, { type: 'place', kind: 'mob', ref: group.id })}
                      title={`怪物组 ${group.id} · ${group.members?.length ?? 0} 只 · 可拖到画布`}
                    >
                      <span className="sve-pal-thumb">
                        {def ? <img src={descUrl(def.bz ?? 401, Number((def as { face?: number }).face ?? 0), Number((def as { partCode?: number }).partCode ?? 0))} alt="" /> : <HighlightOutlined />}
                      </span>
                      <span className="sve-pal-name">{def?.name ?? `组 ${group.id}`}</span>
                      <span className="sve-pal-sub">{group.members?.length ?? 0} 只</span>
                    </button>
                  ))}
                </div>
              )}
              {paletteTab === 'portal' && (
                <div className="sve-palette-grid">
                  {portalItems.map(p => {
                    const gate = catalog.props.find(x => Number(x.id) === Number(p.gatePropId));
                    return (
                      <button
                        key={p.id}
                        className={`sve-pal-item ${place === 'portal' && Number(placeRef) === Number(p.id) ? 'active' : ''}`}
                        onClick={() => pickPortal(p.id)}
                        draggable
                        onDragStart={e => startDrag(e, { type: 'place', kind: 'portal', ref: p.id })}
                        title={`${p.id} · ${p.name} · 可拖到画布`}
                      >
                        <span className="sve-pal-thumb">
                          {propPreview(gate) ? <img src={propPreview(gate)!} alt="" /> : <EnvironmentOutlined />}
                        </span>
                        <span className="sve-pal-name">{p.name}</span>
                        <span className="sve-pal-sub">→ #{p.id}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </aside>

        <div className="sve-canvas">
          <MapCanvas
            map={map}
            catalog={catalog}
            tool={tool}
            place={place}
            selected={multi.length > 1 ? multi : selection}
            realTiles
            layers={layers}
            onPaint={paint}
            onCollision={toggleCollision}
            onPlace={placeAt}
            onSelect={setPrimary}
            onHover={setHover}
            onDropCell={handleDrop}
            onMarquee={marqueeSelect}
            onTranslate={translateSelection}
            onMove={(sel, x, y) => {
              updateMap(m => {
                if (sel.kind === 'object') {
                  const o = m.placements.objects[sel.index];
                  if (o) { o.x = x; o.y = y; }
                } else if (sel.kind === 'npc') {
                  const o = m.placements.npcs[sel.index];
                  if (o) { o.x = x * 24; o.y = y * 24; }
                } else if (sel.kind === 'mob') {
                  const o = m.placements.mobs[sel.index];
                  if (o) { o.x = x; o.y = y; }
                } else if (sel.kind === 'prop') {
                  const o = m.placements.props[sel.index];
                  if (o) { o.gx = x; o.gy = y; }
                } else if (sel.kind === 'portal') {
                  const o = m.placements.portals[sel.index];
                  if (o) {
                    const def = catalog.portals.find(p => Number(p.id) === Number(o.portalId));
                    const gate = def ? m.placements.props.find(p => Number(p.propId) === Number(def.gatePropId)
                      && p.gx === o.x && p.gy === o.y) : null;
                    if (gate) { gate.gx = x; gate.gy = y; }
                    o.x = x; o.y = y;
                  }
                }
              }, 'move');
            }}
          />

          <div className="sve-tools">
            {([
              ['select', '选择 (V)', <AimOutlined />],
              ['marquee', '框选 (M)', <BorderOutlined />],
              ['pan', '抓手 (空格拖拽)', <DragOutlined />],
              ['terrain', '地形笔刷 (B)', <BgColorsOutlined />],
              ['place', '放置 (点击资产后)', <AppstoreAddOutlined />],
              ['collision', '碰撞笔刷 (C)', <BlockOutlined />],
            ] as Array<[MapTool, string, React.ReactNode]>).map(([t, title, icon]) => (
              <Tooltip key={t} title={title} placement="right">
                <button
                  className={`sve-tool ${tool === t ? 'active' : ''}`}
                  data-tool={t}
                  aria-pressed={tool === t}
                  title={title}
                  onClick={() => setTool(t)}
                >{icon}</button>
              </Tooltip>
            ))}
          </div>

          {multi.length > 1 && (
            <div className="sve-multi-bar">
              <span><b>{multi.length}</b> 个对象</span>
              <Button size="small" icon={<CopyOutlined />} onClick={() => copySelection()}>复制</Button>
              <Button size="small" icon={<SnippetsOutlined />} onClick={() => pasteClipboard()}>粘贴</Button>
              <Button size="small" onClick={duplicateSelection}>原位复制</Button>
              <Button size="small" danger onClick={deleteMulti}>删除</Button>
              <Button size="small" onClick={() => { setMulti([]); setSelection(null); }}>取消</Button>
            </div>
          )}

          <div className="sve-brush-badge">
            {tool === 'terrain' && activeTile ? <><i style={{ background: activeTile.color }} />{activeTile.label}</> : null}
            {tool === 'place' && activePlaceLabel ? <><AppstoreAddOutlined />{activePlaceLabel}</> : null}
            {tool === 'collision' ? <><BlockOutlined />碰撞</> : null}
            {tool === 'select' ? <><AimOutlined />选择/拖拽</> : null}
            {tool === 'marquee' ? <><BorderOutlined />框选</> : null}
          </div>

          <div className="sve-hover">
            {hover ? `x ${hover.x} · y ${hover.y}` : '移入画布查看坐标'}
            {multi.length > 1 ? ` · 已选 ${multi.length} 个对象` : selection ? ` · 已选 ${selection.kind} #${selection.index}` : ''}
          </div>
        </div>

        <aside className="sve-right">
          {multi.length > 1 ? (
            <div className="sve-inspector">
              <div className="sve-inspector-head">
                <div><span className="sve-kicker">批量选择</span><h2>{multi.length} 个对象</h2></div>
              </div>
              <div className="sve-inspector-body">
                <div className="sve-stat-grid">
                  {(['npc', 'mob', 'prop', 'portal', 'object'] as const).map(k => {
                    const n = multi.filter(x => x.kind === k).length;
                    return n ? <div key={k}><span>{k === 'object' ? '物件' : k === 'npc' ? 'NPC' : k === 'mob' ? '怪物' : k === 'prop' ? '装饰' : '传送门'}</span><b>{n}</b></div> : null;
                  })}
                </div>
                <Button danger block onClick={deleteMulti}>删除选中</Button>
                <Button block onClick={() => copySelection()} style={{ marginTop: 6 }}>复制选中</Button>
                <Button block onClick={() => pasteClipboard()} style={{ marginTop: 6 }}>粘贴到 (1,1)</Button>
                <Button block onClick={() => { setMulti([]); setSelection(null); }} style={{ marginTop: 6 }}>取消选择</Button>
                <div className="sve-summary-note">框选或 Shift 点选后可整体拖动、复制粘贴、批量删除。方向键微调，Delete 删除。</div>
              </div>
            </div>
          ) : selection ? (
            <SelectionInspector
              selection={selection}
              map={map}
              catalog={catalog}
              onDelete={removeSelection}
              onNavigate={onNavigate}
              onChange={(fn) => updateMap(m => fn(m), 'inspector')}
            />
          ) : (
            <SceneSummary
              map={map}
              counts={counts}
              layers={layers}
              onLayers={setLayers}
              onSettings={() => setSettingsOpen(true)}
              unsupported={(map.placements.props ?? []).filter(p => {
                const def = catalog.props.find(x => Number(x.id) === Number(p.propId));
                return def && (!def.files?.length || def.unsupported);
              }).length}
            />
          )}
        </aside>
      </div>

      <Drawer
        title="场景设置"
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        width={430}
        className="sve-drawer"
      >
        <div className="sve-form-section">基本</div>
        <div className="sve-form-row"><label>名称</label><Input value={map.name} onChange={e => updateMap(m => { m.name = e.target.value; }, 'map-name')} /></div>
        <div className="sve-form-row"><label>宽 / 高（格）</label><Space.Compact><InputNumber value={map.width} min={5} max={64} onChange={v => updateMap(m => resizeMap(m, 'width', Number(v ?? m.width)), 'map-size')} /><InputNumber value={map.height} min={5} max={64} onChange={v => updateMap(m => resizeMap(m, 'height', Number(v ?? m.height)), 'map-size')} /></Space.Compact></div>
        <div className="sve-form-row"><label>世界坐标 X / Y</label><Space.Compact><InputNumber value={map.world?.x ?? 0} onChange={v => updateMap(m => { m.world = { ...(m.world ?? { levelMin: 1, levelMax: 10, x: 0, y: 0 }), x: Number(v ?? 0) }; }, 'map-world')} /><InputNumber value={map.world?.y ?? 0} onChange={v => updateMap(m => { m.world = { ...(m.world ?? { levelMin: 1, levelMax: 10, x: 0, y: 0 }), y: Number(v ?? 0) }; }, 'map-world')} /></Space.Compact></div>
        <div className="sve-form-row"><label>等级范围</label><Space.Compact><InputNumber value={map.world?.levelMin ?? 1} onChange={v => updateMap(m => { m.world = { ...(m.world ?? { x: 0, y: 0, levelMin: 1, levelMax: 10 }), levelMin: Number(v ?? 1) }; }, 'map-level')} /><InputNumber value={map.world?.levelMax ?? 10} onChange={v => updateMap(m => { m.world = { ...(m.world ?? { x: 0, y: 0, levelMin: 1, levelMax: 10 }), levelMax: Number(v ?? 10) }; }, 'map-level')} /></Space.Compact></div>
        <div className="sve-form-row"><label>出生点 X / Y</label><Space.Compact><InputNumber value={map.entry?.x ?? 48} onChange={v => updateMap(m => { m.entry = { ...(m.entry ?? { x: 48, y: 48, dir: 0 }), x: Number(v ?? 0) }; }, 'map-entry')} /><InputNumber value={map.entry?.y ?? 48} onChange={v => updateMap(m => { m.entry = { ...(m.entry ?? { x: 48, y: 48, dir: 0 }), y: Number(v ?? 0) }; }, 'map-entry')} /></Space.Compact></div>

        <div className="sve-form-section">图块组 <span>{map.tiles?.length ?? 0}</span></div>
        <div className="sve-tile-groups">
          {tileGroups.map(g => (
            <div key={g.key} className="sve-tile-group">
              <span className="sve-pal-thumb" style={{ background: g.color }}>
                {g.thumb ? <img src={g.thumb} alt="" /> : null}
              </span>
              <span className="sve-tg-meta"><b>#{g.id}</b><span>{g.label} · {g.sub}</span></span>
              <label className="sve-tg-walk">
                <Switch size="small" checked={map.tiles.find(t => Number(t.id) === g.id)?.walk !== false}
                  onChange={v => updateMap(m => { const t = m.tiles.find(t2 => Number(t2.id) === g.id); if (t) t.walk = v; }, 'tile-walk')} />
                可走
              </label>
            </div>
          ))}
        </div>
        <div className="sve-add-tile">
          <Select
            style={{ flex: 1 }}
            placeholder="添加图块组…"
            value={addTileId ?? undefined}
            onChange={setAddTileId}
            options={TILE_CATALOG.filter(c => !map.tiles.some(t => Number(t.id) === Number(c.id)))
              .map(c => ({ value: c.id, label: `#${c.id} ${c.desc ?? c.kind ?? ''}` }))}
          />
          <Button icon={<PlusOutlined />} disabled={addTileId == null} onClick={() => {
            const def = TILE_CATALOG.find(c => Number(c.id) === Number(addTileId));
            if (!def) return;
            updateMap(m => { m.tiles.push({ id: def.id, cols: def.cols, rows: def.rows, kind: def.kind, desc: def.desc } as TileGroup); });
            setAddTileId(null);
            message.success('已添加图块组');
          }}>添加</Button>
        </div>
        <div className="sve-drawer-note">
          属性只影响这张场景；实体定义去「内容 / 角色」改，改一处所有引用同步。
        </div>
      </Drawer>

      <Modal
        title="新建场景"
        open={newMapOpen}
        onCancel={() => setNewMapOpen(false)}
        okText="创建"
        onOk={() => {
          addMap({ name: newMapName || undefined, width: newMapW, height: newMapH });
          setNewMapOpen(false);
          message.success(`已创建场景${newMapName ? `「${newMapName}」` : ''}`);
        }}
      >
        <div className="sve-form-row" style={{ marginBottom: 10 }}>
          <label style={{ width: 72 }}>名称</label>
          <Input autoFocus value={newMapName} onChange={e => setNewMapName(e.target.value)} placeholder={`新地图 ${nextId(maps)}`} />
        </div>
        <div className="sve-form-row">
          <label style={{ width: 72 }}>宽 / 高</label>
          <Space.Compact>
            <InputNumber min={5} max={64} value={newMapW} onChange={v => setNewMapW(Number(v ?? 16))} addonAfter="格" />
            <InputNumber min={5} max={64} value={newMapH} onChange={v => setNewMapH(Number(v ?? 12))} addonAfter="格" />
          </Space.Compact>
        </div>
        <div className="sve-summary-note">新场景会沿用当前地图的图块组与资源，只清空摆放；id 自动分配。</div>
      </Modal>
    </div>
  );
}

function SceneSummary({ map, counts, layers, onLayers, onSettings, unsupported }: {
  map: GameMapV2;
  counts: { npcs: number; mobs: number; props: number; portals: number };
  layers: MapLayers;
  onLayers: (v: MapLayers) => void;
  onSettings: () => void;
  unsupported: number;
}) {
  return (
    <div className="sve-summary">
      <div className="sve-summary-head">
        <div><span className="sve-kicker">场景概览</span><h2>{map.name || '未命名场景'}</h2></div>
        <Button size="small" icon={<SettingOutlined />} onClick={onSettings}>设置</Button>
      </div>
      <div className="sve-stat-grid">
        <div><TeamOutlined /><b>{counts.npcs}</b><span>NPC</span></div>
        <div><HighlightOutlined /><b>{counts.mobs}</b><span>怪物</span></div>
        <div><PictureOutlined /><b>{counts.props}</b><span>装饰</span></div>
        <div><EnvironmentOutlined /><b>{counts.portals}</b><span>传送门</span></div>
      </div>
      <div className="sve-summary-section">图层</div>
      <div className="sve-layer-list">
        {LAYER_ITEMS.map(l => (
          <button key={l.key} className={`sve-layer-row ${layers[l.key] ? 'on' : ''}`} onClick={() => onLayers({ ...layers, [l.key]: !layers[l.key] })}>
            <i style={{ background: l.color }} />
            <span>{l.label}</span>
            {layers[l.key] ? <EyeOutlined /> : <span className="sve-off">隐藏</span>}
          </button>
        ))}
      </div>
      {unsupported > 0 && (
        <div className="sve-warn">{unsupported} 个未切片图集不会在客户端绘制；去资源库先切片/合成。</div>
      )}
      <div className="sve-summary-section">操作</div>
      <Space direction="vertical" style={{ width: '100%' }} size={6}>
        <Button block onClick={onSettings}>场景属性 / 图块组</Button>
        <Button block type="text" onClick={() => onLayers(DEFAULT_LAYERS)}>恢复默认图层</Button>
      </Space>
      <div className="sve-summary-note">
        点击画布上的对象选中；从左侧资产盘选地形/装饰/NPC/怪物/门，再点画布放置。空格或中键拖动画布。
      </div>
    </div>
  );
}

function SelectionInspector({ selection, map, catalog, onDelete, onNavigate, onChange }: {
  selection: Selection;
  map: GameMapV2;
  catalog: ContentCatalog;
  onDelete: () => void;
  onNavigate: (p: PageKey) => void;
  onChange: (fn: (m: GameMapV2) => void) => void;
}) {
  const preview = (() => {
    if (selection.kind === 'object') {
      const o = map.placements.objects[selection.index];
      if (!o) return null;
      const def = o.kind === 'npc' ? catalog.npcs.find(n => Number(n.id) === Number(o.refId)) : null;
      return def ? npcPreview(def) : null;
    }
    if (selection.kind === 'npc') {
      const p = map.placements.npcs[selection.index];
      return p ? npcPreview(catalog.npcs.find(n => Number(n.id) === Number(p.npcId))) : null;
    }
    if (selection.kind === 'mob') {
      const o = map.placements.mobs[selection.index];
      const g = o ? catalog.monsterGroups.find(x => Number(x.id) === Number(o.groupId)) : null;
      const def = g ? catalog.monsters.find(x => Number(x.id) === Number(g.members?.[0]?.id)) : null;
      return def ? descUrl(def.bz ?? 401) : null;
    }
    if (selection.kind === 'prop') {
      const o = map.placements.props[selection.index];
      return o ? propPreview(catalog.props.find(x => Number(x.id) === Number(o.propId))) : null;
    }
    const o = map.placements.portals[selection.index];
    const def = o ? catalog.portals.find(x => Number(x.id) === Number(o.portalId)) : null;
    return def ? propPreview(catalog.props.find(x => Number(x.id) === Number(def.gatePropId))) : null;
  })();

  const title = (() => {
    if (selection.kind === 'object') {
      const o = map.placements.objects[selection.index];
      if (!o) return '对象';
      const pool = o.kind === 'npc' ? catalog.npcs : catalog.objects;
      return pool.find(x => Number(x.id) === Number(o.refId))?.name ?? `${o.kind} ${o.refId}`;
    }
    if (selection.kind === 'npc') {
      const p = map.placements.npcs[selection.index];
      return catalog.npcs.find(x => Number(x.id) === Number(p?.npcId))?.name ?? 'NPC';
    }
    if (selection.kind === 'mob') {
      const o = map.placements.mobs[selection.index];
      const g = o ? catalog.monsterGroups.find(x => Number(x.id) === Number(o.groupId)) : null;
      const def = g ? catalog.monsters.find(x => Number(x.id) === Number(g.members?.[0]?.id)) : null;
      return def?.name ?? `怪物组 ${o?.groupId ?? ''}`;
    }
    if (selection.kind === 'prop') {
      const o = map.placements.props[selection.index];
      return catalog.props.find(x => Number(x.id) === Number(o?.propId))?.desc ?? '装饰';
    }
    const o = map.placements.portals[selection.index];
    return catalog.portals.find(x => Number(x.id) === Number(o?.portalId))?.name ?? '传送门';
  })();

  const kindLabel = { object: '场景对象', npc: '场景 NPC', mob: '怪物', prop: '装饰', portal: '传送门' }[selection.kind];

  return (
    <div className="sve-inspector">
      <div className="sve-inspector-head">
        <div><span className="sve-kicker">{kindLabel}</span><h2>{title}</h2></div>
        <Tooltip title="删除 (Delete)"><Button size="small" danger type="text" icon={<DeleteOutlined />} onClick={onDelete} /></Tooltip>
      </div>
      <div className="sve-inspector-preview">
        {preview ? <img src={preview} alt="" /> : <PictureOutlined />}
      </div>
      <div className="sve-inspector-body">
        {selection.kind === 'object' && (() => {
          const o = map.placements.objects[selection.index];
          if (!o) return null;
          const pool = o.kind === 'npc' ? catalog.npcs : catalog.objects;
          return (
            <>
              <div className="sve-field"><label>引用</label><Select value={o.refId} options={pool.map(n => ({ value: n.id, label: `${n.id} · ${n.name ?? ''}` }))} onChange={v => onChange(m => { m.placements.objects[selection.index].refId = Number(v); })} /></div>
              <div className="sve-field two"><label>坐标</label><Space.Compact><InputNumber value={o.x} onChange={v => onChange(m => { m.placements.objects[selection.index].x = Number(v ?? 0); })} /><InputNumber value={o.y} onChange={v => onChange(m => { m.placements.objects[selection.index].y = Number(v ?? 0); })} /></Space.Compact></div>
            </>
          );
        })()}
        {selection.kind === 'npc' && (() => {
          const o = map.placements.npcs[selection.index];
          if (!o) return null;
          return (
            <>
              <div className="sve-field"><label>NPC 定义</label><Select value={o.npcId} options={catalog.npcs.map(n => ({ value: n.id, label: `${n.id} · ${n.name}` }))} onChange={v => onChange(m => { m.placements.npcs[selection.index].npcId = Number(v); })} /></div>
              <div className="sve-field two"><label>像素坐标</label><Space.Compact><InputNumber value={o.x} onChange={v => onChange(m => { m.placements.npcs[selection.index].x = Number(v ?? 0); })} /><InputNumber value={o.y} onChange={v => onChange(m => { m.placements.npcs[selection.index].y = Number(v ?? 0); })} /></Space.Compact></div>
              <Button size="small" block onClick={() => onNavigate('actor')} style={{ marginTop: 8 }}>去角色页编辑外观</Button>
            </>
          );
        })()}
        {selection.kind === 'mob' && (() => {
          const o = map.placements.mobs[selection.index];
          if (!o) return null;
          return (
            <>
              <div className="sve-field"><label>怪物组</label><Select value={o.groupId} options={catalog.monsterGroups.map(g => ({ value: g.id, label: `组 ${g.id}（${g.members?.length ?? 0} 只）` }))} onChange={v => onChange(m => { m.placements.mobs[selection.index].groupId = Number(v); })} /></div>
              <div className="sve-field two"><label>坐标</label><Space.Compact><InputNumber value={o.x} onChange={v => onChange(m => { m.placements.mobs[selection.index].x = Number(v ?? 0); })} /><InputNumber value={o.y} onChange={v => onChange(m => { m.placements.mobs[selection.index].y = Number(v ?? 0); })} /></Space.Compact></div>
              <div className="sve-field two"><label>模型 / 游走</label><Space.Compact><InputNumber value={o.model ?? 0} onChange={v => onChange(m => { m.placements.mobs[selection.index].model = Number(v ?? 0); })} /><InputNumber min={0} max={9} value={o.range} onChange={v => onChange(m => { m.placements.mobs[selection.index].range = Number(v ?? 0); })} /></Space.Compact></div>
              <Button size="small" block onClick={() => onNavigate('actor')} style={{ marginTop: 8 }}>去角色页编辑外观</Button>
            </>
          );
        })()}
        {selection.kind === 'prop' && (() => {
          const o = map.placements.props[selection.index];
          if (!o) return null;
          return (
            <>
              <div className="sve-field"><label>资源</label><Select value={o.propId} options={catalog.props.filter(p => p.files?.length && !p.unsupported).map(p => ({ value: p.id, label: `${p.id} · ${p.desc}` }))} onChange={v => onChange(m => { m.placements.props[selection.index].propId = Number(v); })} /></div>
              <div className="sve-field two"><label>坐标</label><Space.Compact><InputNumber value={o.gx} onChange={v => onChange(m => { m.placements.props[selection.index].gx = Number(v ?? 0); })} /><InputNumber value={o.gy} onChange={v => onChange(m => { m.placements.props[selection.index].gy = Number(v ?? 0); })} /></Space.Compact></div>
              <div className="sve-field inline"><label>动画</label><Switch size="small" checked={!!o.anim} onChange={v => onChange(m => { m.placements.props[selection.index].anim = v; })} /></div>
            </>
          );
        })()}
        {selection.kind === 'portal' && (() => {
          const o = map.placements.portals[selection.index];
          if (!o) return null;
          return (
            <>
              <div className="sve-field"><label>传送门</label><Select value={o.portalId} options={catalog.portals.map(p => ({ value: p.id, label: `${p.id} · ${p.name}` }))} onChange={v => onChange(m => { m.placements.portals[selection.index].portalId = Number(v); })} /></div>
              <div className="sve-field"><label>目标场景</label><Select value={o.targetMapId} options={map ? (useWorldStore.getState().world?.maps ?? []).map(m2 => ({ value: m2.id, label: `#${m2.id} ${m2.name}` })) : []} onChange={v => onChange(m => { m.placements.portals[selection.index].targetMapId = Number(v); })} /></div>
              <div className="sve-field two"><label>坐标</label><Space.Compact><InputNumber value={o.x} onChange={v => onChange(m => { m.placements.portals[selection.index].x = Number(v ?? 0); })} /><InputNumber value={o.y} onChange={v => onChange(m => { m.placements.portals[selection.index].y = Number(v ?? 0); })} /></Space.Compact></div>
              <div className="sve-field two"><label>落点</label><Space.Compact><InputNumber value={o.targetX} onChange={v => onChange(m => { m.placements.portals[selection.index].targetX = Number(v ?? 0); })} /><InputNumber value={o.targetY} onChange={v => onChange(m => { m.placements.portals[selection.index].targetY = Number(v ?? 0); })} /></Space.Compact></div>
            </>
          );
        })()}
        <div className="sve-summary-note">拖动对象可直接移动；Delete 删除。右侧只放当前对象，场景属性在「场景设置」。</div>
      </div>
    </div>
  );
}

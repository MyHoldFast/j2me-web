import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, App, Button, Divider, Empty, Input, Radio, Select, Space, Switch, Tag,
  Tooltip, Typography,
} from 'antd';
import {
  BgColorsOutlined, ClearOutlined, DownloadOutlined, EditOutlined, EyeOutlined,
  FormatPainterOutlined, ReloadOutlined, SaveOutlined, TeamOutlined, UndoOutlined, RedoOutlined,
} from '@ant-design/icons';
import type { ArtDraftMeta, ArtLintResult, ArtTemplateDetail } from '@empire/studio-shared';
import { api, ApiError } from '@/api/client';
import {
  useArtDeleteDraftMutation, useArtDraftsQuery, useArtLintMutation,
  useArtRegistryQuery, useArtSaveDraftMutation, useArtSpriteUsageQuery, useArtTemplateQuery,
} from '@/hooks/queries';
import { Panel } from '@/components/Panel';
import { tokens } from '@/theme/tokens';
import { useWorldStore } from '@/store/worldStore';

interface Props {
  templateId: string;
  onTemplateChange: (id: string) => void;
}

type Tool = 'pencil' | 'eraser' | 'fill' | 'picker';

const TOOLS: Array<{ value: Tool; label: string; icon: React.ReactNode }> = [
  { value: 'pencil', label: '铅笔', icon: <EditOutlined /> },
  { value: 'eraser', label: '橡皮', icon: <ClearOutlined /> },
  { value: 'fill', label: '填充', icon: <FormatPainterOutlined /> },
  { value: 'picker', label: '取色', icon: <BgColorsOutlined /> },
];

export function SpriteEditor({ templateId, onTemplateChange }: Props) {
  const { message, notification } = App.useApp();
  const registry = useArtRegistryQuery();
  const template = useArtTemplateQuery(templateId);
  const drafts = useArtDraftsQuery();
  const saveDraft = useArtSaveDraftMutation();
  const deleteDraft = useArtDeleteDraftMutation();
  const lintMutation = useArtLintMutation();

  const detail = template.data;
  const world = useWorldStore(s => s.world);
  const spriteId = useMemo(
    () => Number((templateId.split(':')[1] ?? '').replace(/\D/g, '')) || 0,
    [templateId],
  );
  const usageQuery = useArtSpriteUsageQuery(spriteId);
  const describedBy = useMemo(() => usageQuery.data?.descriptions ?? [], [usageQuery.data]);
  // 精灵不是孤立的 PNG：sprite → 动画描述 → Actor → 地图摆放，全链路直接列出来。
  const usage = useMemo(() => {
    const empty = {
      actors: [] as Array<{ key: string; kind: string; name: string; placements: number; maps: number[] }>,
      descriptions: [] as typeof describedBy,
      placements: 0, maps: 0, directMobs: 0,
    };
    if (!world || !spriteId) return empty;
    const descIds = new Set(describedBy.map(d => d.id));
    const c = world.catalogs;
    const actors = c.actors ?? [];
    const matchDesc = (a: typeof actors[number]): boolean => {
      const explicit = Number(a.appearance?.descId);
      const desc = explicit > 0 ? explicit
        : a.kind === 'monster' ? Number(a.monster?.bz ?? 0) : Number(a.npc?.sprite ?? a.npc?.modelId ?? 0);
      return descIds.has(desc);
    };
    const groupMembers = new Map<number, number[]>();
    for (const g of c.monsterGroups ?? []) {
      groupMembers.set(Number(g.id), (g.members ?? []).map(m => Number(m.id)));
    }
    const hits = new Map<string, { key: string; kind: string; name: string; placements: number; maps: Set<number> }>();
    for (const a of actors) {
      if (!matchDesc(a)) continue;
      hits.set(`${a.kind}:${a.id}`, { key: `${a.kind}:${a.id}`, kind: a.kind, name: a.name, placements: 0, maps: new Set() });
    }
    let directMobs = 0;
    const mapIds = new Set<number>();
    for (const m of world.maps) {
      for (const p of m.placements.npcs ?? []) {
        const key = `npc:${Number(p.npcId)}`;
        const hit = hits.get(key);
        if (hit) { hit.placements += 1; hit.maps.add(Number(m.id)); mapIds.add(Number(m.id)); }
      }
      for (const o of m.placements.objects ?? []) {
        if (o.kind !== 'npc') continue;
        const hit = hits.get(`npc:${Number(o.refId)}`);
        if (hit) { hit.placements += 1; hit.maps.add(Number(m.id)); mapIds.add(Number(m.id)); }
      }
      for (const mob of m.placements.mobs ?? []) {
        const members = groupMembers.get(Number(mob.groupId)) ?? [];
        let matched = false;
        for (const member of members) {
          const hit = hits.get(`monster:${member}`);
          if (hit) { hit.placements += 1; hit.maps.add(Number(m.id)); mapIds.add(Number(m.id)); matched = true; break; }
        }
        if (!matched && Number(mob.model ?? 0) === spriteId) directMobs += 1;
      }
    }
    const list = [...hits.values()]
      .map(h => ({ key: h.key, kind: h.kind, name: h.name, placements: h.placements, maps: [...h.maps] }))
      .sort((a, b) => b.placements - a.placements || a.name.localeCompare(b.name));
    return {
      actors: list,
      descriptions: describedBy,
      placements: list.reduce((n, a) => n + a.placements, 0),
      maps: mapIds.size,
      directMobs,
    };
  }, [world, spriteId, describedBy]);
  const [indices, setIndices] = useState<Uint8Array>(new Uint8Array(0));
  const indicesRef = useRef<Uint8Array>(new Uint8Array(0));
  const [selectedColor, setSelectedColor] = useState(1);
  const [tool, setTool] = useState<Tool>('pencil');
  const [zoom, setZoom] = useState(4);
  const [grid, setGrid] = useState(true);
  const [showRecords, setShowRecords] = useState(false);
  const [compare, setCompare] = useState(true);
  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [lint, setLint] = useState<ArtLintResult | null>(null);
  const [, setHistoryTick] = useState(0);
  const [exporting, setExporting] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const paintingRef = useRef(false);
  const strokeBaseRef = useRef<Uint8Array | null>(null);
  const pendingDraftRef = useRef<string | null>(null);
  const historyRef = useRef<Uint8Array[]>([]);
  const historyIndexRef = useRef(0);

  const transparentIndex = useMemo(() => {
    const i = (detail?.trns ?? []).findIndex(v => v === 0);
    return i >= 0 ? i : 0;
  }, [detail?.trns]);

  const setPixels = useCallback((next: Uint8Array) => {
    indicesRef.current = next;
    setIndices(next);
  }, []);

  const resetHistory = useCallback((next: Uint8Array) => {
    historyRef.current = [next.slice()];
    historyIndexRef.current = 0;
    setHistoryTick(t => t + 1);
  }, []);

  const pushHistory = useCallback((next: Uint8Array) => {
    const list = historyRef.current.slice(0, historyIndexRef.current + 1);
    list.push(next.slice());
    if (list.length > 80) list.shift();
    historyRef.current = list;
    historyIndexRef.current = list.length - 1;
    setHistoryTick(t => t + 1);
  }, []);

  // 加载模板或指定草稿
  useEffect(() => {
    if (!detail) return;
    let alive = true;
    const run = async () => {
      const pending = pendingDraftRef.current;
      pendingDraftRef.current = null;
      if (pending) {
        try {
          const d = await api.artDraft(pending);
          if (!alive) return;
          const bytes = base64ToBytes(d.indicesBase64);
          setPixels(bytes);
          resetHistory(bytes);
          setDraftId(d.id);
          setDraftName(d.name);
          setLint(null);
          return;
        } catch (e) {
          message.error(`草稿加载失败：${(e as Error).message}`);
        }
      }
      const bytes = base64ToBytes(detail.indicesBase64);
      setPixels(bytes);
      resetHistory(bytes);
      setDraftId(null);
      setDraftName(`${detail.name} 草稿`);
      setLint(null);
      const firstOpaque = detail.palette.findIndex(p => p.a !== 0);
      setSelectedColor(firstOpaque >= 0 ? firstOpaque : 0);
    };
    void run();
    return () => { alive = false; };
  }, [detail, setPixels, resetHistory, message]);

  // 画布渲染
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !detail || !detail.width || !detail.height || indices.length !== detail.width * detail.height) return;
    const w = detail.width;
    const h = detail.height;
    canvas.width = w * zoom;
    canvas.height = h * zoom;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    for (let y = 0; y < h * zoom; y += 8) {
      for (let x = 0; x < w * zoom; x += 8) {
        ctx.fillStyle = ((x >> 3) + (y >> 3)) % 2 ? '#191512' : '#221c18';
        ctx.fillRect(x, y, 8, 8);
      }
    }

    let off = offscreenRef.current;
    if (!off || off.width !== w || off.height !== h) {
      off = document.createElement('canvas');
      off.width = w;
      off.height = h;
      offscreenRef.current = off;
    }
    const octx = off.getContext('2d');
    if (!octx) return;
    const img = octx.createImageData(w, h);
    for (let i = 0; i < w * h; i++) {
      const c = detail.palette[indices[i]] ?? { r: 0, g: 0, b: 0, a: 0 };
      img.data[i * 4] = c.r;
      img.data[i * 4 + 1] = c.g;
      img.data[i * 4 + 2] = c.b;
      img.data[i * 4 + 3] = c.a;
    }
    octx.putImageData(img, 0, 0);
    ctx.drawImage(off, 0, 0, w * zoom, h * zoom);

    if (grid && zoom >= 4) {
      ctx.strokeStyle = 'rgba(239,228,212,0.12)';
      ctx.lineWidth = 1;
      for (let x = 0; x <= w; x++) {
        ctx.beginPath();
        ctx.moveTo(x * zoom + 0.5, 0);
        ctx.lineTo(x * zoom + 0.5, h * zoom);
        ctx.stroke();
      }
      for (let y = 0; y <= h; y++) {
        ctx.beginPath();
        ctx.moveTo(0, y * zoom + 0.5);
        ctx.lineTo(w * zoom, y * zoom + 0.5);
        ctx.stroke();
      }
    }
    if (showRecords) {
      ctx.strokeStyle = tokens.color.accent;
      ctx.lineWidth = 1.5;
      for (const r of detail.records ?? []) {
        ctx.strokeRect(r.sx * zoom + 0.5, r.sy * zoom + 0.5, r.sw * zoom - 1, r.sh * zoom - 1);
        ctx.fillStyle = tokens.color.accent;
        ctx.font = '10px ui-monospace, monospace';
        ctx.fillText(`k${r.key}`, r.sx * zoom + 2, r.sy * zoom + 11);
      }
    }
  }, [detail, indices, zoom, grid, showRecords]);

  if (template.isLoading) return <Empty description="加载模板…" />;
  if (!detail) {
    return (
      <Alert
        type="error"
        showIcon
        message="模板不可用"
        description={template.isError ? (template.error as Error).message : `模板 ${templateId} 不存在`}
      />
    );
  }
  if (!detail.editable || detail.kind !== 'sprite') {
    return (
      <Alert
        type="warning"
        showIcon
        message="这个模板不能进入索引色编辑器"
        description={detail.readonlyReason ?? '只有 sprite 模板可编辑；动画描述与图集文件只做预览。'}
      />
    );
  }

  const w = detail.width ?? 0;
  const h = detail.height ?? 0;
  const canUndo = historyIndexRef.current > 0;
  const canRedo = historyIndexRef.current < historyRef.current.length - 1;

  const undo = () => {
    if (!canUndo) return;
    historyIndexRef.current -= 1;
    setPixels(historyRef.current[historyIndexRef.current].slice());
    setHistoryTick(t => t + 1);
  };
  const redo = () => {
    if (!canRedo) return;
    historyIndexRef.current += 1;
    setPixels(historyRef.current[historyIndexRef.current].slice());
    setHistoryTick(t => t + 1);
  };

  const pixelAt = (e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } | null => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor((e.clientX - rect.left) / zoom);
    const y = Math.floor((e.clientY - rect.top) / zoom);
    if (x < 0 || y < 0 || x >= w || y >= h) return null;
    return { x, y };
  };

  const applyAt = (x: number, y: number) => {
    const pos = y * w + x;
    if (tool === 'picker') {
      setSelectedColor(indicesRef.current[pos]);
      setTool('pencil');
      return;
    }
    if (tool === 'fill') {
      const next = indicesRef.current.slice();
      floodFill(next, w, h, x, y, next[pos], selectedColor);
      pushHistory(next);
      setPixels(next);
      return;
    }
    const value = tool === 'eraser' ? transparentIndex : selectedColor;
    if (indicesRef.current[pos] === value) return;
    const next = indicesRef.current.slice();
    next[pos] = value;
    setPixels(next);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pixelAt(e);
    if (!p) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    paintingRef.current = true;
    strokeBaseRef.current = indicesRef.current.slice();
    if (tool === 'fill' || tool === 'picker') {
      applyAt(p.x, p.y);
      paintingRef.current = false;
      strokeBaseRef.current = null;
    } else {
      applyAt(p.x, p.y);
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!paintingRef.current) return;
    const p = pixelAt(e);
    if (p) applyAt(p.x, p.y);
  };
  const onPointerUp = () => {
    if (!paintingRef.current) return;
    paintingRef.current = false;
    const base = strokeBaseRef.current;
    strokeBaseRef.current = null;
    if (base && !sameBytes(base, indicesRef.current)) pushHistory(indicesRef.current);
  };

  const doLint = async () => {
    try {
      const r = await lintMutation.mutateAsync({ templateId, indicesBase64: bytesToBase64(indicesRef.current) });
      setLint(r);
      if (r.ok) message.success(`lint 通过：${r.stats.usedColors} 色 / ${r.stats.opaque} 不透明像素`);
      else message.warning(`lint 发现 ${r.errors.length} 个错误`);
    } catch (e) {
      message.error(`lint 失败：${(e as Error).message}`);
    }
  };

  const save = async (): Promise<string | null> => {
    try {
      const r = await saveDraft.mutateAsync({
        id: draftId ?? undefined,
        name: draftName || `${detail.name} 草稿`,
        templateId,
        width: w,
        height: h,
        bitDepth: detail.bitDepth ?? 8,
        indicesBase64: bytesToBase64(indicesRef.current),
      });
      setDraftId(r.draft.id);
      setLint(r.lint);
      if (r.lint.ok) message.success(`已保存草稿 ${r.draft.name}`);
      else message.warning(`草稿已保存，但 lint 有 ${r.lint.errors.length} 个错误，导出会被拦下`);
      return r.draft.id;
    } catch (e) {
      message.error(`保存失败：${(e as Error).message}`);
      return null;
    }
  };

  const doExport = async () => {
    setExporting(true);
    try {
      const id = draftId ?? await save();
      if (!id) return;
      const r = await api.artExport([id]);
      downloadBlob(r.blob, r.filename);
      message.success(`已导出 ${r.exported} 个资产${r.rejected ? `，${r.rejected} 个被拒绝` : ''}`);
    } catch (e) {
      const data = (e as ApiError).data as { errors?: unknown } | undefined;
      notification.error({
        message: '导出被拦下',
        description: data?.errors ? <pre className="mono">{JSON.stringify(data.errors, null, 2)}</pre> : (e as Error).message,
        duration: 8,
      });
    } finally {
      setExporting(false);
    }
  };

  const chooseDraft = (id: string) => {
    const meta = drafts.data?.drafts.find(d => d.id === id);
    if (!meta) return;
    if (meta.templateId !== templateId) {
      pendingDraftRef.current = id;
      onTemplateChange(meta.templateId);
      return;
    }
    pendingDraftRef.current = id;
    setDraftId(null);
    // 同一模板时直接加载
    void api.artDraft(id).then(d => {
      const bytes = base64ToBytes(d.indicesBase64);
      setPixels(bytes);
      resetHistory(bytes);
      setDraftId(d.id);
      setDraftName(d.name);
      pendingDraftRef.current = null;
      setLint(null);
    }).catch(e => message.error(`草稿加载失败：${(e as Error).message}`));
  };

  return (
    <div className="studio-page-grid">
      <Alert
        type="info"
        showIcon
        message={<span>画笔只能选模板 PLTE 的颜色；擦除固定落在透明索引 {transparentIndex}。保存即跑 lint，导出必须 lint 全绿。</span>}
        action={<Tag color="gold">{templateId}</Tag>}
      />

      <div className="art-editor-layout">
        <div>
          <Panel
            title={(
              <Space wrap>
                <span>索引色画布</span>
                <Tag>{w}×{h}</Tag>
                <Tag>{detail.bitDepth}bit</Tag>
                <Tag color="gold">{detail.segment ?? 0} 段</Tag>
              </Space>
            )}
            extra={(
              <Space wrap>
                <Select
                  showSearch
                  value={templateId}
                  style={{ width: 240 }}
                  optionFilterProp="label"
                  onChange={onTemplateChange}
                  options={(registry.data?.templates ?? [])
                    .filter(t => t.kind === 'sprite' && t.editable)
                    .map(t => ({
                      value: t.id,
                      label: `${t.id} · ${t.width}×${t.height} · ${t.segment}段`,
                    }))}
                />
                <Button icon={<UndoOutlined />} disabled={!canUndo} onClick={undo} title="撤销" />
                <Button icon={<RedoOutlined />} disabled={!canRedo} onClick={redo} title="重做" />
              </Space>
            )}
          >
            <Space wrap style={{ marginBottom: tokens.space.sm }}>
              <Radio.Group
                value={tool}
                onChange={e => setTool(e.target.value as Tool)}
                optionType="button"
                buttonStyle="solid"
                options={TOOLS.map(t => ({ value: t.value, label: <span>{t.icon} {t.label}</span> }))}
              />
              <span className="inline-hint">缩放</span>
              <Radio.Group
                size="small"
                value={zoom}
                onChange={e => setZoom(e.target.value as number)}
                options={[1, 2, 3, 4, 6, 8].map(v => ({ label: `${v}×`, value: v }))}
              />
              <Switch size="small" checked={grid} onChange={setGrid} /> <span className="inline-hint">网格</span>
              <Switch size="small" checked={showRecords} onChange={setShowRecords} /> <span className="inline-hint">帧记录框</span>
              <Switch size="small" checked={compare} onChange={setCompare} /> <span className="inline-hint">原图对照</span>
            </Space>

            <div className="art-canvas-wrap">
              <canvas
                ref={canvasRef}
                className="art-canvas"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
              />
            </div>

            <Divider style={{ margin: '10px 0' }} />
            <Space wrap>
              <Input
                value={draftName}
                onChange={e => setDraftName(e.target.value)}
                placeholder="草稿名"
                style={{ width: 220 }}
              />
              <Button type="primary" icon={<SaveOutlined />} loading={saveDraft.isPending} onClick={() => void save()}>保存草稿</Button>
              <Button icon={<DownloadOutlined />} loading={exporting} onClick={() => void doExport()}>导出资产包</Button>
              <Button icon={<ReloadOutlined />} loading={lintMutation.isPending} onClick={() => void doLint()}>运行 lint</Button>
              <Select
                allowClear
                placeholder="载入草稿"
                style={{ width: 260 }}
                value={draftId ?? undefined}
                onChange={v => v && chooseDraft(v)}
                options={(drafts.data?.drafts ?? []).map(d => ({
                  value: d.id,
                  label: `${d.name} · ${d.templateId}${d.lintOk === false ? ' · ✗' : ''}`,
                }))}
              />
              {draftId && (
                <Button
                  danger
                  size="small"
                  onClick={async () => {
                    await deleteDraft.mutateAsync(draftId);
                    setDraftId(null);
                    setDraftName(`${detail.name} 草稿`);
                    message.success('草稿已删除');
                  }}
                >
                  删除草稿
                </Button>
              )}
            </Space>

            <div className="art-editor-foot">
              <span className="inline-hint">
                像素 {w * h} · 记录 {(detail.records ?? []).length} 条 · 调色板 {detail.palette.length} 项 · 透明索引 {(detail.trns ?? []).filter(v => v === 0).length} 个
              </span>
            </div>
          </Panel>

          {compare && (
            <Panel title="原版同 id 对照（ART-SYSTEM 第 3 节）" size="small">
              <div className="art-compare">
                <div>
                  <div className="inline-hint">当前编辑</div>
                  <img className="art-compare-img" src={currentPreview(indices, detail)} alt="" />
                </div>
                <div>
                  <div className="inline-hint">模板原图</div>
                  <img className="art-compare-img" src={detail.previewUrl} alt="" />
                </div>
              </div>
            </Panel>
          )}
        </div>

        <div>
          <Panel title="调色板（锁定）" size="small">
            <div className="art-palette">
              {detail.palette.map(c => (
                <Tooltip key={c.index} title={`index ${c.index} · ${c.hex} · alpha ${c.a}`}>
                  <button
                    type="button"
                    className={`art-swatch${selectedColor === c.index ? ' selected' : ''}${c.a === 0 ? ' transparent' : ''}`}
                    style={{ background: `rgba(${c.r},${c.g},${c.b},${c.a / 255})` }}
                    onClick={() => setSelectedColor(c.index)}
                  >
                    <span>{c.index}</span>
                  </button>
                </Tooltip>
              ))}
            </div>
            <div className="inline-hint" style={{ marginTop: 8 }}>
              当前索引 <b>{selectedColor}</b> · 透明索引 {transparentIndex}
            </div>
          </Panel>

          <Panel title="Lint 报告" size="small" style={{ marginTop: 12 }}>
            {!lint && <Typography.Text type="secondary">点「运行 lint」或保存草稿后查看。</Typography.Text>}
            {lint && (
              <div>
                <Space wrap style={{ marginBottom: 8 }}>
                  <Tag color={lint.ok ? 'green' : 'red'}>{lint.ok ? '通过' : `${lint.errors.length} 错误`}</Tag>
                  <Tag>{lint.stats.usedColors} 色</Tag>
                  <Tag>{lint.stats.opaque} 不透明</Tag>
                  <Tag>{lint.stats.transparent} 透明</Tag>
                </Space>
                {lint.errors.map(e => <Alert key={`${e.rule}-${e.msg}`} type="error" showIcon message={e.rule} description={e.msg} style={{ marginBottom: 6 }} />)}
                {lint.warnings.map(e => <Alert key={`${e.rule}-${e.msg}`} type="warning" showIcon message={e.rule} description={e.msg} style={{ marginBottom: 6 }} />)}
              </div>
            )}
          </Panel>

          <Panel title="帧记录（引擎切图依据）" size="small" style={{ marginTop: 12 }}>
            <div className="mono">
              {(detail.records ?? []).map(r => (
                <div key={r.key}>
                  key {r.key} · src {r.sx},{r.sy} · {r.sw}×{r.sh}
                </div>
              ))}
              {!(detail.records ?? []).length && <span className="inline-hint">无记录</span>}
            </div>
          </Panel>

          <Panel title="精灵使用链路" size="small" style={{ marginTop: 12 }}>
            <div className="spr-usage-summary">
              <span><b>{(detail.records ?? []).length}</b> 帧记录</span>
              <i>→</i>
              <span>段 <b>{detail.segment ?? 0}</b></span>
              <i>→</i>
              <span><b>{usage.descriptions.length}</b> 个描述</span>
              <i>→</i>
              <span><b>{usage.actors.length}</b> 个 Actor</span>
              <i>→</i>
              <span><b>{usage.placements}</b> 处摆放</span>
            </div>
            {usage.descriptions.length > 0 && (
              <div className="spr-usage-desc">
                被描述引用：{usage.descriptions.slice(0, 8).map(d => (
                  <Tag key={d.id} className="mono">desc {d.id} · {d.frames}帧</Tag>
                ))}
                {usage.descriptions.length > 8 && <span>等 {usage.descriptions.length} 个</span>}
              </div>
            )}
            {usageQuery.isFetching && <div className="inline-hint">正在扫描 /ani 描述引用…</div>}
            <div className="spr-usage-list">
              {usage.actors.map(a => (
                <button
                  key={a.key}
                  className="spr-usage-row"
                  onClick={() => { window.location.hash = `#/actor?select=${a.key}`; }}
                  title="在角色合成里打开这个 Actor"
                >
                  <TeamOutlined />
                  <span className="spr-usage-name">{a.name}</span>
                  <Tag>{a.kind}</Tag>
                  <span className="spr-usage-count">{a.placements} 摆放 · {a.maps.length} 图</span>
                </button>
              ))}
              {!usage.actors.length && (
                <div className="inline-hint">
                  这个 sprite 还没有 Actor 引用；它可能只是部件/备用帧，或需要先在角色合成里绑定 descId。
                </div>
              )}
            </div>
            {usage.directMobs > 0 && (
              <div className="inline-hint" style={{ marginTop: 6 }}>
                另有 {usage.directMobs} 个地图怪直接以 model={spriteId} 引用，未绑定 Actor 定义。
              </div>
            )}
            <Space wrap style={{ marginTop: 8 }}>
              <Button size="small" icon={<TeamOutlined />} onClick={() => { window.location.hash = '#/sprite/parts'; }}>
                部件换装
              </Button>
              <Button size="small" icon={<DownloadOutlined />} onClick={() => { window.location.hash = '#/sprite/jar'; }}>
                JAR 发布
              </Button>
            </Space>
          </Panel>

          <Panel title="草稿" size="small" style={{ marginTop: 12 }}>
            {(drafts.data?.drafts ?? []).length === 0 && <span className="inline-hint">还没有草稿</span>}
            <Space direction="vertical" size={4} style={{ width: '100%' }}>
              {(drafts.data?.drafts ?? []).map((d: ArtDraftMeta) => (
                <div key={d.id} className="art-draft-row">
                  <div>
                    <div>{d.name}</div>
                    <div className="inline-hint">{d.templateId} · {d.updatedAt.replace('T', ' ').slice(0, 19)}</div>
                  </div>
                  <Space size={2}>
                    <Button size="small" type="link" icon={<EyeOutlined />} onClick={() => chooseDraft(d.id)}>载入</Button>
                    <Button
                      size="small"
                      type="link"
                      danger
                      onClick={async () => {
                        await deleteDraft.mutateAsync(d.id);
                        if (draftId === d.id) setDraftId(null);
                      }}
                    >
                      删
                    </Button>
                  </Space>
                </div>
              ))}
            </Space>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function floodFill(
  pixels: Uint8Array, w: number, h: number, x: number, y: number, target: number, value: number,
): void {
  if (target === value) return;
  const stack: number[] = [y * w + x];
  const seen = new Uint8Array(pixels.length);
  while (stack.length) {
    const pos = stack.pop()!;
    if (pos < 0 || pos >= pixels.length || seen[pos]) continue;
    seen[pos] = 1;
    if (pixels[pos] !== target) continue;
    pixels[pos] = value;
    const px = pos % w;
    const py = (pos / w) | 0;
    if (px > 0) stack.push(pos - 1);
    if (px < w - 1) stack.push(pos + 1);
    if (py > 0) stack.push(pos - w);
    if (py < h - 1) stack.push(pos + w);
  }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

/** 当前编辑内容导出为 data URL，用于与原图并排对照。 */
function currentPreview(indices: Uint8Array, detail: ArtTemplateDetail): string {
  if (!detail.width || !detail.height) return '';
  const canvas = document.createElement('canvas');
  canvas.width = detail.width;
  canvas.height = detail.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return detail.previewUrl;
  const img = ctx.createImageData(detail.width, detail.height);
  for (let i = 0; i < detail.width * detail.height; i++) {
    const c = detail.palette[indices[i]] ?? { r: 0, g: 0, b: 0, a: 0 };
    img.data[i * 4] = c.r;
    img.data[i * 4 + 1] = c.g;
    img.data[i * 4 + 2] = c.b;
    img.data[i * 4 + 3] = c.a;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
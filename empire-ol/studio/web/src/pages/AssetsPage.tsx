import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  App, Button, Empty, Input, InputNumber, Modal, Segmented, Spin,
} from 'antd';
import {
  AppstoreOutlined, CopyOutlined, FileImageOutlined, FolderOpenOutlined,
  PictureOutlined, ReloadOutlined, ScissorOutlined, SearchOutlined, SoundOutlined,
} from '@ant-design/icons';
import type { ResourceEntry } from '@empire/studio-shared';
import { api, artUrls } from '@/api/client';
import {
  useArtRegistryQuery, useAssetsQuery, useResourceEntriesQuery, useResourcesQuery,
  useReusePropMutation, useReuseTileMutation,
} from '@/hooks/queries';
import type { PageKey } from '@/navigation';
import { SliceModal } from '@/components/SliceModal';

interface Props {
  onNavigate: (page: PageKey) => void;
}

type Source = 'pack' | 'art' | 'server';
type UseCase = 'all' | 'terrain' | 'props' | 'actors' | 'frames' | 'audio' | 'ui';
const PAGE_SIZE = 120;

interface LocalAsset { name: string; bytes: number; url: string }

const USE_CASE_TARGET: Record<Exclude<UseCase, 'all'>, { source: Source; category: string }> = {
  terrain: { source: 'art', category: 'tile' },
  props: { source: 'art', category: 'asset' },
  actors: { source: 'art', category: 'all' },
  frames: { source: 'server', category: 'apk-frames' },
  audio: { source: 'server', category: 'apk-audio' },
  ui: { source: 'pack', category: 'ui' },
};

const USE_CASE_DESC: Record<Exclude<UseCase, 'all'>, string> = {
  terrain: '草地/沙地/水/石板的地面图块，直接画进地图 grid。',
  props: '宝箱、门、城堡、NPC 头像等可摆放装饰，登记后进场景调色板。',
  actors: '角色/怪物的索引色部件与预览，进精灵工作台或角色合成。',
  frames: 'APK 动画容器解码出的逐帧图，用来对照动作、挑帧、做新动画。',
  audio: 'APK 的音乐与音效，试听后决定是否打进客户端 JAR。',
  ui: 'Android 界面图（按钮/图标/边框），做 UI 参考或切图复用。',
};

const USAGE: Record<string, { where: string; steps: string[] }> = {
  tile: {
    where: '地图地形层：map.tiles 里登记图块组，grid 存展开后的索引；像素来自 JAR /m/6k 或 map.resources（r13 bit20）。',
    steps: ['在地图调色板选图块组，按整数格绘制', '改像素/新增 /m/6k 帧 → 必须重出 JAR', '只新增整张 PNG → 走 map.resources，不用 JAR'],
  },
  sprite: {
    where: '角色/怪物/玩家部件：/ani 的索引色 PNG + 5 字节帧描述，客户端 ar.a() 按 partCode 合成。',
    steps: ['在精灵工作台打开模板，保持画布/位深/PLTE 锁定', '改完导出资产包；新帧或 sprite 段需注入 JAR', '只改 descId/face/partCode → 只改数据，不用 JAR'],
  },
  asset: {
    where: '服务端静态素材：server/assets 下的 PNG，可登记为装饰（props.json）或地面（map.resources）。',
    steps: ['在检查器里「登记为装饰/切片」', '场景调色板拖到地图', '需要客户端可见时确认 r13 bit19/20 已带出'],
  },
  description: {
    where: '动画描述：/ani 里的帧/图层引用表，决定 ar.a() 怎么合成。',
    steps: ['只读模板；不要手改描述字节', '派生新动画时从模板复制，导出时原样带出'],
  },
  file: {
    where: 'JAR 文件级模板：用于核对索引表、帧表和容器格式。',
    steps: ['只读对照', '逐精灵编辑请用 sprite 模板'],
  },
};

function isAudio(name: string): boolean {
  return /\.(ogg|mp3|wav|mid|midi)$/i.test(name);
}

const KIND_LABEL: Record<string, string> = {
  sprite: '精灵', description: '动画描述', file: 'JAR 文件', asset: '服务端素材', tile: '地图瓦片',
};

function isImage(file: string): boolean {
  return /\.(png|jpe?g|webp|gif)$/i.test(file);
}
function humanBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
function folderOf(name: string): string {
  return name.includes('/') ? name.split('/')[0] : '(root)';
}

export function AssetsPage({ onNavigate }: Props) {
  const { message } = App.useApp();
  const resources = useResourcesQuery();
  const art = useArtRegistryQuery();
  const serverAssets = useAssetsQuery();
  const reuseProp = useReusePropMutation();
  const reuseTile = useReuseTileMutation();

  const packs = resources.data?.packs ?? [];
  const [source, setSource] = useState<Source>('pack');
  const [useCase, setUseCase] = useState<UseCase>('all');
  const [packId, setPackId] = useState<string | null>(null);
  const [category, setCategory] = useState('sprite');
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState<string | null>(null);
  const [tileTarget, setTileTarget] = useState<{ packId: string; file: string; name: string } | null>(null);
  const [tileId, setTileId] = useState(500);
  const [sliceTarget, setSliceTarget] = useState<ResourceEntry | null>(null);

  useEffect(() => {
    if (!packId && packs.length) setPackId(packs[0].id);
  }, [packs, packId]);
  useEffect(() => { setOffset(0); setSelected(null); }, [source, packId, category]);
  useEffect(() => { setOffset(0); }, [deferredQuery]);

  const pack = packs.find(p => p.id === packId) ?? null;
  const entries = useResourceEntriesQuery(
    source === 'pack' ? packId : null,
    { category, q: deferredQuery, offset, limit: PAGE_SIZE },
    source === 'pack',
  );

  const artTemplates = art.data?.templates ?? [];
  const artCategories = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of artTemplates) m.set(t.kind, (m.get(t.kind) ?? 0) + 1);
    return [
      { key: 'all', label: '全部美术', count: artTemplates.length },
      ...Array.from(m.entries()).map(([key, count]) => ({ key, label: KIND_LABEL[key] ?? key, count })),
    ];
  }, [artTemplates]);

  const frames = serverAssets.data?.frames;
  const frameAssets = useMemo<LocalAsset[]>(
    () => (frames?.containers ?? []).flatMap(c => c.frames.map(f => ({
      name: `apk-frames/${c.id}/${f.name}`,
      bytes: 0,
      url: f.url,
    }))),
    [frames],
  );
  const audioAssets = useMemo<LocalAsset[]>(
    () => (frames?.audio ?? []).map(a => ({
      name: `apk-audio/${a.name}`,
      bytes: 0,
      url: a.url,
    })),
    [frames],
  );
  const serverList = useMemo<LocalAsset[]>(
    () => [...(serverAssets.data?.server ?? []), ...frameAssets, ...audioAssets],
    [serverAssets.data?.server, frameAssets, audioAssets],
  );
  const serverCategories = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of serverList) m.set(folderOf(a.name), (m.get(folderOf(a.name)) ?? 0) + 1);
    return [
      { key: 'all', label: '全部素材', count: serverList.length },
      ...Array.from(m.entries()).map(([key, count]) => ({ key, label: key, count })),
    ];
  }, [serverList]);

  const artFiltered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return artTemplates.filter(t => {
      if (category !== 'all' && t.kind !== category) return false;
      // 用途比 kind 更细：injected 是角色部件，reference 是 UI 参考，不算装饰。
      if (useCase === 'props' && (t.kind !== 'asset' || /injected|reference/.test(t.source))) return false;
      if (useCase === 'actors' && t.kind !== 'sprite' && !/injected/.test(t.source)) return false;
      if (q && !(`${t.id} ${t.name} ${t.source}`.toLowerCase().includes(q))) return false;
      return true;
    });
  }, [artTemplates, category, deferredQuery, useCase]);

  const serverFiltered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    return serverList.filter(a => {
      if (category !== 'all' && folderOf(a.name) !== category) return false;
      if (q && !a.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [serverList, category, deferredQuery]);

  const packCategories = useMemo(() => {
    const cats = pack?.categories ?? {};
    return [
      { key: 'all', label: '全部', count: pack?.count ?? 0 },
      ...Object.entries(cats).map(([key, count]) => ({ key, label: key, count: Number(count) })),
    ];
  }, [pack]);

  const useCaseOptions = useMemo(() => {
    const count = {
      terrain: artTemplates.filter(t => t.kind === 'tile').length,
      props: artTemplates.filter(t => t.kind === 'asset' && !/injected|reference/.test(t.source)).length,
      actors: artTemplates.filter(t => t.kind === 'sprite' || /injected/.test(t.source)).length,
      frames: frameAssets.length,
      audio: audioAssets.length,
      ui: Number(pack?.categories?.ui ?? 0),
    };
    return [
      { value: 'all', label: '全部', count: artTemplates.length + count.frames + count.audio + count.ui },
      { value: 'terrain', label: '地面', count: count.terrain },
      { value: 'props', label: '装饰', count: count.props },
      { value: 'actors', label: '角色', count: count.actors },
      { value: 'frames', label: '动画帧', count: count.frames },
      { value: 'audio', label: '音频', count: count.audio },
      { value: 'ui', label: '界面', count: count.ui },
    ];
  }, [artTemplates, frameAssets.length, audioAssets.length, pack]);

  const categories = source === 'pack' ? packCategories : source === 'art' ? artCategories : serverCategories;
  const total = source === 'pack' ? (entries.data?.total ?? 0) : source === 'art' ? artFiltered.length : serverFiltered.length;
  const shown = source === 'pack' ? (entries.data?.entries.length ?? 0) : source === 'art' ? artFiltered.length : serverFiltered.length;

  useEffect(() => {
    const file = new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('slice');
    if (!file || !packId) return;
    const hit = entries.data?.entries.find(e => e.file === file);
    if (hit) setSliceTarget(hit);
  }, [packId, entries.data]);

  useEffect(() => {
    const packHas = !!entries.data?.entries.some(e => e.file === selected);
    const artHas = artFiltered.some(t => t.id === selected);
    const serverHas = serverFiltered.some(a => a.name === selected);
    if (source === 'pack' ? packHas : source === 'art' ? artHas : serverHas) return;
    if (source === 'pack' && entries.data?.entries.length) setSelected(entries.data.entries[0].file);
    else if (source === 'art' && artFiltered.length) setSelected(artFiltered[0].id);
    else if (source === 'server' && serverFiltered.length) setSelected(serverFiltered[0].name);
    else setSelected(null);
  }, [source, selected, entries.data, artFiltered, serverFiltered]);

  const selectedPackEntry = useMemo(
    () => (entries.data?.entries ?? []).find(e => e.file === selected) ?? null,
    [entries.data, selected],
  );
  const selectedArt = useMemo(() => artTemplates.find(t => t.id === selected) ?? null, [artTemplates, selected]);
  const selectedServer = useMemo(() => serverList.find(a => a.name === selected) ?? null, [serverList, selected]);

  const selectUseCase = (next: UseCase) => {
    setUseCase(next);
    setSelected(null);
    setQuery('');
    if (next === 'all') { setSource('pack'); setCategory('sprite'); return; }
    const t = USE_CASE_TARGET[next];
    setSource(t.source);
    setCategory(t.category);
  };

  const copy = async (text: string, label = '已复制') => {
    try { await navigator.clipboard.writeText(text); message.success(label); }
    catch { message.warning(text); }
  };

  const doReuseProp = async (entry: ResourceEntry) => {
    if (!packId) return;
    try {
      const r = await reuseProp.mutateAsync({ packId, file: entry.file });
      message.success(`已登记为装饰：${r.reused?.id ?? entry.file}`);
    } catch (e) { message.error(`登记失败：${(e as Error).message}`); }
  };

  const doReuseTile = async () => {
    if (!tileTarget) return;
    try {
      const r = await reuseTile.mutateAsync({ packId: tileTarget.packId, file: tileTarget.file, tileId });
      message.success(`已登记为瓦片：${r.resource?.id ?? tileId}`);
      setTileTarget(null);
    } catch (e) { message.error(`登记失败：${(e as Error).message}`); }
  };

  const openSprite = (id: string) => {
    try { sessionStorage.setItem('studio.sprite.template', id); } catch { /* ignore */ }
    onNavigate('sprite');
  };

  return (
    <div className="s2-view">
      <header className="s2-view-head">
        <div>
          <div className="s2-eyebrow">资产层 / Asset Registry</div>
          <h1>资源库</h1>
          <p>每个解包资源都有稳定 ID、规格、来源与血缘；不是一堆散落文件。</p>
        </div>
        <div className="s2-actions">
          <Button icon={<ReloadOutlined />} onClick={() => { void resources.refetch(); message.success('已刷新资源包列表'); }}>刷新</Button>
          <Button type="primary" icon={<FileImageOutlined />} onClick={() => message.info('上传 APK / 指向解包目录：后端已提供 /resources/import 与 /resources/import-upload')}>导入资源包</Button>
        </div>
      </header>

      <div className="s2-view-body s2-view-fill">
        <div className="lib-workspace">
          <aside className="lib-side">
            <div className="lib-side-scroll">
              <div className="lib-section">用来做什么</div>
              {useCaseOptions.map(opt => (
                <button
                  key={opt.value}
                  className={`lib-filter ${useCase === opt.value ? 'active' : ''}`}
                  onClick={() => selectUseCase(opt.value as UseCase)}
                >
                  <AppstoreOutlined />
                  <span className="lib-filter-label">{opt.label}</span>
                  <span className="lib-filter-count">{opt.count.toLocaleString()}</span>
                </button>
              ))}

              {useCase !== 'all' && (<>
              <div className="lib-section">来源</div>
              <div className="lib-seg">
                <Segmented
                  block
                  value={source}
                  onChange={v => { const next = v as Source; setSource(next); setUseCase('all'); setCategory(next === 'pack' ? 'sprite' : 'all'); setQuery(''); }}
                  options={[
                    { value: 'pack', label: 'APK' },
                    { value: 'art', label: 'JAR' },
                    { value: 'server', label: '服务端' },
                  ]}
                />
              </div>

              {source === 'pack' && (
                <>
                  <div className="lib-section">资源包 <span>{packs.length}</span></div>
                  {packs.map(p => (
                    <button
                      key={p.id}
                      className={`lib-filter ${packId === p.id ? 'active' : ''}`}
                      onClick={() => setPackId(p.id)}
                      title={p.id}
                    >
                      <AppstoreOutlined />
                      <span className="lib-filter-label">{p.name}</span>
                      <span className="lib-filter-count">{p.count}</span>
                    </button>
                  ))}
                  {!packs.length && <div className="lib-empty">还没有导入 APK 资源包</div>}
                </>
              )}

              <div className="lib-section">类型 <span>{total.toLocaleString()}</span></div>
              {categories.map(c => (
                <button
                  key={c.key}
                  className={`lib-filter ${category === c.key ? 'active' : ''}`}
                  onClick={() => setCategory(c.key)}
                >
                  <FolderOpenOutlined />
                  <span className="lib-filter-label">{c.label}</span>
                  <span className="lib-filter-count">{Number(c.count).toLocaleString()}</span>
                </button>
              ))}
              </>)}
            </div>
          </aside>

          <div className="lib-center">
            {useCase === 'all' ? (
              <div className="lib-overview">
                {useCaseOptions.filter(o => o.value !== 'all').map(o => (
                  <button key={o.value} className="lib-use-card" onClick={() => selectUseCase(o.value as UseCase)}>
                    <div className="lib-use-icon"><AppstoreOutlined /></div>
                    <div className="lib-use-body">
                      <div className="lib-use-title"><b>{o.label}</b><span>{o.count.toLocaleString()}</span></div>
                      <p>{USE_CASE_DESC[o.value as Exclude<UseCase, 'all'>]}</p>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
            <>
            <div className="lib-toolbar">
              <Input
                allowClear
                prefix={<SearchOutlined />}
                placeholder="按名称、ID、来源路径过滤…"
                value={query}
                onChange={e => setQuery(e.target.value)}
              />
              <span className="lib-result">{shown.toLocaleString()} / {total.toLocaleString()}</span>
            </div>

            <div className="lib-scroll">
              {source === 'pack' && (
                entries.isLoading ? <div className="lib-loading"><Spin /></div> :
                  entries.isError ? <Empty description={(entries.error as Error).message} /> :
                    !entries.data?.entries.length ? <Empty description="没有匹配的资源" /> : (
                      <div className="lib-grid">
                        {entries.data.entries.map(e => (
                          <button
                            key={e.file}
                            className={`lib-card ${selected === e.file ? 'active' : ''}`}
                            onClick={() => setSelected(e.file)}
                            title={e.path}
                          >
                            <div className="lib-thumb">
                              {isImage(e.file)
                                ? <img src={packId ? api.resourceFileUrl(packId, e.file) : ''} alt="" loading="lazy" />
                                : <FileImageOutlined />}
                              <span className="lib-kind">{e.category}</span>
                            </div>
                            <div className="lib-meta">
                              <div className="lib-name">{e.file.replace(/^\d+-/, '')}</div>
                              <div className="lib-sub">{e.width && e.height ? `${e.width}×${e.height}` : humanBytes(e.bytes)}</div>
                            </div>
                          </button>
                        ))}
                      </div>
                    )
              )}

              {source === 'art' && (
                art.isLoading ? <div className="lib-loading"><Spin /></div> :
                  <div className="lib-grid">
                    {artFiltered.map(t => (
                      <button
                        key={t.id}
                        className={`lib-card ${selected === t.id ? 'active' : ''}`}
                        onClick={() => setSelected(t.id)}
                        title={t.source}
                      >
                        <div className="lib-thumb">
                          {t.kind === 'description'
                            ? <PictureOutlined />
                            : <img src={artUrls.preview(t.id)} alt="" loading="lazy" />}
                          <span className="lib-kind">{KIND_LABEL[t.kind] ?? t.kind}</span>
                        </div>
                        <div className="lib-meta">
                          <div className="lib-name">{t.id}</div>
                          <div className="lib-sub">{t.width ? `${t.width}×${t.height}` : `${t.frameCount ?? 0} 帧`}</div>
                        </div>
                      </button>
                    ))}
                    {!artFiltered.length && <Empty description="没有匹配的美术模板" />}
                  </div>
              )}

              {source === 'server' && (
                serverAssets.isLoading ? <div className="lib-loading"><Spin /></div> :
                  <div className="lib-grid">
                    {serverFiltered.map(a => (
                      <button
                        key={a.name}
                        className={`lib-card ${selected === a.name ? 'active' : ''}`}
                        onClick={() => setSelected(a.name)}
                        title={a.name}
                      >
                        <div className="lib-thumb">
                          {isAudio(a.name)
                            ? <SoundOutlined />
                            : <img src={a.url} alt="" loading="lazy" />}
                          <span className="lib-kind">{folderOf(a.name)}</span>
                        </div>
                        <div className="lib-meta">
                          <div className="lib-name">{a.name.split('/').pop()}</div>
                          <div className="lib-sub">{humanBytes(a.bytes)}</div>
                        </div>
                      </button>
                    ))}
                  </div>
              )}
            </div>
            </>
            )}

            {source === 'pack' && useCase !== 'all' && (
              <div className="lib-pager">
                <Button size="small" disabled={offset <= 0} onClick={() => setOffset(o => Math.max(0, o - PAGE_SIZE))}>上一页</Button>
                <span>{offset + 1}–{Math.min(offset + PAGE_SIZE, total)} / {total.toLocaleString()}</span>
                <Button size="small" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(o => o + PAGE_SIZE)}>下一页</Button>
              </div>
            )}
          </div>

          <aside className="lib-inspector">
            {useCase === 'all' ? (
              <div className="lib-overview-guide">
                <AppstoreOutlined />
                <h3>先选工作，再看资源</h3>
                <p>资源不是按文件类型堆在一起：地面进地图，装饰进场景，角色进精灵/角色合成，动画帧用来对照动作，UI/音频只作参考。</p>
                <ol>
                  <li>选上面的用途卡片，进入对应的资源列表。</li>
                  <li>在检查器里点「登记为装饰/瓦片」「切片」「打开精灵工作台」。</li>
                  <li>场景里直接拖到地图；发布前用构建页校验、导出、回滚。</li>
                </ol>
                <div className="lib-note">协议侧：地图地面/装饰走 r13；角色帧/Sprite 段在 JAR 内，改像素才需要重出 JAR。</div>
              </div>
            ) : (<>
            {source === 'pack' && selectedPackEntry && packId && (
              <>
                <div className="lib-hero">
                  {isImage(selectedPackEntry.file)
                    ? <img src={api.resourceFileUrl(packId, selectedPackEntry.file)} alt="" />
                    : <FileImageOutlined />}
                </div>
                <div className="lib-inspector-title">
                  <h2>{selectedPackEntry.file.replace(/^\d+-/, '')}</h2>
                  <div className="mono">{selectedPackEntry.path}</div>
                </div>
                <div className="lib-inspector-body">
                  <div className="lib-spec-grid">
                    <div><label>类型</label><span>{selectedPackEntry.category}</span></div>
                    <div><label>大小</label><span>{humanBytes(selectedPackEntry.bytes)}</span></div>
                    <div><label>尺寸</label><span>{selectedPackEntry.width && selectedPackEntry.height ? `${selectedPackEntry.width}×${selectedPackEntry.height}` : '—'}</span></div>
                    <div><label>包</label><span>{pack?.id}</span></div>
                  </div>
                  <div className="lib-group">怎么用</div>
                  <div className="lib-note">
                    先判断它属于哪一类：地面 → 登记为瓦片；装饰 → 登记为装饰/切片；角色部件 → 进精灵工作台；
                    UI 图只作参考。图像本身不会自动进游戏。
                  </div>
                  <div className="lib-group">来源与血缘</div>
                  <div className="lib-lineage">
                    <div>{pack?.name ?? 'APK'}</div>
                    <div>{selectedPackEntry.path}</div>
                    <div>{selectedPackEntry.file}</div>
                  </div>
                  <div className="lib-actions">
                    {isImage(selectedPackEntry.file) && (
                      <>
                        <Button size="small" onClick={() => void doReuseProp(selectedPackEntry)}>登记为装饰</Button>
                        <Button size="small" onClick={() => setTileTarget({ packId, file: selectedPackEntry.file, name: selectedPackEntry.file })}>登记为瓦片</Button>
                        {selectedPackEntry.width && selectedPackEntry.height ? (
                          <Button size="small" icon={<ScissorOutlined />} onClick={() => setSliceTarget(selectedPackEntry)}>切片</Button>
                        ) : null}
                      </>
                    )}
                    <Button size="small" icon={<CopyOutlined />} onClick={() => void copy(selectedPackEntry.path, '已复制原始路径')}>复制路径</Button>
                  </div>
                </div>
              </>
            )}

            {source === 'art' && selectedArt && (
              <>
                <div className="lib-hero">
                  {selectedArt.kind === 'description' ? <PictureOutlined /> : <img src={artUrls.preview(selectedArt.id)} alt="" />}
                </div>
                <div className="lib-inspector-title">
                  <h2>{selectedArt.id}</h2>
                  <div className="mono">{selectedArt.source}</div>
                </div>
                <div className="lib-inspector-body">
                  <div className="lib-spec-grid">
                    <div><label>类型</label><span>{KIND_LABEL[selectedArt.kind] ?? selectedArt.kind}</span></div>
                    <div><label>尺寸</label><span>{selectedArt.width ? `${selectedArt.width}×${selectedArt.height}` : '—'}</span></div>
                    <div><label>位深</label><span>{selectedArt.bitDepth ?? '—'}</span></div>
                    <div><label>帧 / 层</label><span>{selectedArt.frameCount ?? selectedArt.layerCount ?? '—'}</span></div>
                    <div><label>PLTE</label><span>{selectedArt.paletteSize ?? '—'}</span></div>
                    <div><label>tRNS</label><span>{selectedArt.trnsSize ?? '—'}</span></div>
                  </div>
                  <div className="lib-group">说明</div>
                  <div className="lib-note">{selectedArt.note ?? selectedArt.readonlyReason ?? '—'}</div>
                  <div className="lib-group">怎么用</div>
                  <div className="lib-note">
                    {USAGE[selectedArt.kind]?.where ?? '按用途选择：地面进地图，角色部件进精灵工作台，装饰登记到 props。'}
                  </div>
                  <div className="lib-actions">
                    {selectedArt.kind === 'sprite' && selectedArt.editable && (
                      <Button size="small" type="primary" onClick={() => openSprite(selectedArt.id)}>打开精灵工作台</Button>
                    )}
                    <Button size="small" icon={<CopyOutlined />} onClick={() => void copy(selectedArt.id, '已复制模板 ID')}>复制 ID</Button>
                  </div>
                </div>
              </>
            )}

            {source === 'server' && selectedServer && (
              <>
                <div className="lib-hero">
                  {isAudio(selectedServer.name)
                    ? <audio controls src={selectedServer.url} style={{ width: '100%' }} />
                    : <img src={selectedServer.url} alt="" />}
                </div>
                <div className="lib-inspector-title">
                  <h2>{selectedServer.name.split('/').pop()}</h2>
                  <div className="mono">{selectedServer.name}</div>
                </div>
                <div className="lib-inspector-body">
                  <div className="lib-spec-grid">
                    <div><label>文件</label><span>{selectedServer.name}</span></div>
                    <div><label>大小</label><span>{humanBytes(selectedServer.bytes)}</span></div>
                  </div>
                  <div className="lib-group">怎么用</div>
                  <div className="lib-note">
                    {selectedServer.name.startsWith('apk-frames/')
                      ? 'APK 动画帧：来自 assets/ani 容器解码，用于对照动作、挑帧或做新动画参考；游戏内仍按 /ani 描述合成。'
                      : selectedServer.name.startsWith('apk-audio/')
                        ? 'APK 音频：客户端音效/音乐素材；当前只做试听与参考，接入客户端需打进 JAR。'
                        : USAGE.asset.where}
                  </div>
                  <div className="lib-actions">
                    <Button size="small" icon={<CopyOutlined />} onClick={() => void copy(selectedServer.name, '已复制路径')}>复制路径</Button>
                  </div>
                </div>
              </>
            )}

            {!((source === 'pack' && selectedPackEntry) || (source === 'art' && selectedArt) || (source === 'server' && selectedServer)) && (
              <div className="lib-inspector-empty">
                <PictureOutlined />
                <p>选择左侧资源查看规格、来源与可用操作。</p>
              </div>
            )}
            </>)}
          </aside>
        </div>
      </div>

      <SliceModal
        open={!!sliceTarget}
        packId={packId ?? ''}
        entry={sliceTarget}
        onClose={() => setSliceTarget(null)}
      />

      <Modal
        title="登记为地图瓦片"
        open={!!tileTarget}
        onCancel={() => setTileTarget(null)}
        onOk={() => void doReuseTile()}
        okText="登记"
        confirmLoading={reuseTile.isPending}
      >
        <p className="s2-muted" style={{ marginTop: 0 }}>{tileTarget?.file}</p>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span>tile id</span>
          <InputNumber min={1} max={65535} value={tileId} onChange={v => setTileId(Number(v ?? 500))} />
          <span className="s2-muted">建议 500 / 510 等自定义段，避免覆盖 /m/6k 原 id。</span>
        </div>
      </Modal>
    </div>
  );
}

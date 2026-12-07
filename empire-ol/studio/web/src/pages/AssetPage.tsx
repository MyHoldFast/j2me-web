import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, App, Button, Collapse, Descriptions, Empty, Image, Input, Modal, Select,
  Space, Spin, Switch, Tabs, Tag, Tooltip, Upload,
} from 'antd';
import {
  DeleteOutlined, DownloadOutlined, FileOutlined, InboxOutlined, MoreOutlined, UploadOutlined,
} from '@ant-design/icons';
import type { ResourceCategory, ResourceEntry, ResourcePack } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint } from '@/components/cells';
import {
  useAssetsQuery, useDeleteResourcePackMutation, useImportResourcesMutation,
  useResourcesQuery, useReusePropMutation, useReuseTileMutation, useUploadApkMutation,
} from '@/hooks/queries';
import { useCurrentMap, useWorldStore } from '@/store/worldStore';
import { tokens } from '@/theme/tokens';

const CATEGORY_LABEL: Record<ResourceCategory, string> = {
  tile: '地面',
  sprite: '精灵',
  monster: '怪物',
  character: '角色/NPC',
  item: '物品/图标',
  map: '地图/背景',
  ui: 'Android UI',
  audio: '音频',
  text: '文本/XML',
  code: '代码/DEX',
  lib: '原生库',
  archive: '压缩包',
  binary: '二进制',
  misc: '其他',
};

const CATEGORY_COLOR: Record<ResourceCategory, string> = {
  tile: 'green', sprite: 'blue', monster: 'red', character: 'cyan',
  item: 'gold', map: 'purple', ui: 'default', audio: 'orange',
  text: 'geekblue', code: 'magenta', lib: 'volcano', archive: 'lime',
  binary: 'default', misc: 'default',
};

const IMAGE_CATEGORIES = new Set<ResourceCategory>(['tile', 'sprite', 'monster', 'character', 'item', 'map', 'ui', 'misc']);

function entryUrl(packId: string, file: string): string {
  return `/studio/assets/resources/${encodeURIComponent(packId)}/files/${encodeURIComponent(file)}`;
}

function fileExt(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name);
  return m ? m[1].toLowerCase() : 'bin';
}

function isTextFile(entry: ResourceEntry): boolean {
  return ['xml', 'txt', 'json', 'properties', 'ini', 'conf', 'html', 'md', 'csv', 'yml', 'yaml']
    .includes(fileExt(entry.file));
}

function FilePreviewModal({ pack, entry, onClose }: { pack: ResourcePack; entry: ResourceEntry | null; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const url = entry ? entryUrl(pack.id, entry.file) : '';

  useEffect(() => {
    setText(null);
    if (!entry || !isTextFile(entry)) return;
    let alive = true;
    setLoading(true);
    fetch(url)
      .then(r => r.text())
      .then(t => { if (alive) setText(t.slice(0, 200_000)); })
      .catch(e => { if (alive) setText(`读取失败：${(e as Error).message}`); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [entry, url]);

  return (
    <Modal open={entry != null} title="文件详情" width={760} footer={null} onCancel={onClose}>
      {entry && (
        <>
          <Descriptions size="small" column={1} bordered>
            <Descriptions.Item label="APK 内路径"><span className="mono">{entry.path}</span></Descriptions.Item>
            <Descriptions.Item label="包内文件">{entry.file}</Descriptions.Item>
            <Descriptions.Item label="大小">{entry.bytes} B（{Math.round(entry.bytes / 1024)} KB）</Descriptions.Item>
            <Descriptions.Item label="分类">{CATEGORY_LABEL[entry.category]}</Descriptions.Item>
            <Descriptions.Item label="操作">
              <Space>
                <Button size="small" icon={<DownloadOutlined />} href={url} download={entry.file}>下载</Button>
                <Button size="small" onClick={() => { void navigator.clipboard.writeText(entry.path); }}>复制 APK 路径</Button>
              </Space>
            </Descriptions.Item>
          </Descriptions>
          {isTextFile(entry) && (
            <div className="output-box" style={{ maxHeight: 360 }}>
              {loading ? '读取中…' : <span className="mono">{text}</span>}
            </div>
          )}
          {!isTextFile(entry) && !IMAGE_CATEGORIES.has(entry.category) && (
            <Alert style={{ marginTop: 12 }} type="info" showIcon
              message="二进制文件" description="已完整导入资源库，可下载或复制 APK 内路径；不会在浏览器里执行。" />
          )}
          {IMAGE_CATEGORIES.has(entry.category) && (
            <div style={{ textAlign: 'center', marginTop: 12 }}>
              <Image src={url} style={{ maxHeight: 360 }} />
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

function FileCell({ entry, onOpen }: {
  entry: ResourceEntry;
  onOpen: (entry: ResourceEntry) => void;
}) {
  return (
    <div className="asset-cell" style={{ cursor: 'pointer' }} onClick={() => onOpen(entry)}>
      <div style={{ height: 84, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <FileOutlined style={{ fontSize: 34, color: tokens.color.textMuted }} />
      </div>
      <span title={entry.path}>{entry.file.replace(/^\d+-/, '')}</span>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
        <Tag color={CATEGORY_COLOR[entry.category]} style={{ marginInlineEnd: 0, fontSize: 10 }}>
          {CATEGORY_LABEL[entry.category]}
        </Tag>
        <span className="inline-hint" style={{ fontSize: 10 }}>{fileExt(entry.file)}</span>
      </div>
    </div>
  );
}

function PackPanel({ pack, onReuseProp, onReuseTile }: {
  pack: ResourcePack;
  onReuseProp: (entry: ResourceEntry) => void;
  onReuseTile: (entry: ResourceEntry) => void;
}) {
  const { message } = App.useApp();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<'all' | ResourceCategory>('all');
  const [preview, setPreview] = useState<ResourceEntry | null>(null);

  const entries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pack.entries.filter(e => {
      if (category !== 'all' && e.category !== category) return false;
      return !q || e.path.toLowerCase().includes(q) || e.file.toLowerCase().includes(q);
    });
  }, [pack, search, category]);

  const categories = Object.entries(pack.categories) as Array<[ResourceCategory, number]>;

  return (
    <>
      <Space wrap style={{ marginBottom: 8 }}>
        <Input.Search
          allowClear placeholder="搜索文件名 / APK 路径" style={{ width: 280 }}
          onChange={e => setSearch(e.target.value)}
        />
        <Select
          value={category} style={{ width: 170 }} onChange={setCategory}
          options={[
            { value: 'all', label: `全部分类 (${pack.count})` },
            ...categories.map(([k, n]) => ({ value: k, label: `${CATEGORY_LABEL[k]} (${n})` })),
          ]}
        />
        <span className="inline-hint">显示 {entries.length} / {pack.count}</span>
      </Space>

      <div className="asset-grid">
        {entries.map(e => {
          const isImage = IMAGE_CATEGORIES.has(e.category) && e.category !== 'audio';
          if (e.category === 'audio') {
            return (
              <div className="asset-cell" key={e.file}>
                <div style={{ padding: '18px 0' }}><audio controls src={entryUrl(pack.id, e.file)} style={{ width: '100%' }} /></div>
                <span title={e.path}>{e.file.replace(/^\d+-/, '')}</span>
              </div>
            );
          }
          if (!isImage) {
            return <FileCell key={e.file} entry={e} onOpen={setPreview} />;
          }
          return (
            <div className="asset-cell" key={e.file}>
              <Image src={entryUrl(pack.id, e.file)} alt={e.file} preview={{ src: entryUrl(pack.id, e.file) }} />
              <span title={e.path}>{e.file.replace(/^\d+-/, '')}</span>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 }}>
                <Tag color={CATEGORY_COLOR[e.category]} style={{ marginInlineEnd: 0, fontSize: 10 }}>
                  {CATEGORY_LABEL[e.category]}
                </Tag>
                <span className="inline-hint" style={{ fontSize: 10 }}>
                  {e.width ? `${e.width}×${e.height}` : `${Math.round(e.bytes / 1024)}K`}
                </span>
              </div>
              <Space.Compact size="small" style={{ marginTop: 4, width: '100%' }}>
                <Tooltip title="复制 APK 内路径">
                  <Button size="small" style={{ width: '34%' }}
                    onClick={() => { void navigator.clipboard.writeText(e.path); message.success('已复制路径'); }}>
                    <MoreOutlined />
                  </Button>
                </Tooltip>
                <Button size="small" style={{ width: '33%' }} onClick={() => onReuseProp(e)}>装饰</Button>
                <Tooltip title="替换为某组地面贴图">
                  <Button size="small" style={{ width: '33%' }} onClick={() => onReuseTile(e)}>贴图</Button>
                </Tooltip>
              </Space.Compact>
            </div>
          );
        })}
      </div>
      {entries.length === 0 && <Empty description="没有匹配的资源" />}
      <FilePreviewModal pack={pack} entry={preview} onClose={() => setPreview(null)} />
    </>
  );
}

export function AssetPage() {
  const { message, modal } = App.useApp();
  const builtins = useAssetsQuery();
  const resources = useResourcesQuery();
  const importPath = useImportResourcesMutation();
  const upload = useUploadApkMutation();
  const removePack = useDeleteResourcePackMutation();
  const reuseProp = useReusePropMutation();
  const reuseTile = useReuseTileMutation();
  const map = useCurrentMap();
  const updateMap = useWorldStore(s => s.updateMap);
  const updateCatalog = useWorldStore(s => s.updateCatalog);

  const [packId, setPackId] = useState<string | null>(null);
  const [apkPath, setApkPath] = useState('');
  const [allFiles, setAllFiles] = useState(true);
  const [tileEntry, setTileEntry] = useState<{ pack: ResourcePack; entry: ResourceEntry } | null>(null);
  const [tileId, setTileId] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const packs = resources.data?.packs ?? [];
  const pack = packs.find(p => p.id === packId) ?? packs[0] ?? null;

  useEffect(() => {
    if (pack && pack.id !== packId) setPackId(pack.id);
  }, [pack, packId]);

  const doImportPath = async () => {
    if (!apkPath.trim()) { message.warning('先填写 APK 绝对路径'); return; }
    try {
      const r = await importPath.mutateAsync({ path: apkPath, all: allFiles });
      setPackId(r.pack.id);
      message.success(`已导入 ${r.pack.count} 个文件（${r.pack.name}）`);
    } catch (e) { message.error(`导入失败：${(e as Error).message}`); }
  };

  const doUpload = async (file: File) => {
    try {
      const r = await upload.mutateAsync({ file, all: allFiles });
      setPackId(r.pack.id);
      message.success(`已导入 ${r.pack.count} 个文件（${r.pack.name}）`);
    } catch (e) { message.error(`导入失败：${(e as Error).message}`); }
    return false;
  };

  const doDeletePack = (p: ResourcePack) => {
    modal.confirm({
      title: `删除资源包「${p.name}」？`,
      content: '只删除创作台内的抽取副本，不影响原 APK；已复用到 server/assets 的文件不会回滚。',
      okButtonProps: { danger: true },
      onOk: async () => {
        await removePack.mutateAsync(p.id);
        setPackId(null);
        message.success('已删除');
      },
    });
  };

  const doReuseProp = async (p: ResourcePack, entry: ResourceEntry) => {
    try {
      const r = await reuseProp.mutateAsync({ packId: p.id, file: entry.file });
      updateCatalog(c => {
        if (!c.props.some(x => Number(x.id) === Number(r.reused.id))) c.props.push(r.reused.entry);
      });
      message.success(`已复制到 server/assets 并登记为装饰 #${r.reused.id}；已加入装饰目录，可直接在地图摆放`);
    } catch (e) { message.error(`复用失败：${(e as Error).message}`); }
  };

  const openTileDialog = (p: ResourcePack, entry: ResourceEntry) => {
    if (!map) { message.warning('先在「地图」页选择一张地图'); return; }
    setTileEntry({ pack: p, entry });
    setTileId(map.tiles[0]?.id ?? null);
  };

  const applyTile = async () => {
    if (!tileEntry || tileId == null) return;
    try {
      const r = await reuseTile.mutateAsync({ packId: tileEntry.pack.id, file: tileEntry.entry.file, tileId });
      updateMap(m => {
        const list = (m.resources ?? []).filter(x => Number(x.id) !== Number(r.resource.id));
        m.resources = [...list, r.resource];
      });
      message.success(`已写入当前地图 resources（tile id ${r.resource.id}），保存并重启游戏服务端后生效`);
      setTileEntry(null);
    } catch (e) { message.error(`复用失败：${(e as Error).message}`); }
  };

  return (
    <Panel
      title="静态资源"
      extra={<Tag>{packs.reduce((n, p) => n + p.count, 0)} 个 APK 文件 · {builtins.data?.server.length ?? 0} 张内置素材</Tag>}
    >
      <Tabs
        items={[
          {
            key: 'builtin',
            label: '服务端素材',
            children: builtins.isLoading ? <Spin /> : (builtins.data?.server?.length ? (
              <div className="asset-grid">
                {builtins.data.server.map(f => (
                  <div className="asset-cell" key={f.name}>
                    <Image src={f.url} alt={f.name} preview={{ src: f.url }} />
                    <span title={f.name}>{f.name}</span>
                  </div>
                ))}
              </div>
            ) : <Empty description="server/assets 为空" />),
          },
          {
            key: 'apk',
            label: `APK 资源包 (${packs.length})`,
            children: (
              <>
                <Alert
                  type="info" showIcon style={{ marginBottom: 12 }}
                  message="从任意 APK 抽取资源，按路径自动分类"
                  description="「全部文件」会连同 dex/so/xml/配置一起导入（只保存，不执行），适合完整留档；关闭后只导入图片/音频。抽取结果保存在 studio/resources，可随时删除。"
                />

                <Space wrap style={{ marginBottom: 12 }}>
                  <Input
                    style={{ width: 520 }}
                    placeholder="APK 绝对路径，例如 /Users/…/base.apk"
                    value={apkPath}
                    onChange={e => setApkPath(e.target.value)}
                    onPressEnter={() => void doImportPath()}
                  />
                  <Button type="primary" loading={importPath.isPending} onClick={() => void doImportPath()}>按路径导入</Button>
                  <Button icon={<UploadOutlined />} loading={upload.isPending} onClick={() => fileInput.current?.click()}>
                    上传 APK
                  </Button>
                  <span className="inline-hint">全部文件</span>
                  <Switch checked={allFiles} onChange={setAllFiles} />
                  <input
                    ref={fileInput}
                    type="file"
                    accept=".apk,.zip,application/vnd.android.package-archive"
                    style={{ display: 'none' }}
                    onChange={e => {
                      const f = e.target.files?.[0];
                      if (f) void doUpload(f);
                      e.target.value = '';
                    }}
                  />
                </Space>

                {resources.isLoading ? <Spin /> : packs.length === 0 ? (
                  <Empty description="还没有导入资源包" />
                ) : (
                  <>
                    <Space wrap style={{ marginBottom: 8 }}>
                      <Select
                        style={{ minWidth: 380 }}
                        value={pack?.id}
                        onChange={setPackId}
                        options={packs.map(p => ({
                          value: p.id,
                          label: `${p.name} · ${p.count} 个 · ${new Date(p.createdAt).toLocaleString()}`,
                        }))}
                      />
                      {pack && (
                        <Button danger size="small" icon={<DeleteOutlined />} onClick={() => doDeletePack(pack)}>删除包</Button>
                      )}
                      <InlineHint>源：{pack?.source}</InlineHint>
                    </Space>
                    {pack && (
                      <>
                        <Space wrap style={{ marginBottom: 8 }}>
                          {(Object.entries(pack.categories) as Array<[ResourceCategory, number]>).map(([k, n]) => (
                            <Tag key={k} color={CATEGORY_COLOR[k]}>{CATEGORY_LABEL[k]} {n}</Tag>
                          ))}
                        </Space>
                        <PackPanel
                          pack={pack}
                          onReuseProp={e => void doReuseProp(pack, e)}
                          onReuseTile={e => openTileDialog(pack, e)}
                        />
                      </>
                    )}
                  </>
                )}

                <Modal
                  open={tileEntry != null}
                  title="设为地面贴图"
                  okText="写入当前地图"
                  onOk={() => void applyTile()}
                  onCancel={() => setTileEntry(null)}
                  confirmLoading={reuseTile.isPending}
                >
                  <p className="inline-hint">图片：{tileEntry?.entry.path}</p>
                  <p>选择要替换的图块组（tile 资源 id）：</p>
                  <Select
                    style={{ width: '100%' }}
                    value={tileId ?? undefined}
                    onChange={setTileId}
                    options={(map?.tiles ?? []).map(t => ({
                      value: t.id,
                      label: `${t.id} · ${t.desc || t.kind || '图块组'}（${t.cols}×${t.rows}）`,
                    }))}
                  />
                  <InlineHint>
                    图片会复制到 server/assets，并在当前地图的 <code>resources</code> 中登记；保存后由 bit20 下发覆盖该 tile id 的贴图。
                  </InlineHint>
                </Modal>
              </>
            ),
          },
          {
            key: 'frames',
            label: 'APK 动画帧',
            children: (
              <>
                <Alert
                  type="info" showIcon style={{ marginBottom: 12 }}
                  message="来自官方 APK 的 ani 容器帧（已解包为 PNG）"
                  description={builtins.data?.frames.apk ? `源包：${builtins.data.frames.apk}` : '未找到 manifest.json'}
                />
                <Collapse
                  items={(builtins.data?.frames.containers ?? []).map(c => ({
                    key: c.id,
                    label: `ani/${c.id} · ${c.count} 帧`,
                    children: (
                      <div className="asset-grid">
                        {c.frames.map(f => (
                          <div className="asset-cell" key={f.url}>
                            <Image src={f.url} alt={f.name} preview={{ src: f.url }} />
                            <span title={f.name}>{f.name}</span>
                          </div>
                        ))}
                      </div>
                    ),
                  }))}
                />
                <Upload.Dragger disabled style={{ marginTop: 12 }}>
                  <p className="ant-upload-drag-icon"><InboxOutlined /></p>
                  <p className="ant-upload-text">动画帧来自离线解包脚本</p>
                  <p className="ant-upload-hint" style={{ color: tokens.color.textMuted }}>
                    tools/extract-apk-frames.py 解析 ani 容器；在「APK 资源包」里可完整导入原始 APK。
                  </p>
                </Upload.Dragger>
              </>
            ),
          },
        ]}
      />
    </Panel>
  );
}

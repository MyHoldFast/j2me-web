import { useMemo, useState } from 'react';
import { App, Button, Empty, Input, InputNumber, Select, Space, Tag } from 'antd';
import { DeleteOutlined, EnvironmentOutlined, PlusOutlined, UserOutlined } from '@ant-design/icons';
import type { NpcDef, ObjectDef, PortalDef } from '@empire/studio-shared';
import { nextId } from '@empire/studio-shared';
import { artUrls } from '@/api/client';
import { Panel } from '@/components/Panel';
import { ObjectCard, ObjectGrid } from '@/components/ObjectGrid';
import { InlineHint } from '@/components/cells';
import { useWorldStore } from '@/store/worldStore';
import type { PageKey } from '@/navigation';

interface Props { onNavigate: (page: PageKey) => void }
type Kind = 'npc' | 'object' | 'portal';

export function EntityPage({ onNavigate }: Props) {
  const { message, modal } = App.useApp();
  const catalog = useWorldStore(s => s.world?.catalogs);
  const maps = useWorldStore(s => s.world?.maps ?? []);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  const updateWorld = useWorldStore(s => s.updateWorld);
  const setPlace = useWorldStore(s => s.setPlace);
  const [kind, setKind] = useState<Kind>('npc');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  if (!catalog) return null;

  const npcs = catalog.npcs ?? [];
  const objects = catalog.objects ?? [];
  const portals = catalog.portals ?? [];
  const npc = npcs.find(n => Number(n.id) === selectedId) ?? null;
  const object = objects.find(o => Number(o.id) === selectedId) ?? null;
  const portal = portals.find(p => Number(p.id) === selectedId) ?? null;

  const npcRefs = (id: number) => maps.flatMap(m => {
    const count = (m.placements.npcs ?? []).filter(x => Number(x.npcId) === Number(id)).length
      + (m.placements.objects ?? []).filter(x => x.kind === 'npc' && Number(x.refId) === Number(id)).length;
    return count ? [{ map: m, count }] : [];
  });
  const objectRefs = (id: number) => maps.flatMap(m => {
    const count = (m.placements.objects ?? []).filter(x => x.kind === 'object' && Number(x.refId) === Number(id)).length;
    return count ? [{ map: m, count }] : [];
  });
  const portalRefs = (id: number) => maps.flatMap(m => {
    const count = (m.placements.portals ?? []).filter(x => Number(x.portalId) === Number(id)).length;
    return count ? [{ map: m, count }] : [];
  });

  const patchNpc = (id: number, fn: (n: NpcDef) => void) => updateCatalog(c => {
    const n = c.npcs.find(x => Number(x.id) === Number(id));
    if (n) fn(n);
  });
  const patchObject = (id: number, fn: (o: ObjectDef) => void) => updateCatalog(c => {
    const o = c.objects.find(x => Number(x.id) === Number(id));
    if (o) fn(o);
  });
  const patchPortal = (id: number, fn: (p: PortalDef) => void) => updateCatalog(c => {
    const p = c.portals.find(x => Number(x.id) === Number(id));
    if (p) fn(p);
  });

  const removeRefs = (refKind: Kind, id: number) => updateWorld(w => {
    for (const m of w.maps) {
      if (refKind === 'npc') {
        m.placements.npcs = (m.placements.npcs ?? []).filter(x => Number(x.npcId) !== Number(id));
        m.placements.objects = (m.placements.objects ?? []).filter(x => !(x.kind === 'npc' && Number(x.refId) === Number(id)));
      } else if (refKind === 'object') {
        m.placements.objects = (m.placements.objects ?? []).filter(x => !(x.kind === 'object' && Number(x.refId) === Number(id)));
      } else {
        m.placements.portals = (m.placements.portals ?? []).filter(x => Number(x.portalId) !== Number(id));
      }
    }
  });

  const confirmDelete = (label: string, refs: Array<{ map: { id: number; name: string }; count: number }>, doDelete: () => void) => {
    const used = refs.reduce((n, r) => n + r.count, 0);
    modal.confirm({
      title: `删除${label}？`,
      content: used ? `仍被 ${used} 处地图摆放引用；删除会同时移除这些摆放。` : '没有地图引用，可以安全删除。',
      okButtonProps: { danger: true },
      onOk: () => {
        doDelete();
        setSelectedId(null);
        message.success('已删除');
      },
    });
  };

  const cards = useMemo(() => {
    if (kind === 'npc') return npcs.map(n => {
      const refs = npcRefs(n.id).reduce((x, r) => x + r.count, 0);
      return (
        <ObjectCard
          key={n.id}
          tone="npc"
          active={Number(n.id) === selectedId}
          onClick={() => setSelectedId(Number(n.id))}
          art={<img src={artUrls.desc({ desc: n.sprite, partCode: 0, frame: 0, scale: 2 })} alt="" />}
          badge={`#${n.id}`}
          refs={refs}
          title={n.name}
          sub={`sprite ${n.sprite} · model ${n.modelId ?? 0}`}
          tags={[
            n.shopId ? <Tag key="s" color="gold">商店 {n.shopId}</Tag> : null,
            n.questIds?.length ? <Tag key="q" color="green">任务 {n.questIds.length}</Tag> : null,
            n.dialogue?.g ? <Tag key="d">对话</Tag> : <Tag key="d" color="red">无对话</Tag>,
          ]}
        />
      );
    });
    if (kind === 'object') return objects.map(o => {
      const refs = objectRefs(o.id).reduce((x, r) => x + r.count, 0);
      return (
        <ObjectCard
          key={o.id}
          tone="object"
          active={Number(o.id) === selectedId}
          onClick={() => setSelectedId(Number(o.id))}
          art={<img src={artUrls.desc({ desc: o.sprite, partCode: 0, frame: 0, scale: 2 })} alt="" />}
          badge={`#${o.id}`}
          refs={refs}
          title={o.name}
          sub={`kind ${o.kind} · b ${o.b ?? 0} · sprite ${o.sprite}`}
          tags={[
            <Tag key="b">{Number(o.b) === 0 ? '常驻' : '交互后消失'}</Tag>,
            o.dialogue?.g ? <Tag key="d">对话</Tag> : null,
          ]}
        />
      );
    });
    return portals.map(p => {
      const refs = portalRefs(p.id).reduce((x, r) => x + r.count, 0);
      const prop = catalog.props.find(x => Number(x.id) === Number(p.gatePropId));
      const file = prop?.files?.[0];
      return (
        <ObjectCard
          key={p.id}
          tone="portal"
          active={Number(p.id) === selectedId}
          onClick={() => setSelectedId(Number(p.id))}
          art={file ? <img src={artUrls.preview(`asset:${file}`, 2)} alt="" /> : <UserOutlined />}
          badge={`#${p.id}`}
          refs={refs}
          title={p.name}
          sub={`gate ${p.gatePropId} · ${p.animation ?? 'none'}`}
          tags={[<Tag key="a">{p.animation === 'pulse' ? '脉冲' : '静态'}</Tag>]}
        />
      );
    });
  }, [kind, npcs, objects, portals, selectedId, catalog.props, maps]);

  const add = () => {
    if (kind === 'npc') updateCatalog(c => c.npcs.push({
      id: nextId(c.npcs), name: '新NPC', sprite: 212, modelId: 0, kind: 0, type: 0,
      dialogue: { d: '新NPC', e: '对话', f: '你好。', g: '欢迎。' },
    }));
    else if (kind === 'object') updateCatalog(c => c.objects.push({
      id: nextId(c.objects), name: '新物件', kind: 2, b: 0, sprite: 212, type: 0, dialogue: { g: '一个物件。' },
    }));
    else updateCatalog(c => c.portals.push({ id: nextId(c.portals), name: '新传送门', gatePropId: 9004, animation: 'pulse' }));
  };

  const refs = kind === 'npc' && npc ? npcRefs(npc.id) : kind === 'object' && object ? objectRefs(object.id) : kind === 'portal' && portal ? portalRefs(portal.id) : [];

  return (
    <div className="studio-page-grid">
      <div className="s2-subtabs">
        <Button size="small" type={kind === 'npc' ? 'primary' : 'default'} onClick={() => { setKind('npc'); setSelectedId(null); }}>
          NPC {npcs.length}
        </Button>
        <Button size="small" type={kind === 'object' ? 'primary' : 'default'} onClick={() => { setKind('object'); setSelectedId(null); }}>
          物件 {objects.length}
        </Button>
        <Button size="small" type={kind === 'portal' ? 'primary' : 'default'} onClick={() => { setKind('portal'); setSelectedId(null); }}>
          传送门 {portals.length}
        </Button>
        <span className="inline-hint">定义只写一次；地图里放的是引用。右侧能看到它被哪些地图用了。</span>
      </div>

      <div className="obj-workbench">
        <Panel
          title={<Space>{kind === 'npc' ? 'NPC 定义' : kind === 'object' ? '可交互物件' : '传送门定义'} <Tag>{cards.length}</Tag></Space>}
          extra={<Button size="small" icon={<PlusOutlined />} onClick={add}>新增</Button>}
        >
          <ObjectGrid>{cards}</ObjectGrid>
          {!cards.length && <Empty description="这个分类还没有定义" />}
          <InlineHint>
            {kind === 'npc'
              ? 'NPC 的 sprite/对话/商店/任务；角色页是更完整的外观与状态编辑入口。'
              : kind === 'object'
                ? '物件 b=0 常驻；b=3 交互/攻击后隐藏约 50 秒。sprite 是客户端 /ani 描述 id。'
                : 'gate 装饰默认 9004（real_gate，4 帧脉冲）；地图摆放时自动补门。'}
          </InlineHint>
        </Panel>

        <div className="obj-inspector">
          <Panel title={
            kind === 'npc' && npc ? npc.name
              : kind === 'object' && object ? object.name
                : kind === 'portal' && portal ? portal.name
                  : '选择一个定义'
          }>
            {kind === 'npc' && npc ? (
              <Space direction="vertical" size={9} style={{ width: '100%' }}>
                <img src={artUrls.desc({ desc: npc.sprite, partCode: 0, frame: 0, scale: 3 })} alt="" style={{ alignSelf: 'center', maxHeight: 100 }} />
                <div className="obj-stat-grid">
                  <div><label>id</label><span>{npc.id}</span></div>
                  <div><label>sprite</label><span>{npc.sprite}</span></div>
                  <div><label>modelId</label><span>{npc.modelId ?? 0}</span></div>
                  <div><label>kind / type</label><span>{npc.kind ?? 0} / {npc.type ?? 0}</span></div>
                </div>
                <div className="inline-hint">对话</div>
                <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 3 }} value={npc.dialogue?.g ?? ''}
                  placeholder="开场白 g" onChange={e => patchNpc(npc.id, n => { n.dialogue = { ...(n.dialogue ?? {}), g: e.target.value }; })} />
                <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 3 }} value={npc.dialogue?.f ?? ''}
                  placeholder="菜单正文 f" onChange={e => patchNpc(npc.id, n => { n.dialogue = { ...(n.dialogue ?? {}), f: e.target.value }; })} />
                <div className="inline-hint">地图引用</div>
                <div className="obj-ref-list">
                  {refs.map(r => <div className="obj-ref-row" key={r.map.id}><span>{r.map.name}</span><span className="mono">{r.count} 处</span></div>)}
                  {!refs.length && <span className="inline-hint">还没有地图摆放。</span>}
                </div>
                <Space wrap>
                  <Button size="small" icon={<EnvironmentOutlined />} onClick={() => { setPlace('npc', npc.id); onNavigate('scene'); }}>放到当前地图</Button>
                  <Button size="small" onClick={() => onNavigate('actor')}>去角色页编辑外观/状态</Button>
                  <Button size="small" danger icon={<DeleteOutlined />} onClick={() => confirmDelete(`NPC「${npc.name}」`, refs, () => {
                    removeRefs('npc', npc.id);
                    updateCatalog(c => { c.npcs = c.npcs.filter(n => Number(n.id) !== Number(npc.id)); });
                  })}>删除</Button>
                </Space>
              </Space>
            ) : kind === 'object' && object ? (
              <Space direction="vertical" size={9} style={{ width: '100%' }}>
                <div className="obj-stat-grid">
                  <div><label>id</label><InputNumber size="small" value={object.id} onChange={v => {
                    const id = Math.trunc(Number(v ?? 0));
                    patchObject(object.id, o => { o.id = id; });
                    setSelectedId(id);
                  }} /></div>
                  <div><label>kind</label><InputNumber size="small" value={object.kind} onChange={v => patchObject(object.id, o => { o.kind = Math.trunc(Number(v ?? 0)); })} /></div>
                  <div><label>sprite</label><InputNumber size="small" value={object.sprite} onChange={v => patchObject(object.id, o => { o.sprite = Math.trunc(Number(v ?? 0)); })} /></div>
                  <div><label>b</label><InputNumber size="small" value={object.b ?? 0} onChange={v => patchObject(object.id, o => { o.b = Math.trunc(Number(v ?? 0)); })} /></div>
                </div>
                <Input size="small" value={object.name} onChange={e => patchObject(object.id, o => { o.name = e.target.value; })} />
                <Input.TextArea size="small" autoSize={{ minRows: 1, maxRows: 3 }} value={object.dialogue?.g ?? ''}
                  placeholder="交互文本 g" onChange={e => patchObject(object.id, o => { o.dialogue = { ...(o.dialogue ?? {}), g: e.target.value }; })} />
                <div className="inline-hint">地图引用</div>
                <div className="obj-ref-list">
                  {refs.map(r => <div className="obj-ref-row" key={r.map.id}><span>{r.map.name}</span><span className="mono">{r.count} 处</span></div>)}
                  {!refs.length && <span className="inline-hint">还没有地图摆放。</span>}
                </div>
                <Space wrap>
                  <Button size="small" icon={<EnvironmentOutlined />} onClick={() => { setPlace('object', object.id); onNavigate('scene'); }}>放到当前地图</Button>
                  <Button size="small" danger icon={<DeleteOutlined />} onClick={() => confirmDelete(`物件「${object.name}」`, refs, () => {
                    removeRefs('object', object.id);
                    updateCatalog(c => { c.objects = c.objects.filter(o => Number(o.id) !== Number(object.id)); });
                  })}>删除</Button>
                </Space>
              </Space>
            ) : kind === 'portal' && portal ? (
              <Space direction="vertical" size={9} style={{ width: '100%' }}>
                <div className="obj-stat-grid">
                  <div><label>id</label><InputNumber size="small" value={portal.id} onChange={v => {
                    const id = Math.trunc(Number(v ?? 0));
                    patchPortal(portal.id, p => { p.id = id; });
                    setSelectedId(id);
                  }} /></div>
                  <div><label>animation</label>
                    <Select size="small" style={{ width: '100%' }} value={portal.animation ?? 'pulse'}
                      options={[{ value: 'pulse', label: '脉冲' }, { value: 'none', label: '静态' }]}
                      onChange={v => patchPortal(portal.id, p => { p.animation = v as PortalDef['animation']; })} />
                  </div>
                </div>
                <Input size="small" value={portal.name} onChange={e => patchPortal(portal.id, p => { p.name = e.target.value; })} />
                <div className="inline-hint">gate 装饰</div>
                <Select size="small" style={{ width: '100%' }} value={portal.gatePropId}
                  options={catalog.props.map(p => ({ value: p.id, label: `${p.id} · ${p.desc}` }))}
                  onChange={v => patchPortal(portal.id, p => { p.gatePropId = Number(v); })} />
                <div className="inline-hint">地图引用</div>
                <div className="obj-ref-list">
                  {refs.map(r => <div className="obj-ref-row" key={r.map.id}><span>{r.map.name}</span><span className="mono">{r.count} 处</span></div>)}
                  {!refs.length && <span className="inline-hint">还没有地图摆放。</span>}
                </div>
                <Button size="small" danger icon={<DeleteOutlined />} onClick={() => confirmDelete(`传送门「${portal.name}」`, refs, () => {
                  removeRefs('portal', portal.id);
                  updateCatalog(c => { c.portals = c.portals.filter(p => Number(p.id) !== Number(portal.id)); });
                })}>删除</Button>
              </Space>
            ) : <Empty description="点左侧卡片查看定义、引用和摆放入口" />}
          </Panel>
        </div>
      </div>
    </div>
  );
}

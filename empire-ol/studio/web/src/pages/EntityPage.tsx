import { App, Button, Space, Table, Tabs, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, EnvironmentOutlined, PlusOutlined } from '@ant-design/icons';
import type { NpcDef, ObjectDef, PortalDef } from '@empire/studio-shared';
import { nextId } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { BoolCell, InlineHint, NumCell, SelectCell, StrCell } from '@/components/cells';
import { useWorldStore } from '@/store/worldStore';
import type { PageKey } from '@/navigation';

interface Props { onNavigate: (page: PageKey) => void }

export function EntityPage({ onNavigate }: Props) {
  const { message, modal } = App.useApp();
  const catalog = useWorldStore(s => s.world?.catalogs);
  const maps = useWorldStore(s => s.world?.maps ?? []);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  const updateWorld = useWorldStore(s => s.updateWorld);
  const setPlace = useWorldStore(s => s.setPlace);

  if (!catalog) return null;

  const referenced = (kind: 'npc' | 'object', id: number) =>
    maps.some(m => m.placements.objects.some(o => o.kind === kind && Number(o.refId) === Number(id)));

  const removeRefs = (kind: 'npc' | 'object', id: number) => {
    updateWorld(w => {
      for (const m of w.maps) {
        m.placements.objects = m.placements.objects.filter(o => !(o.kind === kind && Number(o.refId) === Number(id)));
      }
    });
  };

  const confirmDelete = (kind: 'npc' | 'object', id: number, name: string) => {
    const used = referenced(kind, id);
    modal.confirm({
      title: `删除${kind === 'npc' ? 'NPC' : '物件'}「${name}」？`,
      content: used ? '该定义被地图引用，删除会同时移除所有摆放。' : '该定义没有地图引用。',
      okButtonProps: { danger: true },
      onOk: () => {
        if (used) removeRefs(kind, id);
        updateCatalog(c => {
          if (kind === 'npc') c.npcs = c.npcs.filter(n => Number(n.id) !== Number(id));
          else c.objects = c.objects.filter(n => Number(n.id) !== Number(id));
        });
        message.success('已删除');
      },
    });
  };

  const portalColumns: ColumnsType<PortalDef> = [
    { title: 'id', dataIndex: 'id', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.portals[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 180, render: (v, _r, i) => <StrCell width={170} value={v} onChange={x => updateCatalog(c => { c.portals[i].name = x; })} /> },
    {
      title: 'gate 装饰', width: 240,
      render: (_v, r, i) => (
        <SelectCell
          width={220}
          value={r.gatePropId}
          options={catalog.props.map(p => ({ value: p.id, label: `${p.id} · ${p.desc}` }))}
          onChange={x => updateCatalog(c => { c.portals[i].gatePropId = Number(x); })}
        />
      ),
    },
    {
      title: '动画', width: 120,
      render: (_v, r, i) => (
        <SelectCell
          width={100}
          value={r.animation}
          options={[{ value: 'pulse', label: '脉冲' }, { value: 'none', label: '无' }]}
          onChange={x => updateCatalog(c => { c.portals[i].animation = x as PortalDef['animation']; })}
        />
      ),
    },
    {
      title: '地图摆放', width: 90,
      render: (_v, r) => <Tag>{maps.reduce((n, m) => n + m.placements.portals.filter(p => Number(p.portalId) === Number(r.id)).length, 0)} 处</Tag>,
    },
    {
      title: '', width: 50,
      render: (_v, r, i) => (
        <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => {
          const used = maps.some(m => m.placements.portals.some(p => Number(p.portalId) === Number(r.id)));
          if (used) { message.warning('该传送门定义仍被地图引用，先删除地图里的摆放'); return; }
          updateCatalog(c => { c.portals.splice(i, 1); });
        }} />
      ),
    },
  ];

  const npcColumns: ColumnsType<NpcDef> = [
    { title: 'id', dataIndex: 'id', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.npcs[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 150, render: (v, _r, i) => <StrCell value={v} onChange={x => updateCatalog(c => { c.npcs[i].name = x; })} /> },
    { title: 'sprite', dataIndex: 'sprite', width: 90, render: (v, _r, i) => <NumCell title="客户端 /ani 模型 id" value={v} onChange={x => updateCatalog(c => { c.npcs[i].sprite = x; })} /> },
    { title: 'modelId', dataIndex: 'modelId', width: 90, render: (v, _r, i) => <NumCell title="bit3 场景实体模型" value={v ?? 0} onChange={x => updateCatalog(c => { c.npcs[i].modelId = x; })} /> },
    { title: 'kind', dataIndex: 'kind', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.npcs[i].kind = x; })} /> },
    { title: 'type', dataIndex: 'type', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.npcs[i].type = x; })} /> },
    {
      title: '开场白 g', width: 240,
      render: (_v, r, i) => (
        <StrCell width={230} value={r.dialogue?.g} onChange={x => updateCatalog(c => {
          c.npcs[i].dialogue = { ...(c.npcs[i].dialogue ?? {}), g: x };
        })} />
      ),
    },
    {
      title: '菜单标题 e', width: 180,
      render: (_v, r, i) => (
        <StrCell width={170} value={r.dialogue?.e} onChange={x => updateCatalog(c => {
          c.npcs[i].dialogue = { ...(c.npcs[i].dialogue ?? {}), e: x };
        })} />
      ),
    },
    {
      title: '', width: 96,
      render: (_v, r) => (
        <Space size={2}>
          <Tooltip title="放到当前地图"><Button type="text" size="small" icon={<EnvironmentOutlined />} onClick={() => { setPlace('npc', r.id); onNavigate('map'); }} /></Tooltip>
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => confirmDelete('npc', r.id, r.name)} />
        </Space>
      ),
    },
  ];

  const objectColumns: ColumnsType<ObjectDef> = [
    { title: 'id', dataIndex: 'id', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.objects[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 150, render: (v, _r, i) => <StrCell value={v} onChange={x => updateCatalog(c => { c.objects[i].name = x; })} /> },
    { title: 'kind', dataIndex: 'kind', width: 70, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.objects[i].kind = x; })} /> },
    { title: 'b', dataIndex: 'b', width: 64, render: (v, _r, i) => <NumCell title="3 = 交互后消失约 50s" value={v} onChange={x => updateCatalog(c => { c.objects[i].b = x; })} /> },
    { title: 'sprite', dataIndex: 'sprite', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.objects[i].sprite = x; })} /> },
    { title: 'type', dataIndex: 'type', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.objects[i].type = x; })} /> },
    {
      title: '开场白 g', width: 240,
      render: (_v, r, i) => (
        <StrCell width={230} value={r.dialogue?.g} onChange={x => updateCatalog(c => {
          c.objects[i].dialogue = { ...(c.objects[i].dialogue ?? {}), g: x };
        })} />
      ),
    },
    {
      title: '常驻', width: 70,
      render: (_v, r, i) => (
        <BoolCell
          value={Number(r.b) === 0}
          onChange={v => updateCatalog(c => { c.objects[i].b = v ? 0 : 3; })}
        />
      ),
    },
    {
      title: '', width: 96,
      render: (_v, r) => (
        <Space size={2}>
          <Tooltip title="放到当前地图"><Button type="text" size="small" icon={<EnvironmentOutlined />} onClick={() => { setPlace('object', r.id); onNavigate('map'); }} /></Tooltip>
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => confirmDelete('object', r.id, r.name)} />
        </Space>
      ),
    },
  ];

  return (
    <Panel
      title="实体库（全局定义）"
      extra={<Tag>NPC {catalog.npcs.length} · 物件 {catalog.objects.length}</Tag>}
    >
      <Tabs
        items={[
          {
            key: 'npc',
            label: `NPC 定义 (${catalog.npcs.length})`,
            children: (
              <>
                <Space style={{ marginBottom: 8 }}>
                  <Button size="small" icon={<PlusOutlined />} onClick={() => updateCatalog(c => c.npcs.push({
                    id: nextId(c.npcs), name: '新NPC', sprite: 212, modelId: 0, kind: 0, type: 0,
                    dialogue: { d: '新NPC', e: '对话', f: '你好。', g: '欢迎。' },
                  }))}>新增 NPC</Button>
                </Space>
                <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={catalog.npcs} columns={npcColumns} />
                <InlineHint>地图只放引用；修改这里会同步影响所有引用该 NPC 的地图。NPC 不需要 b 字段，运行时固定为 0（对话后常驻）。</InlineHint>
              </>
            ),
          },
          {
            key: 'portal',
            label: `传送门定义 (${catalog.portals.length})`,
            children: (
              <>
                <Space style={{ marginBottom: 8 }}>
                  <Button size="small" icon={<PlusOutlined />} onClick={() => updateCatalog(c => c.portals.push({
                    id: nextId(c.portals), name: '新传送门', gatePropId: 9004, animation: 'pulse',
                  }))}>新增传送门</Button>
                </Space>
                <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={catalog.portals} columns={portalColumns} />
                <InlineHint>gate 装饰默认 9004（real_gate，4 帧脉冲）。地图摆放里的 portal 会引用这个定义，并在目标格自动补 gate 视觉。</InlineHint>
              </>
            ),
          },
          {
            key: 'object',
            label: `物件定义 (${catalog.objects.length})`,
            children: (
              <>
                <Space style={{ marginBottom: 8 }}>
                  <Button size="small" icon={<PlusOutlined />} onClick={() => updateCatalog(c => c.objects.push({
                    id: nextId(c.objects), name: '新物件', kind: 2, b: 0, sprite: 212, type: 0,
                    dialogue: { g: '一个物件。' },
                  }))}>新增物件</Button>
                </Space>
                <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={catalog.objects} columns={objectColumns} />
                <InlineHint>「常驻」= b 0；取消后 b=3，交互/攻击后隐藏约 50 秒再出现。</InlineHint>
              </>
            ),
          },
        ]}
      />
    </Panel>
  );
}

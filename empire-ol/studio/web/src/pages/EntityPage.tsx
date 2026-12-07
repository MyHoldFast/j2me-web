import { Button, Space, Table, Tabs, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, EnvironmentOutlined, PlusOutlined } from '@ant-design/icons';
import type { BaObject, Mob, PropPlacement } from '@empire/studio-shared';
import { createBaObject, createMob, createProp, nextId } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint, NumCell, SelectCell, StrCell } from '@/components/cells';
import { useMetaQuery } from '@/hooks/queries';
import { useCurrentMap, useWorldStore } from '@/store/worldStore';
import type { PageKey } from '@/navigation';

interface Props { onNavigate: (page: PageKey) => void }

export function EntityPage({ onNavigate }: Props) {
  const map = useCurrentMap();
  const updateMap = useWorldStore(s => s.updateMap);
  const setPlace = useWorldStore(s => s.setPlace);
  const { data: meta } = useMetaQuery();

  if (!map) return null;

  const place = (kind: 'npc' | 'mob' | 'prop') => {
    setPlace(kind);
    onNavigate('map');
  };

  const baColumns: ColumnsType<BaObject> = [
    { title: 'id', dataIndex: 'id', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.bas[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 150, render: (v, _r, i) => <StrCell value={v} onChange={x => updateMap(m => { m.bas[i].name = x; })} /> },
    { title: 'kind', dataIndex: 'kind', width: 70, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.bas[i].kind = x; })} /> },
    { title: 'b', dataIndex: 'b', width: 64, render: (v, _r, i) => <NumCell title="NPC 必须 0；3 = 交互后消失约 50s" value={v} onChange={x => updateMap(m => { m.bas[i].b = x; })} /> },
    { title: 'sprite', dataIndex: 'sprite', width: 84, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.bas[i].sprite = x; })} /> },
    { title: 'x', dataIndex: 'x', width: 70, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.bas[i].x = x; })} /> },
    { title: 'y', dataIndex: 'y', width: 70, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.bas[i].y = x; })} /> },
    { title: '开场白 g', dataIndex: 'g', render: (v, _r, i) => <StrCell width={240} value={v} onChange={x => updateMap(m => { m.bas[i].g = x; })} /> },
    {
      title: '', width: 88,
      render: (_v, _r, i) => (
        <Space size={2}>
          <Tooltip title="放到地图"><Button type="text" size="small" icon={<EnvironmentOutlined />} onClick={() => place('npc')} /></Tooltip>
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateMap(m => { m.bas.splice(i, 1); })} />
        </Space>
      ),
    },
  ];

  const mobColumns: ColumnsType<Mob> = [
    { title: 'id', dataIndex: 'id', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.mobs[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 150, render: (v, _r, i) => <StrCell value={v} onChange={x => updateMap(m => { m.mobs[i].name = x; })} /> },
    { title: 'sprite', dataIndex: 'sprite', width: 90, render: (v, _r, i) => <NumCell title="必须与战斗组某个 def.bz 一致" value={v} onChange={x => updateMap(m => { m.mobs[i].sprite = x; })} /> },
    {
      title: '战斗组', dataIndex: 'groupId', width: 100,
      render: (v, _r, i) => (
        <SelectCell
          value={v}
          options={(map.monsterGroups ?? []).map(g => ({ value: g.id, label: `组 ${g.id}` }))}
          onChange={x => updateMap(m => { m.mobs[i].groupId = x; })}
        />
      ),
    },
    { title: '等级', dataIndex: 'level', width: 76, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.mobs[i].level = x; })} /> },
    { title: 'x', dataIndex: 'x', width: 70, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.mobs[i].x = x; })} /> },
    { title: 'y', dataIndex: 'y', width: 70, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.mobs[i].y = x; })} /> },
    { title: '游走', dataIndex: 'range', width: 76, render: (v, _r, i) => <NumCell value={v} min={0} max={9} onChange={x => updateMap(m => { m.mobs[i].range = x; })} /> },
    { title: 'w', dataIndex: 'w', width: 64, render: (v, _r, i) => <NumCell value={v ?? 1} onChange={x => updateMap(m => { m.mobs[i].w = x; })} /> },
    {
      title: '', width: 88,
      render: (_v, _r, i) => (
        <Space size={2}>
          <Tooltip title="放到地图"><Button type="text" size="small" icon={<EnvironmentOutlined />} onClick={() => place('mob')} /></Tooltip>
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateMap(m => { m.mobs.splice(i, 1); })} />
        </Space>
      ),
    },
  ];

  const propColumns: ColumnsType<PropPlacement> = [
    {
      title: '资源', dataIndex: 'id', width: 260,
      render: (v, _r, i) => (
        <SelectCell
          value={v}
          width={240}
          options={(meta?.props ?? []).map(p => ({ value: p.id, label: `${p.id} · ${p.desc}` }))}
          onChange={x => updateMap(m => { m.props[i].id = x; })}
        />
      ),
    },
    { title: 'gx', dataIndex: 'gx', width: 76, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.props[i].gx = x; })} /> },
    { title: 'gy', dataIndex: 'gy', width: 76, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.props[i].gy = x; })} /> },
    { title: '帧', dataIndex: 'frame', width: 70, render: (v, _r, i) => <NumCell value={v ?? 1} onChange={x => updateMap(m => { m.props[i].frame = x; })} /> },
    {
      title: '动画', dataIndex: 'anim', width: 70,
      render: (v, _r, i) => (
        <SelectCell
          value={v ? 1 : 0}
          width={64}
          options={[{ value: 0, label: '否' }, { value: 1, label: '是' }]}
          onChange={x => updateMap(m => { m.props[i].anim = x === 1; })}
        />
      ),
    },
    {
      title: '', width: 88,
      render: (_v, _r, i) => (
        <Space size={2}>
          <Tooltip title="放到地图"><Button type="text" size="small" icon={<EnvironmentOutlined />} onClick={() => place('prop')} /></Tooltip>
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateMap(m => { m.props.splice(i, 1); })} />
        </Space>
      ),
    },
  ];

  return (
    <Panel title={`${map.name} · 实体`} extra={<Tag>{map.width}×{map.height}</Tag>}>
      <Tabs
        items={[
          {
            key: 'npc', label: `NPC / 地图物件 (${map.bas.length})`,
            children: (
              <>
                <Space style={{ marginBottom: 8 }}>
                  <Button size="small" icon={<PlusOutlined />} onClick={() => updateMap(m => { m.bas.push(createBaObject(nextId(m.bas), 2, 2)); })}>新增 NPC</Button>
                </Space>
                <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={map.bas} columns={baColumns} />
                <InlineHint>NPC 的 b 必须为 0；kind=0 白名，type=1 头顶感叹号。开场白 g / 菜单 e、f 由 bp.a(ba) 渲染。</InlineHint>
              </>
            ),
          },
          {
            key: 'mob', label: `怪物 (${map.mobs.length})`,
            children: (
              <>
                <Space style={{ marginBottom: 8 }}>
                  <Button size="small" icon={<PlusOutlined />} onClick={() => updateMap(m => { m.mobs.push(createMob(nextId(m.mobs), 4, 4, m.monsterGroups[0]?.id ?? 1)); })}>新增怪物</Button>
                </Space>
                <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={map.mobs} columns={mobColumns} />
                <InlineHint>地图模型 sprite 必须等于所属战斗组某个定义的 bz，否则进战斗会换形象。</InlineHint>
              </>
            ),
          },
          {
            key: 'prop', label: `装饰 (${map.props.length})`,
            children: (
              <>
                <Space style={{ marginBottom: 8 }}>
                  <Button size="small" icon={<PlusOutlined />} onClick={() => updateMap(m => { m.props.push(createProp(3, 3)); })}>新增装饰</Button>
                </Space>
                <Table size="small" rowKey={(r, i) => `${r.id}-${i}`} pagination={false} scroll={{ x: 'max-content' }} dataSource={map.props} columns={propColumns} />
                <InlineHint>装饰走 r13 bit19（ap 段 + ai.k 帧资源），资源 id 来自 PROP_CATALOG。</InlineHint>
              </>
            ),
          },
        ]}
      />
    </Panel>
  );
}

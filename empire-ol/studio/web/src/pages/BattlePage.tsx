import { useEffect, useState } from 'react';
import { Button, Input, Space, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { MonsterDef, MonsterGroup } from '@empire/studio-shared';
import { createMonsterDef, createMonsterGroup, nextId } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint, NumCell, StrCell } from '@/components/cells';
import { useWorldStore } from '@/store/worldStore';

function formatMembers(g: MonsterGroup): string {
  return (g.members ?? []).map(m => `${m.id}:${m.flag ?? 0}`).join('\n');
}

function parseMembers(text: string): MonsterGroup['members'] {
  return text.split(/[\s,;]+/).filter(Boolean).flatMap(part => {
    const [id, flag] = part.split(':');
    const n = Number(id);
    return Number.isFinite(n) && n > 0 ? [{ id: n, flag: Number(flag ?? 0) || 0 }] : [];
  });
}

function MembersCell({ group, onChange }: { group: MonsterGroup; onChange: (members: MonsterGroup['members']) => void }) {
  const [text, setText] = useState(() => formatMembers(group));
  useEffect(() => { setText(formatMembers(group)); }, [group]);
  return (
    <Input.TextArea
      size="small" autoSize={{ minRows: 2, maxRows: 6 }} value={text} placeholder="每行 id:flag"
      onChange={e => setText(e.target.value)} onBlur={() => onChange(parseMembers(text))}
    />
  );
}

function ShortsCell({ def, onChange }: { def: MonsterDef; onChange: (shorts: number[]) => void }) {
  const [text, setText] = useState(() => (def.shorts ?? []).join(', '));
  useEffect(() => { setText((def.shorts ?? []).join(', ')); }, [def]);
  const count = text.split(/[\s,]+/).filter(Boolean).length;
  return (
    <Tooltip title={`${count} 个值；前两位 = 伤害下限 k / 上限 l`}>
      <Input size="small" value={text} status={count === 15 ? undefined : 'warning'}
        onChange={e => setText(e.target.value)}
        onBlur={() => onChange(text.split(/[\s,]+/).filter(Boolean).map(Number))} />
    </Tooltip>
  );
}

export function BattlePage() {
  const catalog = useWorldStore(s => s.world?.catalogs);
  const maps = useWorldStore(s => s.world?.maps ?? []);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  if (!catalog) return null;

  const usage = (groupId: number) => maps.reduce((n, m) =>
    n + m.placements.mobs.filter(x => Number(x.groupId) === Number(groupId)).length, 0);

  const groupColumns: ColumnsType<MonsterGroup> = [
    { title: '组 id', dataIndex: 'id', width: 84, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.monsterGroups[i].id = x; })} /> },
    { title: 'bC', dataIndex: 'bC', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.monsterGroups[i].bC = x; })} /> },
    {
      title: '成员（id:flag）', width: 260,
      render: (_v, r, i) => (
        <MembersCell group={r} onChange={members => updateCatalog(c => { c.monsterGroups[i].members = members; })} />
      ),
    },
    {
      title: '地图摆放', width: 90,
      render: (_v, r) => <Tag>{usage(r.id)} 处</Tag>,
    },
    {
      title: '', width: 50,
      render: (_v, _r, i) => (
        <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateCatalog(c => { c.monsterGroups.splice(i, 1); })} />
      ),
    },
  ];

  const defColumns: ColumnsType<MonsterDef> = [
    { title: 'id', dataIndex: 'id', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.monsters[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 140, render: (v, _r, i) => <StrCell value={v} onChange={x => updateCatalog(c => { c.monsters[i].name = x; })} /> },
    { title: 'bz', dataIndex: 'bz', width: 80, render: (v, _r, i) => <NumCell title="战斗模型，应与地图摆放 model 一致" value={v} onChange={x => updateCatalog(c => { c.monsters[i].bz = x; })} /> },
    { title: '等级', dataIndex: 'level', width: 76, render: (v, _r, i) => <NumCell value={v} min={1} max={255} onChange={x => updateCatalog(c => { c.monsters[i].level = x; })} /> },
    { title: 'HP', dataIndex: 'hp', width: 84, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.monsters[i].hp = x; })} /> },
    { title: 'MP', dataIndex: 'mp', width: 76, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.monsters[i].mp = x; })} /> },
    { title: 'look', dataIndex: 'look', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.monsters[i].look = x; })} /> },
    { title: 'bt', dataIndex: 'bt', width: 62, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.monsters[i].bt = x; })} /> },
    { title: 'bv', dataIndex: 'bv', width: 62, render: (v, _r, i) => <NumCell value={v ?? 1} onChange={x => updateCatalog(c => { c.monsters[i].bv = x; })} /> },
    { title: 'ax', dataIndex: 'ax', width: 62, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.monsters[i].ax = x; })} /> },
    {
      title: '15 个战斗 short', width: 280,
      render: (_v, r, i) => (
        <ShortsCell def={r} onChange={shorts => updateCatalog(c => { c.monsters[i].shorts = shorts; })} />
      ),
    },
    {
      title: '', width: 50,
      render: (_v, _r, i) => (
        <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateCatalog(c => { c.monsters.splice(i, 1); })} />
      ),
    },
  ];

  return (
    <div className="studio-page-grid battle-layout">
      <Panel
        title={<Space>怪物组 <Tag>{catalog.monsterGroups.length}</Tag></Space>}
        extra={<Button size="small" icon={<PlusOutlined />} onClick={() => updateCatalog(c => c.monsterGroups.push(createMonsterGroup(nextId(c.monsterGroups))))}>新增组</Button>}
      >
        <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={catalog.monsterGroups} columns={groupColumns} />
        <InlineHint>地图摆放只引用组 id；ba 的 p[0] 存组 id → 客户端 ai.C(组 id) 进入本地战斗。</InlineHint>
      </Panel>

      <Panel
        title={<Space>怪物定义 <Tag>{catalog.monsters.length}</Tag></Space>}
        extra={<Button size="small" icon={<PlusOutlined />} onClick={() => updateCatalog(c => c.monsters.push(createMonsterDef(nextId(c.monsters))))}>新增定义</Button>}
      >
        <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={catalog.monsters} columns={defColumns} />
        <InlineHint>定义 id 避开 9000–9999；k ≤ l，否则客户端除零。地图摆放的 model 与组内定义 bz 不一致时会在校验里提醒。</InlineHint>
      </Panel>
    </div>
  );
}

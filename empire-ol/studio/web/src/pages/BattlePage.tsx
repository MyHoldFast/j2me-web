import { useMemo, useState } from 'react';
import { Button, Empty, Input, InputNumber, Select, Space, Tag } from 'antd';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { MonsterDef, MonsterGroup } from '@empire/studio-shared';
import { createMonsterDef, createMonsterGroup, nextId } from '@empire/studio-shared';
import { artUrls } from '@/api/client';
import { Panel } from '@/components/Panel';
import { ObjectCard, ObjectGrid } from '@/components/ObjectGrid';
import { InlineHint } from '@/components/cells';
import { useWorldStore } from '@/store/worldStore';

function MemberArt({ ids }: { ids: number[] }) {
  return (
    <Space size={2} wrap style={{ justifyContent: 'center' }}>
      {ids.slice(0, 3).map((id, i) => (
        <img key={`${id}-${i}`} src={artUrls.desc({ desc: id, partCode: 0, frame: 0, scale: 2 })} alt="" />
      ))}
    </Space>
  );
}

function ShortsEditor({ def, onChange }: { def: MonsterDef; onChange: (shorts: number[]) => void }) {
  const [text, setText] = useState(() => (def.shorts ?? []).join(', '));
  const count = text.split(/[\s,]+/).filter(Boolean).length;
  return (
    <div>
      <Input.TextArea
        size="small"
        autoSize={{ minRows: 2, maxRows: 4 }}
        value={text}
        status={count === 15 ? undefined : 'warning'}
        onChange={e => setText(e.target.value)}
        onBlur={() => onChange(text.split(/[\s,]+/).filter(Boolean).map(Number))}
      />
      <div className="inline-hint" style={{ marginTop: 3 }}>
        {count} / 15 个值；前两位是伤害下限 k / 上限 l，k ≤ l。
      </div>
    </div>
  );
}

export function BattlePage() {
  const catalog = useWorldStore(s => s.world?.catalogs);
  const maps = useWorldStore(s => s.world?.maps ?? []);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  const [tab, setTab] = useState<'group' | 'monster'>('group');
  const [groupId, setGroupId] = useState<number | null>(null);
  const [monsterId, setMonsterId] = useState<number | null>(null);
  if (!catalog) return null;

  const monsters = catalog.monsters ?? [];
  const groups = catalog.monsterGroups ?? [];
  const byId = useMemo(() => new Map(monsters.map(m => [Number(m.id), m])), [monsters]);
  const selectedGroup = groups.find(g => Number(g.id) === groupId) ?? null;
  const selectedMonster = byId.get(Number(monsterId)) ?? null;

  const groupRefs = (id: number) => maps
    .filter(m => m.placements.mobs.some(x => Number(x.groupId) === Number(id)))
    .map(m => ({ map: m, count: m.placements.mobs.filter(x => Number(x.groupId) === Number(id)).length }));

  const monsterGroups = (id: number) => groups.filter(g => (g.members ?? []).some(m => Number(m.id) === Number(id)));

  const patchGroup = (id: number, fn: (g: MonsterGroup) => void) => updateCatalog(c => {
    const g = c.monsterGroups.find(x => Number(x.id) === Number(id));
    if (g) fn(g);
  });
  const patchMonster = (id: number, fn: (m: MonsterDef) => void) => updateCatalog(c => {
    const m = c.monsters.find(x => Number(x.id) === Number(id));
    if (m) fn(m);
  });

  const addGroup = () => {
    const id = nextId(groups);
    updateCatalog(c => c.monsterGroups.push(createMonsterGroup(id)));
    setGroupId(id);
  };
  const addMonster = () => {
    const id = nextId(monsters);
    updateCatalog(c => c.monsters.push(createMonsterDef(id)));
    setMonsterId(id);
  };

  return (
    <div className="studio-page-grid">
      <div className="s2-subtabs">
        <Button size="small" type={tab === 'group' ? 'primary' : 'default'} onClick={() => setTab('group')}>
          怪物组 {groups.length}
        </Button>
        <Button size="small" type={tab === 'monster' ? 'primary' : 'default'} onClick={() => setTab('monster')}>
          怪物定义 {monsters.length}
        </Button>
        <span className="inline-hint">地图只放「组」的引用；战斗时客户端按组展开成员。</span>
      </div>

      {tab === 'group' ? (
        <div className="obj-workbench">
          <Panel
            title={<Space>怪物组 <Tag>{groups.length}</Tag></Space>}
            extra={<Button size="small" icon={<PlusOutlined />} onClick={addGroup}>新增组</Button>}
          >
            <ObjectGrid>
              {groups.map(g => {
                const members = g.members ?? [];
                const refs = groupRefs(g.id).reduce((n, r) => n + r.count, 0);
                return (
                  <ObjectCard
                    key={g.id}
                    tone="monster"
                    active={Number(g.id) === groupId}
                    onClick={() => setGroupId(Number(g.id))}
                    art={<MemberArt ids={members.map(m => byId.get(Number(m.id))?.bz ?? 0).filter(Boolean)} />}
                    badge={`组 ${g.id}`}
                    refs={refs}
                    title={`${members.length} 名成员`}
                    sub={`bC ${g.bC ?? 0} · ${members.map(m => `${m.id}:${m.flag ?? 0}`).join(' ')}`}
                    tags={members.slice(0, 3).map(m => <Tag key={m.id}>{byId.get(Number(m.id))?.name ?? `#${m.id}`}</Tag>)}
                  />
                );
              })}
            </ObjectGrid>
            {!groups.length && <Empty description="还没有怪物组" />}
            <InlineHint>组 id 会进 ba 的 p[0]；客户端 ai.C(组 id) 进入本地战斗。地图摆放只引用组。</InlineHint>
          </Panel>

          <div className="obj-inspector"><Panel title={selectedGroup ? `组 ${selectedGroup.id}` : '选择一个怪物组'}>
            {selectedGroup ? (
              <Space direction="vertical" size={10} style={{ width: '100%' }}>
                <div className="obj-stat-grid">
                  <div><label>组 id</label><InputNumber size="small" value={selectedGroup.id} onChange={v => {
                    const id = Math.trunc(Number(v ?? 0));
                    patchGroup(selectedGroup.id, g => { g.id = id; });
                    setGroupId(id);
                  }} /></div>
                  <div><label>bC</label><InputNumber size="small" value={selectedGroup.bC ?? 0} onChange={v => patchGroup(selectedGroup.id, g => { g.bC = Math.trunc(Number(v ?? 0)); })} /></div>
                </div>

                <div className="inline-hint">成员（id:flag）</div>
                {(selectedGroup.members ?? []).map((m, i) => {
                  const def = byId.get(Number(m.id));
                  return (
                    <div className="obj-ref-row" key={`${m.id}-${i}`}>
                      <img src={artUrls.desc({ desc: def?.bz ?? 0, partCode: 0, frame: 0, scale: 2 })} alt="" style={{ width: 26, height: 26, objectFit: 'contain' }} />
                      <Select
                        size="small"
                        style={{ flex: 1 }}
                        value={m.id}
                        options={monsters.map(x => ({ value: x.id, label: `${x.id} · ${x.name}` }))}
                        onChange={v => patchGroup(selectedGroup.id, g => { g.members[i].id = Number(v); })}
                      />
                      <InputNumber size="small" style={{ width: 58 }} value={m.flag ?? 0}
                        onChange={v => patchGroup(selectedGroup.id, g => { g.members[i].flag = Math.trunc(Number(v ?? 0)); })} />
                      <Button size="small" type="text" danger icon={<DeleteOutlined />}
                        onClick={() => patchGroup(selectedGroup.id, g => { g.members.splice(i, 1); })} />
                    </div>
                  );
                })}
                <Button size="small" icon={<PlusOutlined />} onClick={() => patchGroup(selectedGroup.id, g => {
                  const m = monsters[0];
                  g.members = [...(g.members ?? []), { id: m?.id ?? 1, flag: 0 }];
                })}>添加成员</Button>

                <div className="inline-hint">地图引用</div>
                <div className="obj-ref-list">
                  {groupRefs(selectedGroup.id).map(r => (
                    <div className="obj-ref-row" key={r.map.id}>
                      <span>{r.map.name}</span><span className="mono">{r.count} 只</span>
                    </div>
                  ))}
                  {!groupRefs(selectedGroup.id).length && <span className="inline-hint">还没有地图摆放这个组。</span>}
                </div>

                <Button size="small" danger onClick={() => {
                  if (groupRefs(selectedGroup.id).length) return;
                  updateCatalog(c => { c.monsterGroups = c.monsterGroups.filter(g => Number(g.id) !== Number(selectedGroup.id)); });
                  setGroupId(null);
                }}>删除组</Button>
              </Space>
            ) : <Empty description="点左侧组卡查看成员与地图引用" />}
          </Panel></div>
        </div>
      ) : (
        <div className="obj-workbench">
          <Panel
            title={<Space>怪物定义 <Tag>{monsters.length}</Tag></Space>}
            extra={<Button size="small" icon={<PlusOutlined />} onClick={addMonster}>新增定义</Button>}
          >
            <ObjectGrid>
              {monsters.map(m => {
                const inGroups = monsterGroups(m.id);
                return (
                  <ObjectCard
                    key={m.id}
                    tone="monster"
                    active={Number(m.id) === monsterId}
                    onClick={() => setMonsterId(Number(m.id))}
                    art={<img src={artUrls.desc({ desc: m.bz, partCode: 0, frame: 0, scale: 3 })} alt="" />}
                    badge={`#${m.id}`}
                    refs={inGroups.length}
                    title={m.name}
                    sub={`Lv ${m.level ?? 1} · HP ${m.hp ?? 1} · bz ${m.bz}`}
                    tags={[
                      <Tag key="lv">Lv {m.level ?? 1}</Tag>,
                      <Tag key="hp">HP {m.hp ?? 1}</Tag>,
                      <Tag key="g">{inGroups.length} 组</Tag>,
                    ]}
                  />
                );
              })}
            </ObjectGrid>
            {!monsters.length && <Empty description="还没有怪物定义" />}
            <InlineHint>定义 id 避开 9000–9999；地图摆放的 model 与组内定义 bz 不一致时校验会提醒。</InlineHint>
          </Panel>

          <div className="obj-inspector"><Panel title={selectedMonster ? selectedMonster.name : '选择一个怪物'}>
            {selectedMonster ? (
              <Space direction="vertical" size={9} style={{ width: '100%' }}>
                <div className="obj-stat-grid">
                  <div><label>id</label><InputNumber size="small" value={selectedMonster.id} onChange={v => {
                    const id = Math.trunc(Number(v ?? 0));
                    patchMonster(selectedMonster.id, m => { m.id = id; });
                    setMonsterId(id);
                  }} /></div>
                  <div><label>名称</label><Input size="small" value={selectedMonster.name} onChange={e => patchMonster(selectedMonster.id, m => { m.name = e.target.value; })} /></div>
                  <div><label>bz 模型</label><InputNumber size="small" value={selectedMonster.bz} onChange={v => patchMonster(selectedMonster.id, m => { m.bz = Math.trunc(Number(v ?? 0)); })} /></div>
                  <div><label>等级</label><InputNumber size="small" min={1} max={255} value={selectedMonster.level ?? 1} onChange={v => patchMonster(selectedMonster.id, m => { m.level = Math.trunc(Number(v ?? 1)); })} /></div>
                  <div><label>HP</label><InputNumber size="small" value={selectedMonster.hp ?? 1} onChange={v => patchMonster(selectedMonster.id, m => { m.hp = Math.trunc(Number(v ?? 1)); })} /></div>
                  <div><label>MP</label><InputNumber size="small" value={selectedMonster.mp ?? 0} onChange={v => patchMonster(selectedMonster.id, m => { m.mp = Math.trunc(Number(v ?? 0)); })} /></div>
                  <div><label>bt</label><InputNumber size="small" value={selectedMonster.bt ?? 0} onChange={v => patchMonster(selectedMonster.id, m => { m.bt = Math.trunc(Number(v ?? 0)); })} /></div>
                  <div><label>bv</label><InputNumber size="small" value={selectedMonster.bv ?? 1} onChange={v => patchMonster(selectedMonster.id, m => { m.bv = Math.trunc(Number(v ?? 1)); })} /></div>
                </div>
                <div className="inline-hint">15 个战斗 short</div>
                <ShortsEditor key={`${selectedMonster.id}-${selectedMonster.shorts?.join(',')}`} def={selectedMonster}
                  onChange={shorts => patchMonster(selectedMonster.id, m => { m.shorts = shorts; })} />
                <div className="inline-hint">用在哪些组</div>
                <div className="obj-ref-list">
                  {monsterGroups(selectedMonster.id).map(g => <div className="obj-ref-row" key={g.id}><span>组 {g.id}</span><span className="mono">{g.members.length} 名成员</span></div>)}
                  {!monsterGroups(selectedMonster.id).length && <span className="inline-hint">还没有组引用它。</span>}
                </div>
                <Button size="small" danger disabled={monsterGroups(selectedMonster.id).length > 0}
                  onClick={() => {
                    updateCatalog(c => { c.monsters = c.monsters.filter(m => Number(m.id) !== Number(selectedMonster.id)); });
                    setMonsterId(null);
                  }}>删除定义</Button>
              </Space>
            ) : <Empty description="点左侧怪物卡查看属性与组引用" />}
          </Panel></div>
        </div>
      )}
    </div>
  );
}

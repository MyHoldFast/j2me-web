import { useMemo, useState } from 'react';
import { Alert, Button, Empty, Input, InputNumber, Select, Space, Switch, Tag } from 'antd';
import { BranchesOutlined, PlusOutlined } from '@ant-design/icons';
import type { QuestDef, QuestType } from '@empire/studio-shared';
import { nextId } from '@empire/studio-shared';
import { artUrls } from '@/api/client';
import { Panel } from '@/components/Panel';
import { ObjectCard, ObjectGrid } from '@/components/ObjectGrid';
import { QuestGraph } from '@/components/QuestGraph';
import { InlineHint } from '@/components/cells';
import { useWorldStore } from '@/store/worldStore';

const TYPES: Array<{ value: QuestType; label: string; target: string }> = [
  { value: 'kill', label: '击杀', target: '怪物定义' },
  { value: 'collect', label: '收集', target: '物品' },
  { value: 'talk', label: '对话', target: 'NPC' },
  { value: 'visit', label: '到访', target: '地图' },
];

/** 与服务端 quests.js BUILTIN 对齐；一键导入后就能在卡里改。 */
const BUILTIN_QUESTS: QuestDef[] = [
  {
    id: 1001, name: '初次狩猎', type: 'kill', count: 3,
    desc: '击败 3 只荒野狼/山贼', targetDefIds: [5001, 5002, 5101],
    reward: { exp: 100, gold: 50, items: [{ defId: 20001, count: 2 }] },
  },
  {
    id: 1002, name: '山贼清剿', type: 'kill', count: 2,
    desc: '击败 2 只山贼', targetDefIds: [5101],
    reward: { exp: 150, gold: 80, items: [{ defId: 10090, count: 1 }] },
  },
  {
    id: 1003, name: '备药', type: 'collect', count: 5,
    desc: '收集 5 瓶金创药', targetDefIds: [20001],
    reward: { exp: 80, gold: 120, items: [] },
  },
  {
    id: 1004, name: '野猪威胁', type: 'kill', count: 2,
    desc: '击败 2 只野猪', targetDefIds: [5201, 5202],
    reward: { exp: 200, gold: 100, items: [{ defId: 20002, count: 2 }] },
  },
];

function rewardItemsText(q: QuestDef): string {
  return (q.reward?.items ?? []).map(i => `${i.defId}:${i.count ?? 1}`).join(', ');
}
function parseRewardItems(text: string): Array<{ defId: number; count: number }> {
  return text.split(/[\s,;]+/).filter(Boolean).flatMap(part => {
    const [a, b] = part.split(':');
    const defId = Number(a);
    const count = Number(b ?? 1);
    return Number.isInteger(defId) && defId > 0 ? [{ defId, count: Number.isInteger(count) && count > 0 ? count : 1 }] : [];
  });
}

export function QuestPage() {
  const catalog = useWorldStore(s => s.world?.catalogs);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  const maps = useWorldStore(s => s.world?.maps ?? []);
  const [questId, setQuestId] = useState<number | null>(null);
  const [npcId, setNpcId] = useState<number | null>(null);
  const [view, setView] = useState<'cards' | 'graph'>(() =>
    new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('view') === 'graph' ? 'graph' : 'cards');
  const changeView = (next: 'cards' | 'graph') => {
    setView(next);
    const base = '#/content/quest';
    window.history.replaceState(null, '', next === 'graph' ? `${base}?view=graph` : base);
  };
  if (!catalog) return null;

  const quests = catalog.quests ?? [];
  const npcs = catalog.npcs ?? [];
  const byQuest = useMemo(() => new Map(quests.map(q => [Number(q.id), q])), [quests]);
  const selected = byQuest.get(Number(questId)) ?? null;
  const selectedNpc = npcs.find(n => Number(n.id) === Number(npcId)) ?? null;
  const questOptions = quests.map(q => ({ value: q.id, label: `${q.id} · ${q.name}` }));

  const givers = (qid: number) => npcs.filter(n => (n.questIds ?? []).some(id => Number(id) === Number(qid)));
  const targetOptions = (type: QuestType | undefined) => {
    switch (type) {
      case 'collect': return (catalog.items ?? []).map(i => ({ value: i.id, label: `${i.id} · ${i.name}` }));
      case 'talk': return npcs.map(n => ({ value: n.id, label: `${n.id} · ${n.name}` }));
      case 'visit': return []; // 地图选项在下面单独从 world 取
      default: return (catalog.monsters ?? []).map(m => ({ value: m.id, label: `${m.id} · ${m.name}` }));
    }
  };
  const mapOptions = maps.map(m => ({ value: m.id, label: `${m.id} · ${m.name}` }));

  const patch = (id: number, fn: (q: QuestDef) => void) => updateCatalog(c => {
    const q = c.quests?.find(x => Number(x.id) === Number(id));
    if (q) fn(q);
  });

  const addQuest = () => {
    const id = nextId(quests);
    updateCatalog(c => {
      c.quests = c.quests ?? [];
      c.quests.push({
        id, name: '新任务', type: 'kill', count: 1,
        targetDefIds: [], minLevel: 1, reward: { exp: 10, gold: 10, items: [] }, desc: '',
      });
    });
    setQuestId(id);
  };

  const seedBuiltin = () => updateCatalog(c => {
    c.quests = c.quests ?? [];
    for (const q of BUILTIN_QUESTS) if (!c.quests.some(x => Number(x.id) === q.id)) c.quests.push(structuredClone(q));
    c.quests.sort((a, b) => Number(a.id) - Number(b.id));
  });

  return (
    <div className="studio-page-grid">
      <Alert
        type="info"
        showIcon
        message="任务 = 目标 + 奖励 + 引用链"
        description="任务卡先看目标和奖励；右侧检查器改目标/前置/链下一条。NPC 的 questIds 决定谁能接/交，任务窗与 r107 都读同一份。"
      />

      <div className="obj-workbench">
        <Panel
          title={<Space><BranchesOutlined /> {view === 'graph' ? '任务链图谱' : '任务定义'} <Tag>{quests.length}</Tag></Space>}
          extra={<Space>
            <Button size="small" type={view === 'cards' ? 'primary' : 'default'} onClick={() => changeView('cards')}>卡片</Button>
            <Button size="small" type={view === 'graph' ? 'primary' : 'default'} onClick={() => changeView('graph')}>图谱</Button>
            <Button size="small" onClick={seedBuiltin}>导入内置 4 条</Button>
            <Button size="small" type="primary" icon={<PlusOutlined />} onClick={addQuest}>新增任务</Button>
          </Space>}
        >
          {view === 'graph' ? (
            <QuestGraph
              quests={quests}
              selectedId={questId}
              givers={id => givers(id).length}
              onSelect={setQuestId}
              onMove={(id, x, y) => patch(id, q => { q.graphPos = { x, y }; })}
              onLink={(from, to) => patch(from, q => { q.chainNextId = to; })}
            />
          ) : (
          <ObjectGrid>
            {quests.map(q => {
              const type = TYPES.find(t => t.value === q.type) ?? TYPES[0];
              const gs = givers(q.id);
              const targets = q.type === 'visit'
                ? (q.targetDefIds ?? []).map(id => mapOptions.find(o => Number(o.value) === Number(id))?.label ?? `#${id}`)
                : (targetOptions(q.type) as Array<{ value: number; label: string }>)
                  .filter(o => (q.targetDefIds ?? []).includes(Number(o.value))).map(o => o.label);
              return (
                <ObjectCard
                  key={q.id}
                  tone="quest"
                  active={Number(q.id) === questId}
                  onClick={() => setQuestId(Number(q.id))}
                  art={<BranchesOutlined />}
                  badge={type.label}
                  refs={gs.length}
                  title={q.name}
                  sub={`#${q.id} · 目标 ${q.count ?? 1} 次 · 前置 ${q.prerequisites?.length ?? 0}`}
                  tags={[
                    <Tag key="t">{type.label}</Tag>,
                    <Tag key="g">给任务 NPC {gs.length}</Tag>,
                    ...(targets.slice(0, 2).map((t, i) => <Tag key={`x${i}`}>{t}</Tag>)),
                  ]}
                />
              );
            })}
          </ObjectGrid>
          )}
          {!quests.length && <Empty description="还没有任务定义" />}
          <InlineHint>击杀目标 = 怪物定义 id；收集 = 物品 id；对话 = NPC id；到访 = 地图 id。前置按 claimed 状态判断。</InlineHint>
        </Panel>

        <div className="obj-inspector"><Panel title={selected ? `任务 ${selected.id}` : '选择一个任务'}>
          {selected ? (
            <Space direction="vertical" size={9} style={{ width: '100%' }}>
              <div className="obj-stat-grid">
                <div><label>id</label><InputNumber size="small" value={selected.id} onChange={v => {
                  const id = Math.trunc(Number(v ?? 0));
                  patch(selected.id, q => { q.id = id; });
                  setQuestId(id);
                }} /></div>
                <div><label>名称</label><Input size="small" value={selected.name} onChange={e => patch(selected.id, q => { q.name = e.target.value; })} /></div>
                <div><label>类型</label>
                  <Select size="small" style={{ width: '100%' }} value={selected.type ?? 'kill'}
                    options={TYPES.map(t => ({ value: t.value, label: t.label }))}
                    onChange={(v: QuestType) => patch(selected.id, q => { q.type = v; q.targetDefIds = []; })} />
                </div>
                <div><label>次数</label><InputNumber size="small" min={1} value={selected.count ?? 1} onChange={v => patch(selected.id, q => { q.count = Math.max(1, Math.trunc(Number(v ?? 1))); })} /></div>
                <div><label>最低等级</label><InputNumber size="small" min={1} max={255} value={selected.minLevel ?? 1} onChange={v => patch(selected.id, q => { q.minLevel = Math.max(1, Math.trunc(Number(v ?? 1))); })} /></div>
                <div><label>自动接 / 可重复</label>
                  <Space size={4}>
                    <Switch size="small" checked={!!selected.autoAccept} onChange={v => patch(selected.id, q => { q.autoAccept = v; })} />
                    <Switch size="small" checked={!!selected.repeatable} onChange={v => patch(selected.id, q => { q.repeatable = v; })} />
                  </Space>
                </div>
              </div>

              <div className="inline-hint">目标（{TYPES.find(t => t.value === selected.type)?.target ?? 'id'}）</div>
              <Select mode="multiple" size="small" style={{ width: '100%' }} value={selected.targetDefIds ?? []}
                options={selected.type === 'visit' ? mapOptions : targetOptions(selected.type)}
                onChange={x => patch(selected.id, q => { q.targetDefIds = x as number[]; })} />

              <div className="inline-hint">奖励</div>
              <Space size={4}>
                <span className="mono">exp</span><InputNumber size="small" value={selected.reward?.exp ?? 0} onChange={v => patch(selected.id, q => { q.reward = { ...(q.reward ?? {}), exp: Math.max(0, Math.trunc(Number(v ?? 0))) }; })} />
                <span className="mono">gold</span><InputNumber size="small" value={selected.reward?.gold ?? 0} onChange={v => patch(selected.id, q => { q.reward = { ...(q.reward ?? {}), gold: Math.max(0, Math.trunc(Number(v ?? 0))) }; })} />
              </Space>
              <Input size="small" defaultValue={rewardItemsText(selected)} placeholder="物品 defId:count，例如 20001:2"
                onBlur={e => patch(selected.id, q => { q.reward = { ...(q.reward ?? {}), items: parseRewardItems(e.target.value) }; })} />

              <div className="inline-hint">前置 / 链下一条</div>
              <Select mode="multiple" size="small" style={{ width: '100%' }} value={selected.prerequisites ?? []}
                options={questOptions.filter(o => Number(o.value) !== Number(selected.id))}
                onChange={x => patch(selected.id, q => { q.prerequisites = x as number[]; })} />
              <Select size="small" allowClear style={{ width: '100%' }} value={selected.chainNextId ?? undefined}
                options={questOptions.filter(o => Number(o.value) !== Number(selected.id))}
                onChange={x => patch(selected.id, q => { q.chainNextId = x ?? undefined; })} />

              <div className="inline-hint">谁给这个任务</div>
              <div className="obj-ref-list">
                {givers(selected.id).map(n => (
                  <div className="obj-ref-row" key={n.id}>
                    <span>{n.name}</span><span className="mono">#{n.id}</span>
                  </div>
                ))}
                {!givers(selected.id).length && <span className="inline-hint">还没有 NPC 绑定。</span>}
              </div>

              <Button size="small" danger disabled={givers(selected.id).length > 0}
                onClick={() => {
                  updateCatalog(c => { c.quests = (c.quests ?? []).filter(q => Number(q.id) !== Number(selected.id)); });
                  setQuestId(null);
                }}>删除任务</Button>
            </Space>
          ) : <Empty description="点左侧任务卡查看目标、奖励与 NPC 引用" />}
        </Panel></div>
      </div>

      <Panel title={<Space>NPC 接取 / 交付 <Tag>{npcs.length}</Tag></Space>}>
        <div className="obj-workbench">
          <ObjectGrid>
            {npcs.map(n => (
              <ObjectCard
                key={n.id}
                tone="npc"
                active={Number(n.id) === npcId}
                onClick={() => setNpcId(Number(n.id))}
                art={<img src={artUrls.desc({ desc: n.sprite, partCode: 0, frame: 0, scale: 2 })} alt="" />}
                badge={`#${n.id}`}
                refs={(n.questIds ?? []).length}
                title={n.name}
                sub={`sprite ${n.sprite} · 任务 ${(n.questIds ?? []).length}`}
                tags={(n.questIds ?? []).slice(0, 2).map(id => <Tag key={id}>{byQuest.get(Number(id))?.name ?? `#${id}`}</Tag>)}
              />
            ))}
          </ObjectGrid>
          <div className="obj-inspector"><Panel title={selectedNpc ? `${selectedNpc.name} 的任务` : '选择一个 NPC'}>
            {selectedNpc ? (
              <Space direction="vertical" size={9} style={{ width: '100%' }}>
                <div className="inline-hint">questIds（接取/交付）</div>
                <Select mode="multiple" size="small" style={{ width: '100%' }}
                  value={selectedNpc.questIds ?? []} options={questOptions}
                  onChange={x => updateCatalog(c => {
                    const npc = c.npcs.find(z => Number(z.id) === Number(selectedNpc.id));
                    if (npc) npc.questIds = x as number[];
                  })} />
                <div className="inline-hint">活动 id（activityIds）</div>
                <Input size="small" defaultValue={(selectedNpc.activityIds ?? []).join(', ')}
                  onBlur={e => updateCatalog(c => {
                    const npc = c.npcs.find(z => Number(z.id) === Number(selectedNpc.id));
                    if (npc) npc.activityIds = e.target.value.split(/[\s,;]+/).filter(Boolean).map(Number).filter(n => n > 0);
                  })} />
                <InlineHint>questIds 会进 r91 任务列表和 ba 菜单；发布后客户端靠近 NPC 就能接/交。</InlineHint>
              </Space>
            ) : <Empty description="点 NPC 卡给他绑定任务" />}
          </Panel></div>
        </div>
      </Panel>
    </div>
  );
}

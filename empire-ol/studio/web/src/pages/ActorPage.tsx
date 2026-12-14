import { useEffect, useMemo, useState } from 'react';
import {
  Alert, App, Button, Col, Empty, Form, Input, InputNumber, Popover, Row, Segmented, Select,
  Slider, Space, Switch, Table, Tag, Tooltip,
} from 'antd';
import {
  CopyOutlined, DeleteOutlined, PauseCircleOutlined, PlayCircleOutlined, PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import type {
  ActorDef, ActorKind, ActorState, ActorStateName, ContentCatalog, WorldV2,
} from '@empire/studio-shared';
import {
  ACTOR_STATE_ORDER, DEFAULT_MONSTER_DESC, DEFAULT_MONSTER_SHORTS, DEFAULT_NPC_DESC,
  frameAt, nextActorId, normalizeActorStates, stateByName,
} from '@empire/studio-shared';
import { artUrls } from '@/api/client';
import { useArtDescMetaQuery } from '@/hooks/queries';
import { Panel } from '@/components/Panel';
import { InlineHint, NumCell } from '@/components/cells';
import { useWorldStore } from '@/store/worldStore';

const KIND_LABEL: Record<ActorKind, string> = { npc: 'NPC', monster: '怪物', pet: '宠物' };
const KIND_COLOR: Record<ActorKind, string> = { npc: 'blue', monster: 'volcano', pet: 'purple' };
const KIND_ORDER: Record<ActorKind, number> = { npc: 0, monster: 1, pet: 2 };

interface RefCount { maps: number; groups: number; quests: number; shops: number }

function actorKey(a: ActorDef): string {
  return `${a.kind}:${a.id}`;
}

function projectionDesc(a: ActorDef): number {
  const d = Number(a.appearance?.descId);
  if (Number.isFinite(d) && d > 0) return d;
  if (a.kind === 'monster') return Number(a.monster?.bz ?? DEFAULT_MONSTER_DESC);
  return Number(a.npc?.sprite ?? DEFAULT_NPC_DESC);
}

function collectRefs(world: WorldV2, catalog: ContentCatalog): Map<string, RefCount> {
  const refs = new Map<string, RefCount>();
  const bump = (kind: ActorKind, id: number, field: keyof RefCount) => {
    const key = `${kind}:${id}`;
    const cur = refs.get(key) ?? { maps: 0, groups: 0, quests: 0, shops: 0 };
    cur[field] += 1;
    refs.set(key, cur);
  };
  for (const m of world.maps) {
    for (const n of m.placements?.npcs ?? []) bump('npc', Number(n.npcId), 'maps');
    for (const o of m.placements?.objects ?? []) if (o.kind === 'npc') bump('npc', Number(o.refId), 'maps');
  }
  for (const g of catalog.monsterGroups ?? []) {
    for (const member of g.members ?? []) bump('monster', Number(member.id), 'groups');
  }
  for (const q of catalog.quests ?? []) {
    if (q.type === 'kill') for (const id of q.targetDefIds ?? []) bump('monster', Number(id), 'quests');
    if (q.giverNpcId != null) bump('npc', Number(q.giverNpcId), 'quests');
    if (q.turnInNpcId != null) bump('npc', Number(q.turnInNpcId), 'quests');
  }
  for (const s of catalog.shops ?? []) if (s.npcId != null) bump('npc', Number(s.npcId), 'shops');
  return refs;
}

export function ActorPage() {
  const { modal, message } = App.useApp();
  const world = useWorldStore(s => s.world);
  const catalog = world?.catalogs;
  const updateActors = useWorldStore(s => s.updateActors);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  const [kindFilter, setKindFilter] = useState<'all' | ActorKind>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string | null>(null);

  // 深链接： #/actor?select=npc:8001；命令面板搜索结果可直接定位。
  useEffect(() => {
    const apply = () => {
      const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '');
      const raw = q.get('select');
      if (raw) setSelected(raw);
    };
    apply();
    window.addEventListener('hashchange', apply);
    return () => window.removeEventListener('hashchange', apply);
  }, []);

  const actors = useMemo(() => catalog?.actors ?? [], [catalog]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return actors.filter(a => {
      if (kindFilter !== 'all' && a.kind !== kindFilter) return false;
      if (q && !`${a.id} ${a.name}`.toLowerCase().includes(q)) return false;
      return true;
    }).sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || Number(b.id) - Number(a.id));
  }, [actors, kindFilter, search]);
  const refs = useMemo(
    () => (world && catalog ? collectRefs(world, catalog) : new Map<string, RefCount>()),
    [world, catalog],
  );

  useEffect(() => {
    if (!selected && filtered.length) setSelected(actorKey(filtered[0]));
    if (selected && !actors.some(a => actorKey(a) === selected)) setSelected(filtered[0] ? actorKey(filtered[0]) : null);
  }, [actors, filtered, selected]);

  const selectedActor = actors.find(a => actorKey(a) === selected);

  if (!world || !catalog) return null;

  const patch = (key: string, fn: (a: ActorDef) => void) => {
    updateActors(list => {
      const a = list.find(x => actorKey(x) === key);
      if (a) fn(a);
    });
  };

  const addActor = (kind: ActorKind) => {
    const id = nextActorId(catalog, kind);
    const actor: ActorDef = kind === 'monster'
      ? {
        id, kind, name: '新怪物', appearance: { descId: DEFAULT_MONSTER_DESC },
        monster: {
          bz: DEFAULT_MONSTER_DESC, level: 1, hp: 30, mp: 0, bt: 0, bv: 3, ax: 0,
          shorts: [...DEFAULT_MONSTER_SHORTS],
        },
        drops: [],
      }
      : {
        id, kind: kind === 'pet' ? 'pet' : 'npc', name: kind === 'pet' ? '新宠物' : '新NPC',
        appearance: { descId: kind === 'pet' ? 300 : DEFAULT_NPC_DESC },
        ...(kind === 'pet' ? { pet: { level: 1 } } : {
          npc: { sprite: DEFAULT_NPC_DESC, modelId: 0, kind: 0, type: 0, dialogue: {} },
        }),
      };
    updateActors(list => list.push(actor));
    setKindFilter(kind);
    setSelected(actorKey(actor));
  };

  const duplicateActor = (a: ActorDef) => {
    const id = nextActorId(catalog, a.kind);
    const copy = structuredClone(a);
    copy.id = id;
    copy.name = `${a.name} 副本`;
    copy.legacyId = id;
    updateActors(list => list.push(copy));
    setSelected(`${copy.kind}:${id}`);
  };

  const removeActor = (a: ActorDef) => {
    const r = refs.get(actorKey(a));
    const used = (r?.maps ?? 0) + (r?.groups ?? 0) + (r?.quests ?? 0) + (r?.shops ?? 0);
    modal.confirm({
      title: `删除 ${KIND_LABEL[a.kind]} ${a.id} · ${a.name}？`,
      content: used
        ? `它仍被 ${used} 处内容引用（地图/怪物组/任务/商店）。删除后保存校验会报引用缺失，需要先改掉这些引用。`
        : '删除后会同时从旧目录投影里移除。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: () => {
        updateActors(list => {
          const i = list.findIndex(x => actorKey(x) === actorKey(a));
          if (i >= 0) list.splice(i, 1);
        });
      },
    });
  };

  const rescanLegacy = () => {
    updateCatalog(() => { /* 触发 legacy → actors 同步 + 投影 */ });
    message.success('已按当前 npcs/monsters 重新同步角色目录');
  };

  const counts = actors.reduce((acc, a) => { acc[a.kind] = (acc[a.kind] ?? 0) + 1; return acc; }, {} as Record<ActorKind, number>);

  return (
    <div className="studio-page-grid">
      <Alert
        type="info"
        showIcon
        message="统一角色目录（Actor Core）"
        description="catalogs.actors 是 NPC / 怪物的唯一作者源：外观只维护 descId/face/partCode，保存时自动投影回 catalogs.npcs / catalogs.monsters。实体库和战斗页仍可编辑，但改动会同步回这里。"
      />

      <Panel
        title={(
          <Space wrap>
            <span>角色目录</span>
            <Tag>NPC {counts.npc ?? 0}</Tag>
            <Tag color="volcano">怪物 {counts.monster ?? 0}</Tag>
            <Tag color="purple">宠物 {counts.pet ?? 0}</Tag>
          </Space>
        )}
        extra={(
          <Space wrap>
            <Segmented
              size="small"
              value={kindFilter}
              options={[
                { value: 'all', label: '全部' },
                { value: 'npc', label: 'NPC' },
                { value: 'monster', label: '怪物' },
                { value: 'pet', label: '宠物' },
              ]}
              onChange={v => setKindFilter(v as 'all' | ActorKind)}
            />
            <Input
              allowClear
              size="small"
              placeholder="搜索名称 / ID"
              style={{ width: 168 }}
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            <Button size="small" icon={<PlusOutlined />} onClick={() => addActor('npc')}>新增 NPC</Button>
            <Button size="small" icon={<PlusOutlined />} onClick={() => addActor('monster')}>新增怪物</Button>
            <Tooltip title="把实体库 / 战斗页里的旧目录改动吸收进来">
              <Button size="small" icon={<ReloadOutlined />} onClick={rescanLegacy}>同步旧目录</Button>
            </Tooltip>
          </Space>
        )}
      >
        <div className="actor-roster">
          {filtered.map(a => {
            const key = actorKey(a);
            const r = refs.get(key);
            const used = r ? r.maps + r.groups + r.quests + r.shops : 0;
            const desc = projectionDesc(a);
            const face = Number(a.appearance?.face ?? 0);
            const partCode = Number(a.appearance?.partCode ?? 0);
            return (
              <div
                key={key}
                className={`actor-card${key === selected ? ' active' : ''}`}
                onClick={() => setSelected(key)}
              >
                <div className="actor-card-art">
                  <img src={artUrls.desc({ desc, face, partCode, frame: 0, scale: 2 })} alt="" />
                  <span className={`actor-kind ${a.kind}`}>{KIND_LABEL[a.kind]}</span>
                  <span className="actor-refs">{used ? `${used} 引用` : '未引用'}</span>
                </div>
                <div className="actor-card-body">
                  <div className="actor-card-name">{a.name}</div>
                  <div className="actor-card-id">#{a.id} · desc {desc} · p{partCode}</div>
                  <div className="actor-card-tags">
                    {a.kind === 'monster' ? (
                      <>
                        <Tag>Lv {a.monster?.level ?? 1}</Tag>
                        <Tag>HP {a.monster?.hp ?? 30}</Tag>
                        <Tag>{a.drops?.length ?? 0} 掉落</Tag>
                      </>
                    ) : a.kind === 'npc' ? (
                      <>
                        {a.npc?.shopId ? <Tag color="gold">商店 {a.npc.shopId}</Tag> : null}
                        {a.npc?.questIds?.length ? <Tag color="green">任务 {a.npc.questIds.length}</Tag> : null}
                        {a.npc?.dialogue?.g ? <Tag>对话</Tag> : <Tag color="red">无对话</Tag>}
                      </>
                    ) : <Tag color="purple">宠物载荷</Tag>}
                  </div>
                </div>
                <div className="actor-card-actions">
                  <Tooltip title="复制"><Button type="text" size="small" icon={<CopyOutlined />} onClick={e => { e.stopPropagation(); duplicateActor(a); }} /></Tooltip>
                  <Tooltip title="删除"><Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={e => { e.stopPropagation(); removeActor(a); }} /></Tooltip>
                </div>
              </div>
            );
          })}
          {!filtered.length && <Empty description="没有匹配的角色" />}
        </div>
      </Panel>

      {selectedActor ? (
        <ActorInspector
          key={actorKey(selectedActor)}
          actor={selectedActor}
          catalog={catalog}
          refs={refs.get(actorKey(selectedActor))}
          onPatch={fn => patch(actorKey(selectedActor), fn)}
          onSelect={setSelected}
        />
      ) : <Empty description="选择一个角色开始编辑" />}
    </div>
  );
}

function ActorInspector({
  actor, catalog, refs, onPatch, onSelect,
}: {
  actor: ActorDef;
  catalog: ContentCatalog;
  refs?: RefCount;
  onPatch: (fn: (a: ActorDef) => void) => void;
  onSelect: (key: string) => void;
}) {
  const descId = projectionDesc(actor);
  const face = Number(actor.appearance?.face ?? 0);
  const partCode = Number(actor.appearance?.partCode ?? 0);

  return (
    <Row gutter={[12, 12]}>
      <Col xs={24} xl={9}>
        <Panel
          title={(
            <Space wrap>
              <Tag color={KIND_COLOR[actor.kind]}>{KIND_LABEL[actor.kind]}</Tag>
              <span>{actor.name}</span>
            </Space>
          )}
          bodyStyle={{ padding: 10 }}
        >
          <ActorPreview
            descId={descId}
            face={face}
            partCode={partCode}
            states={actor.states}
            onStatesChange={next => onPatch(a => { a.states = next; })}
          />
          <Space wrap style={{ marginTop: 8 }}>
            <Tag>desc {descId}</Tag>
            <Tag>face {face}</Tag>
            <Tag>partCode {partCode}</Tag>
            <Tag>{actor.kind === 'monster' ? `投影 bz=${descId}` : `投影 sprite=${descId}`}</Tag>
          </Space>
          <InlineHint>
            预览直接走 /ani 描述渲染，和游戏里的外观同源；200/300/500/600 是玩家基础体，
            212 是常见 NPC，401 是荒野狼。
          </InlineHint>
        </Panel>
      </Col>

      <Col xs={24} xl={15}>
        <Panel
          title="角色定义"
          extra={refs && (refs.maps + refs.groups + refs.quests + refs.shops > 0)
            ? <span className="inline-hint">被 {refs.maps + refs.groups + refs.quests + refs.shops} 处引用</span>
            : <span className="inline-hint">未被引用</span>}
          bodyStyle={{ padding: 10 }}
        >
          <Form layout="vertical" size="small">
            <Row gutter={8}>
              <Col xs={24} md={8}>
                <Form.Item label="类型" style={{ marginBottom: 8 }}>
                  <Select
                    value={actor.kind}
                    options={(Object.keys(KIND_LABEL) as ActorKind[]).map(k => ({ value: k, label: KIND_LABEL[k] }))}
                    onChange={(v: ActorKind) => {
                      onPatch(a => { a.kind = v; });
                      onSelect(`${v}:${actor.id}`);
                    }}
                  />
                </Form.Item>
              </Col>
              <Col xs={12} md={8}>
                <Form.Item label="id" style={{ marginBottom: 8 }}>
                  <InputNumber
                    style={{ width: '100%' }}
                    value={actor.id}
                    onChange={v => {
                      const id = Math.trunc(Number(v ?? 0));
                      onPatch(a => { a.id = id; });
                      onSelect(`${actor.kind}:${id}`);
                    }}
                  />
                </Form.Item>
              </Col>
              <Col xs={12} md={8}>
                <Form.Item label="名称" style={{ marginBottom: 8 }}>
                  <Input value={actor.name} onChange={e => onPatch(a => { a.name = e.target.value; })} />
                </Form.Item>
              </Col>
            </Row>

            <Form.Item label="外观（descId / face / partCode）" style={{ marginBottom: 4 }}>
              <Space wrap>
                <Space size={4}>
                  <span className="inline-hint">desc</span>
                  <NumCell width={96} value={descId} onChange={x => onPatch(a => { a.appearance = { ...(a.appearance ?? {}), descId: x }; })} />
                </Space>
                <Space size={4}>
                  <span className="inline-hint">face</span>
                  <Select
                    size="small"
                    style={{ width: 80 }}
                    value={face}
                    options={[0, 1, 2, 3].map(f => ({ value: f, label: `${f}` }))}
                    onChange={x => onPatch(a => { a.appearance = { ...(a.appearance ?? {}), face: x }; })}
                  />
                </Space>
                <Space size={4}>
                  <span className="inline-hint">partCode（仅预览）</span>
                  <NumCell width={86} min={0} max={255} value={partCode} onChange={x => onPatch(a => { a.appearance = { ...(a.appearance ?? {}), partCode: x }; })} />
                </Space>
              </Space>
              <div className="inline-hint" style={{ marginTop: 4 }}>
                partCode 只对玩家装备写进 bz 高字节生效；NPC/地图怪的 ba 只发短整型 sprite，这里改了只影响预览。
              </div>
            </Form.Item>

            <Form.Item label="描述" style={{ marginBottom: 8 }}>
              <Input.TextArea
                autoSize={{ minRows: 1, maxRows: 3 }}
                value={actor.desc ?? ''}
                onChange={e => onPatch(a => { a.desc = e.target.value; })}
              />
            </Form.Item>

            {actor.kind === 'npc' ? <NpcFields actor={actor} catalog={catalog} onPatch={onPatch} /> : null}
            {actor.kind === 'monster' ? <MonsterFields actor={actor} catalog={catalog} onPatch={onPatch} /> : null}
            {actor.kind === 'pet' ? (
              <Alert
                type="warning"
                showIcon
                message="宠物系统尚未接入运行时"
                description="pet actor 会保存在 catalogs.actors，但不会投影到 npcs/monsters；等宠物协议接入后再消费。"
              />
            ) : null}
          </Form>
        </Panel>
      </Col>
    </Row>
  );
}

function NpcFields({
  actor, catalog, onPatch,
}: {
  actor: ActorDef;
  catalog: ContentCatalog;
  onPatch: (fn: (a: ActorDef) => void) => void;
}) {
  const npc = actor.npc ?? {};
  const dialogue = npc.dialogue ?? {};
  const patchNpc = (fn: (n: NonNullable<ActorDef['npc']>) => void) => {
    onPatch(a => { a.npc ??= {}; fn(a.npc); });
  };
  const npcOptions = (catalog.npcs ?? []).map(n => ({ value: Number(n.id), label: `${n.id} · ${n.name}` }));
  return (
    <>
      <Row gutter={8}>
        <Col xs={12} md={6}>
          <Form.Item label="场景模型 modelId" style={{ marginBottom: 8 }}>
            <NumCell width={96} value={npc.modelId ?? 0} onChange={x => patchNpc(n => { n.modelId = x; })} />
          </Form.Item>
        </Col>
        <Col xs={12} md={6}>
          <Form.Item label="kind" style={{ marginBottom: 8 }}>
            <NumCell width={80} value={npc.kind ?? 0} onChange={x => patchNpc(n => { n.kind = x; })} />
          </Form.Item>
        </Col>
        <Col xs={12} md={6}>
          <Form.Item label="type" style={{ marginBottom: 8 }}>
            <NumCell width={80} value={npc.type ?? 0} onChange={x => patchNpc(n => { n.type = x; })} />
          </Form.Item>
        </Col>
        <Col xs={12} md={6}>
          <Form.Item label="商店 shopId" style={{ marginBottom: 8 }}>
            <NumCell width={96} value={npc.shopId ?? 0} onChange={x => patchNpc(n => { n.shopId = x || undefined; })} />
          </Form.Item>
        </Col>
      </Row>
      <Row gutter={8}>
        <Col xs={24} md={12}>
          <Form.Item label="任务 questIds（逗号分隔）" style={{ marginBottom: 8 }}>
            <ListInput
              value={npc.questIds ?? []}
              placeholder="1001, 1002"
              onCommit={ids => patchNpc(n => { n.questIds = ids; })}
            />
          </Form.Item>
        </Col>
        <Col xs={24} md={12}>
          <Form.Item label="活动 activityIds（逗号分隔）" style={{ marginBottom: 8 }}>
            <ListInput
              value={npc.activityIds ?? []}
              placeholder="10001"
              onCommit={ids => patchNpc(n => { n.activityIds = ids; })}
            />
          </Form.Item>
        </Col>
      </Row>
      <Form.Item label="对话 g / e / f / d" style={{ marginBottom: 8 }}>
        <Space direction="vertical" style={{ width: '100%' }} size={4}>
          {([
            ['g', '开场白'],
            ['e', '菜单标题'],
            ['f', '菜单正文'],
            ['d', '窗口标记'],
          ] as const).map(([key, label]) => (
            <Input
              key={key}
              addonBefore={<span style={{ width: 52, display: 'inline-block' }}>{label}</span>}
              value={String(dialogue[key] ?? '')}
              onChange={e => patchNpc(n => { n.dialogue = { ...(n.dialogue ?? {}), [key]: e.target.value }; })}
            />
          ))}
        </Space>
      </Form.Item>
      <InlineHint>
        当前旧目录里有 {npcOptions.length} 个 NPC 定义；地图摆放时引用的是这里的 id。
      </InlineHint>
    </>
  );
}

function MonsterFields({
  actor, catalog, onPatch,
}: {
  actor: ActorDef;
  catalog: ContentCatalog;
  onPatch: (fn: (a: ActorDef) => void) => void;
}) {
  const mon = actor.monster ?? {};
  const shorts = Array.isArray(mon.shorts) && mon.shorts.length === 15 ? mon.shorts : DEFAULT_MONSTER_SHORTS;
  const patchMon = (fn: (m: NonNullable<ActorDef['monster']>) => void) => {
    onPatch(a => { a.monster ??= {}; fn(a.monster); });
  };
  const groups = (catalog.monsterGroups ?? []).filter(g => (g.members ?? []).some(m => Number(m.id) === Number(actor.id)));
  const drops = actor.drops ?? [];
  return (
    <>
      <Row gutter={8}>
        <Col xs={8} md={4}>
          <Form.Item label="等级" style={{ marginBottom: 8 }}>
            <NumCell width={72} min={1} max={255} value={mon.level ?? 1} onChange={x => patchMon(m => { m.level = Math.max(1, Math.min(255, x)); })} />
          </Form.Item>
        </Col>
        <Col xs={8} md={5}>
          <Form.Item label="HP" style={{ marginBottom: 8 }}>
            <NumCell width={86} min={1} value={mon.hp ?? 30} onChange={x => patchMon(m => { m.hp = Math.max(1, x); })} />
          </Form.Item>
        </Col>
        <Col xs={8} md={5}>
          <Form.Item label="MP" style={{ marginBottom: 8 }}>
            <NumCell width={86} min={0} value={mon.mp ?? 0} onChange={x => patchMon(m => { m.mp = Math.max(0, x); })} />
          </Form.Item>
        </Col>
        <Col xs={8} md={4}>
          <Form.Item label="bt" style={{ marginBottom: 8 }}>
            <NumCell width={70} value={mon.bt ?? 0} onChange={x => patchMon(m => { m.bt = x; })} />
          </Form.Item>
        </Col>
        <Col xs={8} md={3}>
          <Form.Item label="bv" style={{ marginBottom: 8 }}>
            <NumCell width={62} value={mon.bv ?? 3} onChange={x => patchMon(m => { m.bv = x; })} />
          </Form.Item>
        </Col>
        <Col xs={8} md={3}>
          <Form.Item label="ax" style={{ marginBottom: 8 }}>
            <NumCell width={62} value={mon.ax ?? 0} onChange={x => patchMon(m => { m.ax = x; })} />
          </Form.Item>
        </Col>
      </Row>

      <Form.Item label="伤害区间 k / l（shorts[0] / shorts[1]）" style={{ marginBottom: 8 }}>
        <Space wrap>
          <NumCell width={86} value={shorts[0]} onChange={x => patchMon(m => { const s = [...shorts]; s[0] = x; m.shorts = s; })} />
          <NumCell width={86} value={shorts[1]} onChange={x => patchMon(m => { const s = [...shorts]; s[1] = Math.max(x, Number(s[0] ?? 0)); m.shorts = s; })} />
          <InlineHint>k 必须 ≤ l，否则客户端随机区间除零。</InlineHint>
        </Space>
      </Form.Item>

      <Form.Item label={`掉落（${drops.length}）`} style={{ marginBottom: 8 }}>
        <Table
          size="small"
          rowKey={(_r, i) => String(i)}
          pagination={false}
          dataSource={drops}
          locale={{ emptyText: '没有掉落' }}
          columns={[
            {
              title: '物品/装备 id', width: 130,
              render: (_v, d, i) => <NumCell value={d.defId} onChange={x => onPatch(a => { a.drops = (a.drops ?? []).map((z, j) => j === i ? { ...z, defId: x } : z); })} />,
            },
            {
              title: '概率(万分比)', width: 130,
              render: (_v, d, i) => <NumCell min={0} max={10000} value={d.chance} onChange={x => onPatch(a => { a.drops = (a.drops ?? []).map((z, j) => j === i ? { ...z, chance: x } : z); })} />,
            },
            {
              title: 'min', width: 88,
              render: (_v, d, i) => <NumCell value={d.min ?? 1} onChange={x => onPatch(a => { a.drops = (a.drops ?? []).map((z, j) => j === i ? { ...z, min: x } : z); })} />,
            },
            {
              title: 'max', width: 88,
              render: (_v, d, i) => <NumCell value={d.max ?? 1} onChange={x => onPatch(a => { a.drops = (a.drops ?? []).map((z, j) => j === i ? { ...z, max: x } : z); })} />,
            },
            {
              title: '', width: 50,
              render: (_v, _d, i) => (
                <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => onPatch(a => { a.drops = (a.drops ?? []).filter((_z, j) => j !== i); })} />
              ),
            },
          ]}
        />
        <Button
          size="small" style={{ marginTop: 6 }} icon={<PlusOutlined />}
          onClick={() => onPatch(a => { a.drops = [...(a.drops ?? []), { defId: 1, chance: 1000, min: 1, max: 1 }]; })}
        >
          加一条掉落
        </Button>
      </Form.Item>

      <InlineHint>
        {groups.length
          ? `已加入怪物组：${groups.map(g => g.id).join(', ')}；地图上的怪物摆放引用怪物组。`
          : '还没有加入任何怪物组，地图上不会刷出这只怪。去「战斗内容」把它加进怪物组。'}
      </InlineHint>
    </>
  );
}

function ListInput({
  value, placeholder, onCommit,
}: {
  value: number[];
  placeholder?: string;
  onCommit: (ids: number[]) => void;
}) {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => { setText(value.join(', ')); }, [value.join(',')]);
  const commit = () => {
    const ids = text.split(/[,，\s]+/).map(Number).filter(x => Number.isInteger(x) && x > 0);
    onCommit(ids);
    setText(ids.join(', '));
  };
  return (
    <Input
      value={text}
      placeholder={placeholder}
      onChange={e => setText(e.target.value)}
      onBlur={commit}
      onPressEnter={commit}
    />
  );
}

function ActorPreview({ descId, face, partCode, states, onStatesChange }: {
  descId: number;
  face: number;
  partCode: number;
  states?: ActorState[];
  onStatesChange?: (next: ActorState[]) => void;
}) {
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tick, setTick] = useState(Date.now());
  const [stateName, setStateName] = useState<ActorStateName>('idle');
  const meta = useArtDescMetaQuery({ desc: descId, face, partCode, frame });
  const frameCount = Math.max(1, meta.data?.frameCount ?? 1);
  // 公共状态模型：缺省值、区间 clamp、按时间取帧都在 shared 里，页面不各写一套。
  const sheet = useMemo(() => normalizeActorStates(states, frameCount), [states, frameCount]);
  const current = stateByName(sheet, stateName);

  useEffect(() => {
    setFrame(0);
    setPlaying(false);
    setStateName('idle');
  }, [descId, face, partCode]);

  useEffect(() => {
    if (!playing) return;
    const started = Date.now();
    // 50ms 一次取帧，视觉上仍是 8fps/4fps；非循环状态由 frameAt 自己停在末帧。
    const timer = setInterval(() => {
      setFrame(frameAt(current, Date.now() - started));
      setTick(Date.now());
    }, 50);
    return () => clearInterval(timer);
  }, [playing, current]);

  const chooseState = (name: ActorStateName) => {
    setStateName(name);
    setFrame(stateByName(sheet, name).from);
  };

  const patchState = (name: ActorStateName, patch: Partial<ActorState>) => {
    const next = sheet.map(s => s.name === name ? { ...s, ...patch } : s);
    onStatesChange?.(normalizeActorStates(next, frameCount));
  };

  const editor = (
    <div style={{ width: 330 }}>
      {sheet.map(s => (
        <Row key={s.name} gutter={4} align="middle" style={{ marginBottom: 4 }}>
          <Col span={6}><span className="inline-hint">{s.label}</span></Col>
          <Col span={5}><InputNumber size="small" min={0} max={frameCount - 1} value={s.from}
            onChange={v => patchState(s.name, { from: Number(v ?? 0) })} style={{ width: '100%' }} /></Col>
          <Col span={5}><InputNumber size="small" min={0} max={frameCount - 1} value={s.to}
            onChange={v => patchState(s.name, { to: Number(v ?? 0) })} style={{ width: '100%' }} /></Col>
          <Col span={4}><InputNumber size="small" min={1} max={30} value={s.fps}
            onChange={v => patchState(s.name, { fps: Number(v ?? 1) })} style={{ width: '100%' }} /></Col>
          <Col span={4}><Switch size="small" checked={s.loop} onChange={v => patchState(s.name, { loop: v })} /></Col>
        </Row>
      ))}
      <div className="inline-hint" style={{ marginTop: 4 }}>顺序：起帧 / 止帧 / fps / 循环</div>
    </div>
  );

  return (
    <div>
      <div className="art-actor-stage" style={{ minHeight: 220 }}>
        <img
          className="art-actor-img"
          src={artUrls.desc({ desc: descId, face, partCode, frame, scale: 5, tick })}
          alt={`desc ${descId}`}
          onError={e => { (e.target as HTMLImageElement).style.opacity = '0.15'; }}
        />
      </div>

      <div className="actor-state-bar">
        <Segmented
          size="small"
          value={stateName}
          options={ACTOR_STATE_ORDER.map(name => ({
            value: name,
            label: stateByName(sheet, name).label,
          }))}
          onChange={v => chooseState(v as ActorStateName)}
        />
        <Popover trigger="click" title="状态帧区间" content={editor} placement="bottomLeft">
          <Button size="small">编排状态</Button>
        </Popover>
      </div>

      <Space wrap style={{ marginTop: 8 }}>
        <Button
          size="small"
          icon={playing ? <PauseCircleOutlined /> : <PlayCircleOutlined />}
          onClick={() => setPlaying(p => !p)}
        >
          {playing ? '暂停' : '播放'}
        </Button>
        <Switch size="small" checked={playing} onChange={setPlaying} />
        <Slider
          style={{ width: 160 }}
          min={current.from}
          max={current.to}
          value={Math.min(Math.max(frame, current.from), current.to)}
          onChange={v => { setFrame(v); setPlaying(false); }}
        />
        <span className="mono">{frame} / {frameCount - 1}</span>
        <Tag>{current.label} · {current.from}–{current.to} · {current.fps}fps{current.loop ? ' · 循环' : ''}</Tag>
        {meta.isError ? <Tag color="red">该 desc 没有可渲染帧</Tag> : null}
      </Space>
    </div>
  );
}

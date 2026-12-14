import { useMemo } from 'react';
import { Alert, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { CheckCircleOutlined, WarningOutlined } from '@ant-design/icons';
import type { ActorDef, ContentCatalog } from '@empire/studio-shared';
import { useArtRegistryQuery, useStatusQuery } from '@/hooks/queries';
import { useWorldStore } from '@/store/worldStore';

type Severity = 'ok' | 'warn' | 'error';

interface SelectorRow {
  key: string;
  kind: ActorDef['kind'];
  id: number;
  name: string;
  descId: number;
  projected: string;
  runtime: string;
  placements: number;
  maps: number[];
  partCode: number;
  severity: Severity;
  issues: string[];
}

interface RuntimeContract {
  key: string;
  resource: string;
  selector: string;
  runtime: string;
  note: string;
}

const CONTRACTS: RuntimeContract[] = [
  {
    key: 'player',
    resource: '玩家 / 其他玩家',
    selector: 'bz = (partCode << 8) | model；face 塞在 bz/bA 最高 2 位',
    runtime: 'r13 bit8 bxList / r=60 角色列表',
    note: 'partCode 来自装备，服务端 items.applyPartCode() 写入；客户端 ar.a() 按段替换。',
  },
  {
    key: 'npc',
    resource: '地图 NPC',
    selector: 'placements.npcs[].npcId → catalogs.npcs[].sprite',
    runtime: 'r13 bit13 ba：i16 sprite',
    note: 'ba 只发短整型 sprite（descId），没有 partCode 高字节；NPC 换装请直接换 descId。',
  },
  {
    key: 'monster',
    resource: '地图怪物 / 战斗',
    selector: 'placements.mobs[].groupId → monsterGroups.members[].id → monsters[].bz',
    runtime: '地图 ba.sprite = mob.model ?? bz；战斗 monsterDefs.bz',
    note: 'ba 也是短整型；战斗定义 bz 可带高字节，但地图显示不会带 partCode。',
  },
  {
    key: 'map',
    resource: '地形 / 装饰 PNG',
    selector: 'map.tiles[].id / placements.props[].propId',
    runtime: 'r13 bit19/20 资源段 + PNG 字节',
    note: '服务端发 PNG 与 id，客户端 co/ba 本地绘制；不是服务端拼好的整图。',
  },
];

function severityRank(s: Severity): number {
  return s === 'error' ? 0 : s === 'warn' ? 1 : 2;
}

export function SelectorPage() {
  const world = useWorldStore(s => s.world);
  const art = useArtRegistryQuery();
  const status = useStatusQuery();
  const catalog = world?.catalogs;

  const descriptionIds = useMemo(() => {
    const set = new Set<number>();
    for (const t of art.data?.templates ?? []) {
      if (t.kind !== 'description') continue;
      const id = Number((t.id.split(':')[1] ?? '').replace(/\D/g, ''));
      if (id > 0) set.add(id);
    }
    return set;
  }, [art.data]);

  const audit = useMemo(() => {
    if (!world || !catalog) return { rows: [] as SelectorRow[], errors: 0, warnings: 0, placementIssues: [] as string[] };
    const c: ContentCatalog = catalog;
    const npcById = new Map((c.npcs ?? []).map(n => [Number(n.id), n]));
    const monsterById = new Map((c.monsters ?? []).map(m => [Number(m.id), m]));
    const groupMembers = new Map<number, number[]>();
    for (const g of c.monsterGroups ?? []) {
      groupMembers.set(Number(g.id), (g.members ?? []).map(m => Number(m.id)));
    }

    const counts = new Map<string, { placements: number; maps: Set<number> }>();
    const bump = (kind: ActorDef['kind'], id: number, mapId: number) => {
      const key = `${kind}:${id}`;
      const cur = counts.get(key) ?? { placements: 0, maps: new Set<number>() };
      cur.placements += 1;
      cur.maps.add(mapId);
      counts.set(key, cur);
    };
    const placementIssues: string[] = [];
    for (const m of world.maps) {
      const mid = Number(m.id);
      for (const p of m.placements.npcs ?? []) {
        const id = Number(p.npcId);
        if (!npcById.has(id)) placementIssues.push(`地图 #${mid} NPC 摆放引用 ${id} 不存在`);
        else bump('npc', id, mid);
      }
      for (const o of m.placements.objects ?? []) {
        if (o.kind !== 'npc') continue;
        const id = Number(o.refId);
        if (!npcById.has(id)) placementIssues.push(`地图 #${mid} 物件 NPC 引用 ${id} 不存在`);
        else bump('npc', id, mid);
      }
      for (const mob of m.placements.mobs ?? []) {
        const members = groupMembers.get(Number(mob.groupId)) ?? [];
        if (!members.length) {
          placementIssues.push(`地图 #${mid} 怪物摆放组 ${mob.groupId} 不存在/为空`);
          continue;
        }
        for (const id of members) {
          if (!monsterById.has(id)) placementIssues.push(`地图 #${mid} 怪物组 ${mob.groupId} 成员 ${id} 不存在`);
          else bump('monster', id, mid);
        }
        const bzs = members.map(id => Number(monsterById.get(id)?.bz ?? 0)).filter(Boolean);
        const model = Number(mob.model ?? bzs[0] ?? 0);
        if (bzs.length && !bzs.includes(model)) {
          placementIssues.push(`地图 #${mid} 怪物 ${mob.instanceId} 的 model=${model} 与组内 bz=[${bzs.join(',')}] 不一致`);
        }
      }
    }

    const rows: SelectorRow[] = (c.actors ?? []).map(a => {
      const key = `${a.kind}:${a.id}`;
      const appearance = a.appearance ?? {};
      const npc = a.kind === 'npc' ? npcById.get(Number(a.id)) : null;
      const monster = a.kind === 'monster' ? monsterById.get(Number(a.id)) : null;
      const descId = Number(appearance.descId ?? npc?.sprite ?? monster?.bz ?? 0);
      const partCode = Number(appearance.partCode ?? 0);
      const hit = counts.get(key);
      const issues: string[] = [];
      if (descId <= 0) issues.push('没有 descId，客户端画不出形象');
      else if (descId < 200) issues.push(`desc ${descId} 属于道具/特效模型段（<200），通常不是人形/怪物`);
      if (descriptionIds.size && descId > 0 && !descriptionIds.has(descId)) issues.push(`JAR /ani 里没有 desc ${descId}`);
      if (partCode) issues.push('NPC/地图怪 ba 只发短 sprite，partCode 不会生效；换装请改 descId');
      if (a.kind === 'npc' && npc) {
        if (Number(npc.sprite) !== descId) issues.push(`投影 npc.sprite=${npc.sprite} 与 descId=${descId} 不一致`);
        if (npc.modelId != null && Number(npc.modelId) !== Number(npc.sprite)) {
          issues.push(`旧字段 npc.modelId=${npc.modelId} 与 sprite=${npc.sprite} 不同（bit3 旧路径）`);
        }
      }
      if (a.kind === 'monster' && monster && Number(monster.bz) !== descId) {
        issues.push(`投影 monster.bz=${monster.bz} 与 descId=${descId} 不一致`);
      }
      if (!hit?.placements) issues.push('没有任何地图摆放引用（未上线）');
      const severity: Severity = issues.some(x => /画不出|不一致|不存在|没有 desc|不是人形/.test(x))
        ? 'error'
        : issues.length ? 'warn' : 'ok';
      const runtime = a.kind === 'npc'
        ? `ba.sprite=${npc?.sprite ?? '—'}（短整型，无 partCode）`
        : `ba.sprite=${monster?.bz ?? '—'} / 战斗 bz=${monster?.bz ?? '—'}`;
      return {
        key,
        kind: a.kind,
        id: Number(a.id),
        name: a.name,
        descId,
        projected: a.kind === 'npc'
          ? `sprite=${npc?.sprite ?? '—'} · modelId=${npc?.modelId ?? '—'}`
          : `bz=${monster?.bz ?? '—'} · look=${monster?.look ?? '—'}`,
        runtime,
        placements: hit?.placements ?? 0,
        maps: [...(hit?.maps ?? [])],
        partCode,
        severity,
        issues,
      };
    }).sort((a, b) => severityRank(a.severity) - severityRank(b.severity) || b.placements - a.placements || a.id - b.id);

    return {
      rows,
      errors: rows.filter(r => r.severity === 'error').length + placementIssues.length,
      warnings: rows.filter(r => r.severity === 'warn').length,
      placementIssues,
    };
  }, [world, catalog, descriptionIds]);

  const columns: ColumnsType<SelectorRow> = [
    {
      title: 'Actor', width: 190,
      render: (_v, r) => (
        <button className="sel-actor" onClick={() => { window.location.hash = `#/actor?select=${r.key}`; }}>
          <Tag color={r.kind === 'npc' ? 'blue' : r.kind === 'monster' ? 'volcano' : 'purple'}>{r.kind}</Tag>
          <span>{r.name}</span><span className="mono">#{r.id}</span>
        </button>
      ),
    },
    {
      title: '作者源 descId', width: 120,
      render: (_v, r) => <span className="mono">{r.descId || '—'}</span>,
    },
    {
      title: '投影到旧目录', width: 230,
      render: (_v, r) => <span className="mono">{r.projected}</span>,
    },
    {
      title: '运行时实际发送', width: 260,
      render: (_v, r) => <span className="mono">{r.runtime}</span>,
    },
    {
      title: '地图引用', width: 110,
      render: (_v, r) => r.placements
        ? <span>{r.placements} 处 <span className="mono">#{r.maps.join(',#')}</span></span>
        : <Tag>未引用</Tag>,
    },
    {
      title: '状态', width: 90,
      render: (_v, r) => r.severity === 'ok'
        ? <Tag color="green" icon={<CheckCircleOutlined />}>一致</Tag>
        : (
          <Tooltip title={<div>{r.issues.map((x, i) => <div key={i}>· {x}</div>)}</div>}>
            <Tag color={r.severity === 'error' ? 'red' : 'gold'} icon={<WarningOutlined />}>
              {r.severity === 'error' ? '需修' : '注意'}
            </Tag>
          </Tooltip>
        ),
    },
  ];

  const drift = status.data?.data.content;
  return (
    <div className="sel-page">
      {(drift?.newerThanRuntime || (drift?.exists && !drift?.newerThanRuntime)) && (
        <Alert
          type={drift.newerThanRuntime ? 'warning' : 'info'}
          showIcon
          style={{ marginBottom: 10 }}
          message={drift.newerThanRuntime
            ? '内容包比运行时 world.json 新，但游戏端仍以运行时为准'
            : '运行时数据源与内容包'}
          description={(
            <div className="mono" style={{ fontSize: 10 }}>
              <div>运行时：{status.data?.data.file}</div>
              <div>内容包：{drift.file}{drift.mtime ? ` · ${drift.mtime.replace('T', ' ').slice(0, 19)}` : '（不存在）'}</div>
              {drift.newerThanRuntime && <div>改动内容包不会生效；设 EMPIRE_CONTENT_FILE 指向内容包，或把内容发布进运行时。</div>}
            </div>
          )}
        />
      )}

      <div className="sel-kpis">
        <div><b>{audit.rows.length}</b><span>Actor</span></div>
        <div><b>{audit.rows.filter(r => r.placements > 0).length}</b><span>已上线</span></div>
        <div className={audit.errors ? 'bad' : ''}><b>{audit.errors}</b><span>错误</span></div>
        <div className={audit.warnings ? 'warn' : ''}><b>{audit.warnings}</b><span>注意</span></div>
        <div><b>{audit.rows.reduce((n, r) => n + r.placements, 0)}</b><span>场景引用</span></div>
      </div>

      {audit.placementIssues.length > 0 && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: 10 }}
          message={`地图引用有 ${audit.placementIssues.length} 个问题`}
          description={<div className="mono" style={{ fontSize: 10 }}>{audit.placementIssues.slice(0, 8).map((x, i) => <div key={i}>· {x}</div>)}</div>}
        />
      )}

      <div className="s2-panel" style={{ marginBottom: 10 }}>
        <div className="s2-panel-head"><h3>选择器合同</h3><span>服务端怎么知道什么是什么</span></div>
        <table className="s2-mini-table sel-contract">
          <thead><tr><th>资源</th><th>选择器</th><th>运行时字段</th><th>注意</th></tr></thead>
          <tbody>
            {CONTRACTS.map(c => (
              <tr key={c.key}>
                <td><b>{c.resource}</b></td>
                <td className="mono">{c.selector}</td>
                <td className="mono">{c.runtime}</td>
                <td>{c.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Table
        size="small"
        rowKey="key"
        columns={columns}
        dataSource={audit.rows}
        pagination={false}
        scroll={{ y: 430 }}
      />
    </div>
  );
}
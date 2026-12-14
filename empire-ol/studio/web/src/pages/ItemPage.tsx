import { useMemo, useState } from 'react';
import { Alert, App, Button, Empty, Input, InputNumber, Modal, Select, Space, Tabs, Tag } from 'antd';
import {
  DeleteOutlined, EditOutlined, ExperimentOutlined, PlusOutlined, ShopOutlined, ToolOutlined,
} from '@ant-design/icons';
import type { ReactNode } from 'react';
import type {
  EquipmentTemplate, ItemTemplate, PlayerDefaults, ShopDef, SkillDef, WorldV2,
} from '@empire/studio-shared';
import { nextId } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { ObjectCard, ObjectGrid } from '@/components/ObjectGrid';
import { InlineHint, NumCell, SelectCell } from '@/components/cells';
import { useWorldStore } from '@/store/worldStore';

type ItemTab = 'items' | 'equipment' | 'shops' | 'player';
type PlayerTab = 'inventory' | 'warehouse' | 'equipment' | 'skills';

export function ItemPage() {
  const { message } = App.useApp();
  const catalog = useWorldStore(s => s.world?.catalogs);
  const playerDefaults = useWorldStore(s => s.world?.playerDefaults);
  const maps = useWorldStore(s => s.world?.maps ?? []);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  const updateWorld = useWorldStore(s => s.updateWorld);
  const [tab, setTab] = useState<ItemTab>('items');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [jsonTarget, setJsonTarget] = useState<{ kind: 'item' | 'equipment'; index: number } | null>(null);
  const [jsonText, setJsonText] = useState('');
  const [playerTab, setPlayerTab] = useState<PlayerTab>('inventory');

  const items = catalog?.items ?? [];
  const equipment = catalog?.equipment ?? [];
  const shops = catalog?.shops ?? [];
  const skills = catalog?.skills ?? [];

  const itemRefs = useMemo(() => (id: number) => {
    const inShops = shops.filter(s => (s.items ?? []).some(i => Number(i.itemId) === Number(id))).length;
    const inStart = (playerDefaults?.inventory ?? []).filter(i => Number(i.id) === Number(id)).length
      + (playerDefaults?.warehouse ?? []).filter(i => Number(i.id) === Number(id)).length;
    return inShops + inStart;
  }, [shops, playerDefaults]);

  const equipRefs = useMemo(() => (id: number) =>
    (playerDefaults?.equipment ?? []).filter(e => Number(e.id) === Number(id)).length, [playerDefaults]);

  const shopRefs = (id: number) => (catalog?.npcs ?? []).filter(n => Number(n.shopId) === Number(id)).length;

  if (!catalog || !playerDefaults) return null;

  const itemOptions = items.map(i => ({ value: i.id, label: `${i.id} · ${i.name}` }));
  const skillOptions = skills.map(s => ({ value: s.id, label: `${s.id} · ${s.name}` }));

  const openJson = (kind: 'item' | 'equipment', index: number) => {
    const list = kind === 'item' ? catalog.items : catalog.equipment;
    setJsonTarget({ kind, index });
    setJsonText(JSON.stringify(list[index], null, 2));
  };

  const applyJson = () => {
    if (!jsonTarget) return;
    try {
      const parsed = JSON.parse(jsonText) as ItemTemplate | EquipmentTemplate;
      if (!parsed || typeof parsed !== 'object') throw new Error('必须是对象');
      updateCatalog(c => {
        if (jsonTarget.kind === 'item') c.items[jsonTarget.index] = parsed as ItemTemplate;
        else c.equipment[jsonTarget.index] = parsed as EquipmentTemplate;
      });
      setJsonTarget(null);
      message.success('已应用');
    } catch (e) { message.error(`JSON 解析失败：${(e as Error).message}`); }
  };

  const selectedItem = items.find(i => Number(i.id) === selectedId) ?? null;
  const selectedEquip = equipment.find(e => Number(e.id) === selectedId) ?? null;
  const selectedShop = shops.find(s => Number(s.id) === selectedId) ?? null;

  const add = () => {
    if (tab === 'items') updateCatalog(c => c.items.push({ id: nextId(c.items), name: '新物品', desc: '', type: 0 }));
    else if (tab === 'equipment') updateCatalog(c => c.equipment.push({ id: nextId(c.equipment), name: '新装备', title: '', level: 1, gx: 8, gy: 6 }));
    else if (tab === 'shops') updateCatalog(c => c.shops.push({ id: nextId(c.shops), name: '新商店', mapId: maps[0]?.id, items: [] }));
  };

  const patchItem = (id: number, fn: (i: ItemTemplate) => void) => updateCatalog(c => {
    const it = c.items.find(x => Number(x.id) === Number(id));
    if (it) fn(it);
  });
  const patchEquip = (id: number, fn: (e: EquipmentTemplate) => void) => updateCatalog(c => {
    const e = c.equipment.find(x => Number(x.id) === Number(id));
    if (e) fn(e);
  });
  const patchShop = (id: number, fn: (s: ShopDef) => void) => updateCatalog(c => {
    const s = c.shops.find(x => Number(x.id) === Number(id));
    if (s) fn(s);
  });

  return (
    <div className="studio-page-grid">
      <Panel
        title="物品 / 装备 / 商店"
        extra={<Tag>模板 {items.length} · 装备 {equipment.length} · 商店 {shops.length}</Tag>}
      >
        <div className="s2-subtabs">
          <Button size="small" type={tab === 'items' ? 'primary' : 'default'} onClick={() => { setTab('items'); setSelectedId(null); }}>物品 {items.length}</Button>
          <Button size="small" type={tab === 'equipment' ? 'primary' : 'default'} onClick={() => { setTab('equipment'); setSelectedId(null); }}>装备 {equipment.length}</Button>
          <Button size="small" type={tab === 'shops' ? 'primary' : 'default'} onClick={() => { setTab('shops'); setSelectedId(null); }}>商店 {shops.length}</Button>
          <Button size="small" type={tab === 'player' ? 'primary' : 'default'} onClick={() => setTab('player')}>新角色初始配置</Button>
          {tab !== 'player' && <Button size="small" icon={<PlusOutlined />} onClick={add}>新增</Button>}
          <span className="inline-hint">物品/装备只定义模板；价格属于商店，初始配置只复制给新角色。</span>
        </div>

        {tab === 'player' ? (
          <PlayerDefaults
            playerDefaults={playerDefaults} playerTab={playerTab} setPlayerTab={setPlayerTab}
            items={items} equipment={equipment} skills={skills}
            itemOptions={itemOptions} skillOptions={skillOptions} updateWorld={updateWorld}
          />
        ) : (
          <div className="obj-workbench">
            <Panel title={tab === 'items' ? '物品模板' : tab === 'equipment' ? '装备模板' : '商店'} bodyStyle={{ padding: 8 }}>
              <ObjectGrid>
                {tab === 'items' && items.map(it => (
                  <ObjectCard
                    key={it.id}
                    tone="object"
                    active={Number(it.id) === selectedId}
                    onClick={() => setSelectedId(Number(it.id))}
                    art={<ExperimentOutlined />}
                    badge={`#${it.id}`}
                    refs={itemRefs(it.id)}
                    title={it.name}
                    sub={`type ${it.type ?? 0}`}
                    tags={[<Tag key="t">物品</Tag>, it.desc ? <Tag key="d">{it.desc.slice(0, 8)}</Tag> : null]}
                    actions={<Button type="text" size="small" icon={<EditOutlined />} onClick={() => openJson('item', items.indexOf(it))} />}
                  />
                ))}
                {tab === 'equipment' && equipment.map(eq => (
                  <ObjectCard
                    key={eq.id}
                    tone="object"
                    active={Number(eq.id) === selectedId}
                    onClick={() => setSelectedId(Number(eq.id))}
                    art={<ToolOutlined />}
                    badge={`#${eq.id}`}
                    refs={equipRefs(eq.id)}
                    title={eq.name}
                    sub={`Lv ${eq.level ?? 1} · partCode ${eq.partCode ?? 0}`}
                    tags={[<Tag key="l">装备</Tag>, <Tag key="p">gx {eq.gx ?? 0} / gy {eq.gy ?? 0}</Tag>]}
                    actions={<Button type="text" size="small" icon={<EditOutlined />} onClick={() => openJson('equipment', equipment.indexOf(eq))} />}
                  />
                ))}
                {tab === 'shops' && shops.map(sh => (
                  <ObjectCard
                    key={sh.id}
                    tone="portal"
                    active={Number(sh.id) === selectedId}
                    onClick={() => setSelectedId(Number(sh.id))}
                    art={<ShopOutlined />}
                    badge={`#${sh.id}`}
                    refs={shopRefs(sh.id)}
                    title={sh.name}
                    sub={`map ${sh.mapId ?? '不绑定'} · 商品 ${(sh.items ?? []).length}`}
                    tags={[<Tag key="i">{sh.items?.length ?? 0} 件商品</Tag>]}
                  />
                ))}
              </ObjectGrid>
              {((tab === 'items' && !items.length) || (tab === 'equipment' && !equipment.length) || (tab === 'shops' && !shops.length)) && <Empty description="这个分类还没有定义" />}
              <InlineHint>
                {tab === 'items'
                  ? '物品是模板；数量/槽位属于玩家实例，价格属于商店。'
                  : tab === 'equipment'
                    ? 'partCode = (group << 2) | variant，服务端写进 bz 高字节；0 = 不换装。'
                    : '商店按 mapId 绑定地图；商品引用物品模板，价格/数量写在商店里。'}
              </InlineHint>
            </Panel>

            <div className="obj-inspector">
              <Panel title={selectedItem ? selectedItem.name : selectedEquip ? selectedEquip.name : selectedShop ? selectedShop.name : '选择一个对象'}>
                {tab === 'items' && selectedItem ? (
                  <Space direction="vertical" size={9} style={{ width: '100%' }}>
                    <Input size="small" value={selectedItem.name} onChange={e => patchItem(selectedItem.id, it => { it.name = e.target.value; })} />
                    <Input.TextArea size="small" autoSize={{ minRows: 2, maxRows: 4 }} value={selectedItem.desc ?? ''}
                      placeholder="描述" onChange={e => patchItem(selectedItem.id, it => { it.desc = e.target.value; })} />
                    <div className="obj-stat-grid">
                      <div><label>id</label><InputNumber size="small" value={selectedItem.id} onChange={v => {
                        const id = Math.trunc(Number(v ?? 0));
                        patchItem(selectedItem.id, it => { it.id = id; });
                        setSelectedId(id);
                      }} /></div>
                      <div><label>type</label><InputNumber size="small" value={selectedItem.type ?? 0} onChange={v => patchItem(selectedItem.id, it => { it.type = Math.trunc(Number(v ?? 0)); })} /></div>
                    </div>
                    <InlineHint>引用 {itemRefs(selectedItem.id)} 处（商店商品 / 新角色初始背包）。</InlineHint>
                    <Button size="small" danger onClick={() => {
                      updateCatalog(c => { c.items = c.items.filter(i => Number(i.id) !== Number(selectedItem.id)); });
                      setSelectedId(null);
                    }}>删除物品</Button>
                  </Space>
                ) : tab === 'equipment' && selectedEquip ? (
                  <Space direction="vertical" size={9} style={{ width: '100%' }}>
                    <Input size="small" value={selectedEquip.name} onChange={e => patchEquip(selectedEquip.id, eq => { eq.name = e.target.value; })} />
                    <Input size="small" value={selectedEquip.title ?? ''} placeholder="title" onChange={e => patchEquip(selectedEquip.id, eq => { eq.title = e.target.value; })} />
                    <div className="obj-stat-grid">
                      <div><label>id</label><InputNumber size="small" value={selectedEquip.id} onChange={v => {
                        const id = Math.trunc(Number(v ?? 0));
                        patchEquip(selectedEquip.id, eq => { eq.id = id; });
                        setSelectedId(id);
                      }} /></div>
                      <div><label>level</label><InputNumber size="small" value={selectedEquip.level ?? 1} onChange={v => patchEquip(selectedEquip.id, eq => { eq.level = Math.trunc(Number(v ?? 1)); })} /></div>
                      <div><label>partCode</label><InputNumber size="small" min={0} max={255} value={selectedEquip.partCode ?? 0} onChange={v => patchEquip(selectedEquip.id, eq => { eq.partCode = Math.trunc(Number(v ?? 0)); })} /></div>
                      <div><label>gx / gy</label>
                        <Space size={2}>
                          <InputNumber size="small" style={{ width: 55 }} value={selectedEquip.gx ?? 0} onChange={v => patchEquip(selectedEquip.id, eq => { eq.gx = Math.trunc(Number(v ?? 0)); })} />
                          <InputNumber size="small" style={{ width: 55 }} value={selectedEquip.gy ?? 0} onChange={v => patchEquip(selectedEquip.id, eq => { eq.gy = Math.trunc(Number(v ?? 0)); })} />
                        </Space>
                      </div>
                    </div>
                    <InlineHint>引用 {equipRefs(selectedEquip.id)} 处（新角色初始装备）。</InlineHint>
                    <Button size="small" danger onClick={() => {
                      updateCatalog(c => { c.equipment = c.equipment.filter(e => Number(e.id) !== Number(selectedEquip.id)); });
                      setSelectedId(null);
                    }}>删除装备</Button>
                  </Space>
                ) : tab === 'shops' && selectedShop ? (
                  <Space direction="vertical" size={9} style={{ width: '100%' }}>
                    <Input size="small" value={selectedShop.name} onChange={e => patchShop(selectedShop.id, s => { s.name = e.target.value; })} />
                    <div className="obj-stat-grid">
                      <div><label>id</label><InputNumber size="small" value={selectedShop.id} onChange={v => {
                        const id = Math.trunc(Number(v ?? 0));
                        patchShop(selectedShop.id, s => { s.id = id; });
                        setSelectedId(id);
                      }} /></div>
                      <div><label>地图</label>
                        <Select size="small" style={{ width: '100%' }} value={selectedShop.mapId ?? 0}
                          options={[{ value: 0, label: '不绑定' }, ...maps.map(m => ({ value: m.id, label: `#${m.id} ${m.name}` }))]}
                          onChange={v => patchShop(selectedShop.id, s => { s.mapId = Number(v) || undefined; })} />
                      </div>
                    </div>
                    <div className="inline-hint">商品（itemId / price / count）</div>
                    {(selectedShop.items ?? []).map((it, i) => (
                      <div className="obj-ref-row" key={`${it.itemId}-${i}`}>
                        <Select size="small" style={{ flex: 1 }} value={it.itemId} options={itemOptions}
                          onChange={v => patchShop(selectedShop.id, s => { s.items[i].itemId = Number(v); })} />
                        <InputNumber size="small" style={{ width: 62 }} value={it.price ?? 0}
                          onChange={v => patchShop(selectedShop.id, s => { s.items[i].price = Math.trunc(Number(v ?? 0)); })} />
                        <InputNumber size="small" style={{ width: 50 }} min={1} value={it.count ?? 1}
                          onChange={v => patchShop(selectedShop.id, s => { s.items[i].count = Math.max(1, Math.trunc(Number(v ?? 1))); })} />
                        <Button size="small" type="text" danger icon={<DeleteOutlined />}
                          onClick={() => patchShop(selectedShop.id, s => { s.items.splice(i, 1); })} />
                      </div>
                    ))}
                    <Button size="small" icon={<PlusOutlined />} onClick={() => patchShop(selectedShop.id, s => {
                      s.items = [...(s.items ?? []), { itemId: items[0]?.id ?? 1, price: 0, count: 1 }];
                    })}>添加商品</Button>
                    <Button size="small" danger onClick={() => {
                      updateCatalog(c => { c.shops = c.shops.filter(s => Number(s.id) !== Number(selectedShop.id)); });
                      setSelectedId(null);
                    }}>删除商店</Button>
                  </Space>
                ) : <Empty description="点左侧卡片编辑；引用会显示在卡片右上角" />}
              </Panel>
            </div>
          </div>
        )}
      </Panel>

      <Modal open={jsonTarget != null} title="高级字段" width={640} okText="应用" onOk={applyJson} onCancel={() => setJsonTarget(null)}>
        <Input.TextArea className="mono" autoSize={{ minRows: 14, maxRows: 24 }} value={jsonText} onChange={e => setJsonText(e.target.value)} />
      </Modal>
    </div>
  );
}

function PlayerDefaults({
  playerDefaults, playerTab, setPlayerTab, items, equipment, skills,
  itemOptions, skillOptions, updateWorld,
}: {
  playerDefaults: PlayerDefaults;
  playerTab: PlayerTab;
  setPlayerTab: (t: PlayerTab) => void;
  items: ItemTemplate[];
  equipment: EquipmentTemplate[];
  skills: SkillDef[];
  itemOptions: Array<{ value: number; label: string }>;
  skillOptions: Array<{ value: number; label: string }>;
  updateWorld: (recipe: (world: WorldV2) => void) => void;
}) {
  const playerList = playerDefaults?.[playerTab] ?? [];
  return (
    <>
      <Alert
        type="warning" showIcon style={{ marginBottom: 12 }}
        message="这不是地图背包，也不是在线玩家的实时背包"
        description="只定义新角色创建时复制的一份初始配置；运行时背包/仓库/技能属于账号。"
      />
      <Tabs
        size="small"
        activeKey={playerTab}
        onChange={k => setPlayerTab(k as PlayerTab)}
        items={[
          { key: 'inventory', label: `初始背包 (${playerDefaults?.inventory?.length ?? 0})` },
          { key: 'warehouse', label: `初始仓库 (${playerDefaults?.warehouse?.length ?? 0})` },
          { key: 'equipment', label: `初始装备 (${playerDefaults?.equipment?.length ?? 0})` },
          { key: 'skills', label: `初始技能 (${playerDefaults?.skills?.length ?? 0})` },
        ]}
      />
      <Space style={{ margin: '8px 0' }}>
        <Button size="small" icon={<PlusOutlined />} onClick={() => updateWorld(w => {
          if (!w.playerDefaults) w.playerDefaults = {};
          if (playerTab === 'skills') {
            w.playerDefaults.skills = [...(w.playerDefaults.skills ?? []), { id: skills[0]?.id ?? 1, name: skills[0]?.name ?? '新技能', value: 1 }];
          } else if (playerTab === 'equipment') {
            w.playerDefaults.equipment = [...(w.playerDefaults.equipment ?? []), { ...(equipment[0] ?? { id: 1, name: '新装备' }) }];
          } else {
            const list = [...(w.playerDefaults[playerTab] ?? [])];
            const used = new Set(list.map(x => Number(x.slot)));
            let slot = playerTab === 'warehouse' ? 50 : 0;
            while (used.has(slot)) slot++;
            list.push({ id: items[0]?.id ?? 1, name: items[0]?.name ?? '新物品', slot, n: 1 });
            w.playerDefaults[playerTab] = list;
          }
        })}>新增</Button>
      </Space>
      {playerTab === 'skills' ? (
        <PlayerRows
          rows={playerDefaults?.skills ?? []}
          renderRow={(r, i) => (
            <>
              <SelectCell width={220} value={r.id} options={skillOptions}
                onChange={x => {
                  const def = skills.find(s => Number(s.id) === Number(x));
                  updateWorld(w => { (w.playerDefaults.skills as SkillDef[])[i] = { ...(def ?? r) }; });
                }} />
              <NumCell value={r.value} onChange={x => updateWorld(w => { (w.playerDefaults.skills as SkillDef[])[i].value = x; })} />
              <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateWorld(w => { w.playerDefaults.skills?.splice(i, 1); })} />
            </>
          )}
          remove={i => updateWorld(w => { w.playerDefaults.skills?.splice(i, 1); })}
        />
      ) : playerTab === 'equipment' ? (
        <PlayerRows
          rows={playerDefaults?.equipment ?? []}
          renderRow={(r, i) => (
            <>
              <SelectCell width={240} value={r.id}
                options={equipment.map(e => ({ value: e.id, label: `${e.id} · ${e.name}` }))}
                onChange={x => {
                  const def = equipment.find(e => Number(e.id) === Number(x));
                  updateWorld(w => { (w.playerDefaults.equipment as EquipmentTemplate[])[i] = { ...(def ?? r) }; });
                }} />
              <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateWorld(w => { w.playerDefaults.equipment?.splice(i, 1); })} />
            </>
          )}
          remove={i => updateWorld(w => { w.playerDefaults.equipment?.splice(i, 1); })}
        />
      ) : (
        <PlayerRows
          rows={playerList as Array<ItemTemplate & { slot: number; n?: number }>}
          renderRow={(r, i) => (
            <>
              <SelectCell width={220} value={r.id} options={itemOptions}
                onChange={x => {
                  const def = items.find(it => Number(it.id) === Number(x));
                  updateWorld(w => {
                    const list = w.playerDefaults[playerTab] as Array<ItemTemplate & { slot: number; n?: number }>;
                    list[i] = { ...(def ?? r), slot: list[i].slot, n: list[i].n };
                  });
                }} />
              <NumCell value={r.slot} onChange={x => updateWorld(w => { (w.playerDefaults[playerTab] as Array<{ slot: number }>)[i].slot = x; })} />
              <NumCell value={r.n ?? 1} onChange={x => updateWorld(w => { (w.playerDefaults[playerTab] as Array<{ n?: number }>)[i].n = x; })} />
              <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateWorld(w => { w.playerDefaults[playerTab]?.splice(i, 1); })} />
            </>
          )}
          remove={i => updateWorld(w => { w.playerDefaults[playerTab]?.splice(i, 1); })}
        />
      )}
    </>
  );
}

function PlayerRows<T>({ rows, renderRow, remove }: {
  rows: T[];
  renderRow: (row: T, index: number) => ReactNode;
  remove: (index: number) => void;
}) {
  if (!rows.length) return <Empty description="还没有初始配置" />;
  return (
    <div className="obj-ref-list">
      {rows.map((r, i) => (
        <div className="obj-ref-row" key={i}>
          {renderRow(r, i)}
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => remove(i)} />
        </div>
      ))}
    </div>
  );
}

import { useState } from 'react';
import { Alert, App, Button, Input, Modal, Space, Table, Tabs, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import type { EquipmentTemplate, ItemTemplate, ShopDef, SkillDef } from '@empire/studio-shared';
import { nextId } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint, NumCell, SelectCell, StrCell } from '@/components/cells';
import { useWorldStore } from '@/store/worldStore';

type PlayerTab = 'inventory' | 'warehouse' | 'equipment' | 'skills';

function formatShop(shop: ShopDef): string {
  return (shop.items ?? []).map(i => `${i.itemId}:${i.price}:${i.count ?? 1}`).join('\n');
}

function parseShop(text: string): ShopDef['items'] {
  return text.split(/\n+/).flatMap(line => {
    const [itemId, price, count] = line.split(':');
    const id = Number(itemId);
    if (!Number.isFinite(id) || id <= 0) return [];
    return [{ itemId: id, price: Number(price ?? 0) || 0, count: Number(count ?? 1) || 1 }];
  });
}

function ShopItemsCell({ shop, onChange }: { shop: ShopDef; onChange: (items: ShopDef['items']) => void }) {
  const [text, setText] = useState(() => formatShop(shop));
  return (
    <Input.TextArea
      size="small" autoSize={{ minRows: 2, maxRows: 8 }} value={text}
      placeholder="每行 itemId:price:count"
      onChange={e => setText(e.target.value)}
      onBlur={() => onChange(parseShop(text))}
    />
  );
}

export function ItemPage() {
  const { message } = App.useApp();
  const catalog = useWorldStore(s => s.world?.catalogs);
  const playerDefaults = useWorldStore(s => s.world?.playerDefaults);
  const maps = useWorldStore(s => s.world?.maps ?? []);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  const updateWorld = useWorldStore(s => s.updateWorld);
  const [jsonTarget, setJsonTarget] = useState<{ kind: 'item' | 'equipment'; index: number } | null>(null);
  const [jsonText, setJsonText] = useState('');
  const [playerTab, setPlayerTab] = useState<PlayerTab>('inventory');

  if (!catalog || !playerDefaults) return null;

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

  const itemColumns: ColumnsType<ItemTemplate> = [
    { title: 'id', dataIndex: 'id', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.items[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 180, render: (v, _r, i) => <StrCell width={170} value={v} onChange={x => updateCatalog(c => { c.items[i].name = x; })} /> },
    { title: 'type', dataIndex: 'type', width: 76, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.items[i].type = x; })} /> },
    { title: '描述', dataIndex: 'desc', render: (v, _r, i) => <StrCell width={300} value={v} onChange={x => updateCatalog(c => { c.items[i].desc = x; })} /> },
    {
      title: '', width: 88,
      render: (_v, _r, i) => (
        <Space size={2}>
          <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openJson('item', i)} />
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateCatalog(c => { c.items.splice(i, 1); })} />
        </Space>
      ),
    },
  ];

  const equipColumns: ColumnsType<EquipmentTemplate> = [
    { title: 'id', dataIndex: 'id', width: 100, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.equipment[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 170, render: (v, _r, i) => <StrCell width={160} value={v} onChange={x => updateCatalog(c => { c.equipment[i].name = x; })} /> },
    { title: 'title', dataIndex: 'title', width: 180, render: (v, _r, i) => <StrCell width={170} value={v} onChange={x => updateCatalog(c => { c.equipment[i].title = x; })} /> },
    { title: 'level', dataIndex: 'level', width: 80, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.equipment[i].level = x; })} /> },
    { title: 'gx', dataIndex: 'gx', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.equipment[i].gx = x; })} /> },
    { title: 'gy', dataIndex: 'gy', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => updateCatalog(c => { c.equipment[i].gy = x; })} /> },
    {
      title: '', width: 88,
      render: (_v, _r, i) => (
        <Space size={2}>
          <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openJson('equipment', i)} />
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateCatalog(c => { c.equipment.splice(i, 1); })} />
        </Space>
      ),
    },
  ];

  const shopColumns: ColumnsType<ShopDef> = [
    { title: 'id', dataIndex: 'id', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.shops[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 180, render: (v, _r, i) => <StrCell width={170} value={v} onChange={x => updateCatalog(c => { c.shops[i].name = x; })} /> },
    {
      title: '所属地图', width: 180,
      render: (_v, r, i) => (
        <SelectCell
          width={160}
          value={r.mapId ?? 0}
          options={[{ value: 0, label: '不绑定' }, ...maps.map(m => ({ value: m.id, label: `#${m.id} ${m.name}` }))]}
          onChange={x => updateCatalog(c => { c.shops[i].mapId = Number(x) || undefined; })}
        />
      ),
    },
    {
      title: '商品（itemId:price:count）', width: 300,
      render: (_v, r, i) => (
        <ShopItemsCell shop={r} onChange={items => updateCatalog(c => { c.shops[i].items = items; })} />
      ),
    },
    {
      title: '', width: 50,
      render: (_v, _r, i) => (
        <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateCatalog(c => { c.shops.splice(i, 1); })} />
      ),
    },
  ];

  const itemOptions = catalog.items.map(i => ({ value: i.id, label: `${i.id} · ${i.name}` }));
  const skillOptions = catalog.skills.map(s => ({ value: s.id, label: `${s.id} · ${s.name}` }));

  const playerList = playerDefaults[playerTab] ?? [];

  return (
    <Panel title="物品 / 商店 / 新角色初始配置" extra={<Tag>模板 {catalog.items.length} · 装备 {catalog.equipment.length} · 商店 {catalog.shops.length}</Tag>}>
      <Tabs
        items={[
          {
            key: 'items', label: `物品模板 (${catalog.items.length})`,
            children: (
              <>
                <Button size="small" icon={<PlusOutlined />} style={{ marginBottom: 8 }}
                  onClick={() => updateCatalog(c => c.items.push({ id: nextId(c.items), name: '新物品', desc: '', type: 0 }))}>
                  新增物品
                </Button>
                <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={catalog.items} columns={itemColumns} />
                <InlineHint>这里只定义物品本身；数量/槽位属于玩家实例，商店价格属于 ShopDef。</InlineHint>
              </>
            ),
          },
          {
            key: 'equipment', label: `装备模板 (${catalog.equipment.length})`,
            children: (
              <>
                <Button size="small" icon={<PlusOutlined />} style={{ marginBottom: 8 }}
                  onClick={() => updateCatalog(c => c.equipment.push({ id: nextId(c.equipment), name: '新装备', title: '', level: 1, gx: 8, gy: 6 }))}>
                  新增装备
                </Button>
                <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={catalog.equipment} columns={equipColumns} />
              </>
            ),
          },
          {
            key: 'shops', label: `商店 (${catalog.shops.length})`,
            children: (
              <>
                <Button size="small" icon={<PlusOutlined />} style={{ marginBottom: 8 }}
                  onClick={() => updateCatalog(c => c.shops.push({ id: nextId(c.shops), name: '新商店', mapId: maps[0]?.id, items: [] }))}>
                  新增商店
                </Button>
                <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={catalog.shops} columns={shopColumns} />
                <InlineHint>商店按 mapId 绑定地图；商品用 itemId 引用物品模板，价格/数量在商店里。</InlineHint>
              </>
            ),
          },
          {
            key: 'player', label: '新角色初始配置',
            children: (
              <>
                <Alert
                  type="warning" showIcon style={{ marginBottom: 12 }}
                  message="这不是地图背包，也不是在线玩家的实时背包"
                  description="这里只定义“新角色创建时复制的一份初始配置”。运行时背包/仓库/技能属于账号，后续由 accounts 模块按角色保存；地图数据里不再包含任何背包字段。"
                />
                <Tabs
                  size="small"
                  activeKey={playerTab}
                  onChange={k => setPlayerTab(k as PlayerTab)}
                  items={[
                    { key: 'inventory', label: `初始背包 (${playerDefaults.inventory?.length ?? 0})` },
                    { key: 'warehouse', label: `初始仓库 (${playerDefaults.warehouse?.length ?? 0})` },
                    { key: 'equipment', label: `初始装备 (${playerDefaults.equipment?.length ?? 0})` },
                    { key: 'skills', label: `初始技能 (${playerDefaults.skills?.length ?? 0})` },
                  ]}
                />
                <Space style={{ margin: '8px 0' }}>
                  <Button size="small" icon={<PlusOutlined />} onClick={() => updateWorld(w => {
                    if (!w.playerDefaults) w.playerDefaults = {};
                    if (playerTab === 'skills') {
                      w.playerDefaults.skills = [...(w.playerDefaults.skills ?? []), { id: catalog.skills[0]?.id ?? 1, name: catalog.skills[0]?.name ?? '新技能', value: 1 }];
                    } else if (playerTab === 'equipment') {
                      w.playerDefaults.equipment = [...(w.playerDefaults.equipment ?? []), { ...(catalog.equipment[0] ?? { id: 1, name: '新装备' }) }];
                    } else {
                      const list = [...(w.playerDefaults[playerTab] ?? [])];
                      const used = new Set(list.map(x => Number(x.slot)));
                      let slot = playerTab === 'warehouse' ? 50 : 0;
                      while (used.has(slot)) slot++;
                      list.push({ id: catalog.items[0]?.id ?? 1, name: catalog.items[0]?.name ?? '新物品', slot, n: 1 });
                      w.playerDefaults[playerTab] = list;
                    }
                  })}>新增</Button>
                </Space>
                {playerTab === 'skills' ? (
                  <Table
                    size="small" rowKey={(_r, i) => String(i)} pagination={false}
                    dataSource={playerDefaults.skills ?? []}
                    columns={[
                      {
                        title: '技能', width: 240,
                        render: (_v, r, i) => (
                          <SelectCell width={220} value={r.id} options={skillOptions}
                            onChange={x => {
                              const def = catalog.skills.find(s => Number(s.id) === Number(x));
                              updateWorld(w => { (w.playerDefaults.skills as SkillDef[])[i] = { ...(def ?? r) }; });
                            }} />
                        ),
                      },
                      { title: 'value', dataIndex: 'value', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => updateWorld(w => { (w.playerDefaults.skills as SkillDef[])[i].value = x; })} /> },
                      { title: '', width: 50, render: (_v, _r, i) => <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateWorld(w => { w.playerDefaults.skills?.splice(i, 1); })} /> },
                    ]}
                  />
                ) : playerTab === 'equipment' ? (
                  <Table
                    size="small" rowKey={(_r, i) => String(i)} pagination={false}
                    dataSource={playerDefaults.equipment ?? []}
                    columns={[
                      {
                        title: '装备', width: 260,
                        render: (_v, r, i) => (
                          <SelectCell width={240} value={r.id}
                            options={catalog.equipment.map(e => ({ value: e.id, label: `${e.id} · ${e.name}` }))}
                            onChange={x => {
                              const def = catalog.equipment.find(e => Number(e.id) === Number(x));
                              updateWorld(w => { (w.playerDefaults.equipment as EquipmentTemplate[])[i] = { ...(def ?? r) }; });
                            }} />
                        ),
                      },
                      { title: '', width: 50, render: (_v, _r, i) => <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateWorld(w => { w.playerDefaults.equipment?.splice(i, 1); })} /> },
                    ]}
                  />
                ) : (
                  <Table
                    size="small" rowKey={(_r, i) => String(i)} pagination={false}
                    dataSource={playerList as Array<ItemTemplate & { slot: number; n?: number }>}
                    columns={[
                      {
                        title: '物品', width: 240,
                        render: (_v, r, i) => (
                          <SelectCell width={220} value={r.id} options={itemOptions}
                            onChange={x => {
                              const def = catalog.items.find(it => Number(it.id) === Number(x));
                              updateWorld(w => {
                                const list = w.playerDefaults[playerTab] as Array<ItemTemplate & { slot: number; n?: number }>;
                                list[i] = { ...(def ?? r), slot: list[i].slot, n: list[i].n };
                              });
                            }} />
                        ),
                      },
                      { title: 'slot', dataIndex: 'slot', width: 84, render: (v, _r, i) => <NumCell value={v} onChange={x => updateWorld(w => { (w.playerDefaults[playerTab] as Array<{ slot: number }>)[i].slot = x; })} /> },
                      { title: '数量', dataIndex: 'n', width: 84, render: (v, _r, i) => <NumCell value={v ?? 1} onChange={x => updateWorld(w => { (w.playerDefaults[playerTab] as Array<{ n?: number }>)[i].n = x; })} /> },
                      { title: '', width: 50, render: (_v, _r, i) => <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateWorld(w => { w.playerDefaults[playerTab]?.splice(i, 1); })} /> },
                    ]}
                  />
                )}
              </>
            ),
          },
        ]}
      />

      <Modal open={jsonTarget != null} title="高级字段" width={640} okText="应用" onOk={applyJson} onCancel={() => setJsonTarget(null)}>
        <Input.TextArea className="mono" autoSize={{ minRows: 14, maxRows: 24 }} value={jsonText} onChange={e => setJsonText(e.target.value)} />
      </Modal>
    </Panel>
  );
}


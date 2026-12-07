import { useState } from 'react';
import { App, Button, Input, Modal, Space, Table, Tabs, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, EditOutlined, PlusOutlined } from '@ant-design/icons';
import type { EquipmentItem, Item } from '@empire/studio-shared';
import { nextId } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint, NumCell, StrCell } from '@/components/cells';
import { useCurrentMap, useWorldStore } from '@/store/worldStore';

type BuListKey = 'inventory' | 'warehouse' | 'shopItems';
type TabKey = BuListKey | 'equipment';

const LIST_LABELS: Record<TabKey, string> = {
  inventory: '背包',
  equipment: '装备',
  warehouse: '仓库',
  shopItems: '商店',
};

const SLOT_DEFAULT: Record<BuListKey, number> = {
  inventory: 0,
  warehouse: 50,
  shopItems: 20,
};

function emptyBuItem(list: BuListKey, used: Set<number>): Item {
  let slot = SLOT_DEFAULT[list];
  while (used.has(slot) && slot < 255) slot += 1;
  return { id: 1001, slot, name: '新物品', desc: '', type: 0, s: 1, p: 1, B: 1, n: 1 };
}

function emptyEquipment(id: number): EquipmentItem {
  return { id, name: '新装备', title: '', level: 1, gx: 8, gy: 6, face: 0, bM: 0 };
}

export function ItemPage() {
  const { message } = App.useApp();
  const map = useCurrentMap();
  const updateMap = useWorldStore(s => s.updateMap);
  const [listKey, setListKey] = useState<TabKey>('inventory');
  const [jsonIndex, setJsonIndex] = useState<number | null>(null);
  const [jsonText, setJsonText] = useState('');

  if (!map) return null;

  const buList: Item[] = listKey === 'equipment' ? [] : (map[listKey] as Item[]);
  const eqList: EquipmentItem[] = map.equipment ?? [];
  const activeList: Array<Item | EquipmentItem> = listKey === 'equipment' ? eqList : buList;

  const setItem = (i: number, patch: Partial<Item>) => {
    if (listKey === 'equipment') return;
    updateMap(m => { Object.assign((m[listKey] as Item[])[i], patch); });
  };

  const setEquip = (i: number, patch: Partial<EquipmentItem>) => {
    updateMap(m => { Object.assign(m.equipment[i], patch); });
  };

  const openJson = (i: number) => {
    setJsonIndex(i);
    setJsonText(JSON.stringify(activeList[i], null, 2));
  };

  const applyJson = () => {
    if (jsonIndex == null) return;
    try {
      const parsed = JSON.parse(jsonText) as Item | EquipmentItem;
      if (!parsed || typeof parsed !== 'object') throw new Error('必须是对象');
      updateMap(m => {
        if (listKey === 'equipment') (m.equipment as Array<Item | EquipmentItem>)[jsonIndex] = parsed;
        else (m[listKey] as Array<Item | EquipmentItem>)[jsonIndex] = parsed;
      });
      setJsonIndex(null);
      message.success('已应用高级字段');
    } catch (e) {
      message.error(`JSON 解析失败：${(e as Error).message}`);
    }
  };

  const buColumns: ColumnsType<Item> = [
    { title: 'id', dataIndex: 'id', width: 90, render: (v, _r, i) => <NumCell value={v} onChange={x => setItem(i, { id: x })} /> },
    { title: 'slot', dataIndex: 'slot', width: 84, render: (v, _r, i) => <NumCell value={v} min={0} max={255} onChange={x => setItem(i, { slot: x })} /> },
    { title: '名称', dataIndex: 'name', width: 180, render: (v, _r, i) => <StrCell width={170} value={v} onChange={x => setItem(i, { name: x })} /> },
    { title: 'type', dataIndex: 'type', width: 76, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => setItem(i, { type: x })} /> },
    { title: '数量 n', dataIndex: 'n', width: 84, render: (v, _r, i) => <NumCell value={v ?? 1} onChange={x => setItem(i, { n: x })} /> },
    { title: '描述', dataIndex: 'desc', render: (v, _r, i) => <StrCell width={260} value={v} onChange={x => setItem(i, { desc: x })} /> },
    {
      title: '', width: 88,
      render: (_v, _r, i) => (
        <Space size={2}>
          <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openJson(i)} />
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateMap(m => { (m[listKey] as Item[]).splice(i, 1); })} />
        </Space>
      ),
    },
  ];

  const eqColumns: ColumnsType<EquipmentItem> = [
    { title: 'id', dataIndex: 'id', width: 100, render: (v, _r, i) => <NumCell value={v} onChange={x => setEquip(i, { id: x })} /> },
    { title: '名称', dataIndex: 'name', width: 170, render: (v, _r, i) => <StrCell width={160} value={v} onChange={x => setEquip(i, { name: x })} /> },
    { title: 'title', dataIndex: 'title', width: 180, render: (v, _r, i) => <StrCell width={170} value={v} onChange={x => setEquip(i, { title: x })} /> },
    { title: 'level', dataIndex: 'level', width: 80, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => setEquip(i, { level: x })} /> },
    { title: 'gx', dataIndex: 'gx', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => setEquip(i, { gx: x })} /> },
    { title: 'gy', dataIndex: 'gy', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => setEquip(i, { gy: x })} /> },
    { title: 'face', dataIndex: 'face', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => setEquip(i, { face: x })} /> },
    { title: 'bM', dataIndex: 'bM', width: 70, render: (v, _r, i) => <NumCell value={v ?? 0} onChange={x => setEquip(i, { bM: x })} /> },
    {
      title: '', width: 88,
      render: (_v, _r, i) => (
        <Space size={2}>
          <Button type="text" size="small" icon={<EditOutlined />} onClick={() => openJson(i)} />
          <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateMap(m => { m.equipment.splice(i, 1); })} />
        </Space>
      ),
    },
  ];

  return (
    <Panel title={`${map.name} · 物品与商店`} extra={<Tag>{activeList.length} 条</Tag>}>
      <Tabs
        activeKey={listKey}
        onChange={k => setListKey(k as TabKey)}
        items={(Object.keys(LIST_LABELS) as TabKey[]).map(k => {
          const count = k === 'equipment' ? eqList.length : (map[k] as Item[]).length;
          return {
            key: k,
            label: `${LIST_LABELS[k]} (${count})`,
            children: (
              <>
                <Space style={{ marginBottom: 8 }}>
                  <Button
                    size="small"
                    icon={<PlusOutlined />}
                    onClick={() => updateMap(m => {
                      if (k === 'equipment') m.equipment.push(emptyEquipment(nextId(m.equipment)));
                      else {
                        const items = m[k] as Item[];
                        items.push(emptyBuItem(k, new Set(items.map(x => Number(x.slot)))));
                      }
                    })}
                  >
                    新增
                  </Button>
                </Space>
                {k === 'equipment' ? (
                  <Table
                    size="small"
                    rowKey={(r, i) => `${r.id}-${i}`}
                    pagination={false}
                    scroll={{ x: 'max-content' }}
                    dataSource={eqList}
                    columns={eqColumns}
                  />
                ) : (
                  <Table
                    size="small"
                    rowKey={(r, i) => `${r.id}-${i}`}
                    pagination={false}
                    scroll={{ x: 'max-content' }}
                    dataSource={map[k] as Item[]}
                    columns={buColumns}
                  />
                )}
              </>
            ),
          };
        })}
      />
      <InlineHint>
        背包/仓库/商店是 bu 物品（槽位：背包 0–19 / 商店 20–49 / 仓库 50+）；装备列表 r=40 是另一套结构（title/level/gx/gy）。
        表格只编辑常用字段，完整字段走「高级 JSON」。
      </InlineHint>

      <Modal
        open={jsonIndex != null}
        title="高级字段"
        width={640}
        okText="应用"
        onOk={applyJson}
        onCancel={() => setJsonIndex(null)}
      >
        <Input.TextArea
          className="mono"
          autoSize={{ minRows: 14, maxRows: 24 }}
          value={jsonText}
          onChange={e => setJsonText(e.target.value)}
        />
      </Modal>
    </Panel>
  );
}

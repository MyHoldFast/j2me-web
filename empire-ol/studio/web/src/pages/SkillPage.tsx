import { useState } from 'react';
import { Alert, Button, Empty, Input, InputNumber, Space, Tag } from 'antd';
import { DeleteOutlined, PlusOutlined, ThunderboltOutlined } from '@ant-design/icons';
import type { SkillDef } from '@empire/studio-shared';
import { nextId } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { ObjectCard, ObjectGrid } from '@/components/ObjectGrid';
import { InlineHint } from '@/components/cells';
import { useMetaQuery } from '@/hooks/queries';
import { useWorldStore } from '@/store/worldStore';

export function SkillPage() {
  const catalog = useWorldStore(s => s.world?.catalogs);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  const playerDefaults = useWorldStore(s => s.world?.playerDefaults);
  const { data: meta } = useMetaQuery();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  if (!catalog) return null;

  const skills = catalog.skills ?? [];
  const selected = skills.find(s => Number(s.id) === selectedId) ?? null;
  const initialRefs = (id: number) =>
    (playerDefaults?.skills ?? []).filter(s => Number(s.id) === Number(id)).length;

  const patch = (id: number, fn: (s: SkillDef) => void) => updateCatalog(c => {
    const s = c.skills.find(x => Number(x.id) === Number(id));
    if (s) fn(s);
  });

  return (
    <div className="studio-page-grid">
      <Alert
        type="info" showIcon
        message="技能数据来源说明"
        description={meta?.skills.note ?? '技能由服务端下发（r=55 列表 / r=79 详情）。'}
      />
      <div className="obj-workbench">
        <Panel
          title={<Space><ThunderboltOutlined /> 技能定义 <Tag>{skills.length}</Tag></Space>}
          extra={<Button size="small" icon={<PlusOutlined />} onClick={() => {
            const id = nextId(skills);
            updateCatalog(c => c.skills.push({ id, name: '新技能', value: 1, desc: '' }));
            setSelectedId(id);
          }}>新增技能</Button>}
        >
          <ObjectGrid>
            {skills.map(s => (
              <ObjectCard
                key={s.id}
                tone="quest"
                active={Number(s.id) === selectedId}
                onClick={() => setSelectedId(Number(s.id))}
                art={<ThunderboltOutlined />}
                badge={`#${s.id}`}
                refs={initialRefs(s.id)}
                title={s.name}
                sub={`value ${s.value ?? 0}`}
                tags={[<Tag key="v">Lv/数值 {s.value ?? 0}</Tag>, s.desc ? <Tag key="d">{s.desc.slice(0, 8)}</Tag> : null]}
              />
            ))}
          </ObjectGrid>
          {!skills.length && <Empty description="还没有技能定义" />}
          <InlineHint>技能是全局定义；新角色初始技能在「物品 / 商店 / 新角色初始配置 → 初始技能」里引用。</InlineHint>
        </Panel>

        <div className="obj-inspector">
          <Panel title={selected ? selected.name : '选择一个技能'}>
            {selected ? (
              <Space direction="vertical" size={9} style={{ width: '100%' }}>
                <Input size="small" value={selected.name} onChange={e => patch(selected.id, s => { s.name = e.target.value; })} />
                <Input.TextArea size="small" autoSize={{ minRows: 2, maxRows: 4 }} value={selected.desc ?? ''}
                  placeholder="描述" onChange={e => patch(selected.id, s => { s.desc = e.target.value; })} />
                <div className="obj-stat-grid">
                  <div><label>id</label><InputNumber size="small" value={selected.id} onChange={v => {
                    const id = Math.trunc(Number(v ?? 0));
                    patch(selected.id, s => { s.id = id; });
                    setSelectedId(id);
                  }} /></div>
                  <div><label>value</label><InputNumber size="small" value={selected.value ?? 0} onChange={v => patch(selected.id, s => { s.value = Math.trunc(Number(v ?? 0)); })} /></div>
                </div>
                <InlineHint>初始技能引用 {initialRefs(selected.id)} 处；技能列表/详情由服务端 r55/r79 下发。</InlineHint>
                <Button size="small" danger icon={<DeleteOutlined />} onClick={() => {
                  updateCatalog(c => { c.skills = c.skills.filter(s => Number(s.id) !== Number(selected.id)); });
                  setSelectedId(null);
                }}>删除技能</Button>
              </Space>
            ) : <Empty description="点左侧技能卡查看数值与初始引用" />}
          </Panel>
        </div>
      </div>
    </div>
  );
}

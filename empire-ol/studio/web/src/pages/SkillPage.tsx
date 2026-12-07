import { Alert, Button, Space, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { SkillDef } from '@empire/studio-shared';
import { nextId } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint, NumCell, StrCell } from '@/components/cells';
import { useMetaQuery } from '@/hooks/queries';
import { useWorldStore } from '@/store/worldStore';

export function SkillPage() {
  const catalog = useWorldStore(s => s.world?.catalogs);
  const updateCatalog = useWorldStore(s => s.updateCatalog);
  const { data: meta } = useMetaQuery();
  if (!catalog) return null;

  const columns: ColumnsType<SkillDef> = [
    { title: 'id', dataIndex: 'id', width: 100, render: (v, _r, i) => <NumCell value={v} onChange={x => updateCatalog(c => { c.skills[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 240, render: (v, _r, i) => <StrCell width={230} value={v} onChange={x => updateCatalog(c => { c.skills[i].name = x; })} /> },
    { title: 'value（等级/数值）', dataIndex: 'value', width: 160, render: (v, _r, i) => <NumCell width={120} value={v} onChange={x => updateCatalog(c => { c.skills[i].value = x; })} /> },
    { title: '描述', dataIndex: 'desc', render: (v, _r, i) => <StrCell width={320} value={v} onChange={x => updateCatalog(c => { c.skills[i].desc = x; })} /> },
    {
      title: '', width: 60,
      render: (_v, _r, i) => (
        <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateCatalog(c => { c.skills.splice(i, 1); })} />
      ),
    },
  ];

  return (
    <Panel
      title={<Space>技能定义 <Tag>{catalog.skills.length}</Tag></Space>}
      extra={(
        <Button size="small" icon={<PlusOutlined />} onClick={() => updateCatalog(c => c.skills.push({ id: nextId(c.skills), name: '新技能', value: 1, desc: '' }))}>
          新增技能
        </Button>
      )}
    >
      <Alert
        type="info" showIcon style={{ marginBottom: 12 }}
        message="技能数据来源说明"
        description={meta?.skills.note ?? '技能由服务端下发（r=55 列表 / r=79 详情）。'}
      />
      <Table size="small" rowKey="id" pagination={false} scroll={{ x: 'max-content' }} dataSource={catalog.skills} columns={columns} />
      <InlineHint>技能是全局定义；新角色的初始技能在「物品 / 商店 / 新角色初始配置」里引用。</InlineHint>
    </Panel>
  );
}

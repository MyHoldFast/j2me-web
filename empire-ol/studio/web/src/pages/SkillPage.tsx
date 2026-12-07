import { Alert, Button, Space, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { DeleteOutlined, PlusOutlined } from '@ant-design/icons';
import type { Skill } from '@empire/studio-shared';
import { nextId } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint, NumCell, StrCell } from '@/components/cells';
import { useMetaQuery } from '@/hooks/queries';
import { useCurrentMap, useWorldStore } from '@/store/worldStore';

export function SkillPage() {
  const map = useCurrentMap();
  const updateMap = useWorldStore(s => s.updateMap);
  const { data: meta } = useMetaQuery();
  if (!map) return null;

  const columns: ColumnsType<Skill> = [
    { title: 'id', dataIndex: 'id', width: 100, render: (v, _r, i) => <NumCell value={v} onChange={x => updateMap(m => { m.skills[i].id = x; })} /> },
    { title: '名称', dataIndex: 'name', width: 240, render: (v, _r, i) => <StrCell width={230} value={v} onChange={x => updateMap(m => { m.skills[i].name = x; })} /> },
    { title: 'value（等级/数值）', dataIndex: 'value', width: 160, render: (v, _r, i) => <NumCell value={v} width={120} onChange={x => updateMap(m => { m.skills[i].value = x; })} /> },
    {
      title: '', width: 60,
      render: (_v, _r, i) => (
        <Button type="text" size="small" danger icon={<DeleteOutlined />} onClick={() => updateMap(m => { m.skills.splice(i, 1); })} />
      ),
    },
  ];

  return (
    <Panel
      title={<Space>技能 <Tag>{map.skills.length}</Tag></Space>}
      extra={(
        <Button size="small" icon={<PlusOutlined />} onClick={() => updateMap(m => m.skills.push({ id: nextId(m.skills), name: '新技能', value: 1 }))}>
          新增技能
        </Button>
      )}
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        message="技能数据来源说明"
        description={meta?.skills.note ?? '技能由服务端下发（r=55 列表 / r=79 详情）。'}
      />
      <Table size="small" rowKey="id" pagination={false} dataSource={map.skills} columns={columns} />
      <InlineHint>这里只维护 r=55 的 id / 名称 / 数值。技能效果与冷却属于战斗脚本，尚未从客户端还原。</InlineHint>
    </Panel>
  );
}

import { useRef, useState } from 'react';
import {
  App, Alert, Button, Divider, InputNumber, List, Select, Space, Tag,
} from 'antd';
import {
  CloudUploadOutlined, DownloadOutlined, PlayCircleOutlined, ReloadOutlined,
  SaveOutlined, UndoOutlined,
} from '@ant-design/icons';
import type { PreviewR13, PreviewR90, TestRunResult, ValidationResult, WorldState } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint } from '@/components/cells';
import { useSaveMutation, useStateQuery, useValidateMutation } from '@/hooks/queries';
import { api, ApiError } from '@/api/client';
import { useMapList, useWorldStore } from '@/store/worldStore';

function IssueList({ result }: { result: ValidationResult }) {
  return (
    <div className="output-box">
      <div style={{ color: result.ok ? '#4cc38a' : '#ef6b6b', marginBottom: 6 }}>
        {result.ok ? '✓ 校验通过' : `✗ ${result.errors.length} 个错误`}
        <span style={{ color: '#8892a6', marginLeft: 8 }}>{result.warnings.length} 条提醒</span>
      </div>
      {result.errors.map(e => (
        <div key={`e-${e.path}-${e.msg}`} style={{ color: '#ef6b6b' }}>✗ {e.path} — {e.msg}</div>
      ))}
      {result.warnings.map(w => (
        <div key={`w-${w.path}-${w.msg}`} style={{ color: '#e0b341' }}>! {w.path} — {w.msg}</div>
      ))}
    </div>
  );
}

export function PublishPage() {
  const { message, modal } = App.useApp();
  const world = useWorldStore(s => s.world);
  const dirty = useWorldStore(s => s.dirty);
  const markSaved = useWorldStore(s => s.markSaved);
  const replaceWorld = useWorldStore(s => s.replaceWorld);
  const maps = useMapList();
  const { data: stateData, refetch } = useStateQuery();
  const validate = useValidateMutation();
  const save = useSaveMutation();

  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [backups, setBackups] = useState(stateData?.backups ?? []);
  const [testRun, setTestRun] = useState<TestRunResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [preview, setPreview] = useState<PreviewR13 | PreviewR90 | null>(null);
  const [previewMap, setPreviewMap] = useState<number>(maps[0]?.id ?? 1);
  const fileInput = useRef<HTMLInputElement>(null);

  if (!world) return null;

  const runValidate = async () => {
    try {
      const r = await validate.mutateAsync(world);
      setValidation(r);
      if (r.ok) message.success('校验通过');
      else message.warning(`${r.errors.length} 个错误`);
      return r;
    } catch (e) {
      message.error(`校验失败：${(e as Error).message}`);
      return null;
    }
  };

  const runSave = async () => {
    setSaving(true);
    try {
      const r = await save.mutateAsync(world);
      setValidation(r);
      if (r.saved) {
        markSaved();
        message.success(`已保存${r.backup ? `，备份 ${r.backup}` : ''}`);
        const fresh = await refetch();
        setBackups(fresh.data?.backups ?? []);
      } else {
        message.error(`保存失败：${r.errors[0]?.path ?? ''} ${r.errors[0]?.msg ?? ''}`);
      }
    } catch (e) {
      const data = e instanceof ApiError ? (e.data as ValidationResult | undefined) : undefined;
      if (data) { setValidation(data); message.error(`保存失败：${data.errors[0]?.msg ?? (e as Error).message}`); }
      else message.error(`保存失败：${(e as Error).message}`);
    } finally {
      setSaving(false);
    }
  };

  const runBackup = async () => {
    try {
      const r = await api.backup();
      setBackups(r.backups);
      message.success(r.backup ? `已备份 ${r.backup}` : '当前还没有 world.json，未创建备份');
    } catch (e) { message.error((e as Error).message); }
  };

  const restore = (name: string) => {
    modal.confirm({
      title: `恢复备份 ${name}？`,
      content: '当前数据会先自动备份，然后被该备份覆盖。',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const r = await api.restore(name);
          if (r.state) replaceWorld(r.state);
          setValidation(r);
          message.success('已恢复');
          const fresh = await refetch();
          setBackups(fresh.data?.backups ?? []);
        } catch (e) { message.error((e as Error).message); }
      },
    });
  };

  const onFile = async (file: File): Promise<void> => {
    try {
      const parsed = JSON.parse(await file.text()) as WorldState;
      const r = await api.importState(parsed);
      replaceWorld(r.state);
      setValidation(r);
      message.success('已导入（尚未保存）');
    } catch (e) {
      if (e instanceof ApiError) message.error(`导入失败：${e.message}`);
      else message.error(`导入失败：${(e as Error).message}`);
    }
  };

  const runTests = async () => {
    setTesting(true);
    try {
      const r = await api.runTests();
      setTestRun(r);
      if (r.code === 0) message.success('游戏服务端测试通过');
      else message.error(`测试退出码 ${r.code}`);
    } catch (e) { message.error((e as Error).message); }
    finally { setTesting(false); }
  };

  const restart = () => {
    modal.confirm({
      title: '重启游戏服务端？',
      content: '创作台会调用 tools/server.sh stop/start，正在游戏的客户端会短暂断线。',
      onOk: async () => {
        try {
          const r = await api.restartGameServer();
          if (r.restarted) message.success('重启指令已下发');
          else message.warning(r.reason ?? '未重启');
        } catch (e) { message.error((e as Error).message); }
      },
    });
  };

  const runPreview = async (kind: 'r13' | 'r90') => {
    try {
      const r = kind === 'r13' ? await api.previewR13(previewMap) : await api.previewR90(previewMap);
      setPreview(r);
    } catch (e) { message.error((e as Error).message); }
  };

  return (
    <div className="studio-page-grid publish-layout">
      <Panel title="校验" extra={<Button size="small" onClick={runValidate} loading={validate.isPending}>运行校验</Button>}>
        {validation ? <IssueList result={validation} /> : <InlineHint>保存前会强制校验；这里可以单独检查当前草稿。</InlineHint>}
      </Panel>

      <Panel
        title={<Space>数据 {dirty && <Tag color="gold">未保存</Tag>}</Space>}
        extra={(
          <Space>
            <Button size="small" type="primary" icon={<SaveOutlined />} loading={saving} onClick={runSave}>保存并备份</Button>
          </Space>
        )}
      >
        <Space wrap>
          <Button size="small" icon={<DownloadOutlined />} href={api.exportUrl} download="world.json">导出 world.json</Button>
          <Button size="small" icon={<CloudUploadOutlined />} onClick={() => fileInput.current?.click()}>导入 world.json</Button>
          <Button size="small" icon={<ReloadOutlined />} onClick={runBackup}>立即备份</Button>
          <input
            ref={fileInput}
            type="file"
            accept="application/json"
            style={{ display: 'none' }}
            onChange={e => {
              const f = e.target.files?.[0];
              if (f) void onFile(f);
              e.target.value = '';
            }}
          />
        </Space>
        <Divider style={{ margin: '12px 0' }} />
        <InlineHint>保存会写入游戏服务端的 world.json，游戏服务端下次启动/重启后消费。</InlineHint>
        <List
          size="small"
          dataSource={backups}
          style={{ marginTop: 8 }}
          locale={{ emptyText: '还没有备份' }}
          renderItem={b => (
            <List.Item
              actions={[
                <Button key="restore" size="small" icon={<UndoOutlined />} onClick={() => restore(b.name)}>恢复</Button>,
              ]}
            >
              <span className="mono">{b.name}</span>
              <Tag>{b.bytes}B</Tag>
            </List.Item>
          )}
        />
      </Panel>

      <Panel title="游戏服务端">
        <Space wrap>
          <Button size="small" icon={<PlayCircleOutlined />} loading={testing} onClick={runTests}>运行 npm test</Button>
          <Button size="small" danger icon={<ReloadOutlined />} onClick={restart}>重启服务端</Button>
        </Space>
        {testRun && (
          <div className="output-box">
            <div style={{ color: testRun.code === 0 ? '#4cc38a' : '#ef6b6b' }}>
              exit={testRun.code} · {(testRun.durationMs / 1000).toFixed(1)}s
            </div>
            <div className="mono">{testRun.output}</div>
          </div>
        )}
      </Panel>

      <Panel
        title="协议预览（调用真实游戏服务端）"
        extra={(
          <Space>
            <InputNumber
              size="small" min={1} value={previewMap}
              onChange={v => setPreviewMap(Number(v ?? 1))}
              addonBefore="map"
              style={{ width: 140 }}
            />
            <Button size="small" onClick={() => runPreview('r13')}>r13</Button>
            <Button size="small" onClick={() => runPreview('r90')}>r90</Button>
          </Space>
        )}
      >
        <Select
          size="small"
          style={{ minWidth: 240 }}
          value={previewMap}
          options={maps.map(m => ({ value: m.id, label: `#${m.id} ${m.name}` }))}
          onChange={setPreviewMap}
        />
        {preview ? (
          <div className="output-box">
            <div className="mono">{JSON.stringify(preview, null, 2)}</div>
          </div>
        ) : (
          <div style={{ marginTop: 8 }}>
            <Alert
              type="info"
              showIcon
              message="预览读取的是游戏服务端当前已加载的数据"
              description="修改 world.json 后需先重启游戏服务端，预览才会反映新内容。"
            />
          </div>
        )}
      </Panel>
    </div>
  );
}

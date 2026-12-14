import { useEffect, useRef, useState } from 'react';
import {
  App, Alert, Button, Checkbox, Divider, Input, InputNumber, List, Select, Space, Table, Tag,
} from 'antd';
import {
  CloudUploadOutlined, DownloadOutlined, PlayCircleOutlined, ReloadOutlined,
  SaveOutlined, UndoOutlined,
} from '@ant-design/icons';
import { useQueryClient } from '@tanstack/react-query';
import type { PreviewR13, PreviewR90, TestRunResult, ValidationResult, WorldV2 } from '@empire/studio-shared';
import { Panel } from '@/components/Panel';
import { InlineHint } from '@/components/cells';
import { useSaveMutation, useStateQuery, useStatusQuery, useValidateMutation } from '@/hooks/queries';
import { api, ApiError, setStudioAuthor, studioAuthor } from '@/api/client';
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
  const baseEtag = useWorldStore(s => s.baseEtag);
  const markSaved = useWorldStore(s => s.markSaved);
  const markConflict = useWorldStore(s => s.markConflict);
  const replaceWorld = useWorldStore(s => s.replaceWorld);
  const maps = useMapList();
  const { data: stateData, refetch } = useStateQuery();
  const statusQuery = useStatusQuery();
  const validate = useValidateMutation();
  const save = useSaveMutation();
  const qc = useQueryClient();

  const [validation, setValidation] = useState<ValidationResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [backups, setBackups] = useState(stateData?.backups ?? []);
  const [testRun, setTestRun] = useState<TestRunResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [preview, setPreview] = useState<PreviewR13 | PreviewR90 | null>(null);
  const [previewMap, setPreviewMap] = useState<number>(maps[0]?.id ?? 1);
  const fileInput = useRef<HTMLInputElement>(null);

  type RevMeta = { id: string; version: number; author: string; note: string; createdAt: string; bytes: number; sha256: string };
  type Gate = {
    ok?: boolean;
    reload?: { ok: boolean; url?: string; error?: string };
    golden?: {
      before?: { ok: boolean; skipped?: boolean; error?: string };
      after?: { ok: boolean; skipped?: boolean; error?: string };
      byteIdentical?: boolean;
    };
  };
  const [revs, setRevs] = useState<RevMeta[]>([]);
  const [activeRev, setActiveRev] = useState<{ id: string; activatedAt: string } | null>(null);
  const [publishNote, setPublishNote] = useState('');
  const [author, setAuthor] = useState(() => studioAuthor());
  // 生产默认严格门禁：reload/冒烟失败就不签发 revision，自动回滚 world.json。
  const [strict, setStrict] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [gate, setGate] = useState<Gate | null>(null);
  const [diff, setDiff] = useState<Array<{ path: string; kind: string; before?: unknown; after?: unknown }>>([]);

  const loadRevisions = async () => {
    try {
      const r = await api.revisions();
      setRevs(r.revisions);
      setActiveRev(r.active ? { id: r.active.id, activatedAt: r.active.activatedAt } : null);
      void qc.invalidateQueries({ queryKey: ['studio', 'activity'] });
      void qc.invalidateQueries({ queryKey: ['studio', 'revisions'] });
      void qc.invalidateQueries({ queryKey: ['studio', 'status'] });
    } catch { /* 游戏端/版本库不可用时不阻塞页面 */ }
  };
  useEffect(() => { void loadRevisions(); }, []);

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
      const r = await save.mutateAsync({ state: world, baseEtag });
      setValidation(r);
      if (r.saved) {
        markSaved(r.stamp);
        message.success(`已保存${r.backup ? `，备份 ${r.backup}` : ''}`);
        const fresh = await refetch();
        setBackups(fresh.data?.backups ?? []);
        void statusQuery.refetch();
      } else {
        message.error(`保存失败：${r.errors[0]?.path ?? ''} ${r.errors[0]?.msg ?? ''}`);
      }
    } catch (e) {
      const apiData = e instanceof ApiError ? (e.data as (ValidationResult & { conflict?: boolean; current?: { etag: string } | null }) | undefined) : undefined;
      if (apiData?.conflict) {
        markConflict(apiData.current);
        message.warning('world.json 已被其他会话修改：请用顶栏刷新，或在顶栏保存时确认覆盖。');
      } else if (apiData) {
        setValidation(apiData);
        message.error(`保存失败：${apiData.errors[0]?.msg ?? (e as Error).message}`);
      } else message.error(`保存失败：${(e as Error).message}`);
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
      content: dirty ? '当前未保存改动会丢失；服务端数据会先自动备份，然后被该备份覆盖。' : '当前数据会先自动备份，然后被该备份覆盖。',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const r = await api.restore(name);
          if (r.state) replaceWorld(r.state, r.stamp ?? null);
          setValidation(r);
          message.success('已恢复');
          const fresh = await refetch();
          setBackups(fresh.data?.backups ?? []);
        } catch (e) { message.error((e as Error).message); }
      },
    });
  };

  const importFile = async (file: File): Promise<void> => {
    try {
      const parsed = JSON.parse(await file.text()) as WorldV2;
      const r = await api.importState(parsed);
      replaceWorld(r.state);
      setValidation(r);
      message.success('已导入（尚未保存）');
    } catch (e) {
      if (e instanceof ApiError) message.error(`导入失败：${e.message}`);
      else message.error(`导入失败：${(e as Error).message}`);
    }
  };

  const onFile = async (file: File): Promise<void> => {
    if (!dirty) { await importFile(file); return; }
    modal.confirm({
      title: '导入会替换当前未保存草稿',
      content: '建议先保存或导出当前草稿；导入后仍需点「保存并备份」才会写入 world.json。',
      okText: '继续导入',
      okButtonProps: { danger: true },
      onOk: () => importFile(file),
    });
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

  const doPublish = async () => {
    setPublishing(true);
    try {
      const r = await api.publish({ state: world, note: publishNote, author, strict, baseEtag });
      setGate((r.gate ?? null) as Gate | null);
      setDiff((r.diff ?? []) as typeof diff);
      if (r.published) {
        markSaved(r.stamp ?? null);
        message.success('已发布：world.json 已写入，游戏端 reload 已下发');
        await loadRevisions();
        void statusQuery.refetch();
      } else {
        message.error(r.error || `发布失败（${r.stage ?? 'unknown'}）`);
      }
    } catch (e) {
      const data = e instanceof ApiError ? (e.data as { gate?: Gate; error?: string; conflict?: boolean; current?: { etag: string } | null }) : null;
      if (data?.gate) setGate(data.gate);
      if (data?.conflict) {
        markConflict(data.current);
        message.warning('发布被并发保护拦下：world.json 已被其他会话修改，请先刷新。');
      } else {
        message.error(`发布失败：${data?.error || (e as Error).message}`);
      }
    } finally {
      setPublishing(false);
      void loadRevisions();
      void statusQuery.refetch();
    }
  };

  const runPublish = async () => {
    if (!world) return;
    if (!publishNote.trim()) {
      message.warning('发布前请填写备注：回滚时靠它判断版本内容。');
      return;
    }
    // 先校验当前草稿，而不是用服务端上次保存的状态“看起来通过”。
    let check: ValidationResult;
    try {
      check = await validate.mutateAsync(world);
      setValidation(check);
    } catch (e) {
      message.error(`发布前校验失败：${(e as Error).message}`);
      return;
    }
    if (!check.ok) {
      message.error(`发布前校验有 ${check.errors.length} 个错误，先修复再发布。`);
      return;
    }
    const errors = check.errors.length;
    modal.confirm({
      title: '发布到线上并 reload 游戏端？',
      width: 560,
      content: (
        <div>
          <p>将执行：校验 → 写 revision → 写 world.json → 游戏端 reload → r13/r90 冒烟 → diff。</p>
          <div className="s2-draft-meta">
            <span>作者 <b>{author}</b></span>
            <span>场景 <b>{world.maps.length}</b></span>
            <span>门禁 <b>{strict ? '严格（失败回滚）' : '宽松（失败也签发）'}</b></span>
            <span>当前校验 <b>{errors ? `${errors} 个错误` : '通过'}</b></span>
          </div>
          <p className="s2-muted">备注：{publishNote}</p>
        </div>
      ),
      okText: '确认发布',
      okButtonProps: { danger: true },
      onOk: () => doPublish(),
    });
  };

  const rollbackRev = (id: string) => {
    modal.confirm({
      title: `回滚到 ${id}？`,
      content: dirty ? '当前未保存改动会丢失；world.json 会先自动备份，然后被该 revision 覆盖，并触发游戏端 reload。' : '当前 world.json 会先自动备份，然后被该 revision 覆盖，并触发游戏端 reload。',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const r = await api.rollback(id);
          if (r.restored) {
            const fresh = await refetch();
            if (fresh.data?.state) replaceWorld(fresh.data.state, fresh.data.stamp ?? r.stamp ?? null);
            markSaved(fresh.data?.stamp ?? r.stamp ?? null);
            setGate((r.gate ?? null) as Gate | null);
            setDiff((r.diff ?? []) as typeof diff);
            await loadRevisions();
            message.success(`已回滚到 ${id}`);
          } else {
            message.error(r.error || '回滚失败');
          }
        } catch (e) { message.error(`回滚失败：${(e as Error).message}`); }
      },
    });
  };

  const showDiff = async (id: string) => {
    try {
      const r = await api.revisionDiff(id, 'current');
      setDiff(r.diff as typeof diff);
      message.info(`与 ${id} 的差异 ${r.diff.length} 条（显示在发布面板）`);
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
        <InlineHint>「保存并备份」只写 world.json；要让游戏端立刻生效，用下方「发布并 reload」。游戏端未运行时发布会成功但门禁会显示 SKIP。</InlineHint>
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

      <Panel
        title={(
          <Space>
            版本 / 发布
            {activeRev && <Tag color="green">active {activeRev.id}</Tag>}
          </Space>
        )}
      >
        <Space direction="vertical" style={{ width: '100%' }} size={8}>
          <Input
            value={author}
            onChange={e => { setAuthor(e.target.value); setStudioAuthor(e.target.value); }}
            placeholder="发布者署名（写进 revision.author）"
            maxLength={40}
            addonBefore="作者"
          />
          <Input.TextArea
            value={publishNote}
            onChange={e => setPublishNote(e.target.value)}
            placeholder="发布备注（必填；写进 revision，便于回滚时判断内容）"
            autoSize={{ minRows: 2, maxRows: 4 }}
          />
          <Space wrap>
            <Checkbox checked={strict} onChange={e => setStrict(e.target.checked)}>
              严格门禁（游戏端 reload 或 r13/r90 冒烟失败则拒绝发布并回滚 world.json）
            </Checkbox>
            <Button type="primary" loading={publishing} onClick={() => void runPublish()}>
              发布并 reload
            </Button>
            <InlineHint>发布 = 校验 → 写 revision → 写 world.json → 游戏端 /__admin/reload → r13/r90 冒烟 → diff</InlineHint>
          </Space>

          {gate && (
            <Alert
              type={gate.ok ? 'success' : 'warning'}
              showIcon
              message={gate.ok ? '发布门禁通过' : '发布门禁未完全通过'}
              description={(
                <div className="mono" style={{ fontSize: 12 }}>
                  <div>reload: {gate.reload?.ok ? `OK ${gate.reload.url ?? ''}` : `FAIL ${gate.reload?.error ?? ''}`}</div>
                  <div>golden before: {gate.golden?.before?.ok ? 'OK' : gate.golden?.before?.skipped ? `SKIP ${gate.golden?.before?.error ?? ''}` : 'FAIL'}</div>
                  <div>golden after: {gate.golden?.after?.ok ? 'OK' : gate.golden?.after?.skipped ? `SKIP ${gate.golden?.after?.error ?? ''}` : 'FAIL'}</div>
                  <div>r13 byte-identical: {gate.golden?.byteIdentical ? 'yes' : 'no'}</div>
                </div>
              )}
            />
          )}

          {diff.length > 0 && (
            <div className="output-box">
              <div style={{ marginBottom: 4 }}>diff {diff.length} 条</div>
              {diff.slice(0, 60).map((d, i) => (
                <div key={`${d.path}-${i}`} style={{ color: d.kind === 'added' ? '#4cc38a' : d.kind === 'removed' ? '#ef6b6b' : '#e0b341' }}>
                  {d.kind} {d.path} {d.kind === 'changed' ? `: ${JSON.stringify(d.before)} → ${JSON.stringify(d.after)}` : ''}
                </div>
              ))}
            </div>
          )}

          <Table
            size="small"
            rowKey="id"
            pagination={{ pageSize: 8 }}
            dataSource={revs}
            columns={[
              { title: 'ver', dataIndex: 'version', width: 60 },
              {
                title: 'revision', dataIndex: 'id', width: 230,
                render: (v: string) => <Space size={4}><span className="mono">{v}</span>{activeRev?.id === v && <Tag color="green">active</Tag>}</Space>,
              },
              { title: '备注', dataIndex: 'note', ellipsis: true },
              { title: '时间', dataIndex: 'createdAt', width: 170, render: (v: string) => <span className="mono">{v.replace('T', ' ').slice(0, 19)}</span> },
              {
                title: '操作', width: 150,
                render: (_v, r) => (
                  <Space size={2}>
                    <Button size="small" type="link" onClick={() => void showDiff(r.id)}>diff</Button>
                    <Button size="small" type="link" danger disabled={activeRev?.id === r.id} onClick={() => rollbackRev(r.id)}>回滚</Button>
                  </Space>
                ),
              },
            ]}
          />
        </Space>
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

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, Result, Typography } from 'antd';

interface State { error: Error | null }

/** 页面级错误边界：单个页面崩溃不再把整个创作台变成白屏。 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[studio] page error', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <Result
          status="error"
          title="这个页面出错了"
          subTitle={this.state.error.message}
          extra={[
            <Button key="retry" type="primary" onClick={() => this.setState({ error: null })}>重试</Button>,
            <Button key="reload" onClick={() => window.location.reload()}>刷新页面</Button>,
          ]}
        >
          <Typography.Paragraph type="secondary" style={{ whiteSpace: 'pre-wrap' }}>
            {this.state.error.stack?.split('\n').slice(0, 6).join('\n')}
          </Typography.Paragraph>
        </Result>
      );
    }
    return this.props.children;
  }
}

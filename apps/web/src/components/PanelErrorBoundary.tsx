import React from 'react';

interface Props {
  panelName: string;
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  errorMessage: string;
}

/**
 * Isolates each dashboard widget inside an Error Boundary so modifying or extending
 * any individual card can never crash the rest of the financial terminal.
 */
export class PanelErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, errorMessage: error?.message || '未知元件錯誤' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="bg-terminal-panel border border-red-500/40 rounded-lg p-3 text-xs font-mono flex flex-col gap-2">
          <div className="text-red-400 font-semibold">⚠ {this.props.panelName} 暫時發生渲染異常（其他面板不受影響）</div>
          <div className="text-terminal-muted break-all text-[11px]">{this.state.errorMessage}</div>
          <button
            onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            className="self-start px-2.5 py-1 rounded bg-slate-800 border border-terminal-border text-white hover:bg-slate-700"
          >
            重新載入此區塊
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

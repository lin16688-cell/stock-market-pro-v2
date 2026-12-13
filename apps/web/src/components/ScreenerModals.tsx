import { useMemo, useState } from 'react';
import { SCREENER_CONDITIONS_CATALOG } from '@/config/runtimeConfig';

interface ConditionsModalProps {
  open: boolean;
  selected: string[];
  logic: 'AND' | 'OR';
  excludeEtf: boolean;
  onChangeSelected: (next: string[]) => void;
  onChangeLogic: (logic: 'AND' | 'OR') => void;
  onChangeExcludeEtf: (v: boolean) => void;
  onRunCustom: () => void;
  onClose: () => void;
}

export function ScreenerConditionsModal({
  open,
  selected,
  logic,
  excludeEtf,
  onChangeSelected,
  onChangeLogic,
  onChangeExcludeEtf,
  onRunCustom,
  onClose,
}: ConditionsModalProps) {
  const [filterText, setFilterText] = useState('');

  const grouped = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    const map = new Map<string, typeof SCREENER_CONDITIONS_CATALOG>();
    for (const item of SCREENER_CONDITIONS_CATALOG) {
      if (q && !item.label.toLowerCase().includes(q) && !item.group.toLowerCase().includes(q) && !item.id.includes(q)) {
        continue;
      }
      const list = map.get(item.group) || [];
      list.push(item);
      map.set(item.group, list);
    }
    return Array.from(map.entries());
  }, [filterText]);

  if (!open) return null;

  const selectedSet = new Set(selected);
  const toggleId = (id: string) => {
    if (selectedSet.has(id)) onChangeSelected(selected.filter((x) => x !== id));
    else onChangeSelected([...selected, id]);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-3" onClick={onClose}>
      <div
        className="w-full max-w-3xl max-h-[86vh] bg-terminal-panel border border-terminal-border rounded-lg p-4 shadow-2xl flex flex-col gap-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-terminal-border pb-2">
          <div>
            <h3 className="text-sm font-bold text-white">自訂智慧選股條件（完整 60 項指標條件）</h3>
            <p className="text-[11px] text-terminal-muted">已勾選 {selected.length} 項 · 支援 AND / OR 邏輯與排除 ETF</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <div className="flex bg-terminal-bg border border-terminal-border rounded p-0.5">
              {(['AND', 'OR'] as const).map((l) => (
                <button
                  key={l}
                  onClick={() => onChangeLogic(l)}
                  className={`px-2 py-0.5 rounded text-[11px] font-mono ${
                    logic === l ? 'bg-blue-600 text-white font-bold' : 'text-terminal-muted'
                  }`}
                >
                  {l === 'AND' ? '全部符合 (AND)' : '任一符合 (OR)'}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1 text-[11px] text-terminal-text cursor-pointer px-1.5">
              <input type="checkbox" checked={excludeEtf} onChange={(e) => onChangeExcludeEtf(e.target.checked)} />
              排除 ETF
            </label>
            <button
              onClick={() => onChangeSelected([])}
              className="px-2 py-1 rounded bg-slate-800 text-terminal-muted hover:text-white text-[11px]"
            >
              清空
            </button>
            <button
              onClick={() => {
                onClose();
                onRunCustom();
              }}
              className="px-3 py-1 rounded bg-amber-600 text-white font-semibold hover:bg-amber-500 text-[11px]"
            >
              套用並掃描 ({selected.length})
            </button>
          </div>
        </div>

        <input
          type="text"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
          placeholder="快速篩選 60 項條件名稱或指標群組..."
          className="bg-terminal-bg border border-terminal-border rounded px-2.5 py-1 text-xs text-white focus:outline-none focus:border-blue-500"
        />

        <div className="flex-1 overflow-y-auto space-y-3 pr-1">
          {grouped.map(([groupName, items]) => (
            <div key={groupName} className="bg-terminal-bg/60 border border-terminal-border/70 rounded p-2">
              <div className="text-[11px] font-bold text-sky-300 mb-1.5">
                {groupName} ({items.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-1.5">
                {items.map((cond) => {
                  const checked = selectedSet.has(cond.id);
                  return (
                    <button
                      key={cond.id}
                      onClick={() => toggleId(cond.id)}
                      className={`text-left px-2 py-1 rounded border text-[11px] transition-colors flex items-center justify-between ${
                        checked
                          ? cond.side === 'bear'
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200'
                            : 'bg-red-500/20 border-red-400 text-red-200'
                          : 'bg-terminal-panel border-terminal-border text-terminal-text hover:border-slate-500'
                      }`}
                    >
                      <span className="truncate">{cond.label}</span>
                      <span className="text-[10px] ml-1 opacity-75">{checked ? '✓' : '+'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface BacktestCalendarProps {
  value: string;
  testedDates: string[];
  onChange: (dateStr: string) => void;
}

/** Compact Backtest Date Picker with quick -1/-3/-5/-10/-20 trading day shortcuts and tested-date dots. */
export function BacktestCalendarControl({ value, testedDates, onChange }: BacktestCalendarProps) {
  const [open, setOpen] = useState(false);
  const testedSet = useMemo(() => new Set(testedDates), [testedDates]);

  const shiftTradingDays = (daysBack: number) => {
    const d = new Date();
    let remaining = daysBack;
    while (remaining > 0) {
      d.setDate(d.getDate() - 1);
      const wd = d.getDay();
      if (wd !== 0 && wd !== 6) remaining--;
    }
    onChange(d.toISOString().slice(0, 10));
    setOpen(false);
  };

  // Generate current month calendar grid (disabling weekends & future dates)
  const refDate = value ? new Date(`${value}T00:00:00`) : new Date();
  const [viewYear, setViewYear] = useState(refDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(refDate.getMonth());
  const todayIso = new Date().toISOString().slice(0, 10);

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const firstDow = new Date(viewYear, viewMonth, 1).getDay();
  const cells: Array<{ day: number | null; iso: string; disabled: boolean; tested: boolean }> = [];
  for (let i = 0; i < firstDow; i++) cells.push({ day: null, iso: '', disabled: true, tested: false });
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(viewYear, viewMonth, d);
    const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const wd = dt.getDay();
    cells.push({
      day: d,
      iso,
      disabled: wd === 0 || wd === 6 || iso > todayIso,
      tested: testedSet.has(iso),
    });
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="px-2 py-0.5 rounded bg-terminal-bg border border-terminal-border text-[11px] font-mono text-white hover:border-blue-500"
      >
        📅 {value || '最新盤面'}
      </button>
      {open && (
        <div className="absolute right-0 mt-1 z-50 w-64 bg-terminal-panel border border-terminal-border rounded-lg p-2.5 shadow-2xl text-[11px] font-mono space-y-2">
          <div className="flex items-center justify-between">
            <button
              onClick={() => {
                if (viewMonth === 0) {
                  setViewYear(viewYear - 1);
                  setViewMonth(11);
                } else setViewMonth(viewMonth - 1);
              }}
              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700"
            >
              ‹
            </button>
            <span className="font-bold text-white">
              {viewYear} 年 {viewMonth + 1} 月
            </span>
            <button
              onClick={() => {
                if (viewMonth === 11) {
                  setViewYear(viewYear + 1);
                  setViewMonth(0);
                } else setViewMonth(viewMonth + 1);
              }}
              className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700"
            >
              ›
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {[1, 3, 5, 10, 20].map((n) => (
              <button
                key={n}
                onClick={() => shiftTradingDays(n)}
                className="px-1.5 py-0.5 rounded bg-slate-800 text-sky-300 hover:bg-slate-700 text-[10px]"
              >
                前{n}日
              </button>
            ))}
            <button
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] ml-auto"
            >
              最新
            </button>
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center text-[10px]">
            {['日', '一', '二', '三', '四', '五', '六'].map((w) => (
              <div key={w} className="text-terminal-muted py-0.5">
                {w}
              </div>
            ))}
            {cells.map((c, idx) =>
              c.day === null ? (
                <div key={idx} />
              ) : (
                <button
                  key={c.iso}
                  disabled={c.disabled}
                  onClick={() => {
                    onChange(c.iso);
                    setOpen(false);
                  }}
                  className={`relative py-1 rounded ${
                    value === c.iso
                      ? 'bg-blue-600 text-white font-bold'
                      : c.disabled
                        ? 'text-slate-600 cursor-not-allowed'
                        : 'text-terminal-text hover:bg-slate-800'
                  }`}
                >
                  {c.day}
                  {c.tested && <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-amber-400" />}
                </button>
              ),
            )}
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, Search } from 'lucide-react';

export interface ComboboxOption<T> {
  id: string;
  label: string;
  sublabel?: string;
  meta?: string;
  badge?: string;
  badgeTone?: 'emerald' | 'amber' | 'red' | 'slate';
  keywords?: string;
  data: T;
}

interface ComboboxProps<T> {
  label?: string;
  valueLabel: string;
  placeholder: string;
  searchPlaceholder?: string;
  options: ComboboxOption<T>[];
  onSelect: (option: ComboboxOption<T>) => void;
  onAddNew?: (initialQuery: string) => void;
  addNewLabel?: string;
  emptyText?: string;
  compact?: boolean;
  required?: boolean;
}

export function Combobox<T>({
  label,
  valueLabel,
  placeholder,
  searchPlaceholder = 'Type to search…',
  options,
  onSelect,
  onAddNew,
  addNewLabel = 'Add new',
  emptyText = 'No matches found.',
  compact = false,
  required = false,
}: ComboboxProps<T>) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const triggerId = useId();

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, 60);
    return options
      .filter((opt) =>
        `${opt.label} ${opt.sublabel ?? ''} ${opt.meta ?? ''} ${opt.keywords ?? ''}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, 60);
  }, [options, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const timer = requestAnimationFrame(() => searchInputRef.current?.focus());

    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      cancelAnimationFrame(timer);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [open]);

  function handleSelectOption(opt: ComboboxOption<T>) {
    onSelect(opt);
    setOpen(false);
    setQuery('');
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(filtered.length - 1, prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault();
      const target = filtered[activeIndex];
      if (target) {
        handleSelectOption(target);
      } else if (onAddNew && query.trim()) {
        setOpen(false);
        onAddNew(query.trim());
        setQuery('');
      }
    }
  }

  return (
    <div ref={containerRef} className="relative w-full">
      {label && (
        <label htmlFor={triggerId} className="block text-sm font-medium text-slate-700 mb-1">
          {label} {required && <span className="text-red-600">*</span>}
        </label>
      )}
      <button
        id={triggerId}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        className={`w-full flex items-center justify-between gap-2 text-left rounded-lg border bg-white transition-colors cursor-pointer ${
          compact ? 'px-2.5 py-2 text-sm min-h-[38px]' : 'px-3.5 py-2.5 text-sm min-h-[44px]'
        } ${
          open
            ? 'border-brand-600 ring-2 ring-brand-100'
            : 'border-slate-300 hover:border-slate-400'
        }`}
      >
        <span className={`truncate ${valueLabel ? 'text-slate-900 font-medium' : 'text-slate-400'}`}>
          {valueLabel || placeholder}
        </span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className="absolute left-0 right-0 mt-1.5 z-40 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden min-w-[260px]"
          onKeyDown={handleKeyDown}
        >
          <div className="p-2 border-b border-slate-100 bg-slate-50/80 flex items-center gap-2">
            <Search className="w-4 h-4 text-slate-400 shrink-0 ml-1" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={searchPlaceholder}
              autoComplete="off"
              spellCheck={false}
              className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 py-1.5 outline-none"
            />
          </div>

          <ul id={listId} role="listbox" className="max-h-64 overflow-y-auto py-1 divide-y divide-slate-50">
            {filtered.length === 0 ? (
              <li className="px-3.5 py-4 text-sm text-slate-500 text-center">{emptyText}</li>
            ) : (
              filtered.map((opt, idx) => {
                const isActive = idx === activeIndex;
                const toneClass =
                  opt.badgeTone === 'red'
                    ? 'bg-red-50 text-red-700'
                    : opt.badgeTone === 'amber'
                      ? 'bg-amber-50 text-amber-800'
                      : opt.badgeTone === 'emerald'
                        ? 'bg-emerald-50 text-emerald-800'
                        : 'bg-slate-100 text-slate-700';

                return (
                  <li
                    key={opt.id}
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleSelectOption(opt)}
                    className={`px-3.5 py-2.5 cursor-pointer flex items-center justify-between gap-2 transition-colors ${
                      isActive ? 'bg-brand-50 text-brand-900' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-slate-900 truncate">{opt.label}</div>
                      {opt.sublabel && (
                        <div className="text-xs text-slate-500 truncate mt-0.5">{opt.sublabel}</div>
                      )}
                    </div>
                    <div className="flex flex-col items-end shrink-0 gap-1">
                      {opt.meta && (
                        <span className="text-xs font-semibold tabular-nums text-slate-700">
                          {opt.meta}
                        </span>
                      )}
                      {opt.badge && (
                        <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded ${toneClass}`}>
                          {opt.badge}
                        </span>
                      )}
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          {onAddNew && (
            <button
              type="button"
              onClick={() => {
                const q = query.trim();
                setOpen(false);
                setQuery('');
                onAddNew(q);
              }}
              className="w-full px-3.5 py-2.5 bg-slate-50 hover:bg-brand-50 border-t border-slate-200 flex items-center gap-2 text-sm font-semibold text-brand-700 cursor-pointer transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>
                {addNewLabel}
                {query.trim() ? ` "${query.trim()}"` : ''}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

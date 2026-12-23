import { useMemo, useRef, useState } from 'react';
import type { AriaAttributes } from 'react';
import { Command } from 'cmdk';
import {
  autoUpdate,
  flip,
  FloatingFocusManager,
  FloatingPortal,
  offset,
  shift,
  size,
  useClick,
  useDismiss,
  useFloating,
  useInteractions,
  useRole,
} from '@floating-ui/react';
import {
  CheckIcon,
  ChevronUpDownIcon,
  XMarkIcon,
} from '@heroicons/react/20/solid';

export interface FilterOption {
  /** Optional group heading; options sharing a group render under one heading. */
  group?: string;
  /** Small muted suffix shown right-aligned, e.g. "L1 rollup". */
  hint?: string;
  label: string;
  value: string;
}

interface MultiSelectFilterProps
  extends Pick<
    AriaAttributes,
    'aria-describedby' | 'aria-invalid' | 'aria-required'
  > {
  allowClear?: boolean;
  allowFlip?: boolean;
  appearance?: 'filter' | 'select';
  className?: string;
  disabled?: boolean;
  emptyText?: string;
  id?: string;
  label: string;
  loading?: boolean;
  /** Single-select when false: picking a value replaces the selection and closes. */
  multiple?: boolean;
  onBlur?: () => void;
  onChange: (values: string[]) => void;
  /** Called with the typed search text, for options fetched from the server. */
  onSearchChange?: (search: string) => void;
  options: FilterOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  selected: string[];
  /** False when the options are already filtered by the server. */
  shouldFilter?: boolean;
}

/**
 * Searchable dropdown with type-ahead and removable chips. daisyUI styling for the
 * look, cmdk for the search/filter/keyboard behavior, floating-ui for positioning.
 * Used by the department-balances filter panel for both single (department) and
 * multi (fund/activity/etc.) facets.
 */
export function MultiSelectFilter({
  allowClear = true,
  allowFlip = false,
  appearance = 'filter',
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  'aria-required': required,
  className,
  disabled = false,
  emptyText = 'No matches',
  id,
  label,
  loading = false,
  multiple = true,
  onBlur,
  onChange,
  onSearchChange,
  options,
  placeholder = 'Select…',
  searchable = true,
  searchPlaceholder = 'Search…',
  selected,
  shouldFilter = true,
}: MultiSelectFilterProps) {
  const [open, setOpenState] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const [portalRoot, setPortalRoot] = useState<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  // The search box remounts empty, so the caller's search must start over too.
  const setOpen = (next: boolean) => {
    if (next) {
      // Native modal dialogs make portals outside their top layer inert.
      setPortalRoot(triggerRef.current?.closest('dialog') ?? null);
    }
    setOpenState(next);
    if (!next) {
      onSearchChange?.('');
      onBlur?.();
    }
  };

  const {
    context,
    floatingStyles,
    refs: { setFloating, setReference },
  } = useFloating({
    middleware: [
      offset(4),
      ...(allowFlip ? [flip({ padding: 8 })] : []),
      shift({ padding: 8 }),
      size({
        apply({ availableHeight, elements, rects }) {
          Object.assign(elements.floating.style, {
            '--dropdown-max-height': `${Math.max(0, availableHeight)}px`,
            minWidth: `${rects.reference.width}px`,
          });
        },
        padding: 8,
      }),
    ],
    onOpenChange: setOpen,
    open,
    placement: 'bottom-start',
    strategy: 'fixed',
    whileElementsMounted: autoUpdate,
  });

  const click = useClick(context, { enabled: !disabled });
  const dismiss = useDismiss(context);
  const role = useRole(context, { role: 'dialog' });
  const { getFloatingProps, getReferenceProps } = useInteractions([
    click,
    dismiss,
    role,
  ]);

  const selectedSet = useMemo(() => new Set(selected), [selected]);

  const labelFor = (value: string) =>
    options.find((o) => o.value === value)?.label ?? value;

  const toggle = (value: string) => {
    if (!multiple) {
      onChange(allowClear && selectedSet.has(value) ? [] : [value]);
      setOpen(false);
      return;
    }
    onChange(
      selectedSet.has(value)
        ? selected.filter((v) => v !== value)
        : [...selected, value]
    );
  };

  const remove = (value: string) =>
    onChange(selected.filter((v) => v !== value));

  const groups = useMemo(() => {
    const map = new Map<string, FilterOption[]>();
    for (const opt of options) {
      const key = opt.group ?? '';
      (map.get(key) ?? map.set(key, []).get(key)!).push(opt);
    }
    return [...map.entries()];
  }, [options]);

  const Trigger = appearance === 'select' ? 'button' : 'div';

  return (
    <>
      <Trigger
        {...(appearance === 'select'
          ? { disabled, type: 'button' as const }
          : {})}
        aria-describedby={describedBy}
        aria-disabled={disabled}
        aria-invalid={invalid}
        aria-label={label}
        aria-required={required}
        className={`${
          className ??
          (appearance === 'select'
            ? 'select select-bordered w-full min-w-0 text-left'
            : 'flex min-h-10 w-full min-w-0 max-w-full flex-wrap items-center gap-1 overflow-x-hidden rounded-lg border border-base-300 bg-base-100 px-2 py-1.5 text-sm')
        } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${open ? 'ring-2 ring-primary' : ''}`}
        id={id}
        onBlur={() => {
          if (!open) {
            onBlur?.();
          }
        }}
        ref={(element: HTMLButtonElement | HTMLDivElement | null) => {
          triggerRef.current = element;
          setReference(element);
        }}
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        {...getReferenceProps()}
      >
        {selected.length === 0 ? (
          <span className="text-base-content/70">
            {loading ? 'Loading…' : placeholder}
          </span>
        ) : appearance === 'select' ? (
          <span className="min-w-0 truncate">
            {selected.map(labelFor).join(', ')}
          </span>
        ) : (
          <div className="grid min-w-0 flex-1 gap-1">
            {selected.map((v) => {
              const label = labelFor(v);
              return (
                <div
                  className="flex min-w-0 max-w-full items-center gap-1"
                  key={v}
                >
                  <span className="badge badge-primary badge-soft min-w-0 flex-1 justify-start">
                    <span className="truncate" title={label}>
                      {label}
                    </span>
                  </span>
                  {!disabled && allowClear ? (
                    <button
                      aria-label={`Remove ${label}`}
                      className="flex size-7 shrink-0 items-center justify-center rounded-full text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        remove(v);
                      }}
                      type="button"
                    >
                      <XMarkIcon className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
        {appearance === 'filter' ? (
          <ChevronUpDownIcon className="ml-auto h-4 w-4 shrink-0 text-base-content/70" />
        ) : null}
      </Trigger>

      {open ? (
        <FloatingPortal root={portalRoot ?? undefined}>
          <FloatingFocusManager
            context={context}
            initialFocus={searchable ? inputRef : listRef}
            modal={false}
          >
            <div
              aria-label={`${label} options`}
              className="z-50 overflow-hidden rounded-box border border-base-300 bg-base-100 shadow-lg"
              ref={setFloating}
              style={floatingStyles}
              {...getFloatingProps()}
            >
              {/* Plain case-insensitive substring match; cmdk's default fuzzy
                  matching surfaces too many unrelated codes. */}
              <Command
                className="flex max-h-[min(20rem,var(--dropdown-max-height))] flex-col"
                filter={(value, search) =>
                  value.toLowerCase().includes(search.toLowerCase()) ? 1 : 0
                }
                label={searchable ? `Search ${label}` : `${label} choices`}
                loop
                shouldFilter={searchable && shouldFilter}
              >
                {searchable ? (
                  <div className="shrink-0 border-b border-base-200 p-2">
                    <Command.Input
                      aria-label={`Search ${label}`}
                      className="input input-sm input-bordered w-full"
                      onValueChange={onSearchChange}
                      placeholder={searchPlaceholder}
                      ref={inputRef}
                    />
                  </div>
                ) : null}
                <Command.List
                  className="min-h-0 overflow-y-auto p-1"
                  label={`${label} choices`}
                  ref={listRef}
                  tabIndex={-1}
                >
                  <Command.Empty className="px-2 py-4 text-center text-sm text-base-content/70">
                    {emptyText}
                  </Command.Empty>
                  {groups.map(([group, opts]) => (
                    <Command.Group
                      className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wide [&_[cmdk-group-heading]]:text-base-content/70"
                      heading={group || undefined}
                      key={group || 'default'}
                    >
                      {opts.map((opt) => {
                        const isSelected = selectedSet.has(opt.value);
                        return (
                          <Command.Item
                            className={
                              appearance === 'select'
                                ? 'flex cursor-pointer items-center gap-2 rounded px-3 py-2 text-sm hover:bg-base-200 data-[selected=true]:bg-base-200'
                                : 'flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm data-[selected=true]:bg-base-200'
                            }
                            key={opt.value}
                            onSelect={() => toggle(opt.value)}
                            value={`${opt.value}::${opt.label}`}
                          >
                            {appearance === 'select' ? (
                              <span
                                aria-hidden="true"
                                className={`w-4 shrink-0 text-center ${isSelected ? 'opacity-100' : 'opacity-0'}`}
                              >
                                ✓
                              </span>
                            ) : (
                              <CheckIcon
                                className={`h-4 w-4 shrink-0 text-primary ${isSelected ? 'opacity-100' : 'opacity-0'}`}
                              />
                            )}
                            <span className="truncate">{opt.label}</span>
                            {opt.hint ? (
                              <span className="ml-auto shrink-0 text-xs text-base-content/70">
                                {opt.hint}
                              </span>
                            ) : null}
                          </Command.Item>
                        );
                      })}
                    </Command.Group>
                  ))}
                </Command.List>
              </Command>
            </div>
          </FloatingFocusManager>
        </FloatingPortal>
      ) : null}
    </>
  );
}

'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * The right-click menu.
 *
 * Deliberately short. A context menu earns its place by being *the* list of
 * things that make sense for the object under the pointer, which means the work
 * is in what it leaves out: a star cannot be renamed as a region, a galaxy has
 * no word count, and empty space has neither. Offering every action everywhere
 * and greying most of them out is the usual compromise and it is a bad one —
 * it turns a two-item decision into a twelve-item search.
 *
 * Positioning flips rather than clamps. A menu shoved back inside the viewport
 * ends up under the cursor and the first item gets clicked by the same gesture
 * that opened it; flipping to the other side of the pointer keeps the anchor
 * honest.
 */

export interface MenuItem {
  id: string;
  label: string;
  /** Rendered in the accent colour and separated, for anything destructive. */
  danger?: boolean;
  onSelect: () => void;
}

export function ContextMenu({
  x,
  y,
  items,
  onClose,
}: {
  x: number;
  y: number;
  items: MenuItem[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [placement, setPlacement] = useState({ left: x, top: y });

  // Measured after paint, because the flip depends on how tall the menu turned
  // out to be — which depends on how many items this particular target has.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;

    const { width, height } = element.getBoundingClientRect();
    const margin = 8;

    setPlacement({
      left: x + width + margin > window.innerWidth ? Math.max(margin, x - width) : x,
      top: y + height + margin > window.innerHeight ? Math.max(margin, y - height) : y,
    });
  }, [x, y, items.length]);

  // Any click elsewhere, any scroll, or Escape closes it. `pointerdown` rather
  // than `click` so the menu is gone before the underlying canvas reacts.
  useEffect(() => {
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && ref.current?.contains(event.target)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };

    window.addEventListener('pointerdown', dismiss, true);
    window.addEventListener('wheel', dismiss, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', dismiss, true);
      window.removeEventListener('wheel', dismiss, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  if (items.length === 0) return null;

  return (
    <div
      ref={ref}
      role="menu"
      className="glass fixed z-50 min-w-[11rem] rounded-xl p-1 shadow-2xl"
      style={{ left: placement.left, top: placement.top }}
    >
      {items.map((item, index) => (
        <div key={item.id}>
          {item.danger && index > 0 ? <div className="my-1 h-px bg-line" /> : null}
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              item.onSelect();
              onClose();
            }}
            className={`flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors ${
              item.danger
                ? 'text-danger hover:bg-danger/10'
                : 'text-ink-soft hover:bg-overlay hover:text-ink'
            }`}
          >
            {item.label}
          </button>
        </div>
      ))}
    </div>
  );
}

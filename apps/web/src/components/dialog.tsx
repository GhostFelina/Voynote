'use client';

import { useCallback, useEffect, useRef } from 'react';

/**
 * The modal shell the two creation pickers share.
 *
 * Small on purpose. This is not a dialog *system* — there is no stacking, no
 * portal manager, no animation config — because there are exactly two dialogs
 * in the product and both are "choose a thing, then confirm". A general
 * solution here would be more code than the thing it generalises.
 *
 * What it does do is the part that is easy to get wrong and impossible to
 * notice from the mouse: a dialog that traps focus, returns it where it came
 * from, closes on Escape, and cannot be scrolled past. Every one of those is
 * invisible to most users and the entire experience for the rest.
 */

export function Dialog({
  title,
  onClose,
  children,
  footer,
  /** Wider than the default, for the picker with eleven live tiles in it. */
  wide,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  const panel = useRef<HTMLDivElement | null>(null);
  /**
   * Where focus was when this opened.
   *
   * Captured in a ref during the first render rather than in the effect,
   * because by the time the effect runs the dialog has already mounted and may
   * already have taken focus — at which point `document.activeElement` is the
   * dialog and "restore focus to where it was" restores it to nothing.
   */
  const returnTo = useRef<HTMLElement | null>(
    typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null),
  );

  useEffect(() => {
    const node = panel.current;
    if (!node) return;

    // Focus the first thing that can hold it. Focusing the panel itself would
    // work, but it means a keyboard user's first Tab lands on the *second*
    // control, which reads as one option being silently skipped.
    const focusable = node.querySelector<HTMLElement>(
      'button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    (focusable ?? node).focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const restore = returnTo.current;
    return () => {
      document.body.style.overflow = previousOverflow;
      // Only if it is still in the document — the element that opened the
      // dialog may itself have been removed by whatever the dialog did.
      if (restore?.isConnected) restore.focus();
    };
  }, []);

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        return;
      }

      if (event.key !== 'Tab') return;

      // Focus trap. Without it, Tab walks out of the dialog and into the page
      // behind it, which for a screen reader user means the modal silently
      // stopped being modal.
      const node = panel.current;
      if (!node) return;
      const items = Array.from(
        node.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((item) => item.offsetParent !== null);
      if (items.length === 0) return;

      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;

      if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [onClose],
  );

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-6"
      role="presentation"
    >
      {/* The scrim. A button rather than a div so a pointer-only user and a
          keyboard-only user close it the same way. */}
      <button
        type="button"
        aria-label=""
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-void/80 backdrop-blur-sm"
      />

      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`glass relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-2xl shadow-[0_40px_120px_-30px_rgba(0,0,0,0.95)] ${
          wide ? 'max-w-3xl' : 'max-w-lg'
        }`}
      >
        <header className="flex items-center justify-between border-b border-line px-5 py-4">
          <h2 className="text-[15px] font-medium tracking-[-0.01em] text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-dim transition-colors hover:bg-overlay hover:text-ink"
          >
            <svg viewBox="0 0 20 20" className="h-4 w-4" aria-hidden="true">
              <path
                d="M5 5l10 10M15 5L5 15"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                fill="none"
              />
            </svg>
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">{children}</div>

        {footer ? (
          <footer className="flex items-center justify-end gap-2 border-t border-line px-5 py-4">
            {footer}
          </footer>
        ) : null}
      </div>
    </div>
  );
}

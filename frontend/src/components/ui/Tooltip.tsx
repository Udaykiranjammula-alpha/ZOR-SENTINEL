import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';

type Placement = 'top' | 'right' | 'bottom' | 'left';

const GAP = 6;
const VIEWPORT_PAD = 8;

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, value));
}

function computePosition(triggerRect: DOMRect, tipRect: DOMRect, placement: Placement): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  let resolved = placement;
  if (placement === 'top' && triggerRect.top - GAP - tipRect.height < VIEWPORT_PAD) {
    if (triggerRect.bottom + GAP + tipRect.height <= vh - VIEWPORT_PAD) resolved = 'bottom';
  } else if (placement === 'bottom' && triggerRect.bottom + GAP + tipRect.height > vh - VIEWPORT_PAD) {
    if (triggerRect.top - GAP - tipRect.height >= VIEWPORT_PAD) resolved = 'top';
  } else if (placement === 'right' && triggerRect.right + GAP + tipRect.width > vw - VIEWPORT_PAD) {
    if (triggerRect.left - GAP - tipRect.width >= VIEWPORT_PAD) resolved = 'left';
  } else if (placement === 'left' && triggerRect.left - GAP - tipRect.width < VIEWPORT_PAD) {
    if (triggerRect.right + GAP + tipRect.width <= vw - VIEWPORT_PAD) resolved = 'right';
  }

  let top = 0;
  let left = 0;
  if (resolved === 'top') {
    top = triggerRect.top - GAP - tipRect.height;
    left = triggerRect.left + triggerRect.width / 2 - tipRect.width / 2;
  } else if (resolved === 'bottom') {
    top = triggerRect.bottom + GAP;
    left = triggerRect.left + triggerRect.width / 2 - tipRect.width / 2;
  } else if (resolved === 'right') {
    top = triggerRect.top + triggerRect.height / 2 - tipRect.height / 2;
    left = triggerRect.right + GAP;
  } else {
    top = triggerRect.top + triggerRect.height / 2 - tipRect.height / 2;
    left = triggerRect.left - GAP - tipRect.width;
  }

  return {
    top: clamp(top, VIEWPORT_PAD, vh - tipRect.height - VIEWPORT_PAD),
    left: clamp(left, VIEWPORT_PAD, vw - tipRect.width - VIEWPORT_PAD),
  };
}

export function Tooltip({
  content,
  children,
  placement = 'top',
  delayMs = 120,
  className,
}: {
  content: string;
  children: ReactNode;
  placement?: Placement;
  delayMs?: number;
  className?: string;
}) {
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const tipRef = useRef<HTMLSpanElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const tooltipId = useId();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({ top: 0, left: 0, ready: false });

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const showWithDelay = useCallback(() => {
    clearTimer();
    if (!content) return;
    if (delayMs <= 0) {
      setOpen(true);
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setOpen(true);
    }, delayMs);
  }, [clearTimer, content, delayMs]);

  const showImmediate = useCallback(() => {
    clearTimer();
    if (content) setOpen(true);
  }, [clearTimer, content]);

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
    setPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
  }, [clearTimer]);

  const updatePosition = useCallback(() => {
    if (!triggerRef.current || !tipRef.current) return;
    const triggerRect = triggerRef.current.getBoundingClientRect();
    const tipRect = tipRef.current.getBoundingClientRect();
    const next = computePosition(triggerRect, tipRect, placement);
    setPos({ top: next.top, left: next.left, ready: true });
  }, [placement]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, content, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onScrollOrResize = () => updatePosition();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') hide();
    };
    window.addEventListener('scroll', onScrollOrResize, { capture: true, passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('scroll', onScrollOrResize, true);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, updatePosition, hide]);

  useEffect(() => clearTimer, [clearTimer]);

  const describedBy = open && content ? tooltipId : undefined;
  const childEl = isValidElement<{ 'aria-describedby'?: string; className?: string }>(children) ? children : null;
  const childFullWidth = Boolean(childEl?.props.className?.split(/\s+/).includes('w-full'));
  const trigger = childEl
    ? cloneElement(childEl, {
        'aria-describedby':
          [childEl.props['aria-describedby'], describedBy].filter(Boolean).join(' ') || undefined,
      })
    : children;

  return (
    <span
      ref={triggerRef}
      aria-describedby={!childEl ? describedBy : undefined}
      className={clsx('inline-flex', childFullWidth && 'w-full', className)}
      onMouseEnter={showWithDelay}
      onMouseLeave={hide}
      onFocus={showImmediate}
      onBlur={hide}
    >
      {trigger}
      {open &&
        content &&
        createPortal(
          <span
            ref={tipRef}
            id={tooltipId}
            role="tooltip"
            style={{ top: pos.top, left: pos.left, opacity: pos.ready ? 1 : 0 }}
            className="pointer-events-none fixed z-50 max-w-[240px] rounded-control border border-line-strong bg-raised px-2 py-1 text-[11px] font-medium text-ink shadow-pop"
          >
            {content}
          </span>,
          document.body,
        )}
    </span>
  );
}

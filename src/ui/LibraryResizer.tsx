import { useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

const storageKey = 'homeplanner.library-width';
export const libraryPanelId = 'project-library';

interface Widths {
  min: number;
  max: number;
  current: number;
}

interface ResizeGesture {
  pointerId: number;
  target: HTMLDivElement;
  startX: number;
  widths: Widths;
  preferredWidth: number | null;
}

interface LibraryResizerProps {
  layoutRef: RefObject<HTMLDivElement | null>;
  libraryRef: RefObject<HTMLElement | null>;
  hasFloorplan: boolean;
  preferredWidth: number | null;
  onWidthChange: (width: number | null) => void;
}

export function loadLibraryWidth(): number | null {
  try {
    const width = Number(localStorage.getItem(storageKey));
    return Number.isFinite(width) && width > 0 ? width : null;
  } catch {
    return null;
  }
}

function saveLibraryWidth(width: number) {
  try {
    localStorage.setItem(storageKey, String(width));
  } catch {
    // The active layout still works when browser storage is unavailable.
  }
}

function measureWidths(layout: HTMLDivElement, library: HTMLElement): Widths {
  const styles = getComputedStyle(layout);
  const pixels = (variable: string) => Number.parseFloat(styles.getPropertyValue(variable));
  const min = pixels('--library-min-width');
  const reserved = pixels('--library-divider-width') + pixels('--workspace-min-width') + pixels('--inspector-width');
  const max = Math.max(min, Math.min(pixels('--library-max-width'), layout.clientWidth - reserved));
  return { min, max, current: Math.round(library.getBoundingClientRect().width) };
}

function clampWidth(width: number, { min, max }: Widths): number {
  return Math.min(max, Math.max(min, Math.round(width)));
}

export function LibraryResizer({ layoutRef, libraryRef, hasFloorplan, preferredWidth, onWidthChange }: LibraryResizerProps) {
  const [widths, setWidths] = useState<Widths | null>(null);
  const [isResizing, setIsResizing] = useState(false);
  const gesture = useRef<ResizeGesture | null>(null);

  useLayoutEffect(() => {
    const layout = layoutRef.current;
    const library = libraryRef.current;
    if (!layout || !library) return;
    const update = () => setWidths(measureWidths(layout, library));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(layout);
    return () => observer.disconnect();
  }, [layoutRef, libraryRef, hasFloorplan]);

  useLayoutEffect(() => {
    if (!isResizing) return;

    const listeners = new AbortController();
    const options = { signal: listeners.signal };

    function endGesture(pointerId: number): ResizeGesture | null {
      const current = gesture.current;
      if (current?.pointerId !== pointerId) return null;
      gesture.current = null;
      setIsResizing(false);
      return current;
    }

    function cancelGesture(event: PointerEvent) {
      const current = endGesture(event.pointerId);
      if (current) onWidthChange(current.preferredWidth);
    }

    window.addEventListener('pointermove', (event) => {
      const current = gesture.current;
      if (current?.pointerId !== event.pointerId) return;
      const width = clampWidth(current.widths.current + event.clientX - current.startX, current.widths);
      onWidthChange(width === current.widths.current ? current.preferredWidth : width);
    }, options);
    window.addEventListener('pointerup', (event) => {
      const current = endGesture(event.pointerId);
      if (!current) return;
      const layout = layoutRef.current;
      const library = libraryRef.current;
      const limits = layout && library ? measureWidths(layout, library) : current.widths;
      const width = clampWidth(current.widths.current + event.clientX - current.startX, limits);
      if (width === current.widths.current) {
        onWidthChange(current.preferredWidth);
        return;
      }
      onWidthChange(width);
      saveLibraryWidth(width);
    }, options);
    window.addEventListener('pointercancel', cancelGesture, options);
    window.addEventListener('lostpointercapture', (event) => {
      if (event.target === gesture.current?.target) cancelGesture(event);
    }, options);
    return () => listeners.abort();
  }, [isResizing, layoutRef, libraryRef, onWidthChange]);

  return (
    <div
      className={isResizing ? 'library-resizer is-resizing' : 'library-resizer'}
      role="separator"
      tabIndex={0}
      title="拖动调整左侧栏宽度"
      aria-label="调整左侧栏宽度"
      aria-orientation="vertical"
      aria-controls={libraryPanelId}
      aria-valuemin={widths?.min}
      aria-valuemax={widths?.max}
      aria-valuenow={widths ? clampWidth(preferredWidth ?? widths.current, widths) : undefined}
      onPointerDown={(event) => {
        const layout = layoutRef.current;
        const library = libraryRef.current;
        if (!layout || !library || event.button !== 0 || !event.isPrimary) return;
        event.preventDefault();
        event.currentTarget.focus({ preventScroll: true });
        event.currentTarget.setPointerCapture(event.pointerId);
        gesture.current = {
          pointerId: event.pointerId, target: event.currentTarget, startX: event.clientX, preferredWidth,
          widths: measureWidths(layout, library),
        };
        setIsResizing(true);
      }}
      onKeyDown={(event) => {
        const layout = layoutRef.current;
        const library = libraryRef.current;
        if (!layout || !library || gesture.current) return;
        const limits = measureWidths(layout, library);
        const step = event.shiftKey ? 32 : 12;
        let width: number;
        switch (event.key) {
          case 'ArrowLeft': width = limits.current - step; break;
          case 'ArrowRight': width = limits.current + step; break;
          case 'Home': width = limits.min; break;
          case 'End': width = limits.max; break;
          default: return;
        }
        event.preventDefault();
        width = clampWidth(width, limits);
        if (width === limits.current) return;
        onWidthChange(width);
        saveLibraryWidth(width);
      }}
    />
  );
}

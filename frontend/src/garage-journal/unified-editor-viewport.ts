import type { EditorView } from "prosemirror-view";

type VerticalBounds = { top: number; bottom: number };

type WriterViewportOptions = {
  /** The sticky header (or its current element when the toolbar is rerendered). */
  header?: HTMLElement | (() => HTMLElement | null);
  formattingBar?: () => HTMLElement | null;
  scrollContainer?: HTMLElement;
  isSuspended?: () => boolean;
};

const EDIT_SETTLE_MS = 650;
const KEYBOARD_MIN_INSET = 120;

export function unifiedCaretScrollDelta(line: VerticalBounds, visible: VerticalBounds): number {
  if (
    ![line.top, line.bottom, visible.top, visible.bottom].every(Number.isFinite) ||
    visible.bottom <= visible.top ||
    line.bottom < line.top
  ) return 0;

  // Keep the baseline just inside the mobile viewport, not centered on the screen.
  const clearance = Math.min(24, Math.max(12, Math.ceil(line.bottom - line.top)));
  const top = visible.top + 8;
  const bottom = visible.bottom - clearance;
  if (bottom - top < line.bottom - line.top) return 0;
  if (line.bottom > bottom + 1) return Math.ceil(line.bottom - bottom);
  if (line.top < top - 1) return Math.floor(line.top - top);
  return 0;
}

/**
 * Only a real edit arms caret following. Layout updates (autosave, photo decode)
 * and focus alone never initiate scrolling. When desired, use the editor view's
 * handleScrollToSelection prop to suppress ProseMirror's default scroll and let
 * the native browser/this bridge handle caret placement in the writing page.
 */
export function followUnifiedEditorEdits(view: EditorView, options: WriterViewportOptions = {}): () => void {
  const editor = view.dom;
  const doc = editor.ownerDocument;
  const win = doc.defaultView;
  if (!win) return () => {};
  const viewport = win.visualViewport;
  const container = options.scrollContainer;
  const scroller = () => container ?? doc.scrollingElement;
  let frame: number | null = null;
  let editUntil = -Infinity;
  let composing = false;
  let disposed = false;
  let spacer: HTMLDivElement | null = null;
  let baseWidth = win.innerWidth;
  let baseHeight = Math.max(win.innerHeight, viewport?.height ?? 0);

  const clearSpacer = () => {
    spacer?.remove();
    spacer = null;
  };

  const cancel = () => {
    editUntil = -Infinity;
    if (frame !== null) win.cancelAnimationFrame(frame);
    frame = null;
  };

  const geometry = () => {
    const top = viewport?.offsetTop ?? 0;
    const bottom = top + (viewport?.height ?? win.innerHeight);
    const scale = viewport?.scale ?? 1;
    return { top, bottom, scale, width: win.innerWidth, height: win.innerHeight };
  };
  let lastViewport = geometry();
  type Viewport = ReturnType<typeof geometry>;
  const zoomed = (scale: number) => Math.abs(scale - 1) > 0.02;
  const keyboardInset = ({top, bottom, scale, height}: Viewport) => zoomed(scale)
    ? 0
    : Math.max(0, Math.max(baseHeight, height) - (bottom - top));

  const fit = (current: Viewport): VerticalBounds => {
    let {top, bottom} = current;
    if (container) {
      const rect = container.getBoundingClientRect();
      top = Math.max(top, rect.top + container.clientTop);
      bottom = Math.min(bottom, rect.top + container.clientTop + container.clientHeight);
    }
    const header = typeof options.header === "function" ? options.header() : options.header
      ?? editor.closest(".journal-writing-surface")?.querySelector(".journal-writer-header");
    const headerRect = header?.getBoundingClientRect();
    if (headerRect && headerRect.height > 0 && headerRect.top <= top + 8 && headerRect.bottom > top) {
      top = headerRect.bottom;
    }
    const barRect = options.formattingBar?.()?.getBoundingClientRect();
    if (barRect && barRect.height > 0 && barRect.top <= top + 8 && barRect.bottom > top) top = barRect.bottom;
    return {top, bottom};
  };

  const shift = (delta: number, inset: number) => {
    const target = scroller();
    if (delta > 0 && target) {
      const room = Math.max(0, target.scrollHeight - target.clientHeight - (container ? target.scrollTop : win.scrollY));
      if (inset >= KEYBOARD_MIN_INSET && delta > room) {
        // iOS may shrink only the visual viewport, leaving no document scroll
        // range below the final line. This tail is outside the editable surface.
        if (!spacer) {
          spacer = doc.createElement("div");
          spacer.setAttribute("aria-hidden", "true");
          spacer.setAttribute("data-writing-viewport-tail", "");
          Object.assign(spacer.style, {flex: "none", overflowAnchor: "none", pointerEvents: "none"});
          editor.after(spacer);
        }
        const reserve = Math.min(inset, Math.ceil(spacer.getBoundingClientRect().height + delta - room));
        spacer.style.height = reserve + "px";
      }
    }
    if (container) container.scrollBy({top: delta, behavior: "instant"});
    else win.scrollBy({top: delta, behavior: "instant"});
  };

  const measure = () => {
    frame = null;
    if (disposed || win.performance.now() > editUntil || composing || view.composing ||
        view.isDestroyed || !editor.isConnected || !view.hasFocus() ||
        !view.state.selection.empty || options.isSuspended?.()) return;
    const native = doc.getSelection();
    if (!native?.isCollapsed || !editor.contains(native.anchorNode)) return;
    const current = geometry();
    if (zoomed(current.scale)) return;
    let line: VerticalBounds;
    try {
      line = view.coordsAtPos(view.state.selection.head);
    } catch (error) {
      // Selection may have become stale during unmount or a native WebKit edit.
      if (error instanceof RangeError) return;
      throw error;
    }
    const delta = unifiedCaretScrollDelta(line, fit(current));
    if (delta) shift(delta, keyboardInset(current));
  };

  const queue = () => {
    if (!disposed && frame === null && win.performance.now() <= editUntil) {
      frame = win.requestAnimationFrame(measure);
    }
  };

  const viewportChanged = () => {
    const current = geometry();
    const previous = lastViewport;
    lastViewport = current;
    if (baseWidth !== current.width) {
      baseWidth = current.width;
      baseHeight = Math.max(current.height, current.bottom - current.top);
    } else if (!view.hasFocus() && !zoomed(current.scale)) {
      baseHeight = Math.max(current.height, current.bottom - current.top, baseHeight);
    }
    if (zoomed(current.scale)) {
      cancel();
      return;
    }
    if (keyboardInset(current) < KEYBOARD_MIN_INSET) clearSpacer();
    if (previous.top !== current.top || previous.bottom !== current.bottom ||
        previous.width !== current.width || previous.scale !== current.scale) queue();
  };

  const edited = () => {
    if (disposed || composing || view.isDestroyed || !view.hasFocus()) return;
    editUntil = win.performance.now() + EDIT_SETTLE_MS;
    queue();
  };
  const input = (event: Event) => {
    const {inputType, isComposing} = event as InputEvent;
    if (event.target === editor && !isComposing &&
        (/^(insert|delete)/.test(inputType) || inputType === "historyUndo" || inputType === "historyRedo")) edited();
  };
  const keydown = (event: KeyboardEvent) => {
    // Commands handled by ProseMirror can prevent input/beforeinput altogether.
    if (event.target === editor && !event.isComposing && event.keyCode !== 229 &&
        (["Enter", "Backspace", "Delete"].includes(event.key) ||
          ((event.metaKey || event.ctrlKey) && /^[zy]$/i.test(event.key)))) edited();
  };
  const navigationKey = (event: KeyboardEvent) => {
    if (/^(Arrow|Page)|^(End|Home|Escape|Tab)$/.test(event.key) || (event.code === "Space" && event.target !== editor)) cancel();
  };
  const nativeSelectionChanged = () => {
    const native = doc.getSelection();
    if (native && !native.isCollapsed && editor.contains(native.anchorNode)) cancel();
  };
  const compositionStart = () => { composing = true; cancel(); };
  const compositionEnd = (event: CompositionEvent) => {
    composing = false;
    if (event.target === editor) edited();
  };

  const focusout = () => { composing = false; cancel(); };

  editor.addEventListener("beforeinput", input);
  editor.addEventListener("input", input);
  editor.addEventListener("keydown", keydown, true);
  editor.addEventListener("compositionstart", compositionStart);
  editor.addEventListener("compositionend", compositionEnd);
  editor.addEventListener("focusout", focusout);
  doc.addEventListener("selectionchange", nativeSelectionChanged);
  win.addEventListener("keydown", navigationKey, true);
  win.addEventListener("resize", viewportChanged);
  viewport?.addEventListener("resize", viewportChanged);
  viewport?.addEventListener("scroll", viewportChanged);
  // Detect interaction, rather than a scroll event: Safari's native caret
  // panning can itself dispatch scroll while the software keyboard settles.
  const manual = ["pointerdown", "wheel", "touchmove"] as const;
  for (const type of manual) win.addEventListener(type, cancel, {capture: true, passive: true});
  return () => {
    disposed = true;
    cancel();
    clearSpacer();
    for (const type of manual) win.removeEventListener(type, cancel, true);
    viewport?.removeEventListener("resize", viewportChanged);
    viewport?.removeEventListener("scroll", viewportChanged);
    win.removeEventListener("resize", viewportChanged);
    win.removeEventListener("keydown", navigationKey, true);
    doc.removeEventListener("selectionchange", nativeSelectionChanged);
    editor.removeEventListener("focusout", focusout);
    editor.removeEventListener("compositionend", compositionEnd);
    editor.removeEventListener("compositionstart", compositionStart);
    editor.removeEventListener("keydown", keydown, true);
    editor.removeEventListener("input", input);
    editor.removeEventListener("beforeinput", input);
  };
}

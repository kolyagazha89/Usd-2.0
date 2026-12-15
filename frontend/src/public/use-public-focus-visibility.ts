import {useEffect} from 'react';
import {memberFocusScrollDelta} from '../participant/member-focus-geometry';

/** Keyboard focus can land inside the layout viewport but under public chrome.
 * Measure after native focus scrolling and keyboard resize, never on scroll. */
export function usePublicFocusVisibility() {
  useEffect(() => {
    if (typeof window.requestAnimationFrame!=='function') return;
    const viewport = window.visualViewport;
    let frame = 0;
    function cancel() { window.cancelAnimationFrame(frame); }
    function correct() {
      const field = document.activeElement;
      if (!(field instanceof HTMLElement) || !field.matches(':focus-visible') ||
          !field.closest('.usd-live #public-content, .usd-live .u-footer') ||
          field.id==='public-content' || field.closest('[role="dialog"],dialog')) return;
      const top = viewport?.offsetTop ?? 0;
      const bottom = top+(viewport?.height ?? innerHeight);
      const header = document.querySelector('.usd-live .p-public-header')?.getBoundingClientRect();
      const dock = document.querySelector('body > .u-mobile-dock')?.getBoundingClientRect();
      const notice = document.querySelector('.cookie-notice')?.getBoundingClientRect();
      const delta = memberFocusScrollDelta(field.getBoundingClientRect(), {top,bottom},
        header?.height ? header.bottom : top,
        Math.min(dock?.height ? dock.top : bottom, notice?.height ? notice.top : bottom));
      if (Math.abs(delta)>1) window.scrollBy({top:delta,behavior:'instant'});
    }
    function schedule() {
      cancel();
      frame = requestAnimationFrame(() => {frame=requestAnimationFrame(correct)});
    }
    document.addEventListener('focusin',schedule);
    document.addEventListener('pointerdown',cancel,true);
    window.addEventListener('resize',schedule);
    viewport?.addEventListener('resize',schedule);
    return () => {
      cancel();
      document.removeEventListener('focusin',schedule);
      document.removeEventListener('pointerdown',cancel,true);
      window.removeEventListener('resize',schedule);
      viewport?.removeEventListener('resize',schedule);
    };
  },[]);
}

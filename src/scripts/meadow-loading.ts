import { isPhoneClass, onQuality, qualityProfile, showStill } from '../three/quality';
import { holdPageMotion } from './motion';
import type { mountMeadow } from './meadow';

export function loadMeadowsNearView(onMount: (scenes: ReturnType<typeof mountMeadow>[]) => void) {
  const canvases = Array.from(document.querySelectorAll<HTMLCanvasElement>('[data-meadow]'));
  if (!canvases.length) return;

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let active = true;
  let near = typeof IntersectionObserver === 'undefined';
  let loading = false;

  const load = () => {
    if (!active || !near || loading || motion.matches || qualityProfile().tier === 'off') return;
    loading = true;
    void import('./meadow')
      .then(({ mountMeadow }) => {
        if (!active) return;
        if (motion.matches || qualityProfile().tier === 'off') {
          loading = false;
          return;
        }
        onMount(canvases.map(mountMeadow));
        stopWatching();
      })
      .catch((error) => {
        if (active) console.warn('Unable to load the meadow scenes', error);
        stopWatching();
      });
  };

  const lookahead = Math.round(window.innerHeight * (isPhoneClass() ? 1.75 : 2.75));
  const observer = near ? null : new IntersectionObserver((entries, watcher) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    near = true;
    watcher.disconnect();
    load();
  }, { rootMargin: `${lookahead}px 0px` });
  const stopQuality = onQuality(load);
  const stopWatching = () => {
    active = false;
    observer?.disconnect();
    stopQuality();
    motion.removeEventListener('change', load);
  };

  motion.addEventListener('change', load);
  for (const canvas of canvases) {
    showStill(canvas);
    observer?.observe(canvas.closest('[data-passage]') ?? canvas);
  }
  holdPageMotion(stopWatching);
  load();
}

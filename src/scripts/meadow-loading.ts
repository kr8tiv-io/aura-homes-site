import { isPhoneClass, onQuality, qualityProfile, showStill } from '../three/quality';
import { holdPageMotion } from './motion';
import type { mountMeadow } from './meadow';

export function loadMeadowsNearView(onMount: (scenes: ReturnType<typeof mountMeadow>[]) => void) {
  const canvases = Array.from(document.querySelectorAll<HTMLCanvasElement>('[data-meadow]'));
  if (!canvases.length) return;

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let active = true;
  let near = typeof IntersectionObserver === 'undefined' ? canvases[0] : undefined;
  let loading = false;

  const load = () => {
    if (!active || !near || loading || motion.matches || qualityProfile().tier === 'off') return;
    loading = true;
    const canvas = near;
    const lighting = import('../three/passage-lighting').then(({ warmPassageLighting }) => {
      if (active && !motion.matches && qualityProfile().tier !== 'off') {
        holdPageMotion(warmPassageLighting(canvas));
      }
    });
    void Promise.all([lighting, import('./meadow')])
      .then(([, { mountMeadow }]) => {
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
    const middle = window.innerHeight / 2;
    let distance = Infinity;
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const box = entry.boundingClientRect;
      const delta = Math.abs(box.top + box.height / 2 - middle);
      if (delta >= distance) continue;
      distance = delta;
      near = entry.target instanceof HTMLCanvasElement
        ? entry.target
        : entry.target.querySelector<HTMLCanvasElement>('[data-meadow]') ?? undefined;
    }
    if (!near) return;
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

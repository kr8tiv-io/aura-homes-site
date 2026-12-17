export const PASSAGE_HDR = {
  grass: '/hdri/evening_meadow_1k.hdr',
  far: '/hdri/qwantani_dusk_2_puresky_1k.hdr',
  slope: '/hdri/alps_field_1k.hdr',
  snow: '/hdri/snowy_field_1k.hdr',
  glass: '/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr',
  steam: '/hdri/qwantani_dusk_2_puresky_1k.hdr',
} as const;

type SceneKey = keyof typeof PASSAGE_HDR;

export function sceneKey(canvas: HTMLCanvasElement): SceneKey {
  const key = canvas.dataset.scene;
  return key && Object.hasOwn(PASSAGE_HDR, key) ? key as SceneKey : 'grass';
}

let warmed: { url: string; bytes: Promise<ArrayBuffer> } | undefined;

/** Fetch one nearby passage's original HDR while its Three.js modules are on the wire. */
export function warmPassageLighting(canvas: HTMLCanvasElement): () => void {
  const url = PASSAGE_HDR[sceneKey(canvas)];
  const bytes = fetch(url, { priority: 'high' }).then((response) => {
    if (!response.ok) throw new Error(`Unable to preload ${url}`);
    return response.arrayBuffer();
  });
  void bytes.catch(() => undefined);
  const load = { url, bytes };
  warmed = load;
  return () => {
    if (warmed === load) warmed = undefined;
  };
}

export function warmedLighting(url: string): Promise<ArrayBuffer> | undefined {
  return warmed?.url === url ? warmed.bytes : undefined;
}

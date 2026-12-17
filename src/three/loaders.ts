/*
  One loader for the whole site. Draco, KTX2, and Meshopt share a
  LoadingManager, and a URL is fetched only once.
  Call configureRenderer(renderer) before the first KTX2 model.
*/
import * as THREE from 'three';
import type { GLTF, GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { warmedLighting } from './passage-lighting';

const loadingManager = new THREE.LoadingManager();

const ktx2Loader = new KTX2Loader(loadingManager);
ktx2Loader.setTranscoderPath('/decoders/basis/');

/** RGBELoader is the old name. three now reads .hdr files with HDRLoader. */
const hdrLoader = new HDRLoader(loadingManager);

const modelCache = new Map<string, Promise<GLTF>>();
let modelLoader: Promise<GLTFLoader> | undefined;
const envCache = new Map<string, Promise<THREE.Texture>>();
let environmentGeneration = 0;

let pmrem: THREE.PMREMGenerator | null = null;
let pmremRenderer: THREE.WebGLRenderer | null = null;

function environmentGenerator(renderer: THREE.WebGLRenderer): THREE.PMREMGenerator {
  if (pmrem && pmremRenderer === renderer) return pmrem;
  pmrem?.dispose();
  pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  pmremRenderer = renderer;
  return pmrem;
}

let boundRenderer: THREE.WebGLRenderer | null = null;
let markKtx2Ready: () => void = () => {};
const ktx2Ready = new Promise<void>((resolve) => {
  markKtx2Ready = resolve;
});

/** Resolves once the live renderer has told KTX2 which formats it can use. */
export function whenKtx2(): Promise<void> {
  return ktx2Ready;
}

/** Tell the KTX2 transcoder which GPU formats this renderer can use. */
export function configureRenderer(renderer: THREE.WebGLRenderer): void {
  if (boundRenderer !== renderer) {
    ktx2Loader.detectSupport(renderer);
    boundRenderer = renderer;
  }
  markKtx2Ready();
}

/** Start the existing Basis downloads while the scene's textures are loading. */
export function warmTextureDecoder(): void {
  void ktx2Loader.init().catch(() => undefined);
}

export function loadModel(url: string): Promise<GLTF> {
  const cached = modelCache.get(url);
  if (cached) return cached;
  // Transfer the model while its parser loads and the renderer picks texture formats.
  loadingManager.itemStart(url);
  const bytes = new THREE.FileLoader(loadingManager).setResponseType('arraybuffer').loadAsync(url);
  modelLoader ??= import('./model-loader')
    .then(({ createModelLoader }) => createModelLoader(loadingManager, ktx2Loader))
    .catch((error) => {
      modelLoader = undefined;
      throw error;
    });
  const pending = Promise.all([modelLoader, ktx2Ready, bytes])
    .then(([loader, , data]) => loader.parseAsync(data, THREE.LoaderUtils.extractUrlBase(url)))
    .catch((error) => {
      loadingManager.itemError(url);
      throw error;
    })
    .finally(() => loadingManager.itemEnd(url));
  modelCache.set(url, pending);
  pending.catch(() => {
    if (modelCache.get(url) === pending) modelCache.delete(url);
  });
  return pending;
}

export function loadHdrTexture(url: string): Promise<THREE.DataTexture> {
  const warmed = warmedLighting(url);
  if (!warmed) return hdrLoader.loadAsync(url);
  return warmed.then((bytes) => hdrLoader.createDataTexture(bytes)).catch(() => hdrLoader.loadAsync(url));
}

/**
 * Load an equirectangular HDR once and return a PMREM environment map.
 * The same URL always resolves to the same texture for the life of the renderer.
 */
export function loadEnvironment(renderer: THREE.WebGLRenderer, url: string): Promise<THREE.Texture> {
  const cached = envCache.get(url);
  if (cached) return cached;
  const generation = environmentGeneration;
  const pending = loadHdrTexture(url).then((hdr) => {
    try {
      if (generation !== environmentGeneration) throw new Error('The environment renderer was released');
      return environmentGenerator(renderer).fromEquirectangular(hdr).texture;
    } finally {
      hdr.dispose();
    }
  });
  envCache.set(url, pending);
  pending.catch(() => {
    if (envCache.get(url) === pending) envCache.delete(url);
  });
  return pending;
}

/** Drop cached environment maps when the shared renderer goes away. */
export function releaseEnvironment(): void {
  environmentGeneration += 1;
  for (const pending of envCache.values()) {
    pending.then((texture) => texture.dispose()).catch(() => {});
  }
  envCache.clear();
  pmrem?.dispose();
  pmrem = null;
  pmremRenderer = null;
}

export { hdrLoader, ktx2Loader, loadingManager };

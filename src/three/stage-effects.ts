import * as THREE from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  NoiseEffect,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
  type Pass,
} from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { TinySunFlareEffect } from './meadow-v1/flare';
import { qualityProfile } from './quality';
import type { StageTone, StageView } from './stage';

declare module 'n8ao' {
  export class N8AOPostPass extends Pass {
    constructor(scene: THREE.Scene, camera: THREE.Camera, width?: number, height?: number);
    configuration: {
      halfRes: boolean;
      aoRadius: number;
      intensity: number;
      gammaCorrection: boolean;
    };
    setQualityMode(mode: 'Performance' | 'Low' | 'Medium' | 'High' | 'Ultra'): void;
  }
}

type Composer = EffectComposer & { depthRenderTarget: THREE.WebGLRenderTarget | null };

export type GodraysConstructor = new (
  light: THREE.DirectionalLight,
  camera: THREE.PerspectiveCamera,
  params?: { density?: number; maxDensity?: number; color?: THREE.Color; raymarchSteps?: number; gammaCorrection?: boolean; resolutionScale?: number },
) => Pass;

function fitComposer(composer: EffectComposer, width: number, height: number) {
  composer.inputBuffer.setSize(width, height);
  composer.outputBuffer.setSize(width, height);
  (composer as Composer).depthRenderTarget?.setSize(width, height);
  for (const pass of composer.passes) pass.setSize(width, height);
}

export function createSceneComposer(
  renderer: THREE.WebGLRenderer,
  view: StageView,
  godraysCtor: GodraysConstructor | null,
) {
  const camera = view.camera;
  const composer = new EffectComposer(renderer, {
    depthBuffer: true,
    stencilBuffer: true,
    // Half float so the evening sky and the sun disc reach AgX. An 8-bit buffer
    // clamps that whole dome to white, and AgX then paints it one gray.
    frameBufferType: THREE.HalfFloatType,
  });
  /* setSize would resize the shared canvas. Fit the buffers only. */
  composer.autoRenderToScreen = false;

  const profile = qualityProfile();
  const tone = new ToneMappingEffect({
    mode: view.tone === 'neutral' ? ToneMappingMode.NEUTRAL : ToneMappingMode.AGX,
  });
  const noise = new NoiseEffect({ premultiply: true });
  noise.blendMode.opacity.value = 0.025;
  const vignette = new VignetteEffect({ offset: 0.2, darkness: 0.25 });
  const smaa = new SMAAEffect();
  const effects = [tone, smaa, vignette, noise];
  // Bloom is per view. A partial stage (the builder) does not ask for it.
  // Turning it on from the tier alone leaves that scissored rect clear on
  // SwiftShader, which is the headless stand-in for a desktop GPU.
  if (profile.bloom && view.bloom) {
    effects.unshift(
      new BloomEffect({
        mipmapBlur: true,
        luminanceThreshold: view.bloom.threshold,
        intensity: view.bloom.intensity,
      }),
    );
  }
  if (view.flare && profile.tier === 'high' && camera instanceof THREE.PerspectiveCamera && view.godrays) {
    effects.push(new TinySunFlareEffect(view.godrays.position, camera));
  }
  const effect = new EffectPass(camera, ...effects);
  effect.renderToScreen = true;

  const renderPass = new RenderPass(view.scene, camera);
  renderPass.renderToScreen = false;
  composer.addPass(renderPass);

  if (view.ao && profile.ao) {
    const ao = new N8AOPostPass(view.scene, camera, 2, 2);
    ao.configuration.gammaCorrection = false;
    ao.setQualityMode('Performance');
    ao.configuration.halfRes = profile.aoHalfRes;
    ao.configuration.aoRadius = 1.5;
    ao.configuration.intensity = 2.5;
    ao.renderToScreen = false;
    composer.addPass(ao);
  }

  if (
    view.godrays &&
    godraysCtor &&
    (profile.tier === 'high' || profile.tier === 'ultra') &&
    camera instanceof THREE.PerspectiveCamera
  ) {
    const rays = new godraysCtor(view.godrays, camera, {
      density: 1 / 96,
      maxDensity: 0.32,
      color: new THREE.Color('#ffb56a'),
      raymarchSteps: 36,
      gammaCorrection: false,
      resolutionScale: 0.5,
    });
    rays.renderToScreen = false;
    composer.addPass(rays);
  }

  composer.addPass(effect);
  return {
    fit(width: number, height: number) {
      fitComposer(composer, width, height);
    },
    setTone(mode: StageTone | undefined) {
      tone.mode = mode === 'neutral' ? ToneMappingMode.NEUTRAL : ToneMappingMode.AGX;
    },
    render(delta: number) {
      composer.render(delta);
    },
    dispose() {
      composer.dispose();
    },
  };
}

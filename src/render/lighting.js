// Lighting and post-processing: a small procedural environment (cool sky, warm ground glow) for
// image-based ambient and reflections, a warm key light with soft shadows, a cool rim/fill light,
// distance fog, ACES tone mapping and bloom tuned so only real light sources glow.
import * as pc from 'playcanvas';
import { col } from './mats.js';

const envCache = new Map();
const ENV = { // [zenith, horizon, ground, warm glow]
  warm: ['#0A1030', '#3A4470', '#3A2A20', '#FFB46A'],
  violet: ['#0C0620', '#3E2E70', '#24182E', '#B98CFF'],
  cold: ['#0A1A34', '#5A7AA8', '#3C4C60', '#BFE6FF'],
  void: ['#020108', '#241A48', '#05030C', '#9A6BFF'],
  crystal: ['#06102A', '#2E4C80', '#1C2430', '#7FE0F0'],
};

function envFor(device, kind) {
  if (envCache.has(kind)) return envCache.get(kind);
  const [zen, hor, gnd, glow] = ENV[kind] ?? ENV.warm;
  const N = 64;
  // cubemap faces +x, -x, +y, -y, +z, -z
  const faces = [0, 1, 2, 3, 4, 5].map((f) => {
    const c = document.createElement('canvas'); c.width = c.height = N;
    const ctx = c.getContext('2d');
    if (f === 2) { ctx.fillStyle = zen; ctx.fillRect(0, 0, N, N); }
    else if (f === 3) { ctx.fillStyle = gnd; ctx.fillRect(0, 0, N, N); }
    else {
      const g = ctx.createLinearGradient(0, 0, 0, N);
      g.addColorStop(0, zen); g.addColorStop(0.45, hor); g.addColorStop(0.55, hor); g.addColorStop(1, gnd);
      ctx.fillStyle = g; ctx.fillRect(0, 0, N, N);
      if (f === 1 || f === 5) { // warm glow low on two sides (torch light bouncing around the hall)
        const r = ctx.createRadialGradient(N * 0.5, N * 0.62, 0, N * 0.5, N * 0.62, N * 0.6);
        r.addColorStop(0, glow); r.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.globalAlpha = 0.55; ctx.fillStyle = r; ctx.fillRect(0, 0, N, N); ctx.globalAlpha = 1;
      }
    }
    return c;
  });
  const cube = new pc.Texture(device, { name: 'env-' + kind, cubemap: true, width: N, height: N, format: pc.PIXELFORMAT_SRGBA8, mipmaps: false });
  cube.setSource(faces);
  const source = pc.EnvLighting.generateLightingSource(cube, { size: 64 });
  const atlas = pc.EnvLighting.generateAtlas(source, { size: 256, numReflectionSamples: 256, numAmbientSamples: 512 });
  const sky = pc.EnvLighting.generateSkyboxCubemap(cube, 64);
  const out = { atlas, sky };
  envCache.set(kind, out);
  return out;
}

/** look = LOOK[theme] from arena3d; Q = settings.quality entry */
export function setupLighting(app, camera, look, Q, highQuality) {
  const scene = app.scene;
  const env = envFor(app.graphicsDevice, look.amb);
  scene.envAtlas = env.atlas;
  scene.skybox = env.sky;
  scene.skyboxIntensity = 0.7;
  scene.exposure = 1.0;
  scene.ambientLight = new pc.Color(0, 0, 0);
  scene.fog.type = pc.FOG_LINEAR;
  scene.fog.color = col(look.fog);
  scene.fog.start = 34; scene.fog.end = 90;

  const key = new pc.Entity('Key Light');
  key.addComponent('light', {
    type: 'directional', color: col(look.key), intensity: 1.35, castShadows: true,
    shadowDistance: 48, shadowResolution: Q.shadowRes ?? 2048, shadowType: highQuality ? pc.SHADOW_PCF5_32F : pc.SHADOW_PCF3_32F,
    shadowBias: 0.25, normalOffsetBias: 0.06, shadowIntensity: 0.85,
  });
  key.setEulerAngles(52, -38, 0);
  app.root.addChild(key);
  const fill = new pc.Entity('Fill Light');
  fill.addComponent('light', { type: 'directional', color: col(look.fill), intensity: 0.55, castShadows: false });
  fill.setEulerAngles(40, 150, 0);
  app.root.addChild(fill);

  camera.camera.clearColor = col(look.sky);
  camera.camera.toneMapping = pc.TONEMAP_ACES2;
  camera.camera.gammaCorrection = pc.GAMMA_SRGB;
  let frame = null;
  if (Q.bloom) try {
    frame = new pc.CameraFrame(app, camera.camera);
    frame.rendering.samples = Q.samples;
    frame.rendering.toneMapping = pc.TONEMAP_ACES2;
    frame.bloom.intensity = 0.022;
    frame.bloom.threshold = 1.25;   // only emissive light sources (flames, portals, spells) bloom
    frame.bloom.blurLevel = 6;
    frame.vignette.intensity = 0.35; frame.vignette.inner = 0.55; frame.vignette.outer = 1.25; frame.vignette.curvature = 0.6;
    if (highQuality) { frame.ssao.type = 'lighting'; frame.ssao.radius = 0.9; frame.ssao.intensity = 0.45; frame.ssao.samples = 10; frame.ssao.blurEnabled = true; }
    frame.update();
  } catch (err) { console.warn('Post effects unavailable', err); frame = null; }
  return {
    frame,
    destroy() { frame?.destroy(); frame = null; key.destroy(); fill.destroy(); },
  };
}

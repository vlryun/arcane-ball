// PBR material helper (metalness workflow), shared by the arena and the wizards.
import * as pc from 'playcanvas';

export const col = (hex) => new pc.Color().fromString(hex);

/**
 * pbr({ color, map, normal, glossMap, gloss, metal, emissive, emissiveMap, glow, opacity, opacityMap,
 *       additive, unlit, twoSided, bump })
 */
export function pbr(o = {}) {
  const m = new pc.StandardMaterial();
  m.useMetalness = true;
  m.diffuse = col(o.color ?? '#FFFFFF');
  if (o.map) m.diffuseMap = o.map;
  if (o.normal) { m.normalMap = o.normal; m.bumpiness = o.bump ?? 1; }
  m.gloss = o.gloss ?? 0.35;
  if (o.glossMap) m.glossMap = o.glossMap;
  m.metalness = o.metal ?? 0;
  if (o.emissive) { m.emissive = col(o.emissive); m.emissiveIntensity = o.glow ?? 1; }
  if (o.emissiveMap) m.emissiveMap = o.emissiveMap;
  if (o.unlit) m.useLighting = false;
  if (o.twoSided) { m.cull = pc.CULLFACE_NONE; m.twoSidedLighting = true; }
  if (o.opacity !== undefined || o.opacityMap) {
    m.opacity = o.opacity ?? 1;
    if (o.opacityMap) { m.opacityMap = o.opacityMap; m.opacityMapChannel = 'r'; }
    m.blendType = o.additive ? pc.BLEND_ADDITIVE : pc.BLEND_NORMAL;
    m.depthWrite = false;
  } else if (o.additive) { m.blendType = pc.BLEND_ADDITIVE; m.depthWrite = false; }
  if (o.fog === false) m.useFog = false;
  m.update();
  return m;
}

/**
 * One more test for the engine's temporal anti-aliasing (0.8.91). It drops history that was much NEARER than what is there now, but ground sliding out from under the car's tail is about as far away as
 * the tail itself, so the car's red still smears over it. The motion vectors tell them apart: if the place a pixel came from now moves very differently, that history belongs to the other thing.
 *
 * `install` before `Engine.create`, call what it returns after. If a later engine changes this shader, its own version is used untouched. Belongs in the engine's taa.wgsl; delete this file once it is there.
 */
const AT = '  let past = squash(';
const TEST = `  let here = vel * vec2<f32>(dims);
  let there = textureLoad(velTex, clamp(vec2<i32>(uv * vec2<f32>(dims)), vec2<i32>(0), dims - vec2<i32>(1)), 0).xy * vec2<f32>(dims);
  if (distance(here, there) > max(3.0, 0.6 * length(here))) {
    var blur = vec3<f32>(0.0);
    for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) { blur += squash(textureLoad(curTex, clamp(p + vec2<i32>(x, y), vec2<i32>(0), dims - vec2<i32>(1)), 0).rgb); } }
    return vec4<f32>(unsquash(blur / 9.0), depth);
  }
`;
export function install(): () => void {
  const P = GPUDevice.prototype, make = P.createShaderModule;
  P.createShaderModule = function (d: GPUShaderModuleDescriptor) {
    if (d.label !== 'taa' || new URLSearchParams(location.search).has('plaintaa')) return make.call(this, d);
    if (d.code.split(AT).length !== 2 || !d.code.includes('let vel = ')) { console.info('The engine\'s anti-aliasing shader has changed; using it as it is.'); return make.call(this, d); }
    return make.call(this, { ...d, code: d.code.replace(AT, () => TEST + AT) });
  };
  return () => { P.createShaderModule = make; };
}

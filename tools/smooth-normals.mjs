/**
 * 同じ位置にある頂点の法線をならす（UV の継ぎ目で法線が割れて「ひび」に見えるのを防ぐ）
 *
 *   node tools/smooth-normals.mjs IN.glb OUT.glb
 */
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const [input, output] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const document = await io.read(input);
const root = document.getRoot();

let changed = 0;
for (const mesh of root.listMeshes()) {
  for (const prim of mesh.listPrimitives()) {
    const position = prim.getAttribute('POSITION');
    const normal = prim.getAttribute('NORMAL');
    if (!position || !normal) continue;
    const count = position.getCount();
    const groups = new Map();
    const key = (i) => {
      const p = position.getElement(i, []);
      return `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)},${Math.round(p[2] * 1e4)}`;
    };
    for (let i = 0; i < count; i += 1) {
      const k = key(i);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(i);
    }
    const out = new Float32Array(count * 3);
    for (let i = 0; i < count; i += 1) {
      const members = groups.get(key(i));
      let x = 0;
      let y = 0;
      let z = 0;
      for (const j of members) {
        const n = normal.getElement(j, []);
        x += n[0];
        y += n[1];
        z += n[2];
      }
      const len = Math.hypot(x, y, z) || 1;
      out[i * 3] = x / len;
      out[i * 3 + 1] = y / len;
      out[i * 3 + 2] = z / len;
    }
    normal.setArray(out);
    changed += count;
  }
}

await io.write(output, document);
console.log(`smoothed ${changed} normals → ${output}`);

import * as THREE from 'three';
/* ---------- 3D value noise (seamless on the sphere, no seam) ---------- */
function hash(x, y, z) { let h = x * 374761393 + y * 668265263 + z * 2147483647; h = (h ^ (h >>> 13)) * 1274126177; h ^= h >>> 16; return (h >>> 0) / 4294967295; }
const sm = t => t * t * (3 - 2 * t);
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = sm(x - xi), yf = sm(y - yi), zf = sm(z - zi);
  const l = (a, b, t) => a + (b - a) * t;
  const c = (i, j, k) => hash(xi + i, yi + j, zi + k);
  return l(l(l(c(0,0,0), c(1,0,0), xf), l(c(0,1,0), c(1,1,0), xf), yf), l(l(c(0,0,1), c(1,0,1), xf), l(c(0,1,1), c(1,1,1), xf), yf), zf);
}
export function fbm(x, y, z, o = 4) { let a = .5, f = 1, s = 0; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f, z * f); f *= 2.03; a *= .5; } return s; }

/* ---------- shape ---------- */
export function deform(d) {
  const n = fbm(d.x * 1.4 + 3, d.y * 1.4, d.z * 1.4, 3) - .5;
  const p = d.clone().multiplyScalar(1 + .07 * n);
  p.x *= 1.12; p.y *= .96; p.z *= 1.04;
  if (p.y < -.56) p.y = -.56 + (p.y + .56) * .5;
  return p;
}
export const dirAt = (a, e) => new THREE.Vector3(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e));
export function bodyGeo() {
  const g = new THREE.SphereGeometry(1, 160, 110), pos = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).normalize(); const p = deform(v); pos.setXYZ(i, p.x, p.y, p.z); }
  g.computeVertexNormals(); return g;
}

/* ---------- textures painted per material ---------- */
const TW = 768, TH = 384;
function uvOf(a, e) { return [(.25 + a / (2 * Math.PI)) * TW, ((Math.PI / 2 - e) / Math.PI) * TH]; }
export function paint(look) {
  const c = document.createElement('canvas'); c.width = TW; c.height = TH; const x = c.getContext('2d');
  const img = x.createImageData(TW, TH), D = img.data;
  const b = document.createElement('canvas'); b.width = TW; b.height = TH; const bx = b.getContext('2d'); const bimg = bx.createImageData(TW, TH), B = bimg.data;
  const [r0, g0, b0] = look.base, [r1, g1, b1] = look.dark;
  for (let j = 0; j < TH; j++) {
    const th = j / TH * Math.PI, st = Math.sin(th), ct = Math.cos(th);
    for (let i = 0; i < TW; i++) {
      const ph = i / TW * 2 * Math.PI, X = -Math.cos(ph) * st, Y = ct, Z = Math.sin(ph) * st;
      let m = 0, bump = .5;
      if (look.kind === 'stone') { const mot = fbm(X * 2.2, Y * 2.2, Z * 2.2, 4); const sp = vnoise(X * 60, Y * 60, Z * 60); m = mot * .9 - .2 + (sp > .82 ? .5 : 0) - (sp < .1 ? .25 : 0); bump = fbm(X * 14, Y * 14, Z * 14, 3); }
      else if (look.kind === 'marble') { const w = fbm(X * 2, Y * 2, Z * 2, 5); const vein = Math.abs(Math.sin((X * 3 + Y * 5 + w * 7) * 1.3)); m = .1 + .25 * w; if (vein < .08) m = -.9 + vein * 6; bump = .5; }
      else if (look.kind === 'felt') { const f = vnoise(X * 140, Y * 140, Z * 140); m = .15 + .2 * fbm(X * 4, Y * 4, Z * 4, 3) + (f - .5) * .25; bump = f; }
      else if (look.kind === 'clay') { m = .2 * fbm(X * 3, Y * 3, Z * 3, 3); bump = fbm(X * 9, Y * 9, Z * 9, 4) * .7 + .08 * Math.sin((X * 40 + Y * 25) + fbm(X * 3, Y * 3, Z * 3) * 6) + .15; }
      else if (look.kind === 'ceramic') { m = .12 * fbm(X * 3, Y * 3, Z * 3, 2); bump = .5; }
      else { m = .05 * fbm(X * 3, Y * 3, Z * 3, 2); bump = vnoise(X * 30, Y * 30, Z * 30); }
      const k = (j * TW + i) * 4, t = Math.max(-1, Math.min(1.2, m));
      const lerp = (a, b2) => t >= 0 ? a + (b2 - a) * t : a + (255 - a) * -t * .45;
      D[k] = lerp(r0, r1); D[k + 1] = lerp(g0, g1); D[k + 2] = lerp(b0, b1); D[k + 3] = 255;
      const bv = Math.max(0, Math.min(255, bump * 255)); B[k] = B[k + 1] = B[k + 2] = bv; B[k + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0); bx.putImageData(bimg, 0, 0);
  // face paint: blush + mouth, so they sit in the material
  const blush = (a, e) => { const [u, v] = uvOf(a, e); const r = 30; const g = x.createRadialGradient(u, v, 0, u, v, r); g.addColorStop(0, `rgba(236,120,165,${look.blush})`); g.addColorStop(1, 'rgba(240,140,175,0)'); x.fillStyle = g; x.beginPath(); x.ellipse(u, v, r * 1.25, r * .8, 0, 0, 7); x.fill(); };
  blush(.5, -.08); blush(-.5, -.08);
  const [mu, mv] = uvOf(0, -.09);
  x.strokeStyle = look.mouth; x.lineWidth = 4; x.lineCap = 'round'; x.beginPath(); x.moveTo(mu - 9, mv - 1); x.quadraticCurveTo(mu, mv + 7, mu + 9, mv - 1); x.stroke();
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const bmap = new THREE.CanvasTexture(b);
  return { map, bmap };
}

/* ---------- looks ---------- */
export const LOOKS = {
  stone: { kind: 'stone', base: [158, 146, 214], dark: [96, 84, 150], blush: .5, mouth: 'rgba(40,32,70,.85)', mat: { roughness: .62, bumpScale: 2.2 } },
  glass: { kind: 'glass', base: [212, 204, 255], dark: [160, 146, 236], blush: .25, mouth: 'rgba(40,32,70,.9)', mat: { roughness: .38, transmission: .92, thickness: 1.6, ior: 1.46, attenuationColor: new THREE.Color('#A99BF3'), attenuationDistance: 2.2, bumpScale: .04, clearcoat: .4, clearcoatRoughness: .3 } },
  ceramic: { kind: 'ceramic', base: [160, 148, 232], dark: [118, 104, 200], blush: .55, mouth: 'rgba(40,32,70,.9)', mat: { roughness: .32, clearcoat: 1, clearcoatRoughness: .06, bumpScale: 0 } },
  felt: { kind: 'felt', base: [160, 148, 226], dark: [110, 98, 178], blush: .6, mouth: 'rgba(40,32,70,.85)', mat: { roughness: 1, sheen: 1, sheenRoughness: .55, sheenColor: new THREE.Color('#EDE8FF'), bumpScale: 1.2 } },
  marble: { kind: 'marble', base: [170, 158, 232], dark: [128, 114, 204], blush: .45, mouth: 'rgba(40,32,70,.85)', mat: { roughness: .22, clearcoat: .7, clearcoatRoughness: .1, bumpScale: 0 } },
  clay: { kind: 'clay', base: [164, 152, 230], dark: [120, 106, 196], blush: .6, mouth: 'rgba(40,32,70,.8)', mat: { roughness: .82, bumpScale: 1.5 } },
};

/* ---------- sprout ---------- */
function leafGeo(len, wid) {
  const s = new THREE.Shape(); s.moveTo(0, 0); s.quadraticCurveTo(wid, len * .45, 0, len); s.quadraticCurveTo(-wid, len * .45, 0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: .008, bevelEnabled: true, bevelThickness: .008, bevelSize: .008, bevelSegments: 2, curveSegments: 24 });
  const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), x = p.getX(i); p.setZ(i, p.getZ(i) + Math.pow(x / wid, 2) * .05 - Math.sin(y / len * Math.PI) * .02); }
  g.computeVertexNormals(); return g;
}
export function sprout() {
  const g = new THREE.Group();
  const green = new THREE.MeshPhysicalMaterial({ color: '#2F7A4C', roughness: .45, sheen: .4, sheenColor: new THREE.Color('#BDF0C9'), side: THREE.DoubleSide });
  const green2 = green.clone(); green2.color = new THREE.Color('#3E8C5A');
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(.018, .024, .22, 12), new THREE.MeshPhysicalMaterial({ color: '#3D7650', roughness: .5 }));
  stem.position.y = .08; g.add(stem);
  const l1 = new THREE.Mesh(leafGeo(.42, .13), green); l1.position.set(.0, .17, 0); l1.rotation.set(.15, .3, -1.0); g.add(l1);
  const l2 = new THREE.Mesh(leafGeo(.3, .1), green2); l2.position.set(0, .15, 0); l2.rotation.set(-.1, -.4, 1.15); g.add(l2);
  const fl = new THREE.Group(); fl.position.set(.27, .4, .02);
  const pet = new THREE.MeshPhysicalMaterial({ color: '#F28DB0', roughness: .55, sheen: .8, sheenColor: new THREE.Color('#FFE3EC') });
  for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), pet); m.scale.set(.045, .014, .06); const a = i / 5 * Math.PI * 2; m.position.set(Math.sin(a) * .05, 0, Math.cos(a) * .05); m.rotation.y = a; fl.add(m); }
  const ctr = new THREE.Mesh(new THREE.SphereGeometry(.026, 16, 12), new THREE.MeshPhysicalMaterial({ color: '#F2B13A', roughness: .6 })); ctr.position.y = .01; fl.add(ctr);
  fl.rotation.set(.9, 0, -.3); g.add(fl);
  return g;
}


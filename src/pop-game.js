import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// "Pop your worries": a few soft, glowing orbs drift up slowly, each carrying one worry.
// Tap one: it gives a small squash, then dissolves into soft drops that float away.
// Motion is velocity-only and heavily damped, so nothing jitters.
const COLORS = ['#CFC8FB', '#C6DCF6', '#FBE3A6', '#F6CADB', '#C9E9E0'];

function glowTex(col) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, col); g.addColorStop(0.45, col + '66'); g.addColorStop(1, col + '00');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function labelTex(text, font) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d');
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#1C1940';
  let size = 76; const words = text.split(' ');
  const lines = words.length > 2 ? [words.slice(0, Math.ceil(words.length / 2)).join(' '), words.slice(Math.ceil(words.length / 2)).join(' ')] : [text];
  do { x.font = `italic 400 ${size}px ${font}`; size -= 4; } while (Math.max(...lines.map(l => x.measureText(l).width)) > 370 && size > 30);
  const lh = size * 1.05;
  lines.forEach((l, i) => x.fillText(l, 256, 128 + (i - (lines.length - 1) / 2) * lh));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function startPopGame(canvas, { onPop = () => {}, worries = [], font = 'Georgia, serif', reduced = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;
  const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  cam.position.set(0, 0, 14);
  const key = new THREE.DirectionalLight(0xffffff, 1.4); key.position.set(-3, 5, 6); scene.add(key);
  scene.add(new THREE.HemisphereLight(0xEDEAFF, 0x2A2560, 0.7));

  const geo = new THREE.SphereGeometry(1, 64, 40);
  const dropGeo = new THREE.SphereGeometry(1, 20, 14);
  const glows = COLORS.map(glowTex);
  const mats = COLORS.map(c => new THREE.MeshPhysicalMaterial({
    color: c, roughness: 0.42, metalness: 0, sheen: 0.6, sheenRoughness: 0.5,
    sheenColor: new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.6), clearcoat: 0.35, clearcoatRoughness: 0.35,
    transparent: true,
  }));

  let W = 1, H = 1, halfH = 1, halfW = 1;
  function resize() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height);
    renderer.setSize(W, H, false);
    cam.aspect = W / H; cam.updateProjectionMatrix();
    halfH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.position.z;
    halfW = halfH * cam.aspect;
  }
  resize();
  const ro = new ResizeObserver(resize); ro.observe(canvas);

  const orbs = [], bits = [];
  let wi = Math.floor(Math.random() * worries.length), ci = 0;
  function spawn(initial) {
    const k = Math.min(1.05, Math.max(0.7, halfW / 3.1));
    const s = (0.42 + Math.random() * 0.36) * k;
    const c = ci++ % COLORS.length;
    const g = new THREE.Group();
    const body = new THREE.Mesh(geo, mats[c].clone());
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glows[c], transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.28 }));
    glow.scale.setScalar(3.1); glow.position.z = -0.6;
    const word = worries.length ? worries[wi++ % worries.length] : '';
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: word ? labelTex(word, font) : null, transparent: true, depthTest: false, opacity: 0 }));
    label.visible = !!word; label.scale.set(1.75, 0.875, 1); label.position.z = 1.05; label.renderOrder = 2;
    g.add(glow, body, label);
    g.scale.setScalar(s);
    let x = 0, y = 0, tries = 0;
    do {
      x = (Math.random() * 2 - 1) * Math.max(0.1, halfW - s);
      y = initial ? -halfH * 0.7 + Math.random() * halfH * 1.5 : -halfH - s - 0.3;
      tries++;
    } while (tries < 30 && orbs.some(o => Math.hypot(o.position.x - x, o.position.y - y) < (o.userData.s + s) * 1.25));
    g.position.set(x, y, 0);
    g.userData = { s, c, word, body, label, glow, vx: 0, vy: 1, base: 0.85 + Math.random() * 0.55 + (0.8 - s) * 0.6, ph: Math.random() * 6.28, born: initial ? 1 : 0, pop: -1 };
    scene.add(g); orbs.push(g);
  }
  for (let i = 0; i < 6; i++) spawn(true);

  const ray = new THREE.Raycaster(), v2 = new THREE.Vector2();
  function burst(o) {
    const u = o.userData, col = new THREE.Color(COLORS[u.c]);
    for (let i = 0; i < 9; i++) {
      const m = new THREE.Mesh(dropGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, depthWrite: false }));
      const a = (i / 9) * Math.PI * 2 + Math.random() * 0.5, r = u.s * (0.4 + Math.random() * 0.5);
      m.position.set(o.position.x + Math.cos(a) * r, o.position.y + Math.sin(a) * r, 0.3);
      m.userData = { vx: Math.cos(a) * 1.6, vy: Math.sin(a) * 1.6 + 0.6, life: 0.7 + Math.random() * 0.4, t: 0, r: u.s * (0.07 + Math.random() * 0.06) };
      m.scale.setScalar(m.userData.r);
      scene.add(m); bits.push(m);
    }
    onPop(u.s, u.word);
  }
  function onDown(e) {
    const r = canvas.getBoundingClientRect();
    v2.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(v2, cam);
    const live = orbs.filter(o => o.userData.pop < 0).map(o => o.userData.body);
    const hit = ray.intersectObjects(live, false)[0];
    if (hit) { const o = orbs.find(o => o.userData.body === hit.object); o.userData.pop = 0; }
  }
  canvas.addEventListener('pointerdown', onDown);

  const ease = t => 1 - Math.pow(1 - t, 3);
  let last = performance.now(), raf = 0, acc = 0, alive = true, spawnWait = 0.8;
  function loop(now) {
    if (!alive) return;
    const dt = Math.min(1 / 30, (now - last) / 1000); last = now; acc += dt;
    const sp = reduced ? 0.6 : 1;
    for (let i = orbs.length - 1; i >= 0; i--) {
      const o = orbs[i], u = o.userData;
      if (u.pop >= 0) {
        u.pop += dt;
        if (u.pop < 0.07) { const k = u.pop / 0.07; o.scale.set(u.s * (1 + 0.1 * k), u.s * (1 - 0.1 * k), u.s); }
        else {
          if (!u.burst) { u.burst = true; burst(o); }
          const k = Math.min(1, (u.pop - 0.07) / 0.3), e = ease(k);
          o.scale.setScalar(u.s * (1.1 + 0.25 * e));
          u.body.material.opacity = 1 - e; u.label.material.opacity = Math.max(0, 1 - e * 1.4); u.glow.material.opacity = 0.28 * (1 - e);
          if (k >= 1) { scene.remove(o); orbs.splice(i, 1); }
        }
        continue;
      }
      u.born = Math.min(1, u.born + dt * 2.5);
      // smooth drift: velocity eases toward a slow sine field, never snaps
      const tvx = Math.sin(acc * 0.6 + u.ph) * 0.45, tvy = u.base * (1 + 0.12 * Math.sin(acc * 0.5 + u.ph * 2)) * (1 + Math.min(0.3, acc / 120));
      u.vx += (tvx - u.vx) * Math.min(1, dt * 1.5); u.vy += (tvy - u.vy) * Math.min(1, dt * 1.5);
      o.position.x += u.vx * dt * sp; o.position.y += u.vy * dt * sp;
      const lim = halfW - u.s * 0.9; if (Math.abs(o.position.x) > lim) o.position.x += (Math.sign(o.position.x) * lim - o.position.x) * Math.min(1, dt * 2);
      const e = ease(u.born); o.scale.setScalar(u.s * (0.6 + 0.4 * e));
      u.body.material.opacity = e; u.label.material.opacity = u.label.visible ? e : 0; u.glow.material.opacity = 0.28 * e;
      u.body.rotation.y = Math.sin(acc * 0.2 + u.ph) * 0.3;
      if (o.position.y > halfH + u.s + 0.6) { scene.remove(o); orbs.splice(i, 1); }
    }
    // gentle separation through velocity only, so orbs ease apart instead of jittering
    for (let i = 0; i < orbs.length; i++) for (let j = i + 1; j < orbs.length; j++) {
      const A = orbs[i].userData, B = orbs[j].userData; if (A.pop >= 0 || B.pop >= 0) continue;
      const pa = orbs[i].position, pb = orbs[j].position, dx = pb.x - pa.x, dy = pb.y - pa.y, d = Math.hypot(dx, dy) || 0.001, min = (A.s + B.s) * 1.15;
      if (d < min) { const f = ((min - d) / min) * 0.9 * dt; A.vx -= dx / d * f * 3; B.vx += dx / d * f * 3; A.vy -= dy / d * f; B.vy += dy / d * f;
        const hard = (A.s + B.s) * 1.02; if (d < hard) { const c = (hard - d) * Math.min(1, dt * 4) / 2; pa.x -= dx / d * c; pa.y -= dy / d * c; pb.x += dx / d * c; pb.y += dy / d * c; } }
    }
    spawnWait -= dt;
    const target = halfW > 2.6 ? 10 : 8;
    if (spawnWait <= 0 && orbs.filter(o => o.userData.pop < 0).length < target) { spawn(false); spawnWait = 0.32 + Math.random() * 0.3; }
    for (let i = bits.length - 1; i >= 0; i--) {
      const b = bits[i], u = b.userData; u.t += dt;
      const k = u.t / u.life;
      if (k >= 1) { scene.remove(b); b.material.dispose(); bits.splice(i, 1); continue; }
      u.vx *= Math.pow(0.2, dt); u.vy += (0.5 - u.vy) * dt * 2;
      b.position.x += u.vx * dt; b.position.y += u.vy * dt;
      b.material.opacity = 0.9 * (1 - ease(k)); b.scale.setScalar(u.r * (1 - 0.5 * k));
    }
    renderer.render(scene, cam);
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  return {
    stop() {
      alive = false; cancelAnimationFrame(raf); ro.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      renderer.dispose(); pm.dispose();
    },
  };
}

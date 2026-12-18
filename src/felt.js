import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { deform, dirAt, bodyGeo, paint, LOOKS, sprout } from './core.js';

/* A felt Pebble driven by simple physics: damped springs for squash, jelly shear,
   rocking on its base, head turn, gaze and leaf; real gravity for hops.
   Moves only add impulses or targets, so every motion settles naturally. */
const BASE = -.53;              // ground contact height
const spring = (k, c) => ({ x: 0, v: 0, t: 0, k, c, step(dt) { const a = -this.k * (this.x - this.t) - this.c * this.v; this.v += a * dt; this.x += this.v * dt; } });

export function createFeltPebble(canvas, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: !!opts.preserve });
  renderer.setPixelRatio(opts.pixelRatio || Math.min(2, devicePixelRatio));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .82;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), .04).texture;
  const cam = new THREE.PerspectiveCamera(28, 1, .1, 50); cam.position.set(0, .95, 7.4); cam.lookAt(0, .32, 0);
  const sun = new THREE.DirectionalLight('#FFF6EA', 2.2); sun.position.set(-2.5, 4.5, 3); sun.castShadow = false; // no hard cast shadow; only the soft contact shadow below
  Object.assign(sun.shadow.camera, { left: -2.2, right: 2.2, top: 2.6, bottom: -2, near: .5, far: 12 }); scene.add(sun);
  scene.add(new THREE.HemisphereLight('#F2EEFF', '#C9B98F', .5));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.ShadowMaterial({ opacity: .2 })); ground.rotation.x = -Math.PI / 2; ground.position.y = BASE; ground.receiveShadow = true; // ground cast shadow removed: it read as an odd grey wedge (user feedback 18 Dec)
  const cc = document.createElement('canvas'); cc.width = cc.height = 128; const cx = cc.getContext('2d'); const gr = cx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(40,32,80,.55)'); gr.addColorStop(.35, 'rgba(40,32,80,.28)'); gr.addColorStop(.7, 'rgba(40,32,80,.08)'); gr.addColorStop(1, 'rgba(40,32,80,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 128, 128);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.15), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cc), transparent: true, depthWrite: false }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = BASE + .004; scene.add(contact);

  // hierarchy: pivot (ground contact, rocks/turns/hops) -> squash (scales from the base) -> content (offset up)
  const pivot = new THREE.Group(); scene.add(pivot);
  const squash = new THREE.Group(); pivot.add(squash);
  const content = new THREE.Group(); content.position.y = -BASE; squash.add(content);

  const look = LOOKS.felt; const { map, bmap } = paint(look);
  const mat = new THREE.MeshPhysicalMaterial({ map, bumpMap: bmap, ...look.mat });
  const uShear = { value: new THREE.Vector2() };
  mat.onBeforeCompile = sh => { sh.uniforms.uShear = uShear; sh.vertexShader = 'uniform vec2 uShear;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat hS = max(0.0, transformed.y + 0.56); transformed.xz += uShear * pow(hS, 1.6);'); };
  const body = new THREE.Mesh(bodyGeo(), mat); body.castShadow = true; content.add(body);

  // bead eyes on the surface; they slide a little for gaze
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: '#15112B', roughness: .12, clearcoat: 1, clearcoatRoughness: .04 });
  const eyes = [-.27, .27].map(a => { const m = new THREE.Mesh(new THREE.SphereGeometry(.07, 32, 24), eyeMat); m.castShadow = false; content.add(m); return { m, a }; });
  const placeEye = (e, ga, ge, sy) => { const d = dirAt(e.a + ga, .04 + ge), p = deform(d), n = p.clone().normalize(); e.m.position.copy(p).addScaledVector(n, -.012); e.m.lookAt(p.clone().add(n)); e.m.scale.set(.85, 1.1 * sy, .55); return p; };

  const sp = sprout(); sp.scale.setScalar(1.35); const top = deform(new THREE.Vector3(0, 1, 0)); const spBase = top.clone().add(new THREE.Vector3(0, -.03, 0)); sp.position.copy(spBase); content.add(sp);
  const shearAt = (h, s) => Math.pow(Math.max(0, h + .56), 1.6) * s;

  // physics state
  const S = {
    y: 0, vy: 0, air: false,
    sq: spring(170, 7.5),        // squash amount (+ stretch, - squash), jiggly
    shx: spring(110, 5), shz: spring(110, 5), // jelly shear of the top
    rock: spring(55, 2.6),       // tilt on its round base
    pitch: spring(70, 6),
    yaw: spring(28, 8.5),        // body follows the eyes, slower
    gx: spring(260, 26), gy: spring(260, 26), // gaze
    leaf: spring(80, 3.2),
    blinkT: 2, blink: 1, happy: 0, waveT: 0, spinT: -1, queue: [], eyeHold: null,
  };
  let ptr = null, lastRock = 0;
  const api = {};
  api.lookAt = (nx, ny) => { if (S.calm) return; ptr = nx == null ? null : { x: nx, y: ny }; };
  api.calm = on => { S.calm = !!on; if (on) { ptr = null; S.gx.t = 0; S.gy.t = 0; S.yaw.t = 0; S.pitch.t = 0; S.rock.t = 0; S.queue.length = 0; } };
  api.eyes = v => { S.eyeHold = v; };
  api.puff = v => { S.sq.t = v * .07; };
  api.poke = (side = 0) => { if (S.calm) return; S.sq.v -= 3.2; S.rock.v += side * 1.6; S.leaf.v += (Math.random() - .5) * 6; S.happy = .9; };
  api.play = m => { if (S.calm && m !== 'cheer') return;
    if (m === 'hop') S.queue.push({ at: 0, f: () => { S.sq.t = -.13; } }, { at: .13, f: () => { S.sq.t = 0; S.vy = 3.1; S.air = true; S.sq.v += 2.6; } });
    if (m === 'cheer') { api.play('hop'); S.queue.push({ at: .95, f: () => { S.sq.t = -.1; } }, { at: 1.07, f: () => { S.sq.t = 0; S.vy = 2.6; S.air = true; S.sq.v += 2; } }); S.happy = 1.6; }
    if (m === 'rock') { S.rock.v += 1.5; }
    if (m === 'wiggle') { [0, .18, .36, .54].forEach((at, i) => S.queue.push({ at, f: () => { S.shx.v += (i % 2 ? -1 : 1) * 1.1; S.rock.v += (i % 2 ? -1 : 1) * .5; } })); }
    if (m === 'look') { S.queue.push({ at: 0, f: () => { S.gx.t = -.16; } }, { at: .2, f: () => { S.yaw.t = -.45; } }, { at: 1.0, f: () => { S.gx.t = .16; } }, { at: 1.15, f: () => { S.yaw.t = .4; } }, { at: 1.9, f: () => { S.gx.t = 0; S.yaw.t = 0; } }); }
    if (m === 'nod') { S.queue.push({ at: 0, f: () => { S.pitch.v += 1.7; } }, { at: .35, f: () => { S.pitch.v += 1.4; } }); }
    if (m === 'hi') { S.waveT = 1.4; S.happy = 1.2; S.pitch.v += .6; }
    if (m === 'spin') { api.play('hop'); S.spinT = 0; }
    S.queue.forEach(q => { if (q.t0 == null) q.t0 = clock; });
  };
  let clock = 0, w = 0, h = 0;
  function resize() { const r = canvas.getBoundingClientRect(); const W = opts.size || r.width, H = opts.size || r.height; if (W !== w || H !== h) { w = W; h = H; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); } }

  api.step = (dt) => {
    dt = Math.min(dt, 1 / 30); clock += dt;
    S.queue = S.queue.filter(q => { if (clock - q.t0 >= q.at) { q.f(); return false; } return true; });
    // gravity + landing impact
    const vy0 = S.vy;
    if (S.air) { S.vy -= 13 * dt; S.y += S.vy * dt; S.sq.t = .05; if (S.y <= 0 && S.vy < 0) { S.sq.v -= Math.abs(S.vy) * 1.35; S.leaf.v += S.vy * 1.6; S.shx.v += (Math.random() - .5) * .8; S.y = 0; S.vy = 0; S.air = false; S.sq.t = 0; } }
    const ay = (S.vy - vy0) / dt;
    // breathing
    if (!S.air) S.sq.t = .012 * Math.sin(clock * 2 * Math.PI / 4.2);
    // spin (a happy little turn during a hop)
    if (S.spinT >= 0) { S.spinT += dt; if (S.spinT > .9) S.spinT = -1; }
    // gaze toward the pointer when there is one
    if (ptr) { S.gx.t = THREE.MathUtils.clamp(ptr.x * .2, -.18, .18); S.gy.t = THREE.MathUtils.clamp(ptr.y * .12, -.1, .1); S.yaw.t = ptr.x * .35; }
    // rocking drives shear and leaf (follow-through)
    const rockA = -S.rock.k * S.rock.x - S.rock.c * S.rock.v;
    S.shx.v += -rockA * dt * .35; S.leaf.v += -rockA * dt * 1.1;
    if (S.air) S.leaf.t = -.12 * Math.sign(S.vy); else S.leaf.t = 0;
    if (S.waveT > 0) { S.waveT -= dt; S.leaf.x = Math.sin((1.4 - S.waveT) * Math.PI * 4.2) * .32 * Math.min(1, S.waveT * 2); S.leaf.v = 0; }
    // tiny idle weight shifts
    if (!S.calm && clock - lastRock > 2.6 + Math.random() * 3) { lastRock = clock; S.rock.v += (Math.random() - .5) * .35; }
    [S.sq, S.shx, S.shz, S.rock, S.pitch, S.yaw, S.gx, S.gy, S.leaf].forEach(s => { if (!(s === S.leaf && S.waveT > 0)) s.step(dt); });
    // blink
    S.blinkT -= dt; if (S.blinkT < 0) { S.blink = Math.max(.08, 1 - (-S.blinkT) / .06); if (S.blinkT < -.14) { S.blinkT = 2.5 + Math.random() * 3.5; S.blink = 1; } else if (S.blinkT < -.07) S.blink = Math.min(1, .08 + (-S.blinkT - .07) / .07); }
    S.happy = Math.max(0, S.happy - dt);

    // apply
    const s = THREE.MathUtils.clamp(S.sq.x, -.3, .25), sxz = 1 / Math.sqrt(1 + s);
    squash.scale.set(sxz, 1 + s, sxz);
    pivot.position.set(-S.rock.x * .55, BASE + S.y, 0); pivot.rotation.set(S.pitch.x * .5, S.yaw.x + (S.spinT >= 0 ? THREE.MathUtils.smoothstep(S.spinT / .9, 0, 1) * Math.PI * 2 : 0), S.rock.x);
    uShear.value.set(THREE.MathUtils.clamp(S.shx.x, -.12, .12), THREE.MathUtils.clamp(S.shz.x + S.pitch.x * .05, -.1, .1));
    let sy = S.happy > 0 ? Math.min(S.blink, .55 + .45 * (1 - Math.min(1, S.happy * 3))) : S.blink;
    if (S.eyeHold != null) sy = Math.max(.06, Math.min(sy, S.eyeHold));
    eyes.forEach(e => { const p = placeEye(e, S.gx.x, S.gy.x, sy); e.m.position.x += shearAt(p.y, uShear.value.x); e.m.position.z += shearAt(p.y, uShear.value.y); });
    sp.position.set(spBase.x + shearAt(spBase.y, uShear.value.x), spBase.y, spBase.z + shearAt(spBase.y, uShear.value.y)); sp.rotation.z = THREE.MathUtils.clamp(S.leaf.x + S.shx.x * -1.5, -.6, .6);
    contact.scale.setScalar(Math.max(.4, 1 - S.y * .7)); contact.material.opacity = Math.max(.25, 1 - S.y * 1.2); contact.position.x = pivot.position.x;
    resize(); renderer.render(scene, cam);
  };
  api.canvas = canvas; api.renderer = renderer;
  return api;
}

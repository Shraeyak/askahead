import { createFeltPebble } from './felt.js';
// One WebGL renderer for the whole app; every Pebble on screen is a 2D copy of it.
const off = document.createElement('canvas');
const DPR = Math.min(3, Math.max(1.6, window.devicePixelRatio || 1));
const P = createFeltPebble(off, { size: 300, pixelRatio: DPR });
let last = performance.now();
function loop(now) {
  P.step((now - last) / 1000); last = now;
  document.querySelectorAll('canvas.peb3d').forEach(c => { const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.clearRect(0, 0, c.width, c.height); x.drawImage(off, 0, 0, c.width, c.height); });
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
window.P3 = P;
import { startPopGame } from './pop-game.js';
window.PopGame = { start: startPopGame };

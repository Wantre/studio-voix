// Le monde du studio, en bandeau au-dessus de l'assistant. Il bouge avec la voix.
import { store } from './audio.js';
import { lcd } from './state.js';
import { initScene, setMonde, scene, drawScene } from './studio/mondes.js';

initScene(document.querySelector('#decor'));
scene.strip = document.querySelector('#strip');
const p = await store.getJson('studio.json').catch(() => null);
scene.off = !!p?.fige;
setMonde(p?.monde || 'eclipse');
addEventListener('resize', () => { scene.force = true; });
let a = 0;
const tick = (now) => { requestAnimationFrame(tick); const v = Math.min(1, lcd.level * 2.2); a += (v - a) * (v > a ? 0.5 : 0.1); scene.A = [a, a * 0.6, a * 0.3, 0]; drawScene(now, (now / 9000) % 1000, a > 0.05); };
requestAnimationFrame(tick);

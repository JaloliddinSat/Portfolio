import assert from 'node:assert/strict';
import { HERO_REVEAL, HERO_REVEAL_RIM, HERO_REVEAL_POINT_TONE, HERO_REVEAL_GHOST, installHeroReveal, patchRevealShader, revealRadiusAt, frontRadiusAt, ghostOpacityAt, setRevealProgress, prepareHeroReveal, patchRevealFragment } from '../splat-reveal.mjs';
const source = 'uniform vec2 viewport; varying vec4 vColor; void main() { vec3 splatCenter; vec2 ndcOffset = vec2(0.0); vec4 quadPos; gl_Position = quadPos; }';
const patched = patchRevealShader(source);
assert(patched.includes('vec3 revealField = heroRevealMask(splatCenter);'));
assert(patched.includes('float ghostZone = revealField.z * (1.0 - keepPoint);'), 'point cloud survives the hex front passing over it');
assert(patched.includes('float shapeAmount = max(revealAmount, ghostZone);'), 'hex ghost zone restores full splat shape ahead of colour');
assert(patched.includes('basisVector1 = mix(vec2(pointRadius, 0.0), basisVector1, shapeAmount)'), 'unrevealed geometry becomes small dots');
assert(patched.includes('float pointRadius = 2.0 * heroRevealPixelRatio'), 'bigger point cloud dots');
assert(patched.includes('* mix(1.0, 0.45, revealField.z)'), 'points shrink inside the hex instead of disappearing');
assert(patched.includes('float ghostAlpha = (0.06 + 0.2 * revealField.y) * heroRevealGhostOpacity;'), 'ghost opacity follows the per-frame front gap');
assert(patched.includes('vColor.a *= mix(unrevealedAlpha, 1.0, revealAmount)'), 'sparse dots and ghosts transition to full original opacity');
assert(patched.includes('max(q.y, dot(q, vec2(0.8660254, 0.5)))'), 'secondary front is a hexagon measured by apothem');
assert(patched.includes('uniform float heroRevealRadius;') && patched.includes('uniform float heroRevealFrontRadius;'), 'radii are per-frame uniforms');
assert(!patched.includes('exp(log('), 'no per-splat exponential radius remains');
const fragment = 'void main() { float opacity = exp(-0.5 * A) * vColor.a; }';
const patchedFragment = patchRevealFragment(fragment);
assert(patchedFragment.includes('color = mix(mix(pointColor, ghostColor, vHeroRevealFx.y), color, vHeroRevealAmount)'), 'monochrome dots and ghosts transition to graded color');
assert(patchedFragment.includes('color = mix(color, heroRevealRimColor, min(1.0, vHeroRevealFx.x * 1.1))'), 'light growth edge tints the front');
assert.throws(()=>patchRevealFragment('incompatible'), /does not support/);
assert.equal((patched.match(/uniform vec2 viewport;/g)||[]).length,1);
assert(!patched.includes('heroRevealMask(ndcCenter'), 'reveal never uses camera projection');
assert(patched.includes('length(p.xz)'), 'cylinder radius measures horizontal scene distance');
assert(patched.includes('vec2 noisePosition = p.xz;'), 'noise boundary is identical at every height');
assert(!patched.includes('p.y'), 'vertical position cannot delay the head or other geometry');
assert.throws(()=>patchRevealShader('incompatible'),/does not support/);
function fixture(options) {
  const material={vertexShader:source, fragmentShader:fragment, uniforms:{}};
  let forced=0;
  const states=[];
  const viewer={getSplatMesh:()=>({material}),forceRenderNextFrame:()=>forced++};
  const reveal=installHeroReveal(viewer,{...options,onState:state=>states.push(state)});
  return {material,reveal,states,forced:()=>forced};
}
for (const mobile of [false,true]) {
  const {material,reveal,states,forced}=fixture({position:[-1.65,.87,-.71],scale:mobile?.75*.73:.75});
  assert.equal(material.uniforms.heroRevealProgress.value,0,'first sorted frame starts as point cloud');
  assert.deepEqual(material.uniforms.heroRevealOrigin.value,HERO_REVEAL.bodyOrigin.map((v,i)=>v*(mobile?.75*.73:.75)+[-1.65,.87,-.71][i]));
  assert.equal(reveal.update(500),false,'wait for render readiness');
  reveal.start(1000);
  assert.equal(reveal.active,true);
  assert.equal(reveal.update(1000+HERO_REVEAL.durationMs/2),true,'stationary cameras keep rendering the reveal');
  assert.equal(material.uniforms.heroRevealProgress.value,.5);
  assert.equal(material.uniforms.heroRevealRadius.value,revealRadiusAt(.5),'radius uniform follows the growth curve');
  assert.equal(material.uniforms.heroRevealFrontRadius.value,frontRadiusAt(.5),'hex front uniform follows the compressed curve');
  assert.equal(reveal.update(1000+HERO_REVEAL.durationMs),true,'render the final fully visible frame');
  assert.equal(material.uniforms.heroRevealProgress.value,1);
  assert(Math.abs(material.uniforms.heroRevealRadius.value-HERO_REVEAL.maxRadius)<1e-9);
  assert.equal(reveal.active,false);
  assert.equal(reveal.update(100000),false,'no animation work remains after completion');
  assert.equal(forced(),2);
  assert.deepEqual(states,['revealing','complete']);
}
const themed=fixture();assert.deepEqual(themed.material.uniforms.heroRevealRimColor.value,HERO_REVEAL_RIM.dark);
themed.reveal.setLightTheme(true);assert.equal(themed.material.uniforms.heroRevealPointTone.value,HERO_REVEAL_POINT_TONE.light);assert.deepEqual(themed.material.uniforms.heroRevealRimColor.value,HERO_REVEAL_RIM.light);
themed.reveal.setLightTheme(false);assert.equal(themed.material.uniforms.heroRevealPointTone.value,HERO_REVEAL_POINT_TONE.dark);assert.deepEqual(themed.material.uniforms.heroRevealRimColor.value,HERO_REVEAL_RIM.dark);
const scrolled=fixture();scrolled.reveal.start(1000);scrolled.reveal.update(1100,.08);
assert.equal(scrolled.material.uniforms.heroRevealProgress.value,1,'scroll transition takes over without a partially hidden scene');
const reduced=fixture({reducedMotion:true});reduced.reveal.start(1000);
assert.equal(reduced.material.vertexShader,source,'reduced motion adds no reveal shader');
assert.equal(reduced.reveal.active,false);
assert.equal(reduced.reveal.update(1100),false);
assert.deepEqual(reduced.states,['complete']);
const backgrounded=fixture();backgrounded.reveal.start(1000);backgrounded.reveal.update(100000);
assert.equal(backgrounded.reveal.active,false,'returning from a hidden tab finishes elapsed animation');
{
  const progressed=[];const material={vertexShader:source,fragmentShader:fragment,uniforms:{}};
  const reveal=installHeroReveal({getSplatMesh:()=>({material}),forceRenderNextFrame(){}},{onProgress:p=>progressed.push(p)});
  reveal.start(0);for(const t of [600,1500,1800,2400,3000]) reveal.update(t);
  assert.deepEqual(progressed,[.2,.5,.6,.8,1],'progress is reported every frame so the copy can enter at 60%');
  assert.equal(HERO_REVEAL.copyRevealAt,.6);
  const cut=[];const cutReveal=installHeroReveal({getSplatMesh:()=>({material:{vertexShader:source,fragmentShader:fragment,uniforms:{}}}),forceRenderNextFrame(){}},{onProgress:p=>cut.push(p)});
  cutReveal.start(0);cutReveal.update(300,.5);assert.deepEqual(cut,[1],'a scroll that cuts the reveal short reports completion');
}
console.log('PASS: organic reveal shader, shared 3D body origin and scene transforms, readiness, stationary rendering, completion, immediate scrolling, reduced motion and hidden-tab recovery');

assert(revealRadiusAt(.15) < revealRadiusAt(.5));
assert(Math.abs(revealRadiusAt(1)-HERO_REVEAL.maxRadius)<1e-9, 'reach the far background shell smoothly');
for(const t of [.05,.2,.35,.5,.69]) assert(frontRadiusAt(t) > revealRadiusAt(t), 'hex front always leads the coloured reveal');
assert(Math.abs(frontRadiusAt(HERO_REVEAL.frontFinishAt)-HERO_REVEAL.maxRadius)<1e-9,'hex front finishes early');
assert(Math.abs(frontRadiusAt(1)-HERO_REVEAL.maxRadius)<1e-9,'hex front clamps at the far shell');
const synced={heroRevealProgress:{value:0},heroRevealRadius:{value:0},heroRevealFrontRadius:{value:0},heroRevealGhostOpacity:{value:0}};
setRevealProgress(synced,.4);assert.equal(synced.heroRevealRadius.value,revealRadiusAt(.4));assert.equal(synced.heroRevealFrontRadius.value,frontRadiusAt(.4));assert.equal(synced.heroRevealGhostOpacity.value,ghostOpacityAt(.4));
assert(Math.abs(ghostOpacityAt(0)-HERO_REVEAL_GHOST.minOpacity)<1e-9,'overlapping fronts start at 5%');
assert(ghostOpacityAt(.05)<.06 && ghostOpacityAt(.05)>=HERO_REVEAL_GHOST.minOpacity,'ghost is nearly invisible while the fronts overlap');
assert(ghostOpacityAt(.1)<ghostOpacityAt(.2) && ghostOpacityAt(.2)<ghostOpacityAt(.3),'opacity rises with the gap');
assert.equal(ghostOpacityAt(.35),HERO_REVEAL_GHOST.maxOpacity,'reaches 80% once the hex is a model unit ahead');assert.equal(HERO_REVEAL_GHOST.maxOpacity,.8);
assert.equal(ghostOpacityAt(1),HERO_REVEAL_GHOST.minOpacity,'both fronts clamp together at the far shell');
const warm=[];
const warmMaterial={uniforms:{heroRevealProgress:{value:0}}};
let polls=0;
const gl={SYNC_GPU_COMMANDS_COMPLETE:1,ALREADY_SIGNALED:2,CONDITION_SATISFIED:3,WAIT_FAILED:4,
  fenceSync(){warm.push('fence');return {};}, flush(){},
  clientWaitSync(){return ++polls%2?0:3;},isContextLost:()=>false,deleteSync(){warm.push('delete');}};
const warmViewer={renderer:{compileAsync:async()=>warm.push('compiled'),getContext:()=>gl},camera:{},
  getSplatMesh:()=>({material:warmMaterial}),forceRenderNextFrame(){},
  render(){warm.push(warmMaterial.uniforms.heroRevealProgress.value);}};
await prepareHeroReveal(warmViewer,async()=>warm.push('yield'));
assert.deepEqual(warm.filter(x=>typeof x==='number'),[1,.35,0],'warm all paths and reset hidden frame before starting');
assert.equal(warm[0],'compiled');assert.equal(warm.filter(x=>x==='delete').length,3,'every GPU fence completes and is released');
assert.equal(warm.filter(x=>x==='yield').length,3,'GPU preparation yields without blocking');
const script = await (await import('node:fs/promises')).readFile('script.js','utf8');
assert(script.includes('progressiveLoad: false'),'both devices finish the download before revealing');
assert(script.indexOf('await prepareHeroReveal(viewer)')<script.indexOf('heroReveal.start(introStartedAt +'),'start animation after GPU preparation');
assert(script.includes('if (progress >= HERO_REVEAL.copyRevealAt) playHeroIntro();'),'hero copy enters at 60% of the colour reveal');
assert(script.includes('if (state === "complete") playHeroIntro();'),'reduced motion and cut-short reveals still release the copy');
assert(!/state === "ready"[^\n]*hero-intro-play/.test(script),'readiness alone no longer releases the copy');
const indexHtml = await (await import('node:fs/promises')).readFile('index.html','utf8');
assert(!/hero-intro-play[\s\S]{0,40}\}, 2000\)/.test(indexHtml),'the 2s inline cap is gone; the loader holds the copy until the reveal');
assert(indexHtml.includes('root.classList.add("hero-intro-play");\n          }\n        }, 15000);'),'copy is released if the module never initialises');
// Run the inline lock script itself: it must intercept wheel and touch before the
// module loads, and hand a scroll that outlives the lock straight to the page.
{
  const source=[...indexHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('shouldLockScroll'));
  const {runInNewContext}=await import('node:vm');
  const lockScript=()=>{
    const classes=new Set(),listeners={},scrolls=[];
    let now=1000,frame=null;
    const classList={add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)};
    const window={matchMedia:()=>({matches:false}),setTimeout(){},addEventListener(type,fn,options){listeners[type]={fn,options};},
      scrollBy({top,behavior}){assert.equal(behavior,'instant','the smooth scroll-behavior on <html> cannot delay the page');scrolls.push(top);},
      requestAnimationFrame(fn){frame=fn;return 1;},cancelAnimationFrame(){frame=null;}};
    runInNewContext(source,{window,history:{},location:{hash:''},performance:{now:()=>now},sessionStorage:{getItem:()=>null},
      document:{documentElement:{classList},head:{appendChild(){}},createElement:()=>({}),querySelector:()=>null}});
    // Fingers are given as clientY values; each event is 16ms after the last.
    const fire=(type,fingers=[],cancelable=true)=>{
      now+=16;let stopped=false;
      listeners[type].fn({touches:fingers.map(clientY=>({clientY})),timeStamp:now,cancelable,preventDefault(){stopped=true;}});
      return stopped;
    };
    const coastToRest=()=>{let steps=0;while(frame&&steps<1000){const step=frame;frame=null;now+=16;step(now);steps++;}return steps;};
    return {listeners,scrolls,fire,coastToRest,release:()=>classList.remove('splat-reveal-pending'),coasting:()=>Boolean(frame),wait:ms=>{now+=ms;}};
  };
  const total=values=>values.reduce((sum,v)=>sum+v,0);

  let page=lockScript();
  assert.equal(page.listeners.wheel.options.passive,false,'wheel is intercepted before the module loads');
  assert.equal(page.listeners.touchmove.options.passive,false,'touch scrolling is intercepted on iOS');
  assert(page.fire('wheel'),'wheel is blocked while the intro plays');
  page.release();
  assert(!page.fire('wheel'),'the very next wheel event after the release scrolls, with no pause needed');

  page=lockScript();
  page.fire('touchstart',[600]);
  assert(page.fire('touchmove',[560]),'touch is blocked while the intro plays');
  assert.deepEqual(page.scrolls,[],'and the page does not move');
  page.release();
  assert(page.fire('touchmove',[540]),'the swipe in progress is carried by the script');
  page.fire('touchmove',[510]);page.fire('touchmove',[530]);
  assert.deepEqual(page.scrolls,[20,30,-20],'it follows the finger in both directions from where it was at the release');
  page.fire('touchmove',[500]);page.fire('touchmove',[470]);
  page.scrolls.length=0;
  page.fire('touchend');
  assert(page.coastToRest()>20 && !page.coasting(),'lifting the finger coasts to a stop');
  assert(page.scrolls.every(v=>v>0 && Number.isInteger(v)),'the coast keeps the direction, in whole pixels');
  assert(total(page.scrolls.slice(-10))<total(page.scrolls.slice(0,10))/4,'and slows down');
  // Last 100ms of the finger: 40px up over six 16ms moves, then 325ms decay.
  assert(total(page.scrolls)>100,'the coast covers real distance');
  page.fire('touchstart',[600]);
  assert(!page.fire('touchmove',[560]),'the next swipe is native');

  for(const interrupt of ['touchstart','wheel']) {
    page=lockScript();page.fire('touchstart',[600]);page.release();
    page.fire('touchmove',[560]);page.fire('touchmove',[520]);page.fire('touchend');
    assert(page.coasting());
    page.fire(interrupt,[300]);
    assert(!page.coasting(),`a ${interrupt} stops the coast`);
  }

  page=lockScript();page.fire('touchstart',[600]);page.release();
  page.fire('touchmove',[560]);page.fire('touchmove',[520]);page.wait(200);page.fire('touchend');
  assert(!page.coasting(),'a finger that rested before lifting does not fling');

  page=lockScript();page.fire('touchstart',[600]);page.release();
  page.fire('touchmove',[560]);page.wait(120);page.fire('touchmove',[480]);page.fire('touchend');
  assert(page.coasting(),'sparse moves on a busy device still coast');

  page=lockScript();page.fire('touchstart',[600]);page.release();
  assert(!page.fire('touchmove',[560,300]),'a second finger is left to the browser for pinch-zoom');
  assert(!page.fire('touchmove',[540]),'and the hand-off stays off for that gesture');
  assert.deepEqual(page.scrolls,[]);

  page=lockScript();page.fire('touchstart',[600]);page.release();
  page.fire('touchmove',[560],false);
  assert.deepEqual(page.scrolls,[],'a move the browser is already scrolling is not scrolled twice');
}
assert(indexHtml.includes('history.scrollRestoration = "manual"'),'reloads of the home URL do not restore a mid-page scroll behind the loader');
assert(script.includes('if (state === "ready" && isHeroScrollLocked())'),'the intro is pinned to the top when the scene becomes ready');
assert(script.includes('window.scrollTo(0, 0)'),'the intro starts at the top when there is no hash');
assert(script.includes('else if (!heroReveal.active) releaseHeroIntroLock()'),'scroll stays locked until the camera has rested and the reveal has finished');
const styles = await (await import('node:fs/promises')).readFile('styles.css','utf8');
assert(/@media \(hover: hover\) and \(pointer: fine\) \{\s*html\.splat-reveal-pending:not\(\.splat-load-slow\) \{\s*overflow: hidden;/.test(styles),'the scrollbar is hidden through the reveal and camera descent on fine pointers only');
assert(!/html\.splat-reveal-pending[^{]*\{[^}]*touch-action/.test(styles),'touch-action is never set on the root: iOS 18+ leaves touch scrolling broken after it is removed');
assert(!/html\.splat-reveal-pending[^{]*\.splat-loader[^{]*\{[^}]*touch-action/.test(styles),'the loader does not set touch-action either');
assert(!indexHtml.includes('touch-action:none'),'the inline critical style does not set touch-action on the root');
assert(indexHtml.includes('@media (hover: hover) and (pointer: fine){html.splat-reveal-pending:not(.splat-load-slow){overflow:hidden}}'),'the inline critical style mirrors the fine-pointer overflow rule');
assert(indexHtml.includes('<span class="splat-loader-rail" aria-hidden="true"><span class="splat-loader-fill"></span></span>'),'the loader is a hairline rail with a fill');
assert(indexHtml.includes('<span class="splat-loader-pct" id="splat-loader-pct">0</span>'),'the loader shows the download percentage');
assert(script.includes('onProgress: onSplatDownloadProgress'),'the hero scene reports download progress to the loader');
assert(script.includes('const SPLAT_LOAD_DOWNLOAD_SHARE = 0.9'),'the download owns the first 90% of the line; the sort and warm-up hold there');
assert(/if \(state === "ready"\) \{\s*setSplatLoadProgress\(1\);/.test(script),'the line completes when the scene is ready');
assert(styles.includes('transform: scaleX(var(--splat-load-progress));'),'the fill is a compositor-only transform');
assert(/:not\(\[data-splat-load-state="loading"\]\) \.splat-loader-rail \{\s*transform: scaleX\(0\);/.test(styles),'on ready the rail closes in on its centre, the reveal origin');
console.log('PASS: hidden shader warm-up, GPU fence completion, fully loaded scene and delayed reveal clock');

for(const durationMs of [500,5700,10000]) {
 const custom=fixture({durationMs});custom.reveal.start(0);
 custom.reveal.update(durationMs/2);assert.equal(custom.material.uniforms.heroRevealProgress.value,.5);
 custom.reveal.update(durationMs);assert.equal(custom.material.uniforms.heroRevealProgress.value,1);
 assert.equal(custom.reveal.active,false);
}
console.log('PASS: independent configurable cylinder growth duration');

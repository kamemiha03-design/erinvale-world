import "@babylonjs/loaders";
import { Engine } from "@babylonjs/core/Engines/engine.js";
import { createRoyalCity } from "./world/royalCity.js";
import { attachMobileControls } from "./player/controls.js";
import { createWorldAudio } from "./audio/audio.js";
import "./style.css";

window.__erinvaleBootStarted=true;
const canvas=document.querySelector("#renderCanvas");
// If iOS Safari drops the WebGL context (GPU memory pressure at high
// resolution), the canvas goes permanently black with no error. Recover
// by reloading once at the lighter quality preset instead.
canvas.addEventListener("webglcontextlost",event=>{
  event.preventDefault();
  try{
    if(!sessionStorage.getItem("erinvale-context-reload")){
      sessionStorage.setItem("erinvale-context-reload","1");
      localStorage.setItem("erinvale-quality","standard");
      location.reload();
      return;
    }
  }catch{}
  const copy=document.querySelector(".loading-copy");
  if(copy)copy.textContent="画面の描画が止まりました。タブを閉じて開き直してください。";
  document.querySelector("#loading")?.classList.remove("fade-out");
});
canvas.addEventListener("webglcontextrestored",()=>location.reload());
const loading=document.querySelector("#loading");
const hud=document.querySelector("#hud");
const mobileControls=document.querySelector("#mobile-controls");
const desktopHint=document.querySelector("#desktop-hint");

async function boot() {
  const isTouch=matchMedia("(pointer: coarse)").matches||navigator.maxTouchPoints>0;
  const engine=new Engine(canvas,true,{
    preserveDrawingBuffer:false,
    stencil:false,
    // MSAA on the default framebuffer. (The antialias argument above wins
    // over this option in Babylon, so this only documents the intent.)
    antialias:true,
    powerPreference:"high-performance",
    adaptToDeviceRatio:true,
  });
  // Mobile resolution. Babylon renders at canvas CSS size DIVIDED by the
  // hardware scaling level, so SMALLER is sharper: 1.0 = CSS pixels,
  // 0.5 = twice CSS pixels, ~0.33 = native on a DPR-3 iPhone. The old
  // 1.5 start therefore rendered BELOW CSS resolution (262x568 on an
  // iPhone 15, upscaled ~4.5x) -- that was the "rough image" complaint.
  // Quality presets (HUD toggle, saved): high starts at 2.5x CSS pixels
  // (982x2130 on iPhone 15) and may sharpen to near-native (1156x2506)
  // while 30 FPS holds; standard starts softer for heat/battery. Both
  // keep an adaptive safety valve that trades pixels away if frames
  // slip for more than a brief dip.
  const QUALITY_PRESETS={
    high:{start:.40,sharpest:.34,softest:.85},
    standard:{start:.65,sharpest:.55,softest:1.0},
  };
  let quality="high";
  try{if(localStorage.getItem("erinvale-quality")==="standard")quality="standard";}catch{}
  let mobileScale=QUALITY_PRESETS[quality].start;
  let lastScaleCheck=performance.now();
  let lastScaleChange=lastScaleCheck;
  let lowFpsChecks=0;
  const bootTime=lastScaleCheck;
  if(isTouch) engine.setHardwareScalingLevel(mobileScale);
  const world=await createRoyalCity(engine,canvas);
  // Shareable viewpoints: ?view=palace starts at the palace forecourt
  // looking up the grand stair; default is the plaza spawn.
  const viewPresets={
    palace:[7,3.4,-74,.10,-.20],
    guild:[-6,2.4,8,-.55,-.08],
    fountain:[24,2.6,20,.55,-.05],
    // Interior viewpoints for checking the furnished rooms.
    "palace-entrance":[0,10.34,-114.9,0,-.08],
    "palace-hall":[0,10.34,-144.5,0,.02],
    "palace-throne":[0,10.34,-166.5,0,.02],
    "palace-dining":[19.75,10.34,-156.5,0,.03],
    "palace-ballroom":[-19.75,10.34,-156.5,0,.03],
    "palace-gallery":[0,17.92,-139.2,Math.PI,.20],
    "palace-prince":[-19.75,17.92,-135.5,0,.03],
    "palace-princess":[19.75,17.92,-135.5,0,.03],
    "guild-inside":[-23,2.3,-11.2,0,.05],
    tavern:[-27.6,2.1,9.6,.62,.05],
    library:[-41.5,2.8,-81.5,-Math.PI/2,.04],
    "library-entrance":[-29.5,2.7,-84,-Math.PI/2,-.07],
    bakery:[-51,2.1,23.2,0,.03],
    apothecary:[38,2.1,-33.6,0,.03],
    bath:[30,2.4,47.5,0,.05],
    velvet:[91,2.0,-4.4,0,.02],
    "velvet-suite":[89,6.17,-11.6,0,.04],
    "velvet-gallery":[94.5,6.17,-11.9,-.5,.18],
    "velvet-face":[89.1,1.82,-14.55,0,.02],
    people:[11.5,1.72,13.8,-2.25,.02],
    horse:[20.5,1.9,-77.7,-Math.PI/2,.02],
    yggdrasil:[0,1.72,27,.16,-.34],
  };
  const viewName=new URLSearchParams(location.search).get("view");
  if(viewName&&viewPresets[viewName])world.teleport(...viewPresets[viewName]);
  window.__erinvale=world;
  const audio=createWorldAudio();
  // Door movement uses the same unlocked Web Audio context as the ambience.
  world.onDoor=(opening)=>audio.playDoor(opening);
  const mapToggle=document.querySelector("#map-toggle"),mapPanel=document.querySelector("#world-map"),mapClose=document.querySelector("#map-close");
  const setMapOpen=open=>{mapPanel?.classList.toggle("hidden",!open);mapToggle?.setAttribute("aria-expanded",String(open));mapToggle?.setAttribute("aria-label",open?"全体地図を閉じる":"全体地図を開く");};
  mapToggle?.addEventListener("click",()=>setMapOpen(mapPanel?.classList.contains("hidden")));
  mapClose?.addEventListener("click",()=>setMapOpen(false));
  window.addEventListener("keydown",event=>{if(event.key==="Escape")setMapOpen(false);});

  world.onMovement=(moving,position,location)=>{
    document.body.classList.toggle("moving",!!moving);
    // Full map and minimap share one conversion so both dots always agree.
    const mapCx=Math.max(4,Math.min(356,(position.x+112)/224*360)).toFixed(1);
    const mapCy=Math.max(4,Math.min(466,(80-position.z)/270*470)).toFixed(1);
    for(const mapDot of document.querySelectorAll("#map-player,#minimap-player")){mapDot.setAttribute("cx",mapCx);mapDot.setAttribute("cy",mapCy);}


    const tavern=position.x>-27.8&&position.x<-14.2&&position.z>1.4&&position.z<10.6;
    const guild=position.x>-27.8&&position.x<-14.2&&position.z>-20.4&&position.z<-11.6;
    const palace=position.z<-72;
    audio.setMovement(moving,position,palace?"palace":tavern?"tavern":guild?"guild":location.includes("市場")?"market":"town");
  };
  attachMobileControls(world,audio);
  if(isTouch)mobileControls.classList.remove("hidden");
  else desktopHint.classList.remove("hidden");

  // Image-quality toggle (touch only; desktop already renders at native
  // device pixels). Switching resets the adaptive scaler to the preset's
  // starting level so the change is visible immediately.
  const qualityToggle=document.querySelector("#quality-toggle");
  if(qualityToggle&&isTouch){
    const applyQualityLabel=()=>{
      qualityToggle.textContent=quality==="high"?"画質 高":"画質 標準";
      qualityToggle.setAttribute("aria-pressed",String(quality==="high"));
    };
    applyQualityLabel();
    qualityToggle.classList.remove("hidden");
    qualityToggle.addEventListener("click",()=>{
      quality=quality==="high"?"standard":"high";
      lowFpsChecks=0;
      mobileScale=QUALITY_PRESETS[quality].start;
      engine.setHardwareScalingLevel(mobileScale);
      lastScaleChange=performance.now();
      try{localStorage.setItem("erinvale-quality",quality);}catch{}
      applyQualityLabel();
    });
  }

  // Cap mobile rendering at 30 FPS: smoother than the old 16 FPS cap while
  // still bounding sustained GPU heat. Resolution (below) is the first
  // thing traded away when a device cannot hold the frame rate.
  let lastMobileFrame=0;
  engine.runRenderLoop(()=>{
    if(document.hidden)return;
    const now=performance.now();
    if(isTouch && now-lastMobileFrame<1000/30)return;
    const elapsed=lastMobileFrame?Math.min((now-lastMobileFrame)/1000,.1):engine.getDeltaTime()/1000;
    lastMobileFrame=now;

    // Two-way adaptive resolution. It never removes meshes, polygons,
    // materials, animation, or world detail -- only pixel count changes.
    // A brief dip (loading a district, a door opening) must not blur the
    // image: resolution only drops after low FPS persists across checks,
    // except for a severe drop, which still reacts at once. It rises
    // slowly (with a cooldown) while 30 FPS holds.
    if(isTouch && now-bootTime>4000 && now-lastScaleCheck>1500) {
      lastScaleCheck=now;
      const fps=engine.getFps();
      const preset=QUALITY_PRESETS[quality];
      let next=mobileScale;
      // Larger level = fewer pixels.
      if(fps<18) { next=Math.min(preset.softest,mobileScale+.06); lowFpsChecks=0; }
      else if(fps<25) {
        // ~3s of sustained low FPS before giving up sharpness.
        if(++lowFpsChecks>=2) { next=Math.min(preset.softest,mobileScale+.04); lowFpsChecks=0; }
      }
      else if(fps<28) {
        // Mild slip: hold on longer (~4.5s) and step down gently.
        if(++lowFpsChecks>=3) { next=Math.min(preset.softest,mobileScale+.03); lowFpsChecks=0; }
      }
      else {
        lowFpsChecks=0;
        if(fps>=29.5 && now-lastScaleChange>6000) next=Math.max(preset.sharpest,mobileScale-.02);
      }
      if(next!==mobileScale) {
        mobileScale=next;
        engine.setHardwareScalingLevel(mobileScale);
        lastScaleChange=now;
      }
    }

    world.update(elapsed);
    world.scene.render();
  });
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden) {
      lastMobileFrame=0;
      lastScaleCheck=performance.now();
      lastScaleChange=lastScaleCheck;
      lowFpsChecks=0;
    }
  });
  window.addEventListener("resize",()=>engine.resize(),{passive:true});
  loading.classList.add("fade-out");
  hud.classList.remove("hidden");
  window.__erinvaleReady=true;
  clearTimeout(window.__erinvaleWatchdog);
  setTimeout(()=>loading.remove(),900);
}
boot().catch(error=>{
  console.error("Erinvale failed to start:",error);
  loading.innerHTML='<div class="loading-mark">✧</div><h1>ERINVALE</h1><p class="loading-copy">読み込みに失敗しました。</p>';
  const detail=document.createElement("p");
  detail.className="loading-copy";
  detail.style.cssText="max-width:90%;margin:12px auto;font-size:12px;line-height:1.6;overflow-wrap:anywhere;color:#f2c9a0";
  detail.textContent="診断情報: "+String(error?.name||"Error")+" — "+String(error?.message||error||"原因不明");
  loading.appendChild(detail);
});
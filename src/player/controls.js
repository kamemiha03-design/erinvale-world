import { Vector3 } from "@babylonjs/core/Maths/math.vector.js";

// Touch-first controls tuned for a motion-sickness-prone player:
// - Horizontal drag turns further per finger movement, vertical drag is
//   deliberately muted (pitch swings are a major sickness trigger).
// - No double-tap auto-walk (it fired by accident while looking around);
//   the explicit walk button remains.
// - The stick has a dead zone and a gentle response curve so small tilts
//   creep and full tilt walks, instead of lurching at full speed.
// - Hold-to-turn buttons give a drag-free way to change facing.
// - Two-finger pinch zooms the field of view like a photo app: spread
//   to magnify, pinch in to widen. It only acts while both fingers are
//   down, and the remaining finger never jumps into a look-drag.
export function attachMobileControls(world, audio) {
  const pad=document.querySelector("#move-pad");
  const knob=document.querySelector("#move-knob");
  const canvas=document.querySelector("#renderCanvas");
  const interact=document.querySelector("#interact");
  const bgmToggle=document.querySelector("#bgm-toggle");
  const walkToggle=document.querySelector("#walk-toggle");
  const comfortToggle=document.querySelector("#comfort-toggle");
  const turnLeft=document.querySelector("#turn-left");
  const turnRight=document.querySelector("#turn-right");
  const fovReset=document.querySelector("#fov-reset");
  const hint=document.querySelector("#hint");
  const state={x:0,y:0,pointer:null,lookPointer:null,lastX:0,lastY:0,keys:new Set(),autoWalk:false,turnDir:0,comfortStrong:true};
  try{state.comfortStrong=localStorage.getItem("erinvale-comfort")!=="weak";}catch{}
  const applyComfort=()=>{
    world.setComfort?.(state.comfortStrong);
    document.body.classList.toggle("comfort-strong",state.comfortStrong);
    if(comfortToggle){
      comfortToggle.textContent=state.comfortStrong?"酔い対策 強":"酔い対策 弱";
      comfortToggle.setAttribute("aria-pressed",String(state.comfortStrong));
    }
    try{localStorage.setItem("erinvale-comfort",state.comfortStrong?"strong":"weak");}catch{}
  };
  const setWalk=(enabled)=>{
    state.autoWalk=enabled;
    walkToggle?.classList.toggle("active",enabled);
    if(walkToggle)walkToggle.textContent=enabled?"止まる ■":"前へ歩く ▶";
    hint.textContent=enabled?"前進中 —「止まる」で停止。◀ ▶で向き、2本指で拡大縮小":"左下スティックで移動／なでて向き／2本指で拡大縮小";
  };
  const release=()=>{
    state.x=0;state.y=0;state.pointer=null;
    knob.style.transform="translate(0, 0)";
  };
  function moveStick(event){
    const rect=pad.getBoundingClientRect();
    const dx=event.clientX-(rect.left+rect.width/2),dy=event.clientY-(rect.top+rect.height/2);
    const radius=rect.width*.36,length=Math.hypot(dx,dy),scale=length>radius?radius/length:1;
    const x=dx*scale,y=dy*scale;
    knob.style.transform=`translate(${x}px, ${y}px)`;
    // Dead zone + soft curve: ignore fingertip jitter, creep at small
    // tilts, reach full speed only near the rim.
    const mag=Math.min(1,length/radius),dead=.14;
    if(mag<dead){state.x=0;state.y=0;return;}
    const shaped=Math.pow((mag-dead)/(1-dead),1.25);
    state.x=(dx/(length||1))*shaped;
    state.y=-(dy/(length||1))*shaped;
  }
  pad.addEventListener("pointerdown",event=>{
    event.preventDefault();event.stopPropagation();
    state.pointer=event.pointerId;
    pad.setPointerCapture(event.pointerId);
    moveStick(event);audio.unlock();
  });
  pad.addEventListener("pointermove",event=>{
    if(event.pointerId===state.pointer)moveStick(event);
  });
  pad.addEventListener("pointerup",event=>{
    if(event.pointerId===state.pointer)release();
  });
  pad.addEventListener("pointercancel",release);
  pad.addEventListener("lostpointercapture",release);

  // Canvas pointers are tracked in a map so one finger looks around and
  // two fingers pinch-zoom, without the two gestures fighting. The
  // stick and buttons live on separate elements, so they never enter
  // this map and keep working during a pinch.
  const canvasPointers=new Map();
  let pinch=null; // {startDistance, startFov} while two fingers are down
  const pointerDistance=()=>{
    const [a,b]=[...canvasPointers.values()];
    return Math.hypot(a.x-b.x,a.y-b.y);
  };
  canvas.addEventListener("pointerdown",event=>{
    audio.unlock();
    if(event.pointerType==="touch"||event.pointerType==="pen"){
      event.preventDefault();
      canvasPointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
      try{canvas.setPointerCapture(event.pointerId);}catch{}
      if(canvasPointers.size===2){
        // Second finger down: stop looking, start pinching from the
        // current target FOV so there is no jump.
        state.lookPointer=null;
        pinch={startDistance:Math.max(1,pointerDistance()),startFov:world.getPose().targetFov};
      }else if(canvasPointers.size===1){
        state.lookPointer=event.pointerId;
        state.lastX=event.clientX;
        state.lastY=event.clientY;
      }
      // A third finger is ignored until fingers lift.
    }else if(event.pointerType==="mouse"){
      canvas.requestPointerLock?.();
    }
  });
  canvas.addEventListener("pointermove",event=>{
    const tracked=canvasPointers.get(event.pointerId);
    if(tracked){tracked.x=event.clientX;tracked.y=event.clientY;}
    if(pinch&&canvasPointers.size>=2){
      // Spread fingers (distance grows) -> FOV shrinks -> magnified,
      // exactly like zooming a photo. World clamps the FOV range and
      // eases toward the target; nothing moves after fingers lift
      // beyond settling onto that target.
      const distance=Math.max(1,pointerDistance());
      world.setFov(pinch.startFov*pinch.startDistance/distance);
      return;
    }
    if(event.pointerId!==state.lookPointer)return;
    const dx=event.clientX-state.lastX,dy=event.clientY-state.lastY;
    state.lastX=event.clientX;state.lastY=event.clientY;
    // Yaw: ~0.013 rad/px, so a 120px thumb swipe turns about 90 degrees.
    // Pitch: roughly a quarter of that, and world.turn clamps the range.
    const yawSens=state.comfortStrong?.013:.016;
    const pitchSens=state.comfortStrong?.0032:.0045;
    world.turn(dx*yawSens,dy*pitchSens);
  });
  const endLook=event=>{
    canvasPointers.delete(event.pointerId);
    if(canvasPointers.size<2)pinch=null;
    if(event.pointerId===state.lookPointer)state.lookPointer=null;
    // If one pinch finger remains, it deliberately does NOT become a
    // look-drag (that would jerk the view); lift and touch again.
  };
  canvas.addEventListener("pointerup",endLook);
  canvas.addEventListener("pointercancel",endLook);
  canvas.addEventListener("lostpointercapture",endLook);
  // Desktop: mouse wheel zooms the same way (scroll up = magnify).
  canvas.addEventListener("wheel",event=>{
    event.preventDefault();
    world.zoomFov(Math.exp(event.deltaY*.001));
  },{passive:false});
  fovReset?.addEventListener("click",()=>{
    audio.unlock();
    world.resetFov();
    hint.textContent="視野を標準に戻しました";
  });
  document.addEventListener("mousemove",event=>{
    if(document.pointerLockElement===canvas)world.turn(event.movementX*.0032,event.movementY*.0018);
  });
  document.addEventListener("pointerlockchange",()=>{
    if(document.pointerLockElement!==canvas&&state.keys.size===0)setWalk(false);
  });
  window.addEventListener("keydown",event=>{
    const key=event.key.toLowerCase();
    if(["w","a","s","d","arrowup","arrowdown","arrowleft","arrowright"].includes(key))event.preventDefault();
    state.keys.add(key);
    if(key==="e"&&!event.repeat)world.interact();
    audio.unlock();
  });
  window.addEventListener("keyup",event=>state.keys.delete(event.key.toLowerCase()));
  window.addEventListener("blur",()=>{
    state.keys.clear();release();setWalk(false);state.turnDir=0;
    canvasPointers.clear();pinch=null;state.lookPointer=null;
  });
  interact.addEventListener("click",()=>{audio.unlock();world.interact();});
  bgmToggle?.addEventListener("click",()=>{
    audio.unlock();
    const enabled=audio.toggleMusic();
    bgmToggle.textContent=enabled?"♫ BGM ON":"♫ BGM OFF";
    bgmToggle.setAttribute("aria-pressed",String(enabled));
  });
  walkToggle?.addEventListener("click",()=>{
    audio.unlock();setWalk(!state.autoWalk);
  });
  comfortToggle?.addEventListener("click",()=>{
    audio.unlock();
    state.comfortStrong=!state.comfortStrong;
    applyComfort();
    hint.textContent=state.comfortStrong?"酔い対策「強」: ゆっくり歩き、上下の視点は控えめ":"酔い対策「弱」: 少し速く歩けます";
  });

  // Hold-to-turn buttons: steady ~55 deg/s (strong) so facing can be
  // changed without dragging at all. Stops the moment the finger lifts.
  let turnFrame=0,turnLast=0;
  const turnStep=now=>{
    if(!state.turnDir){turnFrame=0;return;}
    const dt=Math.min(.05,(now-turnLast)/1000||0);
    turnLast=now;
    world.turn(state.turnDir*(state.comfortStrong?.95:1.25)*dt,0);
    turnFrame=requestAnimationFrame(turnStep);
  };
  const bindTurn=(button,dir)=>{
    if(!button)return;
    const start=event=>{
      event.preventDefault();event.stopPropagation();audio.unlock();
      state.turnDir=dir;turnLast=performance.now();
      button.classList.add("active");
      if(!turnFrame)turnFrame=requestAnimationFrame(turnStep);
    };
    const stop=()=>{
      if(state.turnDir===dir)state.turnDir=0;
      button.classList.remove("active");
    };
    button.addEventListener("pointerdown",start);
    button.addEventListener("pointerup",stop);
    button.addEventListener("pointercancel",stop);
    button.addEventListener("pointerleave",stop);
    button.addEventListener("contextmenu",event=>event.preventDefault());
  };
  bindTurn(turnLeft,-1);
  bindTurn(turnRight,1);

  applyComfort();
  world.setMovementSource(()=>{
    let x=state.x,y=state.y;
    if(state.keys.has("a")||state.keys.has("arrowleft"))x-=1;
    if(state.keys.has("d")||state.keys.has("arrowright"))x+=1;
    if(state.keys.has("w")||state.keys.has("arrowup"))y+=1;
    if(state.keys.has("s")||state.keys.has("arrowdown"))y-=1;
    if(state.autoWalk)y=Math.max(y,1);
    const len=Math.hypot(x,y);
    if(len>1){x/=len;y/=len;}
    return new Vector3(x,0,y);
  });
}

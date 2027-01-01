import{j as a}from"./site-CET-BDYE.js";var l="--ld-duration",s="--ld-play-state",c="--ld-size",o=`var(${c}, 20px)`,u={arc:800,atom:1e3,blocks:1300,"bouncing-dots":500,cascade:1500,"circular-dots":800,classic:1200,"classic-v2":800,clock:1200,comet:700,compass:500,dual:1e3,eclipse:1200,flip:1200,gather:1600,leap:1800,"linear-dots":900,loading:1e3,morph:1200,orbit:750,pulse:1200,radar:1500,ring:800,ripple:1200,slide:2400,snake:1400,swirl:1200,trace:1200,wave:900};function $(n){return`var(${l}, ${u[n]}ms)`}var m=`var(${s}, running)`;function p(n,e,r){return`animation: ${[e].flat().map(i=>`${i} ${$(n)} ${r} infinite`).join(", ")};
  animation-play-state: ${m};`}function f({children:n,name:e}){return a.jsx("style",{href:`ld-${e}`,precedence:"loading-dev",children:n})}function v(n,{className:e,color:r,duration:i,playState:t,size:d=20}){return{"aria-hidden":!0,className:[`ld-${n}`,e].filter(Boolean).join(" "),style:{[c]:`${d}px`,...r===void 0?null:{color:r},...i===void 0?null:{[l]:`${i}ms`},...t===void 0?null:{[s]:t}}}}var g="linear";function h(n,e=g){let r=`ld-${n}-spin`;return e==="linear"?r:`${r} ${r}-${e}`}var x=`to {
    transform: rotate(360deg);
  }`;function j(n,e=x){return`
.ld-${n}-spin {
  transform-origin: center;
  ${p(n,`ld-${n}-rotate`,"linear")}
}

.ld-${n}-spin-ease-in-out {
  animation-timing-function: ease-in-out;
}

.ld-${n}-spin-stacked {
  animation-name: ld-${n}-rotate, ld-${n}-rotate;
  animation-timing-function: linear, ease-in-out;
  animation-composition: add;
}

@keyframes ld-${n}-rotate {
  ${e}
}

@media (prefers-reduced-motion: reduce) {
  .ld-${n}-spin {
    animation: none;
  }
}
`}var k="round";function y(n=k){return n==="flat"?"butt":"round"}var b=`
.ld-arc {
  width: ${o};
  height: ${o};
}

${j("arc")}
`;function N({cap:n,easing:e,...r}){return a.jsxs(a.Fragment,{children:[a.jsx(f,{name:"arc",children:b}),a.jsx("svg",{...v("arc",r),fill:"none",role:"presentation",viewBox:"0 0 24 24",children:a.jsx("circle",{className:h("arc",e),cx:"12",cy:"12",r:"10",stroke:"currentColor",strokeDasharray:"18 44.8",strokeLinecap:y(n),strokeWidth:"2.5"})})]})}export{N as default};

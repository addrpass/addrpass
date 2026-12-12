// @ts-nocheck
/*
 * The film "The flow in one minute" and its five step videos. One imperative
 * timeline: every frame is a pure function of time, synced to the narration.
 * Kept imperative on purpose (it draws ~200 nodes per frame). The player around
 * it is in player.ts, its words in copy/ and its timings in timing/, one file
 * per language.
 */
import type { FlowCopy } from "./copy";
import type { Film } from "./player";
export type FilmTrack = "film" | "s1" | "s2" | "s3" | "s4" | "s5";
const markup = (W: FlowCopy["ui"]) => `
<svg data-f="world" viewBox="0 0 1920 1080" aria-hidden="true"></svg>
<div class="abs" style="left:110px;top:56px;width:980px"><div class="lab" data-f="lab"></div><h2 class="hl" data-f="hl"></h2></div>
<div class="abs glass scr" data-f="scr0"><div class="k">${W.copies}</div><div class="v" style="font-size:96px;line-height:1" data-f="cnt">0</div><div class="s" data-f="cntl">&nbsp;</div></div>
<div class="abs glass scr" data-f="scr1"><div class="k">${W.pass} <span class="pill">${W.active}</span></div><div class="m" style="font-size:38px">AP-7X3K-9M2P</div><div class="s">${W.scope}</div><div class="s">${W.encrypted}</div></div>
<div class="abs glass scr" data-f="scr2"><div class="k">${W.database}</div><div class="m">ship_to: ap_tok_7X3K9M2P</div><div class="s" style="text-decoration:line-through">${W.fields}</div><div class="s">${W.notStored}</div></div>
<div class="abs glass scr" data-f="scr3" style="display:flex;gap:26px;align-items:center"><svg width="170" height="170" viewBox="0 0 11 11" fill="#1B1440"><path d="M0 0h3v3H0zM8 0h3v3H8zM0 8h3v3H0zM4 0h1v1H4zM6 0h1v2H6zM4 2h2v1H4zM0 4h2v1H0zM3 4h1v2H3zM5 4h2v1H5zM8 4h1v1H8zM10 4h1v2h-1zM1 6h1v1H1zM4 6h1v1H4zM6 6h2v1H6zM4 8h1v1H4zM6 8h1v2H6zM8 8h1v1H8zM10 8h1v1h-1zM4 10h1v1H4zM8 10h3v1H8zM9 6h1v1H9z"/></svg><div><div class="k">${W.label}</div><div class="m" style="font-size:36px">NL-AMS-1016</div><div class="s">${W.noName}</div></div></div>
<div class="abs glass scr" data-f="scr4"><div class="k">${W.app}</div><div class="v" data-f="app4">${W.scanning}</div><div class="s" data-f="app4s">&nbsp;</div></div>
<div class="abs glass scr" data-f="scr5"><div class="k">${W.log}</div>${W.entries.map(([what,when],i)=>`<div class="row" data-f="lg${i}">${what}<span>${when}</span></div>`).join("")}</div>
<div class="abs badge" data-f="bd1" style="left:760px"></div>
<div class="abs badge" data-f="bd2" style="left:1230px"></div>
<div class="abs badge" data-f="bd3" style="left:1690px"></div>
<div class="abs fact" data-f="f0" style="left:110px"><i></i><span></span></div>
<div class="abs fact" data-f="f1" style="left:700px"><i></i><span></span></div>
<div class="abs fact" data-f="f2" style="left:1290px"><i></i><span></span></div>
<div class="abs glass" data-f="end">
<div style="display:flex;align-items:center;gap:22px"><svg width="84" height="84" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#1B1440"/><path d="M8 6h16a2 2 0 0 1 2 2v5.5a2.5 2.5 0 0 0 0 5V24a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2v-5.5a2.5 2.5 0 0 0 0-5V8a2 2 0 0 1 2-2Z" fill="#fff"/><rect x="10" y="8.5" width="5" height="5" rx="1.3" fill="#1B1440"/><rect x="11.7" y="10.2" width="1.6" height="1.6" rx=".4" fill="#fff"/><rect x="17" y="8.5" width="5" height="5" rx="1.3" fill="#1B1440"/><rect x="18.7" y="10.2" width="1.6" height="1.6" rx=".4" fill="#fff"/><rect x="10" y="18.5" width="5" height="5" rx="1.3" fill="#1B1440"/><rect x="11.7" y="20.2" width="1.6" height="1.6" rx=".4" fill="#fff"/><rect x="18.2" y="19.7" width="2.6" height="2.6" rx=".7" fill="#1B1440"/></svg><h2>${W.end}</h2></div>
<div class="cols">
${W.columns.map((c,i)=>`<div class="colx" data-f="e${i}"><h3>${c[0]}</h3>${c.slice(1).map((p)=>`<p>${p}</p>`).join("")}</div>`).join("\n")}
</div>
<div class="lab" style="font-size:30px">addrpass.com</div>
</div>
`;
const cl=(v)=>Math.max(0,Math.min(1,v)),seg=(p,a,b)=>cl((p-a)/(b-a)),eo=(x)=>1-Math.pow(1-x,3),eio=(x)=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2,lerp=(a,b,e)=>a+(b-a)*e;
/* The story is seven scenes; scenes 1 to 5 are also the step videos. */
export function flowFilm({name,scenes:SCENES,ui:W,timing}: FlowCopy): Film {
const CUES=timing.cues;
const TRACKS=[{id:"film",name,length:CUES.film[7],audio:timing.audio.film,captions:timing.captions.film}].concat([1,2,3,4,5].map((k)=>({id:"s"+k,name:k+" · "+SCENES[k].lab.split("· ")[1],length:CUES["s"+k],audio:timing.audio["s"+k],captions:timing.captions["s"+k]})));
function build($,U){
/* step: 0 for the film, 1 to 5 for a step video. L: the length of the track on screen. */
let step=0,L=CUES.film[7];
/* story position p: scene index plus progress within it */
function pos(t){if(step)return step+cl(t/L)*0.98;const c=CUES.film;for(let i=6;i>=0;i--)if(t>=c[i])return i+cl((t-c[i])/(c[i+1]-c[i]))*0.999;return 0;}
/* ---------- world ---------- */
const X=[270,760,1230,1690],INK="#1B1440";
const person=(x,body,cap)=>`<rect x="${x-30}" y="716" width="24" height="86" rx="12" fill="${INK}"/><rect x="${x+6}" y="716" width="24" height="86" rx="12" fill="${INK}"/><rect x="${x-46}" y="606" width="92" height="140" rx="40" fill="${body}"/><circle cx="${x}" cy="566" r="36" fill="#FFE8DA" stroke="${INK}" stroke-width="6"/>${cap?`<path d="M${x-38} 556a38 38 0 0 1 76 0h24v12h-100z" fill="${body}"/>`:""}<circle cx="${x-12}" cy="570" r="4" fill="${INK}"/><circle cx="${x+12}" cy="570" r="4" fill="${INK}"/><path d="M${x-10} 584q10 8 20 0" fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round"/><rect x="${x+40}" y="640" width="34" height="56" rx="7" fill="#fff" stroke="${INK}" stroke-width="5"/>`;
const chip=(id,w)=>`<g data-f="${id}" opacity="0"><rect x="${-w/2}" y="-30" width="${w}" height="60" rx="30" fill="${INK}"/><circle cx="${-w/2+32}" cy="-3" r="9" fill="#fff"/><path d="M${-w/2+28} 2l-3 14h14l-3-14z" fill="#fff"/><text x="18" y="9" text-anchor="middle" style="font-family:var(--font-mono)" font-weight="600" font-size="24" fill="#fff"></text></g>`;
const card=(id)=>`<g data-f="${id}" opacity="0"><rect x="-80" y="-50" width="160" height="100" rx="14" fill="#fff" stroke="#B42318" stroke-width="5"/><circle cx="-52" cy="-22" r="9" fill="#B42318"/><rect x="-34" y="-30" width="92" height="12" rx="6" fill="${INK}"/><rect x="-60" y="-2" width="118" height="12" rx="6" fill="#9C96AB"/><rect x="-60" y="22" width="84" height="12" rx="6" fill="#9C96AB"/></g>`;
const lbl=(x,s)=>`<rect x="${x-90}" y="822" width="180" height="46" rx="23" fill="#fff"/><text x="${x}" y="854" text-anchor="middle" style="font-family:var(--font-body)" font-weight="800" font-size="25" fill="${INK}">${s}</text>`;
$("world").innerHTML=`<defs><linearGradient id="hb${U}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF9FB6"/><stop offset="1" stop-color="#FF7E6B"/></linearGradient><linearGradient id="hl2${U}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8E9BFF"/><stop offset="1" stop-color="#3B36B8"/></linearGradient><linearGradient id="hr${U}" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4A3FC4"/><stop offset="1" stop-color="#1B1440"/></linearGradient></defs>
<g transform="translate(0 700) scale(1.3334 .731)"><path d="M0 200C260 90 560 130 800 180S1220 110 1440 170V520H0Z" fill="url(#hb${U})"/><path d="M0 330C220 320 430 380 660 460L760 520H0Z" fill="url(#hl2${U})"/><path d="M1440 320C1210 340 1010 420 780 520H1440Z" fill="url(#hr${U})"/></g>
<path data-f="road" d="M270 470Q515 360 760 470Q995 360 1230 470Q1460 360 1690 470" fill="none" stroke="#fff" stroke-width="5" stroke-dasharray="4 18" stroke-linecap="round" opacity=".9"/>
${X.map((x)=>`<ellipse cx="${x}" cy="806" rx="170" ry="22" fill="rgba(255,255,255,.6)"/>`).join("")}
<path d="M60 706L128 640L196 706Z" fill="${INK}"/><rect x="74" y="704" width="108" height="98" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="114" y="746" width="30" height="56" fill="#6C50D0"/>
<g data-f="lock" opacity="0"><circle cx="128" cy="610" r="34" fill="#fff" stroke="#047857" stroke-width="6"/><rect x="114" y="606" width="28" height="22" rx="5" fill="#047857"/><path d="M119 606v-8a9 9 0 0 1 18 0v8" fill="none" stroke="#047857" stroke-width="5"/></g>
${person(X[0],"#6C50D0",false)}
<rect x="655" y="630" width="210" height="172" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="643" y="600" width="234" height="48" rx="10" fill="${INK}"/><text x="760" y="634" text-anchor="middle" style="font-family:var(--font-body)" font-weight="800" font-size="27" fill="#fff" letter-spacing="3">${W.shop}</text><rect x="680" y="676" width="70" height="60" fill="#EBE5FF" stroke="${INK}" stroke-width="5"/><rect x="784" y="676" width="54" height="126" fill="#6C50D0"/>
<path d="M1096 648L1230 584L1364 648Z" fill="${INK}"/><rect x="1110" y="646" width="240" height="156" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="1176" y="700" width="108" height="102" fill="#EBE5FF" stroke="${INK}" stroke-width="5"/><path d="M1176 726h108M1176 752h108M1176 778h108" stroke="${INK}" stroke-width="3"/>
<rect x="1768" y="690" width="140" height="84" rx="14" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="1768" y="716" width="140" height="18" fill="#6C50D0"/><circle cx="1800" cy="780" r="20" fill="${INK}"/><circle cx="1880" cy="780" r="20" fill="${INK}"/>
${person(X[3],"#4A3E8A",true)}
${lbl(X[0],W.you)}${lbl(X[1],W.retailer)}${lbl(X[2],W.carrier)}${lbl(X[3],W.courier)}
<line data-f="beam" x1="1740" y1="668" x2="1590" y2="740" stroke="#6C50D0" stroke-width="8" stroke-linecap="round" opacity="0"/>
<g data-f="pc" opacity="0"><rect x="-48" y="-44" width="96" height="88" rx="8" fill="#FFDDB0" stroke="${INK}" stroke-width="6"/><rect x="-28" y="-24" width="56" height="40" rx="4" fill="#fff" stroke="${INK}" stroke-width="3"/><rect x="-20" y="-16" width="16" height="16" fill="${INK}"/><rect x="2" y="-14" width="20" height="5" fill="${INK}"/><rect x="2" y="-4" width="14" height="5" fill="${INK}"/></g>
${card("a0")}${card("a1")}${card("a2")}${card("a3")}${card("a4")}
${chip("k0",230)}${chip("k1",230)}${chip("k2",230)}${chip("k3",250)}${chip("tk",230)}`;
const P=(el,x,y,s,o)=>{el.setAttribute("transform",`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(3)})`);el.setAttribute("opacity",o.toFixed(3));};
const arc=(x1,x2,y,pk,e)=>[lerp(x1,x2,e),y-pk*4*e*(1-e)];
const O=(id,o,dy)=>{const el=$(id);el.style.opacity=cl(o).toFixed(3);if(dy!==undefined)el.style.translate=`0 ${dy.toFixed(1)}px`;};
const ADDR=[[760,410],[1180,410],[1300,480],[1690,410]],CL=["",...W.copied];
let lastScene=-1;
function render(t){
 const p=pos(t),sc=Math.floor(p),f=p-sc,S=SCENES[sc];
 if(sc!==lastScene){$("lab").textContent=S.lab;$("hl").textContent=S.hl;lastScene=sc;}
 const tin=step?eo(seg(t,0,0.6)):eo(seg(f,0,0.06));O("lab",tin);O("hl",tin,(1-tin)*18);
 /* scene 0: the address is copied */
 const wipe=eo(seg(p,1.0,1.14));
 P($("a0"),lerp(270,128,eio(seg(p,1.14,1.4))),lerp(430,700,eio(seg(p,1.14,1.4))),1-0.6*seg(p,1.14,1.4),eo(seg(p,0.03,0.1))*(1-seg(p,1.36,1.42)));
 let n=0;ADDR.forEach(([x,y],i)=>{const a=0.14+i*0.15,e=eio(seg(p,a,a+0.13));if(e>=1)n=i+1;const q=arc(270,x,430,90,e);P($("a"+(i+1)),q[0],lerp(q[1],y,e),1-wipe*0.5,seg(p,a,a+0.02)*(1-wipe));});
 $("cnt").textContent=n;$("cntl").textContent=CL[n]||" ";
 $("lock").setAttribute("opacity",eo(seg(p,1.4,1.52)).toFixed(3));
 /* tokens */
 const ex=seg(p,5.5,5.66),tx=(id,s)=>{$(id).querySelector("text").textContent=ex>0.5?W.expired:s;$(id).querySelector("rect").setAttribute("fill",ex>0.5?"#8A859A":INK);};
 tx("k0","AP-7X3K");tx("k1","AP-7X3K");tx("k2",W.zoneChip);tx("k3","09:00–13:00");tx("tk","AP-7X3K");
 const pop=(a)=>{const e=eo(seg(p,a,a+0.1));return[0.7+0.3*e,e];};
 let k=pop(1.42);P($("k0"),270,420,k[0],k[1]);
 k=pop(2.44);P($("k1"),760,420,k[0],k[1]);
 k=pop(3.34);P($("k2"),1230,420,k[0],k[1]);
 k=pop(4.56);P($("k3"),1690,420,k[0],k[1]);
 const fly=(a,b,x1,x2)=>{const e=seg(p,a,b);if(e<=0||e>=1)return false;const q=arc(x1,x2,420,70,eio(e));P($("tk"),q[0],q[1],1,1);return true;};
 if(!(fly(2.08,2.44,270,760)||fly(3.04,3.34,760,1230)))$("tk").setAttribute("opacity","0");
 /* parcel */
 let px=1330,py=756,po=eo(seg(p,3.4,3.52));
 if(p>4.04){const e=eio(seg(p,4.04,4.32));px=lerp(1330,1580,e);py=756-Math.sin(e*Math.PI)*30;}
 if(p>5.04){const q=arc(1580,400,756,190,eio(seg(p,5.04,5.44)));px=q[0];py=q[1];}
 P($("pc"),px,py,1,po);
 const scan=seg(p,4.34,4.4)*(1-seg(p,4.52,4.58));$("beam").setAttribute("opacity",(scan*(0.6+0.4*Math.sin(t*18))).toFixed(3));
 /* station badges */
 const bd=(id,a,html)=>{const e=eo(seg(p,a,a+0.1));$(id).innerHTML=ex>0.5?W.nothing:html;O(id,e*(1-seg(p,6.0,6.06)));};
 bd("bd1",2.52,W.badges[0]);bd("bd2",3.6,W.badges[1]);bd("bd3",4.64,W.badges[2]);
 /* screen cards */
 const vis=(i)=>{const on=sc===i?eo(seg(f,i===0?0.08:0.16,i===0?0.14:0.26))*(1-seg(f,0.96,1)):0;O("scr"+i,on,(1-on)*14);};
 for(let i=0;i<6;i++)vis(i);
 const shown=p>4.56;$("app4").textContent=shown?"Keizersgracht 221-B, Amsterdam":W.scanning;$("app4s").textContent=shown?W.recorded:W.point;
 [5.12,5.2,5.28,5.6].forEach((a,i)=>O("lg"+i,eo(seg(p,a,a+0.08))));
 /* facts (step videos) */
 [0,1,2].forEach((i)=>{const e=step?eo(seg(f,0.3+i*0.2,0.38+i*0.2)):0;O("f"+i,e,(1-e)*14);});
 /* end card */
 const en=eo(seg(p,6.03,6.12));O("end",en,(1-en)*24);[0,1,2].forEach((i)=>{const e=eo(seg(p,6.1+i*0.14,6.2+i*0.14));O("e"+i,e,(1-e)*18);});
 $("world").style.opacity=(1-en*0.5).toFixed(3);
 /* The end card carries the last words itself. */
 return en>0.5&&!step&&t>L-0.2;
}
return{
 render,
 enter(tr){step=tr.id==="film"?0:+tr.id.slice(1);L=tr.length;const f=step?SCENES[step].facts:[];[0,1,2].forEach((i)=>{$("f"+i).querySelector("span").textContent=f[i]||"";});lastScene=-1;},
 still(){return step?L*0.86:L-3.5;},
};
}
return { markup: markup(W), tracks: TRACKS, build };
}

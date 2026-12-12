// @ts-nocheck
/*
 * AddrPass explainer film. One imperative timeline: every frame is a pure
 * function of time, synced to a narrated audio track. Ported from the
 * standalone film page; kept imperative on purpose (it draws ~200 nodes per frame).
 */
export type FilmTrack = "film" | "s1" | "s2" | "s3" | "s4" | "s5";
export type FilmHandle = { setTrack(id: FilmTrack, play?: boolean): void; destroy(): void };
let uid = 0;
const MARKUP = `
<div class="tabs" data-f="tabs" role="group" aria-label="Video"></div>
<div class="frame" data-f="frame"><div data-f="stage">
<svg data-f="world" viewBox="0 0 1920 1080" aria-hidden="true"></svg>
<div class="abs" style="left:110px;top:56px;width:980px"><div class="lab" data-f="lab"></div><h2 class="hl" data-f="hl"></h2></div>
<div class="abs glass scr" data-f="scr0"><div class="k">Copies of your address</div><div class="v" style="font-size:96px;line-height:1" data-f="cnt">0</div><div class="s" data-f="cntl">&nbsp;</div></div>
<div class="abs glass scr" data-f="scr1"><div class="k">Pass <span class="pill">Active</span></div><div class="m" style="font-size:38px">AP-7X3K-9M2P</div><div class="s">Scope: delivery · Expires on delivery</div><div class="s">Address: encrypted in your vault</div></div>
<div class="abs glass scr" data-f="scr2"><div class="k">Retailer database · order 4471</div><div class="m">ship_to: ap_tok_7X3K9M2P</div><div class="s" style="text-decoration:line-through">street · postcode · phone</div><div class="s">Not stored.</div></div>
<div class="abs glass scr" data-f="scr3" style="display:flex;gap:26px;align-items:center"><svg width="170" height="170" viewBox="0 0 11 11" fill="#1B1440"><path d="M0 0h3v3H0zM8 0h3v3H8zM0 8h3v3H0zM4 0h1v1H4zM6 0h1v2H6zM4 2h2v1H4zM0 4h2v1H0zM3 4h1v2H3zM5 4h2v1H5zM8 4h1v1H8zM10 4h1v2h-1zM1 6h1v1H1zM4 6h1v1H4zM6 6h2v1H6zM4 8h1v1H4zM6 8h1v2H6zM8 8h1v1H8zM10 8h1v1h-1zM4 10h1v1H4zM8 10h3v1H8zM9 6h1v1H9z"/></svg><div><div class="k">Parcel label</div><div class="m" style="font-size:36px">NL-AMS-1016</div><div class="s">No name. No street.</div></div></div>
<div class="abs glass scr" data-f="scr4"><div class="k">Delivery app · courier 0417</div><div class="v" data-f="app4">Scanning…</div><div class="s" data-f="app4s">&nbsp;</div></div>
<div class="abs glass scr" data-f="scr5"><div class="k">Your access log</div><div class="row" data-f="lg0">Retailer · token received<span>11 Dec 16:02</span></div><div class="row" data-f="lg1">Carrier · zone read<span>12 Dec 06:10</span></div><div class="row" data-f="lg2">Courier 0417 · address read<span>12 Dec 10:42</span></div><div class="row" data-f="lg3">Pass expired<span>12 Dec 10:47</span></div></div>
<div class="abs badge" data-f="bd1" style="left:760px"></div>
<div class="abs badge" data-f="bd2" style="left:1230px"></div>
<div class="abs badge" data-f="bd3" style="left:1690px"></div>
<div class="abs fact" data-f="f0" style="left:110px"><i></i><span></span></div>
<div class="abs fact" data-f="f1" style="left:700px"><i></i><span></span></div>
<div class="abs fact" data-f="f2" style="left:1290px"><i></i><span></span></div>
<div class="abs" data-f="sub" aria-live="off"><span data-f="subt"></span></div>
<div class="abs glass" data-f="end">
<div style="display:flex;align-items:center;gap:22px"><svg width="84" height="84" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#1B1440"/><circle cx="16" cy="13" r="4.2" fill="#fff"/><path d="M14 15.5L12.6 24h6.8L18 15.5Z" fill="#fff"/><circle cx="16" cy="13" r="1.6" fill="#6C50D0"/></svg><h2>One address. Many passes.</h2></div>
<div class="cols">
<div class="colx" data-f="e0"><h3>People</h3><p>Share a token, not an address.</p><p>See every access.</p><p>Revoke at any time.</p></div>
<div class="colx" data-f="e1"><h3>Retailers</h3><p>No address in the database.</p><p>Nothing to leak.</p><p>Two API calls.</p></div>
<div class="colx" data-f="e2"><h3>Carriers</h3><p>Short labels: code and zone.</p><p>Address shown at the door only.</p><p>A scan record for every delivery.</p></div>
</div>
<div class="lab" style="font-size:30px">addrpass.com</div>
</div>
</div><button type="button" class="big" data-f="big" aria-label="Play"><svg aria-hidden="true" width="26" height="26" viewBox="0 0 16 16" fill="#fff"><path d="M5 3l8 5-8 5z"></path></svg></button></div>
<div class="bar"><button type="button" data-f="play" aria-label="Play">Play</button><input type="range" data-f="scrub" min="0" max="69.17" step="0.01" value="0" aria-label="Position"><output data-f="time">0:00 / 1:09</output></div>
<p class="note" data-f="note"></p>
<details data-f="tr"><summary>Transcript</summary><ol class="script" data-f="script"></ol></details>
<audio data-f="audio" preload="none"></audio>
`;
export function mountFilm(root: HTMLElement, opts: { track?: FilmTrack; tabs?: boolean; transcript?: boolean } = {}): FilmHandle {
const U = "-f" + ++uid;
let dead = false;
root.innerHTML = MARKUP;

const $=(i)=>root.querySelector('[data-f="'+i+'"]'),cl=(v)=>Math.max(0,Math.min(1,v)),seg=(p,a,b)=>cl((p-a)/(b-a)),eo=(x)=>1-Math.pow(1-x,3),eio=(x)=>x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2,lerp=(a,b,e)=>a+(b-a)*e;
/* ---------- story: seven scenes; scenes 1 to 5 are also the step videos ---------- */
const SCENES=[
{lab:"The problem",hl:"One order. Four copies of your address.",vo:"Every online order copies your home address. To the shop. To the warehouse. To the label on the box. To the driver's phone."},
{lab:"Step 1 · Share",hl:"Share a token. Not an address.",vo:"AddrPass changes one thing. You share a token, not an address. The address stays encrypted in your vault.",
 step:"Add your address once. AddrPass encrypts it before it is stored. Then create a pass. Choose what it reveals, how long it lasts, and how many times it can be read. Share it as a link or a QR code.",facts:["Encrypted, one key per account","Scope: full, delivery, zone, verify","Expiry, access limit and PIN"]},
{lab:"Step 2 · Retailer",hl:"The retailer stores a token.",vo:"The retailer receives the token and stores nothing else. No address in its database. Nothing to leak.",
 step:"At checkout, the customer approves a request. The retailer receives a token and keeps it with the order. It holds no street, no postcode and no phone number. A breach of its database exposes no addresses.",facts:["Two API calls: request, resolve","No address fields in the order","Smaller breach exposure"]},
{lab:"Step 3 · Label",hl:"The label carries a code.",vo:"The carrier receives only a delivery zone. The label carries a code. No name. No street.",
 step:"The retailer passes the token to its carrier. The carrier can read one thing: the delivery zone, enough to sort and route. The label shows a code and the zone. Anyone who sees the parcel sees no name and no street.",facts:["Zone scope: city and postcode","Short label: code and zone","Each handover is revocable"]},
{lab:"Step 4 · Delivery",hl:"The courier scans. For this delivery only.",vo:"The courier scans the code in the delivery app. The address appears for this delivery only, inside the delivery window. Every scan is recorded.",
 step:"On the route, the courier scans the label in the delivery app. The full address appears for that courier, for that parcel, inside the delivery window. Each scan is logged with its time. The record protects the customer and the courier in a dispute.",facts:["Shown in the delivery window only","Scan log: who, when, which parcel","Evidence for both sides"]},
{lab:"Step 5 · Expiry",hl:"Delivered. The token expires.",vo:"After delivery, the token expires. The address is gone from every system. You can also revoke it yourself, at any time.",
 step:"When the parcel is delivered, the token expires. The retailer, the carrier and the courier can no longer read the address. The owner sees every access in one log, and can revoke any pass early.",facts:["Automatic expiry on delivery","Revocation in one action","One log across every party"]},
{lab:"",hl:"",vo:"People keep their privacy. Retailers hold no address to protect. Carriers print clean labels and keep a record of every delivery. AddrPass. One address. Many passes."}];
/* Timings in seconds. Replaced with measured values when the narration is recorded. */
const CUES={"film": [0.0, 10.56, 18.28, 25.4, 31.87, 42.52, 51.45, 69.17], "s1": 16.11, "s2": 15.83, "s3": 17.83, "s4": 18.38, "s5": 14.62};
const AUDIO={"film": "/film/film.mp3", "s1": "/film/s1.mp3", "s2": "/film/s2.mp3", "s3": "/film/s3.mp3", "s4": "/film/s4.mp3", "s5": "/film/s5.mp3"};
const TIMED={"film": [[0.35, "Every online order copies your home address."], [3.72, "To the shop."], [5.07, "To the warehouse."], [6.57, "To the label on the box."], [8.57, "To the driver's phone."], [10.91, "AddrPass changes one thing."], [12.95, "You share a token, not an address."], [15.54, "The address stays encrypted in your vault."], [18.63, "The retailer receives the token and stores nothing else."], [21.74, "No address in its database."], [23.72, "Nothing to leak."], [25.75, "The carrier receives only a delivery zone."], [28.07, "The label carries a code."], [29.65, "No name."], [30.46, "No street."], [32.22, "The courier scans the code in the delivery app."], [35.31, "The address appears for this delivery only, inside the delivery window."], [39.88, "Every scan is recorded."], [42.87, "After delivery, the token expires."], [45.58, "The address is gone from every system."], [47.99, "You can also revoke it yourself, at any time."], [51.8, "People keep their privacy."], [54.1, "Retailers hold no address to protect."], [56.99, "Carriers print clean labels and keep a record of every delivery."], [61.44, "AddrPass."], [62.89, "One address."], [64.87, "Many passes."]], "s1": [[0.3, "Add your address once."], [2.27, "AddrPass encrypts it before it is stored."], [4.87, "Then create a pass."], [6.54, "Choose what it reveals, how long it lasts, and how many times it can be read."], [12.29, "Share it as a link or a QR code."]], "s2": [[0.3, "At checkout, the customer approves a request."], [3.5, "The retailer receives a token and keeps it with the order."], [6.87, "It holds no street, no postcode and no phone number."], [11.03, "A breach of its database exposes no addresses."]], "s3": [[0.3, "The retailer passes the token to its carrier."], [3.4, "The carrier can read one thing: the delivery zone, enough to sort and route."], [9.8, "The label shows a code and the zone."], [12.71, "Anyone who sees the parcel sees no name and no street."]], "s4": [[0.3, "On the route, the courier scans the label in the delivery app."], [4.65, "The full address appears for that courier, for that parcel, inside the delivery window."], [10.83, "Each scan is logged with its time."], [13.84, "The record protects the customer and the courier in a dispute."]], "s5": [[0.3, "When the parcel is delivered, the token expires."], [3.79, "The retailer, the carrier and the courier can no longer read the address."], [8.54, "The owner sees every access in one log, and can revoke any pass early."]]};
const TRACKS=[{id:"film",name:"Film",hash:"film"}].concat([1,2,3,4,5].map((k)=>({id:"s"+k,name:k+" · "+SCENES[k].lab.split("· ")[1],hash:"step-"+k,step:k})));
let TR=TRACKS[0],L=64,CAPS=[];
const words=(s)=>s.split(/\s+/).length;
function caps(text,a,b){const ss=text.match(/[^.!?]+[.!?]+/g).map((s)=>s.trim()),tot=ss.reduce((n,s)=>n+words(s)+1.2,0);let t=a;return ss.map((s)=>{const d=(b-a)*(words(s)+1.2)/tot,r=[t,s];t+=d;return r;});}
function setTrack(tr){TR=tr;CAPS=[];
 L=tr.step?CUES[tr.id]:CUES.film[7];CAPS=TIMED[tr.id];
 $("scrub").max=L;
 root.querySelectorAll('[data-f="tabs"] button').forEach((b)=>b.setAttribute("aria-pressed",b.dataset.id===tr.id));
 $("script").innerHTML=CAPS.map(([s,x])=>`<li><button type="button" data-t="${s}"><span>${fmt(s)}</span>${x}</button></li>`).join("");
 root.querySelectorAll(".script button").forEach((b)=>b.addEventListener("click",()=>seek(Math.max(0,+b.dataset.t))));
 const a=$("audio");a.pause();if(AUDIO[tr.id]){a.src=AUDIO[tr.id];$("note").textContent="";}else{a.removeAttribute("src");$("note").textContent="";}
 const f=tr.step?SCENES[tr.step].facts:[];[0,1,2].forEach((i)=>{$("f"+i).querySelector("span").textContent=f[i]||"";});
}
/* story position p: scene index plus progress within it */
function pos(t){if(TR.step)return TR.step+cl(t/L)*0.98;const c=CUES.film;for(let i=6;i>=0;i--)if(t>=c[i])return i+cl((t-c[i])/(c[i+1]-c[i]))*0.999;return 0;}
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
<rect x="655" y="630" width="210" height="172" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="643" y="600" width="234" height="48" rx="10" fill="${INK}"/><text x="760" y="634" text-anchor="middle" style="font-family:var(--font-body)" font-weight="800" font-size="27" fill="#fff" letter-spacing="3">SHOP</text><rect x="680" y="676" width="70" height="60" fill="#EBE5FF" stroke="${INK}" stroke-width="5"/><rect x="784" y="676" width="54" height="126" fill="#6C50D0"/>
<path d="M1096 648L1230 584L1364 648Z" fill="${INK}"/><rect x="1110" y="646" width="240" height="156" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="1176" y="700" width="108" height="102" fill="#EBE5FF" stroke="${INK}" stroke-width="5"/><path d="M1176 726h108M1176 752h108M1176 778h108" stroke="${INK}" stroke-width="3"/>
<rect x="1768" y="690" width="140" height="84" rx="14" fill="#fff" stroke="${INK}" stroke-width="6"/><rect x="1768" y="716" width="140" height="18" fill="#6C50D0"/><circle cx="1800" cy="780" r="20" fill="${INK}"/><circle cx="1880" cy="780" r="20" fill="${INK}"/>
${person(X[3],"#4A3E8A",true)}
${lbl(X[0],"You")}${lbl(X[1],"Retailer")}${lbl(X[2],"Carrier")}${lbl(X[3],"Courier")}
<line data-f="beam" x1="1740" y1="668" x2="1590" y2="740" stroke="#6C50D0" stroke-width="8" stroke-linecap="round" opacity="0"/>
<g data-f="pc" opacity="0"><rect x="-48" y="-44" width="96" height="88" rx="8" fill="#FFDDB0" stroke="${INK}" stroke-width="6"/><rect x="-28" y="-24" width="56" height="40" rx="4" fill="#fff" stroke="${INK}" stroke-width="3"/><rect x="-20" y="-16" width="16" height="16" fill="${INK}"/><rect x="2" y="-14" width="20" height="5" fill="${INK}"/><rect x="2" y="-4" width="14" height="5" fill="${INK}"/></g>
${card("a0")}${card("a1")}${card("a2")}${card("a3")}${card("a4")}
${chip("k0",230)}${chip("k1",230)}${chip("k2",230)}${chip("k3",250)}${chip("tk",230)}`;
const P=(el,x,y,s,o)=>{el.setAttribute("transform",`translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s.toFixed(3)})`);el.setAttribute("opacity",o.toFixed(3));};
const arc=(x1,x2,y,pk,e)=>[lerp(x1,x2,e),y-pk*4*e*(1-e)];
const O=(id,o,dy)=>{const el=$(id);el.style.opacity=cl(o).toFixed(3);if(dy!==undefined)el.style.translate=`0 ${dy.toFixed(1)}px`;};
const ADDR=[[760,410],[1180,410],[1300,480],[1690,410]],CL=["","Shop database","Shop + warehouse","Shop + warehouse + label","Shop + warehouse + label + driver"];
let lastScene=-1;
function render(t){
 const p=pos(t),sc=Math.floor(p),f=p-sc,S=SCENES[sc];
 if(sc!==lastScene){$("lab").textContent=S.lab;$("hl").textContent=S.hl;lastScene=sc;}
 const tin=TR.step?eo(seg(t,0,0.6)):eo(seg(f,0,0.06));O("lab",tin);O("hl",tin,(1-tin)*18);
 /* scene 0: the address is copied */
 const wipe=eo(seg(p,1.0,1.14));
 P($("a0"),lerp(270,128,eio(seg(p,1.14,1.4))),lerp(430,700,eio(seg(p,1.14,1.4))),1-0.6*seg(p,1.14,1.4),eo(seg(p,0.03,0.1))*(1-seg(p,1.36,1.42)));
 let n=0;ADDR.forEach(([x,y],i)=>{const a=0.14+i*0.15,e=eio(seg(p,a,a+0.13));if(e>=1)n=i+1;const q=arc(270,x,430,90,e);P($("a"+(i+1)),q[0],lerp(q[1],y,e),1-wipe*0.5,seg(p,a,a+0.02)*(1-wipe));});
 $("cnt").textContent=n;$("cntl").textContent=CL[n]||" ";
 $("lock").setAttribute("opacity",eo(seg(p,1.4,1.52)).toFixed(3));
 /* tokens */
 const ex=seg(p,5.5,5.66),tx=(id,s)=>{$(id).querySelector("text").textContent=ex>0.5?"EXPIRED":s;$(id).querySelector("rect").setAttribute("fill",ex>0.5?"#8A859A":INK);};
 tx("k0","AP-7X3K");tx("k1","AP-7X3K");tx("k2","ZONE 1016");tx("k3","09:00–13:00");tx("tk","AP-7X3K");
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
 const bd=(id,a,html)=>{const e=eo(seg(p,a,a+0.1));$(id).innerHTML=ex>0.5?"Nothing readable":html;O(id,e*(1-seg(p,6.0,6.06)));};
 bd("bd1",2.52,"Stores: <b>token only</b>");bd("bd2",3.6,"Sees: <b>zone only</b>");bd("bd3",4.64,"Sees address: <b>this delivery</b>");
 /* screen cards */
 const vis=(i)=>{const on=sc===i?eo(seg(f,i===0?0.08:0.16,i===0?0.14:0.26))*(1-seg(f,0.96,1)):0;O("scr"+i,on,(1-on)*14);};
 for(let i=0;i<6;i++)vis(i);
 const shown=p>4.56;$("app4").textContent=shown?"Keizersgracht 221-B, Amsterdam":"Scanning…";$("app4s").textContent=shown?"Delivery window 09:00–13:00 · scan recorded":"Point the camera at the label";
 [5.12,5.2,5.28,5.6].forEach((a,i)=>O("lg"+i,eo(seg(p,a,a+0.08))));
 /* facts (step videos) */
 [0,1,2].forEach((i)=>{const e=TR.step?eo(seg(f,0.3+i*0.2,0.38+i*0.2)):0;O("f"+i,e,(1-e)*14);});
 /* end card */
 const en=eo(seg(p,6.03,6.12));O("end",en,(1-en)*24);[0,1,2].forEach((i)=>{const e=eo(seg(p,6.1+i*0.14,6.2+i*0.14));O("e"+i,e,(1-e)*18);});
 $("world").style.opacity=(1-en*0.5).toFixed(3);
 /* caption */
 let cur=-1;CAPS.forEach(([s],i)=>{if(t>=s-0.05)cur=i;});
 $("subt").textContent=cur<0?"":CAPS[cur][1];$("sub").style.opacity=cur<0||en>0.5&&!TR.step&&t>L-0.2?0:1;
 return cur;
}
/* ---------- player ---------- */
const audio=$("audio");let playing=false,t0=0,clock0=0,useClock=true;
function fmt(s){return Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");}
const now=()=>useClock?t0+(performance.now()-clock0)/1000:audio.currentTime;
function ui(t,cur){$("scrub").value=t.toFixed(2);$("time").textContent=fmt(t)+" / "+fmt(L);root.querySelectorAll(".script button").forEach((b,i)=>b.classList.toggle("on",i===cur));}
function loop(){if(!playing||dead)return;const t=Math.min(now(),L);ui(t,render(t));if(t>=L-0.02){stop();return;}requestAnimationFrame(loop);}
function start(){$("big").hidden=true;if(now()>=L-0.05)seek(0);playing=true;$("play").textContent="Pause";$("play").setAttribute("aria-label","Pause");t0=now();clock0=performance.now();
 if(AUDIO[TR.id])audio.play().then(()=>{useClock=false;}).catch(()=>{useClock=true;});else useClock=true;requestAnimationFrame(loop);}
function stop(){$("big").hidden=false;if(useClock)t0=Math.min(now(),L);playing=false;audio.pause();$("play").textContent="Play";$("play").setAttribute("aria-label","Play");}
function seek(t){try{if(AUDIO[TR.id])audio.currentTime=t;}catch(e){}t0=t;clock0=performance.now();ui(t,render(t));}
function choose(tr){stop();useClock=true;setTrack(tr);lastScene=-1;seek(0);poster();}
/* Opening still: a complete frame, so the page never starts on an empty stage. */
function poster(){render(TR.step?L*0.86:L-3.5);}
$("tabs").innerHTML=TRACKS.map((tr)=>`<button type="button" data-id="${tr.id}" aria-pressed="false">${tr.name}</button>`).join("");
root.querySelectorAll('[data-f="tabs"] button').forEach((b)=>b.addEventListener("click",()=>choose(TRACKS.find((x)=>x.id===b.dataset.id))));
$("play").addEventListener("click",()=>(playing?stop():start()));
$("scrub").addEventListener("input",(e)=>seek(+e.target.value));
function fit(){const w=$("frame").clientWidth;if(w)$("stage").style.transform=`scale(${w/1920})`;}
const ro=new ResizeObserver(fit);ro.observe($("frame"));fit();
$("big").addEventListener("click",(e)=>{e.stopPropagation();start();});
$("frame").addEventListener("click",()=>(playing?stop():start()));
if(!opts.tabs)$("tabs").hidden=true;
if(!opts.transcript)$("tr").hidden=true;
choose(TRACKS.find((x)=>x.id===opts.track)||TRACKS[0]);
document.fonts.ready.then(()=>{if(!dead&&!playing)poster();});
return{
 setTrack(id,play){const tr=TRACKS.find((x)=>x.id===id);if(!tr)return;choose(tr);if(play)start();},
 destroy(){dead=true;stop();ro.disconnect();root.innerHTML="";},
};
}

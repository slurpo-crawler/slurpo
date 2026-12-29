import { candidates, assign, fold } from "./naming.mjs";
let seed=12345; const rnd=()=>{seed=(seed+0x6D2B79F5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296;}; const pick=a=>a[Math.floor(rnd()*a.length)];
const atoms=["a","A","b","B",".",".","html","js","JPG","jpg","con","NUL","%20","%2F","%3A","_","~","@","index","%E1%BB%87","e%CC%A3%CC%82","%E1%BB%86","%E9","%25E9","-","1","%C3%9F","ss","%CF%82","%CF%83","abcdefabcdef","~1","~","2","_long","x".repeat(70),"%E1%BB%87".repeat(40),"%C4%B0","%5C","com1"," ","%CD%B8","%EF%BF%BF","%F0%9F%98%80","%E2%80%AE"];
export const types=["text/html","text/plain","application/octet-stream","image/jpeg","text/javascript",null];
let small=false; export const setSmall=(v)=>{small=v}; const few=["a","A",".html","index","_",".","%2F","/"];
const seg=()=>small?Array.from({length:Math.floor(rnd()*3)},()=>pick(few)).join(""):Array.from({length:Math.floor(rnd()*4)},()=>pick(atoms)).join("");
export const mk=()=>{const n=Math.floor(rnd()*(small?2:4));const p=Array.from({length:n+1},seg).join("/");return (rnd()<.5?"http":"https")+"://"+(small?"h.example":pick(["h.example","h","h.example:8080","h.example_8080","con","[::1]"]))+"/"+p+(rnd()<.2?"?"+seg():"");};
const DEV=/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$) *(\.|$)/i;
export function valid(p){ if(p.length>240) return "len"; const ps=p.split("/"); if(ps.length<2) return "depth"; for(const [i,s] of ps.entries()){ if(!s) return "empty"; if(Buffer.byteLength(s)>200) return "bytes"; if(/[<>:"\\|?*\u0000-\u001f\u007f-\u009f]/.test(s)) return "char"; if(/[ .]$/.test(s)) return "trail"; if(DEV.test(s)) return "device"; if(s!==s.normalize("NFC")) return "nfc"; if(/^[^.]{1,6}~[0-9]{1,6}(\.[^.]{0,3})?$/.test(s)&&s.split(".")[0].length<=8) return "8.3"; const isExt=/.\.(?=[A-Za-z0-9]*[A-Za-z])[A-Za-z0-9]{1,12}$/.test(s); if(i===ps.length-1&&!isExt) return "file without extension"; if(i>0&&i<ps.length-1&&isExt) return "folder with extension"; if(i<ps.length-1&&fold(s)!==s) return "folder not folded";} return null; }
if (process.argv[1].endsWith("prop.mjs")) {
let n=0,marked=0;
for(let r=0;r<20000;r++){
  small=r%4>1; const m=new Map(); for(let i=0;i<12;i++){const u=mk(); const t=pick(types); const k=u.replace(/^https?:\/\//,""); if(!m.has(k)) m.set(k,{url:u,mediaType:t,folder:r%2===1});}
  const ins=[...m.values()]; const a=assign(ins); n+=a.size;
  if(a.size!==ins.length) throw new Error("lost");
  const keys=new Set([...a.values()].map(fold)); if(keys.size!==a.size) throw new Error("dup");
  const dirs=new Set(); for(const p of keys){const x=p.split("/"); while(x.pop()&&x.length) dirs.add(x.join("/"));} for(const k of keys) if(dirs.has(k)) throw new Error("file is folder "+k);
  for(const [id,p] of a){const v=valid(p); if(v) throw new Error(v+" "+id+" -> "+p); if(/~[0-9a-f]{12}\./.test(p)) marked++;}
  for(let k=0;k<4;k++){const s=[...ins].sort(()=>rnd()-.5); const b=assign(s); for(const [id,p] of a) if(b.get(id)!==p) throw new Error("order "+id);}
}
console.log("ok",n,"assignments,",marked,"marked, 4 shuffles each");
}

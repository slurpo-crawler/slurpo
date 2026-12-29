import fs from "node:fs"; import { fold } from "./naming.mjs";
const un=JSON.parse(fs.readFileSync("unassigned15.json","utf8")); const isUn=cp=>un.some(([a,b])=>cp>=a&&cp<=b);
const dir="fs/b3"; fs.mkdirSync(dir,{recursive:true});
const skip=[[0x3410,0x4dbf],[0x4e10,0x9fff],[0xac10,0xd7a3],[0xd800,0xdfff],[0xe010,0xf8ff],[0x17000,0x18cff],[0x20010,0x2f7ff],[0x2fa20,0x323af],[0xf0010,0xffffd],[0x100010,0x10fffd]];
const ino=new Map(); let made=0,bad=[],idem=0; const t=Date.now(); const all=[];
for(let cp=0x20;cp<0x110000;cp++){ const sk=skip.find(([a,b])=>cp>a&&cp<b); if(sk){cp=sk[1]-1;continue;} if(cp>=0xd800&&cp<=0xdfff) continue; if(isUn(cp)||cp===0x2f) continue;
  const c=String.fromCodePoint(cp).normalize("NFC"); if(fold(fold(c))!==fold(c)) idem++;
  const n="x"+c+"y"; const sub=dir+"/"+(cp>>9).toString(16); 
  try{fs.closeSync(fs.openSync(dir+"/"+n,"wx"));made++;all.push(n);}catch(e){if(e.code!=="EEXIST"){bad.push(cp.toString(16)+":"+e.code);continue;}}
  const i=fs.statSync(dir+"/"+n).ino; if(!ino.has(i)) ino.set(i,new Set()); ino.get(i).add(n);}
let g=0,miss=[]; for(const s of ino.values()) if(s.size>1){g++; if(new Set([...s].map(fold)).size>1) miss.push([...s].map(x=>[...x].slice(1,-1).map(y=>y.codePointAt(0).toString(16)).join("+")).join("="));}
const rd=new Set(fs.readdirSync(dir));
console.log({made,bad:bad.length,badSample:bad.slice(0,20),groups:g,missed:miss.length,sample:miss.slice(0,40),notIdempotent:idem,readdirSame:all.every(n=>rd.has(n)),ms:Date.now()-t});
fs.writeFileSync("fs/A.jpg","1");fs.writeFileSync("fs/t","2");fs.renameSync("fs/t","fs/a.jpg");console.log("rename over other case:",fs.readdirSync("fs").filter(x=>/jpg$/i.test(x)));

// Brute force: which code points can APFS store, and which distinct names does it treat as equal?
import fs from "node:fs";
const dir = "fs/bf"; fs.rmSync(dir,{recursive:true,force:true}); fs.mkdirSync(dir,{recursive:true});
export const fold = s => s.normalize("NFC").toUpperCase().toLowerCase().normalize("NFC");
const byKey = new Map(), bad = [], created=[];
let idem=[];
for (let cp=0x20; cp<0x110000; cp++) {
  if (cp>=0xd800&&cp<=0xdfff) continue;
  if (cp>=0xf0000) break;              // private planes
  if (cp>=0xe000&&cp<=0xf8ff&&cp>0xe010) continue;
  if (cp>=0x3400&&cp<=0x9fff&&cp>0x3410) continue;
  if (cp>=0xac00&&cp<=0xd7a3&&cp>0xac10) continue;
  if (cp>=0x20000&&cp<=0x3ffff&&cp>0x20010&&!(cp>=0x2f800&&cp<=0x2fa1f)) continue;
  if (cp===0x2f) continue;
  const c=String.fromCodePoint(cp).normalize("NFC"); 
  const f=fold(c); if (fold(f)!==f) idem.push(cp.toString(16));
  const name="x"+c+"y";
  let fd; try { fd=fs.openSync(dir+"/"+name,"wx"); fs.closeSync(fd); created.push(name);}
  catch(e){ if(e.code!=="EEXIST"){bad.push([cp.toString(16),e.code]);continue;} }
  const ino=fs.statSync(dir+"/"+name).ino;
  if(!byKey.has(ino)) byKey.set(ino,new Set()); byKey.get(ino).add(name);
}
const ranges={}; for(const [h,c] of bad){(ranges[c]??=[]).push(h)}
for(const c in ranges) console.log("cannot create",c,ranges[c].length,ranges[c].slice(0,20).join(" "));
let miss=[]; let groups=0;
for(const s of byKey.values()) if(s.size>1){groups++; const ks=new Set([...s].map(fold)); if(ks.size>1) miss.push([...s].map(x=>[...x].slice(1,-1).map(y=>y.codePointAt(0).toString(16)).join("+")).join("="));}
console.log("files",created.length,"APFS-equal groups",groups,"groups our fold misses",miss.length,miss.slice(0,40).join(" "));
console.log("fold not idempotent:",idem.length,idem.slice(0,20).join(" "));
const list=new Set(fs.readdirSync(dir)); console.log("readdir returns name as written for all:",created.every(n=>list.has(n)));
// rename over a name with another case
fs.writeFileSync("fs/A.jpg","1"); fs.writeFileSync("fs/t","2"); fs.renameSync("fs/t","fs/a.jpg"); console.log("rename over other case ->",fs.readdirSync("fs").filter(x=>/jpg/i.test(x)));
fs.rmSync(dir,{recursive:true,force:true});

import fs from "node:fs"; import { mk, types, setSmall } from "./prop.mjs"; import { assign } from "./naming.mjs";
let out=""; for(let r=0;r<4000;r++){setSmall(r%2===1);const m=new Map();for(let i=0;i<12;i++){const u=mk();const k=u.replace(/^https?:\/\//,"");if(!m.has(k))m.set(k,[u,types[(r*7+i)%types.length],r%4>1]);}
const a=assign([...m.values()].map(([url,mediaType,folder])=>({url,mediaType,folder})));out+=JSON.stringify({in:[...m.values()],out:Object.fromEntries(a)})+"\n";} fs.writeFileSync("random.jsonl",out);

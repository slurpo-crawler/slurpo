// Write every group and all rows as real files on this disk and compare with the paths.
import fs from "node:fs"; import path from "node:path"; import { rows, groups } from "./cases.mjs"; import { assign, claim, candidates, fold } from "./naming.mjs";
const list=[...rows.filter(r=>r.length>1).map(([url,mediaType,f])=>({url,mediaType,folder:f==="folder"})),...groups.flatMap(g=>g[2].map(([url,mediaType])=>({url,mediaType,folder:g[1]==="folder"})))];
const by=new Map(list.map(i=>[i.url.replace(/^https?:\/\//,""),i])); const a=assign([...by.values()]); const root="fs/tree-"+Date.now();
for(const [id,p] of a){const f=path.join(root,p);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,id,{flag:"wx"});}
const got=fs.readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>path.relative(root,path.join(e.parentPath,e.name))).sort(); const want=[...a.values()].sort();
console.log("files",want.length,"tree equal to paths:",JSON.stringify(got)===JSON.stringify(want));
// settled holder keeps, late better-ranked url is marked
const t=new Map(); claim(t,candidates({url:"https://example.com/Logo.png",mediaType:"image/png"})); for(const h of t.values()) h.settled=true; claim(t,candidates({url:"https://example.com/logo.png",mediaType:"image/png"})); console.log([...t.values()].map(h=>h.c.paths[h.level]));
// folder idempotence

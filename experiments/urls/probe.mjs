import {normalise} from './norm.mjs';
import fs from 'node:fs';
console.log(process.version, process.versions.ada, typeof URLPattern);
for (const s of ['https://e.com/^|[]{}`"<>\'','https://e.com/?^|[]{}`"<>\'','https://e.com/%2e%2E/a','https://e.com/a/.%2e/b','https://e.com./','https://straße.de/','https://faß.de/%zz','http://0x7f.1/','http://1.1/','https://e_x.com/','https://xn--a/','https://a b.com/','https://e.com/%%36%31','https:///e.com//a','http:\\\\e.com\\a\\b','https://e.com:/','https://e.com:0/','https://%65.com/','https://e.com/\u00e9?\u00e9'])
 { let raw; try{raw=new URL(s).href}catch(e){raw='ERR'}; console.log(JSON.stringify(s),'|',raw,'|',JSON.stringify(normalise(s))); }
// naming.md rows must be fixed points
const md=fs.readFileSync('../../docs/spec/naming.md','utf8');
let n=0,bad=[];
for(const m of md.matchAll(/^\| (?:G?\d+[a-z]?) \|.*?`(https?:\/\/[^`]*)`/gm)){
  const u=m[1].replace(/«([^×]*)×(\d+)»/g,(_,x,k)=>x.repeat(+k)); n++;
  const r=normalise(u); if(r.url!==u) bad.push([m[1],r]);
}
console.log('naming rows',n,'changed',bad.length,JSON.stringify(bad,null,1));
// idempotence fuzz
const al=['a','B','%','%2','%41','%2e','%2F','%e1%bb%87','%25','/','//','.','..','?','&','=','+',' ','ệ','e\u0323','^','|','\\','#','~','%7e',';',':','@','[',']','"','\'','*','$','%zz','\u{1F47B}','\ud800','\t'];
let f=0;
for(let i=0;i<400000;i++){let s='https://e.com/';const k=1+Math.random()*8|0;for(let j=0;j<k;j++)s+=al[Math.random()*al.length|0];
 const r=normalise(s); if(r.url===undefined) continue; const r2=normalise(r.url); if(r2.url!==r.url||/[^\x21-\x7e]/.test(r.url)||/%(?![0-9A-F]{2})/.test(r.url)||r.url.includes('#')){f++; if(f<5)console.log('NONIDEMP',JSON.stringify(s),r,r2)}}
console.log('fuzz failures',f);

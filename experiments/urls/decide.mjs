import {normalise} from './norm.mjs';
export const bare=h=>h.startsWith('www.')&&h.slice(4).includes('.')?h.slice(4):h;
const isIp=h=>/^\d+\.\d+\.\d+\.\d+$/.test(h)||h.startsWith('[');
// mock of the public suffix list
const SUF=['github.io','co.uk','com.vn','com','net','org','vn','uk','io','test','example'];
export function registrable(h){ if(isIp(h)||!h.includes('.')||h.endsWith('.'))return null; const s=SUF.filter(x=>h===x||h.endsWith('.'+x)).sort((a,b)=>b.length-a.length)[0]??h.split('.').at(-1); if(h===s)return null; return h.slice(0,-(s.length+1)).split('.').at(-1)+'.'+s;}
export function inScope(url,anchors,scope){
  if(scope==='any')return true; if(scope==='rules-only')return false;
  const u=new URL(url);
  return anchors.some(a=>{const s=new URL(a); if(u.port!==s.port)return false;
    if(scope==='subdomains'){const d=registrable(s.hostname);if(d)return u.hostname===d||u.hostname.endsWith('.'+d);return bare(u.hostname)===bare(s.hostname)}
    if(bare(u.hostname)!==bare(s.hostname))return false;
    if(scope==='host')return true;
    const f=s.pathname.slice(0,s.pathname.lastIndexOf('/')+1);
    return u.pathname.startsWith(f)||u.pathname+'/'===f;});
}
export function repeats(url){const segs=new URL(url).pathname.slice(1).split('/');if(segs.at(-1)==='')segs.pop();const m={};for(const s of segs)if((m[s]=(m[s]??0)+1)>=3)return true;return false}
const needsReadable=p=>/[^\x00-\x7F]|\\[upP]/.test(p);
export const readable=u=>u.replace(/(?:%[89A-F][0-9A-F])+/g,m=>{try{return decodeURIComponent(m)}catch{return m}}).normalize('NFC');
export function ruleMatch(m,url){const p=m.prefix??m.regex;const n=needsReadable(p);
  if(m.prefix!==undefined){const nn=/[^\x00-\x7F]/.test(p);return (nn?readable(url):url).startsWith(nn?p.normalize('NFC'):p)}
  return new RegExp(n?p.normalize('NFC'):p,'u').test(n?readable(url):url)}
export function decide(d,s){ // d:{url,kind,start,depth,chain,hops,nofollow}
  if(d.start)return 'start';
  const isStart=s.starts.includes(d.url); if(isStart)return 'start';
  if(repeats(d.url))return 'repeated-segments';
  let a=null;
  for(const [i,r] of (s.rules??[]).entries()){const k=r.include?'include':'exclude';if(ruleMatch(r[k],d.url)){if(k==='exclude')return 'rule-exclude';a='rule-include';break}}
  a??=inScope(d.url,s.starts,s.scope??'host')?'in-scope':null;
  if(!a&&d.kind==='needed'&&(s.assets??'anywhere')==='anywhere')a='needed-file';
  if(!a)return 'out-of-scope';
  if(d.nofollow&&d.kind==='page')return 'nofollow';
  if(s.max_depth!==undefined&&d.depth>s.max_depth)return 'too-deep';
  if(d.chain>10)return 'needed-chain'; if(d.hops>10)return 'redirect-limit';
  return a;
}
export const ALLOW=new Set(['start','rule-include','in-scope','needed-file']);

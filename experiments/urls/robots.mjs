import {tidy} from './norm.mjs';
const bytesToAscii=b=>{let s='';if(b[0]===0xEF&&b[1]===0xBB&&b[2]===0xBF)b=b.subarray(3);for(const x of b)s+=x<128?String.fromCharCode(x):'%'+x.toString(16).toUpperCase().padStart(2,'0');return s};
export function parse(input){
  const text=bytesToAscii(Buffer.from(input).subarray(0,512000));
  const groups=[];const sitemaps=[];let cur=null,open=false;
  text.split(/\r\n|\r|\n/).forEach((line,i)=>{
    const l=line.replace(/#.*$/,'');const k=l.indexOf(':');if(k<0)return;
    const key=l.slice(0,k).trim().toLowerCase(),val=l.slice(k+1).trim();
    if(key==='user-agent'){ if(!open){cur={names:[],rules:[],delay:null};groups.push(cur);open=true}
      cur.names.push(val.startsWith('*')?'*':(/^[A-Za-z_-]*/.exec(val)[0].toLowerCase()));return}
    if(key==='sitemap'){if(val)sitemaps.push(val);return}
    if(!['allow','disallow','crawl-delay'].includes(key))return;
    open=false;if(!cur)return;
    if(key==='crawl-delay'){if(/^\d+(\.\d+)?$/.test(val)){const d=Math.round(Number(val)*1000);cur.delay=Math.max(cur.delay??0,d)}return}
    if(val==='')return;
    cur.rules.push({allow:key==='allow',pattern:pattern(val),line:i+1,text:line.trim()});
  });
  return {groups,sitemaps};
}
export function pattern(v){
  if(!/^[/*]/.test(v))v='/'+v;
  let p=tidy(v).replace(/\^/g,'%5E');
  const end=p.endsWith('$'); if(end)p=p.slice(0,-1);
  p=p.replace(/\$/g,'%24').replace(/\*+/g,'*');
  return end?p+'$':p;
}
export const target=url=>{const u=new URL(url);return (u.pathname+u.search).replace(/\*/g,'%2A').replace(/\$/g,'%24')};
export function matches(p,t){
  const end=p.endsWith('$');if(end)p=p.slice(0,-1);
  const parts=p.split('*');
  if(!t.startsWith(parts[0]))return false;
  let at=parts[0].length;
  if(parts.length===1)return !end||at===t.length;
  for(let i=1;i<parts.length-1;i++){const j=t.indexOf(parts[i],at);if(j<0)return false;at=j+parts[i].length}
  const last=parts.at(-1);
  if(end)return t.length-last.length>=at&&t.endsWith(last);
  return t.indexOf(last,at)>=0;
}
export function select(r,names){return r.groups.filter(g=>g.names.some(n=>names.includes(n)))}
export function decide(groups,url){let best=null;const t=target(url);
  for(const g of groups)for(const r of g.rules)if(matches(r.pattern,t)){if(!best||r.pattern.length>best.pattern.length||(r.pattern.length===best.pattern.length&&r.allow&&!best.allow))best=r}
  return best?{allowed:best.allow,by:best}:{allowed:true}}

import {decide,ALLOW} from './decide.mjs';
const cache=new Map();
function crawl(G,s,dis,seed,crash){let r=seed;const rnd=n=>{r=(Math.imul(r,1103515245)+12345)&0x7fffffff;return (r>>>8)%n};
 const pos=new Map(),q=new Set();
 const disc=d=>{const c=decide(d,s);if(!ALLOW.has(c))return;if(dis.has(d.url)&&d.kind==='page')return; // robots: pages-only
  const p=pos.get(d.url);const n=p?{depth:Math.min(p.depth,d.depth),chain:Math.min(p.chain,d.chain),hops:Math.min(p.hops,d.hops),page:p.page||d.kind==='page',needed:p.needed||d.kind==='needed'}:{depth:d.depth,chain:d.chain,hops:d.hops,page:d.kind==='page',needed:d.kind==='needed'};
  if(p&&JSON.stringify(p)===JSON.stringify(n))return;pos.set(d.url,n);q.add(d.url)};
 disc({url:s.starts[0],kind:'page',depth:0,chain:0,hops:0});
 while(q.size){const u=[...q][rnd(q.size)];q.delete(u);const p=pos.get(u);
  for(const e of G[u]??[]){if(e.t==='page')disc({url:e.to,kind:'page',depth:p.depth+1,chain:0,hops:0,nofollow:e.nf});
   if(e.t==='needed')disc({url:e.to,kind:'needed',depth:p.depth,chain:p.chain+1,hops:0});
   if(e.t==='redir')for(const k of ['page','needed'])if(p[k])disc({url:e.to,kind:k,depth:p.depth,chain:p.chain,hops:p.hops+1})}}
 return JSON.stringify([...pos].sort())}
let diff=0,size=0,max=0;const T=4000;
for(let g=0;g<T;g++){const N=60;const names=Array.from({length:N},(_,i)=>i%7===6?`https://cdn.example.net/${i}`:`https://example.com/${i}`);names[0]='https://example.com/';const G={};
 const chainy=Math.random()<.4; // long redirect and needed chains, to reach the caps of 10
 names.forEach((u,i)=>{const pick=()=>names[chainy&&Math.random()<.85?Math.min(N-1,i+1):Math.random()*N|0];const m=Math.random();G[u]=m<(chainy?.45:.2)?[{t:'redir',to:pick()}]:Array.from({length:1+Math.random()*4|0},()=>({t:Math.random()<(chainy?.15:.5)?'page':'needed',nf:Math.random()<.1,to:pick()}))});
 const dis=new Set(names.filter((_,i)=>i&&Math.random()<.1));
 const s={starts:[names[0]],max_depth:Math.random()<.2?undefined:Math.random()*6|0};
 const a=crawl(G,s,dis,1);const n=JSON.parse(a).length;size+=n;max=Math.max(max,n);
 for(let k=2;k<8;k++)if(crawl(G,s,dis,k*7919)!==a){diff++;break}}
console.log('graphs',T,'x7 orders; order-dependent:',diff,'mean size',(size/T).toFixed(1),'max',max);

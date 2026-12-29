import {decide,inScope,repeats,ALLOW,ruleMatch} from './decide.mjs'; import {normalise} from './norm.mjs'; import fs from 'node:fs';
const S=[ // start, scope, url, in?, why
['https://example.com/','host','https://example.com/a/b','in','Same host'],
['https://example.com/','host','http://example.com/a','in','Either scheme'],
['https://example.com/','host','https://www.example.com/a','in','With `www.`'],
['https://www.example.com/','host','https://example.com/a','in','Without `www.`'],
['https://example.com/','host','https://blog.example.com/','out','Another host'],
['https://example.com/','host','https://www.www.example.com/','out','Only one `www.` is ignored'],
['https://example.com/','host','https://example.com.evil.example/','out','Hosts are compared whole'],
['https://example.com/','host','https://example.com:8443/','out','Another port'],
['https://example.com:8443/','host','http://example.com:8443/','in','Same explicit port'],
['https://example.com:8443/','host','https://example.com/','out','Default port against 8443'],
['https://example.com/docs/a.html','host','https://example.com/blog/','in','The path of the start URL does not matter'],
['https://docs.example.com/','subdomains','https://example.com/','in','The registrable domain'],
['https://docs.example.com/','subdomains','https://a.b.example.com/','in','Everything under it'],
['https://docs.example.com/','subdomains','https://badexample.com/','out','Not under it'],
['https://shop.example.co.uk/','subdomains','https://other.co.uk/','out','`co.uk` is a public suffix'],
['https://shop.example.co.uk/','subdomains','https://www.example.co.uk/','in','Registrable domain `example.co.uk`'],
['https://alice.github.io/','subdomains','https://bob.github.io/','out','`github.io` is a private suffix on the list'],
['http://127.0.0.1/','subdomains','http://127.0.0.1/a','in','An address has no domain: same host only'],
['http://localhost/','subdomains','http://a.localhost/','out','A single label: same host only'],
['https://example.com/docs/','directory','https://example.com/docs/a/b.html','in','Below the folder'],
['https://example.com/docs/','directory','https://example.com/docs','in','The folder itself without its slash'],
['https://example.com/docs/','directory','https://example.com/docs2/','out','Another folder'],
['https://example.com/docs/','directory','https://example.com/Docs/a.html','out','Case matters'],
['https://example.com/docs/','directory','http://www.example.com/docs/a','in','Hosts as in `host`'],
['https://example.com/docs/intro.html','directory','https://example.com/docs/a.html','in','The folder is `/docs/`'],
['https://example.com/docs','directory','https://example.com/blog/','in','No trailing slash: the folder is `/`'],
['https://example.com/docs/?p=1','directory','https://example.com/docs/a?p=2','in','Queries do not matter'],
['https://example.com/','any','https://other.example/','in','No limit'],
['https://example.com/','rules-only','https://example.com/a','out','Only rules allow'],
];
let bad=0,out='| # | Start URL | `scope` | URL | Result | Why |\n|---|---|---|---|---|---|\n';
S.forEach(([s,sc,u,e,w],i)=>{const g=inScope(normalise(u).url,[normalise(s).url],sc)?'in':'out';if(g!==e){bad++;console.log('MISMATCH',i+1,s,sc,u,g)}out+=`| ${i+1} | \`${s}\` | \`${sc}\` | \`${u}\` | ${e} | ${w} |\n`});
fs.writeFileSync('scope-table.md',out);console.log('scope',S.length,'bad',bad);
const site={starts:['https://example.com/'],rules:[{exclude:{regex:'/logout\\b'}},{include:{prefix:'https://cdn.example.com/docs/'}},{exclude:{regex:'/truyện-cười/'}}],max_depth:3};
const D=[
[{url:'https://example.com/',kind:'page',depth:2},{},'start','A link back to a start URL'],
[{url:'https://example.com/a',kind:'page',depth:1},{},'in-scope',''],
[{url:'https://example.com/logout',kind:'page',depth:1},{},'rule-exclude','Rule 1'],
[{url:'https://example.com/logout.png',kind:'needed',depth:0},{},'rule-exclude','`rules` come before the kind'],
[{url:'https://cdn.example.com/docs/a',kind:'page',depth:1},{},'rule-include','Rule 2, out of scope'],
[{url:'https://cdn.example.com/x/a',kind:'page',depth:1},{},'out-of-scope',''],
[{url:'https://cdn.example.com/x/a.png',kind:'needed',depth:1},{},'needed-file','`assets: anywhere`'],
[{url:'https://cdn.example.com/x/a.png',kind:'needed',depth:1},{assets:'in-scope'},'out-of-scope','`assets: in-scope`'],
[{url:'https://example.com/truyện-cười/1',kind:'page',depth:1},{},'rule-exclude','Rule 3, compared in readable form'],
[{url:'https://example.com/a',kind:'page',depth:4},{},'too-deep','`max_depth: 3`'],
[{url:'https://example.com/a.png',kind:'needed',depth:3},{},'in-scope','Needed by a page at depth 3'],
[{url:'https://example.com/a',kind:'page',depth:1,nofollow:true},{},'nofollow',''],
[{url:'https://example.com/a.png',kind:'needed',depth:1,nofollow:true},{},'in-scope','`nofollow` is about page links'],
[{url:'https://example.com/a/b/a/b/a/',kind:'page',depth:1},{},'repeated-segments','`a` three times'],
[{url:'https://example.com/a/b/a/b/',kind:'page',depth:1},{},'in-scope','Twice is fine'],
[{url:'https://example.com/a',kind:'page',depth:1},{scope:'rules-only'},'out-of-scope',''],
[{url:'https://example.com/a.css',kind:'needed',depth:0},{scope:'rules-only'},'needed-file','Needed files still pass'],
];
bad=0;out='| # | URL | Kind | Depth | Changed setting | Code | Why |\n|---|---|---|---|---|---|---|\n';
D.forEach(([d,x,e,w],i)=>{const g=decide({chain:0,hops:0,...d,url:normalise(d.url).url},{...site,...x});if(g!==e){bad++;console.log('MISMATCH',i+1,d,g)}
 const k=d.kind+(d.nofollow?', `nofollow`':'');out+=`| ${i+1} | \`${d.url}\` | ${k} | ${d.depth} | ${Object.entries(x).map(([a,b])=>`\`${a}: ${b}\``).join()||'–'} | \`${e}\` | ${w} |\n`});
fs.writeFileSync('decide-table.md',out);console.log('decide',D.length,'bad',bad);
// order independence: random graphs, random processing order; positions are independent minima, blocked discoveries do not update
function crawl(G,s,seed){let r=seed;const rnd=n=>{r=(r*1103515245+12345)&0x7fffffff;return r%n};
  const pos=new Map(),q=[];const fetches=new Map();
  const disc=(d)=>{const c=decide(d,s);if(!ALLOW.has(c))return;const p=pos.get(d.url);const n=p?{depth:Math.min(p.depth,d.depth),chain:Math.min(p.chain,d.chain),hops:Math.min(p.hops,d.hops)}:{depth:d.depth,chain:d.chain,hops:d.hops};
    if(p&&n.depth===p.depth&&n.chain===p.chain&&n.hops===p.hops)return;pos.set(d.url,n);if(!q.includes(d.url))q.push(d.url)};
  disc({url:s.starts[0],kind:'page',depth:0,chain:0,hops:0});
  while(q.length){const u=q.splice(rnd(q.length),1)[0];fetches.set(u,1);const p=pos.get(u);
    for(const e of G[u]??[]){ if(e.t==='page')disc({url:e.to,kind:'page',depth:p.depth+1,chain:0,hops:0,nofollow:e.nf});
      if(e.t==='needed')disc({url:e.to,kind:'needed',depth:p.depth,chain:p.chain+1,hops:0});
      if(e.t==='redir')disc({url:e.to,kind:e.k,depth:p.depth,chain:p.chain,hops:p.hops+1});}}
  return JSON.stringify([...pos].sort());}
let diff=0,sizes=0;
for(let g=0;g<3000;g++){const N=30;const names=Array.from({length:N},(_,i)=>i%7===6?`https://cdn.example.net/${i}`:`https://example.com/${i}`);names[0]='https://example.com/';const G={};
 for(const u of names){const m=Math.random();G[u]=m<.25?[{t:'redir',to:names[Math.random()*N|0],k:Math.random()<.5?'page':'needed'}]:Array.from({length:Math.random()*3|0},()=>({t:Math.random()<.5?'page':'needed',nf:Math.random()<.1,to:names[Math.random()*N|0]}))}
 const s={starts:[names[0]],max_depth:Math.random()*5|0};const a=crawl(G,s,1);sizes+=JSON.parse(a).length;for(let k=2;k<8;k++)if(crawl(G,s,k*7919)!==a){diff++;break}}
console.log('graphs with an order-dependent result',diff,'avg size',(sizes/3000).toFixed(1));

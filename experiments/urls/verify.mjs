import fs from 'node:fs'; import {parse,select} from './robots.mjs'; import {inScope,decide} from './decide.mjs';
const P='../../docs/spec/urls-and-rules.md'; const md=fs.readFileSync(P,'utf8');
const ts=[...md.matchAll(/```ts\n([\s\S]*?)```/g)].map(m=>m[1]); fs.writeFileSync('fromdoc.ts',ts.join('\n'));
const {normalise,robotsRuleMatches}=await import('./fromdoc.ts');
const sec=(a,b)=>md.slice(md.indexOf(a),md.indexOf(b,md.indexOf(a)));
const cells=l=>l.slice(2,-2).split(/(?<!\\) \| /).map(x=>x.replace(/\\\|/g,'|')); const rows=t=>t.split('\n').filter(l=>/^\| \d+ \|/.test(l)).map(cells);
const un=s=>s.replace(/^`|`$/g,'').replace(/^␣+/,m=>' '.repeat(m.length)).replace(/⏎/g,'\n').replace(/\\u([0-9a-f]{4})/g,(_,h)=>String.fromCharCode(parseInt(h,16))).replace(/«([^×]*)×(\d+)»/g,(_,x,k)=>x.repeat(+k));
let r=rows(sec('### Case table','## 3. ')),bad=0;
for(const [n,i,o] of r){const g=normalise(un(i),'https://example.com/docs/page.html?x=1');const want=o.startsWith('rejected')?/`(.*)`/.exec(o)[1]:un(o);if((g.url??g.error)!==want){bad++;console.log('NORM',n,i,g,want)}}
console.log('normalise rows',r.length,'bad',bad);
r=rows(sec('Every rule below stands','### The three values'));bad=0;
for(const [n,rl,p,o] of r){const R=parse('User-agent: *\n'+un(rl).replace(/; /g,'\n'));const u=new URL(normalise('https://example.com'+un(p)).url);const t=(u.pathname+u.search).replace(/\*/g,'%2A').replace(/\$/g,'%24');let b=null;for(const x of R.groups[0].rules)if(robotsRuleMatches(x.pattern,t)&&(!b||x.pattern.length>b.pattern.length||x.pattern.length===b.pattern.length&&x.allow))b=x;if((!b||b.allow?'allow':'block')!==o){bad++;console.log('ROBOTS',n)}}
console.log('robots rows',r.length,'bad',bad);
r=rows(sec('| # | Start URL','Rows 15 to 19'));bad=0;for(const [n,s,sc,u,o] of r)if((inScope(normalise(un(u)).url,[normalise(un(s)).url],un(sc))?'in':'out')!==o){bad++;console.log('SCOPE',n)}
console.log('scope rows',r.length,'bad',bad, r.slice(14,19).map(x=>x[1]+x[3]).join(' ; '));
r=rows(sec('### Decision table','### Changed settings'));bad=0;const site={starts:['https://example.com/'],rules:[{exclude:{regex:'/logout\\b'}},{include:{prefix:'https://cdn.example.com/docs/'}},{exclude:{regex:'/truyện-cười/'}}],max_depth:3};
for(const [n,u,k,d,x,c] of r){const m=/`(\w+): (.*)`/.exec(x);const g=decide({url:normalise(un(u)).url,kind:k.split(',')[0],nofollow:k.includes('nofollow'),depth:+d,chain:0,hops:0},{...site,...(m?{[m[1]]:m[2]}:{})});if(g!==un(c)){bad++;console.log('DECIDE',n,g)}}
console.log('decision rows',r.length,'bad',bad);
// codes used vs defined, dashes, table column counts
let prev=0;md.split('\n').forEach((l,i)=>{if(l.startsWith('|')){const c=l.split(/(?<!\\)\|/).length;if(prev&&c!==prev)console.log('COLUMNS line',i+1,l.slice(0,120));prev=c}else prev=0});
console.log('em dashes',(md.match(/\u2014/g)||[]).length,'american',md.match(/normaliz|license|behavior|color/gi));

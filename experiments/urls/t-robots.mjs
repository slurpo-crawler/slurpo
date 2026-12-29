import {parse,select,decide,matches,pattern} from './robots.mjs'; import fs from 'node:fs';
const H='https://example.com';
const c=[
['Disallow: /private/','/private/a','block','Prefix'],
['Disallow: /private/','/private','allow','The slash is part of the rule'],
['Disallow: /private','/private-club','block','A prefix is not a folder'],
['Disallow: /Private/','/private/a','allow','Case matters'],
['Disallow:','/a','allow','An empty rule does nothing'],
['Disallow: /','/','block','Everything'],
['Disallow: /a; Allow: /a/b','/a/b/c','allow','The longer rule wins'],
['Allow: /a; Disallow: /a','/a','allow','Same length: `Allow` wins'],
['Allow: /; Disallow: /a','/a','block','The longer rule wins, whatever the order'],
['Disallow: /*.js$','/x/app.js','block','`*` and `$`'],
['Disallow: /*.js$','/x/app.js?v=1','allow','`$` is the end of the URL, query included'],
['Disallow: /*.js','/x/app.js?v=1','block','Without `$`'],
['Disallow: *?replytocom','/post/?replytocom=5','block','A rule may start with `*` (site E)'],
['Disallow: */attachment/*','/2020/attachment/7','block','Site E'],
['Disallow: /; Allow: /*.css$','/wp-includes/a.css','allow','Longer, so it wins (site E)'],
['Disallow: /wp-admin/; Allow: /wp-admin/admin-ajax.php','/wp-admin/admin-ajax.php?a=1','allow','WordPress default'],
['Disallow: /a*b*c$','/aXbYcZc','block','The last part must reach the end'],
['Disallow: /a*b*c$','/aXbYcZ','allow','It does not'],
['Disallow: /truyện','/truy%E1%BB%87n-ma/','block','Letters are compared in encoded form'],
['Disallow: /truy%e1%bb%87n','/truy%E1%BB%87n-ma/','block','Hex case does not matter'],
['Disallow: /%7Ejoe/','/~joe/a','block','Needless encoding does not matter'],
['Disallow: /a%2Fb','/a/b','allow','`%2F` is not `/`'],
['Disallow: /price-%24','/price-$5','block','`%24` is a literal `$`'],
['Disallow: /a$b','/a$b/c','block','`$` inside a rule is literal'],
['Disallow: /a%2Ab','/a*b','block','`%2A` is a literal `*`'],
['Disallow: wp-admin/','/wp-admin/x','block','A missing first `/` is added'],
];
let bad=0,out='| # | Rules | Path and query | Result | Why |\n|---|---|---|---|---|\n';
c.forEach(([r,p,e,w],i)=>{const R=parse('User-agent: *\n'+r.replace(/; /g,'\n'));const d=decide(select(R,['*']),H+p);const g=d.allowed?'allow':'block';if(g!==e){bad++;console.log('MISMATCH',i+1,r,p,g)}
 out+=`| ${i+1} | \`${r}\` | \`${p}\` | ${e} | ${w} |\n`});
fs.writeFileSync('robots-table.md',out);console.log('robots rows',c.length,'bad',bad);
// groups
const g=parse(`\uFEFFDisallow: /ignored\nUser-agent: a\nSitemap: https://e.com/s.xml\nUser-agent: Slurpo/1.0\nCrawl-delay: 2.5\nDisallow: /one\n\nDisallow: /two # c\nuser-AGENT : *\nDisallow: /\nUser-agent: slurpo\nCrawl-delay: 1\nCrawl-delay: x\nAllow: /one/ok`);
console.log(JSON.stringify(g.groups.map(x=>[x.names,x.rules.map(r=>r.text),x.delay])),g.sitemaps, select(g,['slurpo']).length);
// linear time
let t=performance.now(); console.log(matches(pattern('/'+'*a'.repeat(900)+'$'),'/'+'a'.repeat(1900)+'b'),(performance.now()-t).toFixed(1)+'ms');
// equivalence with regex on random small inputs
let d=0;const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
for(let i=0;i<300000;i++){const A=['a','b','*','/'];let p='/';for(let j=0;j<Math.random()*6;j++)p+=A[Math.random()*4|0];if(Math.random()<.4)p+='$';let u='/';for(let j=0;j<Math.random()*8;j++)u+=['a','b','/'][Math.random()*3|0];
 const q=pattern(p);const e=q.endsWith('$');const re=new RegExp('^'+(e?q.slice(0,-1):q).split('*').map(esc).join('.*')+(e?'$':''));if(re.test(u)!==matches(q,u)){d++;if(d<4)console.log('DIFF',p,u)}}
console.log('random differences',d);

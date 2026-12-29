// readable form
import {readable,ruleMatch} from './decide.mjs'; import {normalise} from './norm.mjs';
const u=normalise('https://example.com/truyện-ma/my file%2Fx/caf%e9').url; console.log(u,'=>',readable(u));
console.log(ruleMatch({prefix:'https://example.com/truyện'},u),ruleMatch({regex:'/truyện-(ma|cười)/'},u),ruleMatch({regex:'/truy%E1%BB%87n'},u));
// Location header bytes
const loc=h=>{const b=Buffer.from(h,'latin1');try{return new TextDecoder('utf-8',{fatal:true}).decode(b)}catch{return h.replace(/[\x80-\xff]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase())}};
console.log(loc(Buffer.from('/truyện','utf8').toString('latin1')),loc('/caf\xe9'));
// prefix check
const chk=p=>{if(!/^https?:\/\/[^/?#]+[/?#]/i.test(p)||/%[0-9A-Fa-f]?$/.test(p))return 'not checked';const n=normalise(p+'x');return n.url!==undefined&&(/[^\x00-\x7f]/.test(p)?readable(n.url).startsWith(p.normalize('NFC')):n.url.startsWith(p))?'ok':'warn'};
for(const p of ['https://example.com/docs/','https://Example.com/docs/','https://example.com:443/a','https://example.com/a?','https://example.com/truyện/','https://example.com/%e1%bb%87','https://example.com/a#b','https://exam','https://example.com/my file','https://example.com/a/../b','https://example.com/a/.'])console.log(p,chk(p));
// probe strings for slow rules
import vm from 'node:vm';const ctx=vm.createContext({});
const pad=(p,x,e='')=>(p+x.repeat(2000)).slice(0,2000-e.length)+e;const P='https://example.com/';
const probes=[pad(P,'a','!'),pad(P,'a/','!'),pad(P,'1','!'),pad(P,'a-','!'),pad(P,'%20','!'),pad(P+'?','a=1&','!')];
for(const src of [String.raw`(a+)+$`,String.raw`/wp-(admin|login|json)\b`,String.raw`[?&](replytocom|share)=`,String.raw`^https://[^/]+/([a-z]+/)*$`,String.raw`(\w+\s?)*$`,String.raw`^(?!.*(jpg|png)$).*$`,String.raw`/(\d+)/(\d+)/`,String.raw`(-?\w+)+/end`,String.raw`^.*/.*/.*/.*\.html$`,'/truyện']){
 const r=probes.map(s=>{ctx.s=s;ctx.p=src;const t=performance.now();try{vm.runInContext('new RegExp(p,"u").test(s)',ctx,{timeout:100});return (performance.now()-t).toFixed(1)}catch(e){return 'TIMEOUT'}});console.log(src,r.join(' '))}

import vm from 'node:vm'; import {Worker} from 'node:worker_threads';
const evil='https://example.com/'+'a'.repeat(1900)+'!';
const ctx=vm.createContext(Object.create(null));
vm.runInContext(`var cur=-1; var res=[/(a+)+$/u, /\\/x\\b/u]; var input=null; function go(){var o=[];for(var i=0;i<input.length;i++){cur=i;var hit=-1;for(var r=0;r<res.length;r++){if(res[r].test(input[i])){hit=r;break}}o.push(hit)}return o}`,ctx);
const run=new vm.Script('go()');
ctx.input=['https://example.com/ok',evil,'x'];
let t=performance.now();
try{run.runInContext(ctx,{timeout:100})}catch(e){console.log('vm:',e.code,e.message,(performance.now()-t).toFixed(1)+'ms','culprit',ctx.cur)}
// context usable afterwards?
ctx.input=['https://example.com/x']; console.log('after',JSON.stringify(run.runInContext(ctx,{timeout:100})));
// repeated timeouts
t=performance.now(); let c=0; ctx.input=[evil]; for(let i=0;i<20;i++){try{run.runInContext(ctx,{timeout:50})}catch{c++}} console.log('20 timeouts',c,(performance.now()-t).toFixed(0)+'ms');
// overhead per call, and per URL
const vmgo=(urls)=>{ctx.input=urls;return run.runInContext(ctx,{timeout:250})};
vm.runInContext(String.raw`res=[/\/wp-(admin|login|json)\b/u,/[?&](replytocom|share)=/u,/\/logout\b/u,/\/feed\/$/u,/\.(zip|rar)$/u]`,ctx);
const urls=Array.from({length:120},(_,i)=>`https://example.com/truyen-ma/ngoi-nha-hoang-${i}/chuong-${i}/?page=${i}`);
t=performance.now(); for(let i=0;i<5000;i++) vmgo(urls); let d=performance.now()-t; console.log('5000 batches of 120 urls x5 rules',d.toFixed(0)+'ms', (d/5000).toFixed(3)+'ms/batch');
t=performance.now(); for(let i=0;i<5000;i++) vmgo(urls.slice(0,1)); d=performance.now()-t; console.log('5000 batches of 1',(d/5000*1000).toFixed(0)+'us/call');
// Inside a worker / plain worker terminate
t=performance.now();
const w=new Worker(`const {parentPort}=require('worker_threads');parentPort.postMessage('go');/(a+)+$/u.test(${JSON.stringify(evil)});`,{eval:true});
await new Promise(r=>w.once('message',r)); await new Promise(r=>setTimeout(r,100)); const t2=performance.now(); await w.terminate(); console.log('worker terminate mid-regex took',(performance.now()-t2).toFixed(1)+'ms');
// event-loop: does a timer on the main thread help? no
// lookbehind/backreference patterns also interruptible?
for (const [p,s] of [[String.raw`^(?=(.*a)+)+b`, 'a'.repeat(1900)],[String.raw`(\w+\s?)*$`,'a'.repeat(1000)+'!'],[String.raw`(.*)*\1x`,'a'.repeat(1900)],[String.raw`(?<=(a+)+)b`,'a'.repeat(1900)],[String.raw`.*.*.*.*=`,'a'.repeat(1900)]]){ctx.p=p;ctx.s=s;t=performance.now();let r;try{r=vm.runInContext('new RegExp(p,"u").test(s)',ctx,{timeout:100})}catch(e){r=e.code||e.message}console.log(p,r,(performance.now()-t).toFixed(1)+'ms')}

// referrer
import {createRequire} from 'node:module';
const ref=(from,to)=>{const f=new URL(from),t=new URL(to);if(f.protocol==='https:'&&t.protocol==='http:')return null;return f.origin===t.origin?from:f.origin+'/'};
for(const [a,b] of [['https://e.com/a?b','https://e.com/c'],['https://e.com/a','https://cdn.e.com/c'],['https://e.com/a','http://e.com/c'],['http://e.com/a','https://e.com/c']])console.log(a,b,ref(a,b));
// delay
const gap=(d,j)=>d*(1+Math.random()*j);let mn=1e9,mx=0,s=0;for(let i=0;i<1e5;i++){const g=gap(1000,.5);mn=Math.min(mn,g);mx=Math.max(mx,g);s+=g}console.log(mn|0,mx|0,s/1e5|0,'hours for 40000 at mean',(s/1e5*40000/3.6e6).toFixed(1));

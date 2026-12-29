// Tolerant scanner: tags and text only, no DTD, no external entities.
export function scan(xml){const out=[];const st=[];let kind=null,cur=null,txt='';
 const ent=s=>s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos));/gi,(m,h,d,n)=>{const c=h?parseInt(h,16):d?+d:null;if(c!==null)return c<=0x10FFFF?String.fromCodePoint(c):m;return {amp:'&',lt:'<',gt:'>',quot:'"',apos:"'"}[n.toLowerCase()]});
 const re=/<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<(\/?)([^\s<>\/]+)[^>]*?(\/?)>|([^<]+)/g;let m;
 while((m=re.exec(xml))){ if(m[1]!==undefined){txt+=m[1];continue} if(m[5]!==undefined){txt+=ent(m[5]);continue} if(m[3]===undefined)continue;
  const n=m[3].split(':').pop().toLowerCase(); if(m[2]){ const parent=st.at(-2); if((parent==='url'||parent==='sitemap')&&cur&&(n==='loc'||n==='lastmod'))cur[n]??=txt.trim(); if((n==='url'||n==='sitemap')&&cur){if(cur.loc)out.push(cur);cur=null} st.pop(); txt='';continue}
  if(m[4])continue; if(st.length===0)kind=n; st.push(n); txt=''; if(n==='url'||n==='sitemap')cur={} }
 return {kind,out}}
console.log(JSON.stringify(scan(`<?xml version="1.0"?><!DOCTYPE x><urlset xmlns:image="i"><url><loc> https://e.com/a?x=1&amp;y=2 </loc><lastmod>2026-12-01</lastmod><image:image><image:loc>https://e.com/i.png</image:loc></image:image></url><!-- <url><loc>no</loc></url> --><url><loc><![CDATA[https://e.com/b]]></loc></url></urlset>`)));
console.log(JSON.stringify(scan(`<s:sitemapindex><s:sitemap><s:loc>https://e.com/s1.xml</s:loc></s:sitemap></s:sitemapindex>`)));
for(const d of ['2026-12-01','2026-12','2026','2026-12-01T10:00:00+07:00','2026-12-01T10:00Z','2026-12-01T10:00:00.123Z','01/12/2026','2026-13-01','2026-02-31','2026-12-01 10:00:00','2026-12-01T10:00:00'])
 {const r=/^\d{4}(-\d{2}(-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2}))?)?)?$/.test(d)?Date.parse(d):NaN;console.log(d,Number.isNaN(r)?'null':new Date(r).toISOString())}

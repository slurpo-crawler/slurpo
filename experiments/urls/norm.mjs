export const MAX = 2000;
const UNRES=/^[A-Za-z0-9\-._~]$/;
export function tidy(text){
  return text
    .replace(/%(?![0-9A-Fa-f]{2})/g,"%25")
    .replace(/%([0-9A-Fa-f]{2})/g,(_,h)=>{const c=String.fromCharCode(parseInt(h,16));return UNRES.test(c)?c:"%"+h.toUpperCase();})
    .replace(/[^\x21-\x7E]/gu,c=>encodeURIComponent(c));
}
export function normalise(text, base){
  const t=text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g,"").replace(/[\t\n\r]/g,"");
  const s=/^([A-Za-z][A-Za-z0-9+.\-]*):/.exec(t);
  if(s && !/^https?$/i.test(s[1])) return {error:"bad-scheme"};
  let u; try{u=new URL(t,base)}catch{return{error:"bad-url"}}
  if(u.protocol!=="http:"&&u.protocol!=="https:") return {error:"bad-scheme"};
  if(u.username||u.password) return {error:"credentials"};
  const path=tidy(u.pathname).replace(/\^/g,"%5E");
  const q=tidy(u.search).replace(/\^/g,"%5E");
  const url=`${u.protocol}//${u.host}${path}${q}`;
  if(url.length>MAX) return {error:"too-long"};
  return {url};
}

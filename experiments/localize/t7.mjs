import { parse } from '../e1/node_modules/parse5/dist/index.js';
for (const html of ['<a href=url(</a><div style="x"><plaintext><p>', '<a href="x.html"><div><plaintext><p>z', '<b class="k"><p>one</b>two<p>three', '<p><a href="x.html">one<p>two</a>three', '<a href="x"><table><tr><td>cell</td></tr></table><p>after', '<i id=1><b id=2><p>x</i>y</b>z<div>q']) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  const els = []; const w = (n) => { if (n.tagName) els.push(n); for (const c of n.childNodes || []) w(c); }; w(doc);
  console.log(JSON.stringify(html));
  const byAttrs = new Map();
  for (const e of els) {
    if (!e.attrs.length) continue;
    const l = e.sourceCodeLocation;
    const first = byAttrs.get(e.attrs);
    console.log(`  <${e.tagName}> loc=${l ? l.startOffset + '-' + l.endOffset : 'NONE'} attrsLoc=${l?.attrs ? Object.keys(l.attrs) : 'none'} sharedAttrsArrayWithEarlier=${first !== undefined} sameAttrObjects=${first ? first.attrs[0] === e.attrs[0] : '-'}`);
    if (!first) byAttrs.set(e.attrs, e);
  }
}

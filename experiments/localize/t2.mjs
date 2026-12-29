import * as csstree from '../e1/node_modules/css-tree/lib/index.js';
console.log(Object.keys(csstree).join(' '));
console.log(csstree.tokenNames);
console.log('url', Object.keys(csstree.url), 'string', Object.keys(csstree.string), 'ident', Object.keys(csstree.ident));
function toks(css) {
  const out = [];
  csstree.tokenize(css, (type, start, end) => out.push(`${csstree.tokenNames[type]}:${JSON.stringify(css.slice(start, end))}`));
  return out.join(' ');
}
for (const css of [
  'a{background:url(a.png)}',
  'a{background:url( "a b.png" )}',
  "a{background:URL('a.png')}",
  'a{background:url(a b.png)}',
  '@import "x.css" screen; @import url(y.css); @IMPORT url("z.css") layer(a);',
  'a{background:image-set("a.png" 1x, url(b.png) 2x, "c.png" type("image/png") 3x)}',
  'a{background:-webkit-image-set(url(a.png) 1x)}',
  '@namespace svg url(http://www.w3.org/2000/svg); @namespace "http://x";',
  '@font-face{font-family:"x";src:url(a.woff2) format("woff2"),url("a.woff") format("woff")}',
  ':root{--bg:url(v.png);--s:"str.png"}',
  'a{filter:progid:DXImageTransform.Microsoft.AlphaImageLoader(src=\'ie.png\',sizingMethod=\'scale\')}',
  'a{background:url(\\61 .png)} b{content:"\\"url(no.png)"} /* url(comment.png) */',
  'a{background:url("unterminated.png',
  'a{content:"bad\nstring"; background:url(after.png)}',
  '<!-- a{background:url(cdo.png)} -->',
  'a{background:url()} b{background:url("")} c{background:url(  )}',
  'a{b:url(data:image/png;base64,AAAA)} c{d:url(#frag)}',
  '@charset "utf-8"; a{}',
  'a{background:url(x.png) \\9; *zoom:1; _height:1px; color:red !ie}',
  '@supports (display:grid){a{b:url(s.png)}} @media screen{a{b:url(m.png)}}',
  '@-moz-document url-prefix("x"){a{b:url(doc.png)}} @document url(http://x/) {a{}}',
  'a{mask:url(m.svg#id); src: local("Arial"), url(f.ttf)}',
  'a{background:url(a.png',
  'a{b:url( a.png\n)}',
]) console.log(JSON.stringify(css), '\n   ', toks(css));
console.log(csstree.url.decode('url(\\61 .png)'), csstree.url.decode('url( "a b.png" )'), csstree.string.decode('"a\\"b"'), csstree.url.encode('a b"\'().png'), csstree.string.encode('a"b\\c'), csstree.string.encode("a'b", true));

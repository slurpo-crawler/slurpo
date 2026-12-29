import { parse, parseFragment, serialize } from '../e1/node_modules/parse5/dist/index.js';
function dump(label, html, opts = {}) {
  const errs = [];
  const doc = parse(html, { sourceCodeLocationInfo: true, onParseError: (e) => errs.push(e.code), ...opts });
  console.log('==', label, JSON.stringify(html));
  const visit = (n, d) => {
    if (n.tagName) {
      const locs = n.sourceCodeLocation?.attrs || {};
      const l = n.sourceCodeLocation;
      console.log(' '.repeat(d) + `<${n.tagName}> ns=${n.namespaceURI.split('/').pop()} loc=${l ? l.startOffset + '-' + l.endOffset : 'none'} startTag=${l?.startTag ? l.startTag.startOffset + '-' + l.startTag.endOffset : 'none'}`);
      for (const a of n.attrs) {
        const key = a.prefix ? `${a.prefix}:${a.name}` : a.name;
        const al = locs[key];
        console.log(' '.repeat(d + 2) + `@${key}=${JSON.stringify(a.value)} loc=${al ? al.startOffset + '-' + al.endOffset + ' raw=' + JSON.stringify(html.slice(al.startOffset, al.endOffset)) : 'NONE'} keys=${Object.keys(locs)}`);
      }
    } else if (n.nodeName === '#text') {
      const l = n.sourceCodeLocation;
      console.log(' '.repeat(d) + `#text ${JSON.stringify(n.value)} loc=${l ? l.startOffset + '-' + l.endOffset : 'none'}`);
    } else if (n.nodeName === '#comment') console.log(' '.repeat(d) + `#comment ${JSON.stringify(n.data)}`);
    for (const c of n.childNodes || []) visit(c, d + 1);
    if (n.content) { console.log(' '.repeat(d + 1) + '(template content)'); visit(n.content, d + 1); }
  };
  visit(doc, 0);
  console.log(' errors:', [...new Set(errs)].join(','));
}
dump('dup attr', '<a href="one.html" href="two.html">x</a>');
dump('second body', '<html><body class=a><p>x<body background="bg.png" class=b>');
dump('second html', '<html><head></head><body><html manifest="m.appcache" lang=vi>');
dump('adoption clone', '<p><a href="x.html">one<p>two</a>three');
dump('formatting reconstruct', '<b><a href="y.html">1<div>2</div></a>3<p>4');
dump('nested a', '<a href="a.html">one<a href="b.html">two</a></a>');
dump('unquoted', '<a href=foo/>x</a><img src=a.png><a href=b.html >y</a>');
dump('spaces eq', '<a href = "x.html" TITLE=\'t\'>x</a><a href>y</a><a href="">z</a><a HREF=Up.html>u</a>');
dump('entities', '<a href="a?x=1&amp;y=2&copy=3&copy;&eacute;&#233;&#x80;&notit;">x</a>');
dump('crlf', '<a href="a\r\nb\rc\u0000d">x</a>');
dump('image', '<image src="a.png"><svg><image href="b.png" xlink:href="c.png"/><a xlink:href="d.html"><use href="s.svg#i"/></a><style>a{b:url(x.png)}</style></svg>');
dump('noscript', '<head><noscript><img src="p.gif"></noscript></head><body><noscript><img src="q.jpg"></noscript>');
dump('template', '<template><img src="t.png"><a href="t.html">x</a></template>');
dump('table foster', '<table><a href="f.html">x</a><tr><td background="b.png">y</td></tr></table>');
dump('bom', '\u00ef\u00bb\u00bf<!DOCTYPE html><html><head><title>t</title><link rel=stylesheet href=a.css></head><body><p>x');
dump('eof in tag', '<p>x</p><a href="x.html" title="unterminated');
dump('eof in attr', '<p>x</p><a href="x.html');
dump('style', '<style>a{b:url(x.png)}</style><style><!-- a{} --></style><textarea><a href="no.html"></textarea><title><a href="no2.html"></title>');
dump('slash', '<a href="a.html"/>x<br/><img src="s.png"/><script src="s.js"/></script>');
dump('quote junk', '<a href="a.html""b>x</a><a href=\'c.html\'class="k">y</a>');
dump('select', '<select><option><img src="in-select.png"></option></select><frameset><frame src="f1.html"></frameset>');

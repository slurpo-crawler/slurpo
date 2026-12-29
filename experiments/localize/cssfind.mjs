import * as csstree from '../e1/node_modules/css-tree/lib/index.js';
const T = csstree.tokenTypes;
const lower = (s) => s.toLowerCase();
// Returns [{start,end,form:'url'|'string',value}] for every URL in the CSS text.
export function findCssUrls(css) {
  const toks = [];
  csstree.tokenize(css, (type, start, end) => toks.push({ type, start, end }));
  const out = [];
  const text = (t) => css.slice(t.start, t.end);
  const skipWs = (i) => { while (i < toks.length && (toks[i].type === T.WhiteSpace || toks[i].type === T.Comment)) i++; return i; };
  const stack = []; // open function names / brackets
  let skipPrelude = false; // inside @namespace / @document prelude
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (skipPrelude) {
      if (t.type === T.Semicolon || t.type === T.LeftCurlyBracket) skipPrelude = false; else continue;
    }
    switch (t.type) {
      case T.AtKeyword: {
        const name = lower(csstree.ident.decode(text(t).slice(1)));
        if (name === 'namespace' || name === 'document' || name === '-moz-document') { skipPrelude = true; break; }
        if (name === 'import') {
          const j = skipWs(i + 1);
          if (toks[j]?.type === T.String) { out.push({ start: toks[j].start, end: toks[j].end, form: 'string', value: csstree.string.decode(text(toks[j])) }); i = j; }
        }
        break;
      }
      case T.Url:
        out.push({ start: t.start, end: t.end, form: 'url', value: csstree.url.decode(text(t)) });
        break;
      case T.Function: {
        const name = lower(csstree.ident.decode(text(t).slice(0, -1)));
        if (name === 'url') {
          let j = i + 1; while (toks[j]?.type === T.WhiteSpace) j++;
          if (toks[j]?.type === T.String) { out.push({ start: toks[j].start, end: toks[j].end, form: 'string', value: csstree.string.decode(text(toks[j])) }); }
        }
        stack.push(name);
        break;
      }
      case T.LeftParenthesis: stack.push('('); break;
      case T.RightParenthesis: stack.pop(); break;
      case T.String: {
        const top = stack[stack.length - 1];
        if (top === 'image-set' || top === '-webkit-image-set') out.push({ start: t.start, end: t.end, form: 'string', value: csstree.string.decode(text(t)) });
        break;
      }
    }
  }
  return out;
}

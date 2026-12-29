// The two parsers of the extractor come with types that the code can rely
// on: parse5 brings its own, and css-tree's are written by hand in
// src/core/extract/css-tree.d.ts. This file compares that hand-written
// declaration with the running library, so the two cannot drift apart.

import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ident, string, type TokenType, tokenize, tokenNames, tokenTypes, url, version } from "css-tree";
import { defaultTreeAdapter, parse, parseFragment, serialize } from "parse5";

describe("the declaration of css-tree", () => {
  test("is for the version that is installed", () => {
    assert.equal(version, "3.2.1");
  });

  test("names every token type with the number the library uses", () => {
    // The left side must satisfy the declared type, or this file does not compile.
    const declared: typeof tokenTypes = {
      EOF: 0,
      Ident: 1,
      Function: 2,
      AtKeyword: 3,
      Hash: 4,
      String: 5,
      BadString: 6,
      Url: 7,
      BadUrl: 8,
      Delim: 9,
      Number: 10,
      Percentage: 11,
      Dimension: 12,
      WhiteSpace: 13,
      CDO: 14,
      CDC: 15,
      Colon: 16,
      Semicolon: 17,
      Comma: 18,
      LeftSquareBracket: 19,
      RightSquareBracket: 20,
      LeftParenthesis: 21,
      RightParenthesis: 22,
      LeftCurlyBracket: 23,
      RightCurlyBracket: 24,
      Comment: 25,
    };
    assert.deepEqual({ ...tokenTypes }, declared);
    assert.equal(tokenNames.length, 26);
    assert.deepEqual([tokenNames[tokenTypes.Url], tokenNames[tokenTypes.String], tokenNames[tokenTypes.Function], tokenNames[tokenTypes.AtKeyword]], [
      "url-token",
      "string-token",
      "function-token",
      "at-keyword-token",
    ]);
  });

  test("tokenize reports the type and the place of every token, without gaps", () => {
    const css = '@import "a.css"; a{background:url(b.png) /*c*/ URL( "d.png" )}';
    const tokens: [type: TokenType, text: string][] = [];
    let covered = 0;
    tokenize(css, (type, start, end) => {
      assert.equal(start, covered);
      covered = end;
      tokens.push([type, css.slice(start, end)]);
    });
    assert.equal(covered, css.length);
    const of = (type: TokenType): string[] => tokens.filter(([found]) => found === type).map(([, text]) => text);
    assert.deepEqual(of(tokenTypes.AtKeyword), ["@import"]);
    assert.deepEqual(of(tokenTypes.String), ['"a.css"', '"d.png"']);
    assert.deepEqual(of(tokenTypes.Url), ["url(b.png)"]);
    assert.deepEqual(of(tokenTypes.Function), ["URL("]);
    assert.deepEqual(of(tokenTypes.Comment), ["/*c*/"]);
    assert.deepEqual(of(tokenTypes.EOF), []);
  });

  test("tokenize never throws, and marks what a browser drops", () => {
    const types = (css: string): TokenType[] => {
      const found: TokenType[] = [];
      tokenize(css, (type) => found.push(type));
      return found;
    };
    assert.ok(types('a{b:url(x y.png)} c{d:"e\nf"}').includes(tokenTypes.BadUrl));
    assert.ok(types('c{d:"e\nf"}').includes(tokenTypes.BadString));
    assert.deepEqual(types(""), []);
    assert.doesNotThrow(() => types("}}{{((\\"));
  });

  test("the decoders undo CSS escapes, and the encoders write them", () => {
    assert.equal(url.decode("url(a\\ b.png)"), "a b.png");
    assert.equal(url.decode("url( a.png )"), "a.png");
    assert.equal(string.decode('"a\\"b"'), 'a"b');
    assert.equal(string.decode("'it\\'s'"), "it's");
    assert.equal(ident.decode("\\75 rl"), "url");
    assert.equal(string.encode('a"b'), '"a\\"b"');
    assert.equal(string.encode("it's", true), "'it\\'s'");
    assert.equal(url.encode("a b.png"), "url(a\\ b.png)");
    assert.equal(ident.encode("1a"), "\\31 a");
  });
});

describe("parse5", () => {
  test("brings its own types, with the places of every attribute", () => {
    const document = parse('<!doctype html><title>t</title><p><a href="a.html">a</a>', { sourceCodeLocationInfo: true });
    const html = document.childNodes.find((node) => defaultTreeAdapter.isElementNode(node));
    assert.ok(html !== undefined && defaultTreeAdapter.isElementNode(html));
    assert.equal(html.tagName, "html");

    const fragment = parseFragment('<a href="a.html">a</a>', { sourceCodeLocationInfo: true });
    const [anchor] = fragment.childNodes;
    assert.ok(anchor !== undefined && defaultTreeAdapter.isElementNode(anchor));
    const place = anchor.sourceCodeLocation?.attrs?.href;
    assert.deepEqual([place?.startOffset, place?.endOffset], [3, 16]);
    assert.equal(serialize(fragment), '<a href="a.html">a</a>');
  });
});

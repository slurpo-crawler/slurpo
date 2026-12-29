// Types for the part of css-tree 3.2.1 that Slurpo calls. css-tree ships no
// TypeScript declarations, and `@types/css-tree` is not a package the plan
// names (docs/spec/engine.md, section 6).
//
// THIS FILE COVERS ONLY WHAT SLURPO CALLS: the tokeniser, its token types and
// names, and the three decoders and encoders that docs/spec/localize.md,
// section 5, uses. css-tree has much more (a parser, a walker, a generator, a
// lexer). When a package needs more of it, EXTEND this file with the
// signatures it needs, checked against node_modules/css-tree/lib/. Do not
// replace it with a wider guess, and do not declare what nothing calls.
//
// Every declaration was checked against the code of 3.2.1, and
// test/foundation/css-tree.test.ts compares the constants with the running
// library. css-tree is pinned to one version, so this file changes only
// together with that version, which also raises EXTRACTOR_VERSION.
//
// This file must stay a script: no `import` and no `export` at the top level,
// or the declaration below stops being the type of the module.

declare module "css-tree" {
  /** The version of css-tree: "3.2.1". */
  export const version: string;

  /** The number of a token type, as `tokenize` reports it. CSS Syntax Module Level 3, and one more for comments. */
  export type TokenType = (typeof tokenTypes)[keyof typeof tokenTypes];

  /** The token types by name. `tokenTypes.Url` is 7. */
  export const tokenTypes: {
    /** `<EOF-token>` */
    readonly EOF: 0;
    /** `<ident-token>` */
    readonly Ident: 1;
    /** `<function-token>`: a name and its `(`, for example `url(` before a string. */
    readonly Function: 2;
    /** `<at-keyword-token>`: `@import`. */
    readonly AtKeyword: 3;
    /** `<hash-token>` */
    readonly Hash: 4;
    /** `<string-token>`, with its quotes. */
    readonly String: 5;
    /** `<bad-string-token>` */
    readonly BadString: 6;
    /** `<url-token>`: the whole of `url(a.png)`, when the URL is not quoted. */
    readonly Url: 7;
    /** `<bad-url-token>` */
    readonly BadUrl: 8;
    /** `<delim-token>` */
    readonly Delim: 9;
    /** `<number-token>` */
    readonly Number: 10;
    /** `<percentage-token>` */
    readonly Percentage: 11;
    /** `<dimension-token>` */
    readonly Dimension: 12;
    /** `<whitespace-token>` */
    readonly WhiteSpace: 13;
    /** `<CDO-token>`: `<!--` */
    readonly CDO: 14;
    /** `<CDC-token>`: `-->` */
    readonly CDC: 15;
    /** `<colon-token>` */
    readonly Colon: 16;
    /** `<semicolon-token>` */
    readonly Semicolon: 17;
    /** `<comma-token>` */
    readonly Comma: 18;
    /** `<[-token>` */
    readonly LeftSquareBracket: 19;
    /** `<]-token>` */
    readonly RightSquareBracket: 20;
    /** `<(-token>` */
    readonly LeftParenthesis: 21;
    /** `<)-token>` */
    readonly RightParenthesis: 22;
    /** `<{-token>` */
    readonly LeftCurlyBracket: 23;
    /** `<}-token>` */
    readonly RightCurlyBracket: 24;
    /** A comment. The standard drops comments; css-tree reports them. */
    readonly Comment: 25;
  };

  /** The name of each token type, by its number: `tokenNames[7]` is "url-token". */
  export const tokenNames: readonly string[];

  /**
   * Cuts a CSS text into tokens and calls `onToken` for each, in order, with
   * the type and the place of the token: `source.slice(start, end)` is its
   * text. Offsets count UTF-16 code units. It never throws, whatever the
   * text, and the tokens cover the text without gaps. No token is reported
   * for the end of the text.
   */
  export function tokenize(source: string, onToken: (type: TokenType, start: number, end: number) => void): void;

  /** Identifiers: the name of a function or an at-rule. */
  export const ident: {
    /** Undoes the escapes of an identifier: `\75 rl` gives `url`. */
    decode(text: string): string;
    /** Writes a text as an identifier, with escapes where they are needed. */
    encode(text: string): string;
  };

  /** Strings. */
  export const string: {
    /** The value of a string token. The text is the whole token, with its quotes: `"a\"b"` gives `a"b`. */
    decode(text: string): string;
    /** Writes a text as a string token, in `"` or, with `apostrophe`, in `'`. */
    encode(text: string, apostrophe?: boolean): string;
  };

  /** Unquoted URLs. */
  export const url: {
    /** The value of a url token. The text is the whole token: `url(a\ b.png)` gives `a b.png`. */
    decode(text: string): string;
    /** Writes a text as a url token: `url(…)`, with escapes where they are needed. */
    encode(text: string): string;
  };
}

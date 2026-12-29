// Parsing a page, walking its tree, and finding an attribute's value in the
// source. docs/spec/localize.md, section 4.

import { type DefaultTreeAdapterTypes, defaultTreeAdapter, parse, parseFragment, type Token } from "parse5";
import { isWhiteSpace, type Span } from "./places.ts";

type Document = DefaultTreeAdapterTypes.Document;
type Element = DefaultTreeAdapterTypes.Element;
type Node = DefaultTreeAdapterTypes.Node;

/**
 * Parses a page with the places of everything in it. With scripting enabled
 * the content of `<noscript>` is text, as in a browser that runs scripts.
 */
export function parseHtml(text: string): Document {
  return parse(text, { sourceCodeLocationInfo: true, scriptingEnabled: true });
}

/** Every node below `root`, in document order. The content of a `template` comes right after it, unless `templates` is false. */
export function* nodesOf(root: Node, templates = true): Generator<Node, void, undefined> {
  // A list and not a recursion: a page can nest deeper than the call stack.
  const open: Node[] = [root];
  for (let node = open.pop(); node !== undefined; node = open.pop()) {
    if (node !== root) yield node;
    if ("content" in node && templates) open.push(node.content);
    if (!("childNodes" in node)) continue;
    for (let i = node.childNodes.length - 1; i >= 0; i--) open.push(node.childNodes[i] as Node);
  }
}

/**
 * Every element that a tag in the source made, in document order. Broken
 * nesting makes the parser create a second element for one tag. Such a copy
 * has no source location, or shares the attribute list of the first, and is
 * left out.
 */
export function* elementsOf(document: Document, templates = true): Generator<Element, void, undefined> {
  const seen = new Set<Token.Attribute[]>();
  for (const node of nodesOf(document, templates)) {
    if (!defaultTreeAdapter.isElementNode(node) || !node.sourceCodeLocation) continue;
    // An element without attributes needs no check: only its attributes could be counted twice.
    if (node.attrs.length > 0) {
      if (seen.has(node.attrs)) continue;
      seen.add(node.attrs);
    }
    yield node;
  }
}

/** The name of an attribute as the source has it, in lower case: `xlink:href`. */
export function sourceName(attribute: Token.Attribute): string {
  return attribute.prefix ? `${attribute.prefix}:${attribute.name}` : attribute.name;
}

/** The attribute of that name, or undefined. */
export function attributeOf(element: Element, name: string): Token.Attribute | undefined {
  return element.attrs.find((attribute) => sourceName(attribute) === name);
}

/** The value of an attribute as the parser read it, or undefined. For comparing with ASCII words only. */
export function parserValue(element: Element, name: string): string | undefined {
  return attributeOf(element, name)?.value;
}

/** Where a value stands in the text of its attribute, and in which quotes. */
export interface ValueSpan extends Span {
  quote: '"' | "'" | "";
}

/**
 * Finds the value inside the source text of an attribute, `href = "a.html"`.
 * The offsets count from the start of that text. "none" when the attribute has
 * no value, "unlocatable" when the text does not end with the quote it opened.
 */
export function valueSpan(raw: string): ValueSpan | "none" | "unlocatable" {
  // Index 0 is skipped because `<a =x>` gives an attribute named `=x`.
  const equals = raw.indexOf("=", 1);
  if (equals < 0) return "none";
  let start = equals + 1;
  while (isWhiteSpace(raw[start])) start++;
  if (start >= raw.length) return "none";
  const quote = raw[start];
  if (quote !== '"' && quote !== "'") return { start, end: raw.length, quote: "" };
  const end = raw.length - 1;
  if (end === start || raw[end] !== quote) return "unlocatable";
  return { start: start + 1, end, quote };
}

/**
 * Reads a text as the parser reads an attribute value: character references,
 * CR LF and CR to LF, NUL to U+FFFD. The parser itself does it, so nothing
 * here can differ from it.
 */
export function decodeAttributeText(text: string): string {
  if (!/[&\r\0]/.test(text)) return text;
  const [anchor] = parseFragment(`<a x="${text.replaceAll('"', "&quot;")}">`).childNodes;
  return (anchor as Element).attrs[0]?.value ?? "";
}

/** The same for text inside an SVG `style` element, where, unlike in an HTML one, references count. */
export function decodeSvgStyleText(text: string): string {
  if (!text.includes("&")) return text;
  let decoded = "";
  for (const node of nodesOf(parseFragment(`<svg><style>${text}`))) {
    if (defaultTreeAdapter.isTextNode(node)) decoded += node.value;
  }
  return decoded;
}

/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - SQL tokenizer.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Replaces the "quote/comma/bracket" regexes of the original JavaScript version: quoted strings,
 * brackets and commas are recognized once, in a single linear pass.
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { isNumericLiteral, toNumber } from "./value";

export const T_EOF = 0;
export const T_WORD = 1;	// identifier / keyword
export const T_NUM = 2;
export const T_STR = 3;
export const T_LP = 4;
export const T_RP = 5;
export const T_COMMA = 6;
export const T_OP = 7;		// = <> != >= <= > <
export const T_BAD = 8;		// unterminated string / invalid character

export class Tok {
	t: i32;
	s: string;		// text (for T_STR: content without quotes, escapes resolved)
	raw: string = "";	// T_STR: source text with quotes and escapes (used by LIKE)
	u: string;		// upper-case text (keywords)
	n: f64 = 0;
	pos: i32;		// position in the source
	end: i32;

	constructor(t: i32, s: string, pos: i32, end: i32) {
		this.t = t;
		this.s = s;
		this.u = t == T_WORD ? s.toUpperCase() : "";
		this.pos = pos;
		this.end = end;
	}

	@inline is(kw: string): bool { return this.t == T_WORD && this.u == kw; }
}

@inline function isSpace(c: i32): bool { return c == 32 || (c >= 9 && c <= 13) || c == 0xA0; }

@inline function isSpecial(c: i32): bool {
	return isSpace(c) || c == 40 || c == 41 || c == 44 || c == 34 || c == 39 || c == 61 || c == 60 || c == 62 || c == 33;
}

/**
 * Index of the closing quote of the string opened at i (" or '), -1 if not closed.
 * A backslash escapes the next character, a doubled quote is a quote (as in MySQL).
 */
export function quoteEnd(src: string, i: i32): i32 {
	const q = src.charCodeAt(i);
	const n = src.length;
	let j = i + 1;
	while (j < n) {
		const c = src.charCodeAt(j);
		if (c == 92) { j += 2; continue; }
		if (c == q) {
			if (j + 1 < n && src.charCodeAt(j + 1) == q) { j += 2; continue; }
			return j;
		}
		j++;
	}
	return -1;
}

/**
 * Content of the string between the quotes at i and end, with the escapes resolved:
 * \n \t \r, a doubled quote is a quote, any other \x is x (as in MySQL).
 * With like true, \% and \\ stay escaped: likeMatch reads them as a literal % and \.
 */
export function unquote(src: string, i: i32, end: i32, like: bool = false): string {
	const q = src.charCodeAt(i);
	const raw = src.substring(i + 1, end);
	/////////////////////////////// fast path: nothing to resolve
	if (raw.indexOf("\\") < 0 && raw.indexOf(String.fromCharCode(q)) < 0) return raw;
	let out = "";
	for (let j = i + 1; j < end; j++) {
		let c = src.charCodeAt(j);
		if (c == 92 && j + 1 < end) {
			j++;
			c = src.charCodeAt(j);
			if (c == 110) c = 10;									// \n
			else if (c == 116) c = 9;								// \t
			else if (c == 114) c = 13;								// \r
			else if (like && (c == 37 || c == 92)) out += "\\";	// \% and \\ stay escaped for likeMatch
		} else if (c == q) {
			j++;													// doubled quote
		}
		out += String.fromCharCode(c);
	}
	return out;
}

/** Splits a list on commas, with trim and removal of empty items: for data values, quotes are plain characters */
export function splitCommas(src: string): Array<string> {
	const res = new Array<string>();
	const parts = src.split(",");
	for (let i = 0; i < parts.length; i++) {
		const part = parts[i].trim();
		if (part.length > 0) res.push(part);
	}
	return res;
}

export function tokenize(src: string): Array<Tok> {
	const toks = new Array<Tok>();
	const n = src.length;
	let i = 0;
	while (i < n) {
		const c = src.charCodeAt(i);
		if (isSpace(c)) { i++; continue; }
		const start = i;
		if (c == 40) { toks.push(new Tok(T_LP, "(", i, i + 1)); i++; continue; }
		if (c == 41) { toks.push(new Tok(T_RP, ")", i, i + 1)); i++; continue; }
		if (c == 44) { toks.push(new Tok(T_COMMA, ",", i, i + 1)); i++; continue; }
		if (c == 34 || c == 39) {
			/////////////////////////////// string "..." or '...' (with \ escapes and doubled quotes)
			const j = quoteEnd(src, i);
			if (j < 0) { toks.push(new Tok(T_BAD, src.substring(i), i, n)); return toks; }
			const t = new Tok(T_STR, unquote(src, i, j), i, j + 1);
			t.raw = src.substring(i, j + 1);
			toks.push(t);
			i = j + 1;
			continue;
		}
		if (c == 61 || c == 60 || c == 62 || c == 33) {
			const c2 = i + 1 < n ? src.charCodeAt(i + 1) : 0;
			let op = "";
			if (c == 61) op = "=";
			else if (c == 60) op = c2 == 62 ? "<>" : (c2 == 61 ? "<=" : "<");
			else if (c == 62) op = c2 == 61 ? ">=" : ">";
			else if (c2 == 61) op = "!=";
			if (op == "") { toks.push(new Tok(T_BAD, "!", i, i + 1)); i++; continue; }
			toks.push(new Tok(T_OP, op, i, i + op.length));
			i += op.length;
			continue;
		}
		/////////////////////////////// word
		let j = i;
		while (j < n && !isSpecial(src.charCodeAt(j))) j++;
		const w = src.substring(i, j);
		if (isNumericLiteral(w)) {
			const t = new Tok(T_NUM, w, start, j);
			t.n = toNumber(w);
			toks.push(t);
		} else {
			toks.push(new Tok(T_WORD, w, start, j));
		}
		i = j;
	}
	toks.push(new Tok(T_EOF, "", n, n));
	return toks;
}

/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Splits a list on top-level commas (outside brackets and quotes), with trim
 * and removal of empty items (like regexpCommaValues).
 */
export function splitTopCommas(src: string): Array<string> {
	const res = new Array<string>();
	let depth = 0;
	let seg = 0;
	const n = src.length;
	for (let i = 0; i < n; i++) {
		const c = src.charCodeAt(i);
		if (c == 34 || c == 39) { const j = quoteEnd(src, i); if (j < 0) break; i = j; continue; }
		if (c == 40) depth++;
		else if (c == 41) { if (depth > 0) depth--; }
		else if (c == 44 && depth == 0) {
			const part = src.substring(seg, i).trim();
			if (part.length > 0) res.push(part);
			seg = i + 1;
		}
	}
	const last = src.substring(seg).trim();
	if (last.length > 0) res.push(last);
	return res;
}

/** Finds a top-level " AS " (case-insensitive); -1 if missing */
export function findAs(src: string): i32 {
	let depth = 0;
	const n = src.length;
	for (let i = 0; i + 3 < n; i++) {
		const c = src.charCodeAt(i);
		if (c == 34 || c == 39) { const j = quoteEnd(src, i); if (j < 0) break; i = j; continue; }
		if (c == 40) { depth++; continue; }
		if (c == 41) { if (depth > 0) depth--; continue; }
		if (depth == 0 && isSpace(c) && (src.charCodeAt(i + 1) | 32) == 97 && (src.charCodeAt(i + 2) | 32) == 115 && isSpace(src.charCodeAt(i + 3))) {
			return i;
		}
	}
	return -1;
}

/** Counts the brackets outside quotes (" and '): true if balanced */
export function bracketsBalanced(src: string): bool {
	let open = 0, close = 0;
	for (let i = 0; i < src.length; i++) {
		const c = src.charCodeAt(i);
		if (c == 34 || c == 39) { const j = quoteEnd(src, i); if (j < 0) break; i = j; continue; }
		if (c == 40) open++;
		else if (c == 41) close++;
	}
	return open == close;
}

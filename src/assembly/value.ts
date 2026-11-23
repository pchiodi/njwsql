/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - Values and comparison semantics.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Comparisons follow the JavaScript "loose" semantics used by the original JavaScript
 * version (operators ==, !=, >, <, >=, <=), so the results match.
 */
/////////////////////////////////////////////////////////////////////////////////////////////

export const K_NULL: u8 = 0;
export const K_NUM: u8 = 1;
export const K_STR: u8 = 2;
export const K_BOOL: u8 = 3;
export const K_RAW: u8 = 4; // raw JSON (objects/arrays), e.g. "json" columns

/////////////////////////////////////////////////////////////////////////////////////////////
@external("env", "numStr") declare function numStrJs(x: f64): i32;
export const numBuf = new StaticArray<u8>(64);
/////////////////////////////////////////////////////////////////////////////////////////////

export class Val {
	k: u8 = K_NULL;
	n: f64 = 0;			// precomputed ToNumber(value) (null -> 0)
	s: string = "";		// text (strings, bools, json)

	@inline setNull(): void { this.k = K_NULL; this.n = 0; this.s = ""; }
	@inline setNum(x: f64): void { this.k = K_NUM; this.n = x; this.s = ""; }
	@inline setStr(x: string): void { this.k = K_STR; this.n = toNumber(x); this.s = x; }
	@inline copy(o: Val): void { this.k = o.k; this.n = o.n; this.s = o.s; }

	clone(): Val { const v = new Val(); v.k = this.k; v.n = this.n; v.s = this.s; return v; }

	static ofNum(x: f64): Val { const v = new Val(); v.setNum(x); return v; }
	static ofStr(x: string): Val { const v = new Val(); v.setStr(x); return v; }
}

/////////////////////////////////////////////////////////////////////////////////////////////
@inline export function isStringy(k: u8): bool { return k == K_STR || k == K_RAW; }

/** a == b (JavaScript) */
export function looseEq(a: Val, b: Val): bool {
	if (a.k == K_NULL || b.k == K_NULL) return a.k == b.k;
	if (isStringy(a.k) && isStringy(b.k)) return a.s == b.s;
	return a.n == b.n;
}
/** a > b (JavaScript) */
export function jsGt(a: Val, b: Val): bool {
	if (isStringy(a.k) && isStringy(b.k)) return a.s > b.s;
	return a.n > b.n;
}
/** a < b (JavaScript) */
export function jsLt(a: Val, b: Val): bool {
	if (isStringy(a.k) && isStringy(b.k)) return a.s < b.s;
	return a.n < b.n;
}
/** a >= b (JavaScript) */
export function jsGe(a: Val, b: Val): bool {
	if (isStringy(a.k) && isStringy(b.k)) return a.s >= b.s;
	return a.n >= b.n;
}
/** a <= b (JavaScript) */
export function jsLe(a: Val, b: Val): bool {
	if (isStringy(a.k) && isStringy(b.k)) return a.s <= b.s;
	return a.n <= b.n;
}

/////////////////////////////////////////////////////////////////////////////////////////////
/** White space recognized by JavaScript StringToNumber */
export function isWs(c: i32): bool {
	return c == 32 || (c >= 9 && c <= 13) || c == 0xA0 || c == 0xFEFF || c == 0x1680 ||
		(c >= 0x2000 && c <= 0x200A) || c == 0x2028 || c == 0x2029 || c == 0x202F || c == 0x205F || c == 0x3000;
}
@inline function isDigit(c: i32): bool { return c >= 48 && c <= 57; }

export const POW10: StaticArray<f64> = [1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11,
	1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22];

/** JavaScript Number(string) (NaN if not numeric, "" -> 0) */
export function toNumber(s: string): f64 {
	let i = 0, j = s.length;
	while (i < j && isWs(s.charCodeAt(i))) i++;
	while (j > i && isWs(s.charCodeAt(j - 1))) j--;
	if (i == j) return 0;
	const c = s.charCodeAt(i);
	if (!isDigit(c) && c != 43 && c != 45 && c != 46 && c != 73) return NaN;
	/////////////////////////////// 0x / 0o / 0b
	if (c == 48 && j - i > 2) {
		const c2 = s.charCodeAt(i + 1) | 32;
		let radix = 0;
		if (c2 == 120) radix = 16; else if (c2 == 111) radix = 8; else if (c2 == 98) radix = 2;
		if (radix > 0) {
			let v: f64 = 0;
			for (let p = i + 2; p < j; p++) {
				let d = s.charCodeAt(p);
				if (isDigit(d)) d -= 48;
				else if ((d | 32) >= 97 && (d | 32) <= 102) d = (d | 32) - 87;
				else return NaN;
				if (d >= radix) return NaN;
				v = v * radix + d;
			}
			return v;
		}
	}
	/////////////////////////////// sign / Infinity
	let p = i;
	let neg = false;
	if (c == 43 || c == 45) { neg = c == 45; p++; }
	if (j - p == 8 && s.substring(p, j) == "Infinity") return neg ? -Infinity : Infinity;
	return parseDecimal(s, p, j, neg);
}

/** Strict parsing of a JS decimal ([0-9]+[.[0-9]*] | .[0-9]+)([eE][+-]?[0-9]+)?; NaN if not valid */
export function parseDecimal(s: string, start: i32, end: i32, neg: bool): f64 {
	let q = start;
	let digits = 0;
	let mant: u64 = 0;
	let mantDigits = 0;
	let exp10 = 0;
	let leading = true;
	while (q < end && isDigit(s.charCodeAt(q))) {
		const d = s.charCodeAt(q) - 48;
		if (!(leading && d == 0)) {
			leading = false;
			if (mantDigits < 19) { mant = mant * 10 + <u64>d; mantDigits++; } else exp10++;
		}
		q++; digits++;
	}
	if (q < end && s.charCodeAt(q) == 46) {
		q++;
		while (q < end && isDigit(s.charCodeAt(q))) {
			const d = s.charCodeAt(q) - 48;
			if (!(leading && d == 0)) {
				leading = false;
				if (mantDigits < 19) { mant = mant * 10 + <u64>d; mantDigits++; exp10--; }
			} else {
				exp10--;
			}
			q++; digits++;
		}
	}
	if (digits == 0) return NaN;
	if (q < end && (s.charCodeAt(q) | 32) == 101) {
		q++;
		let eneg = false;
		if (q < end && (s.charCodeAt(q) == 43 || s.charCodeAt(q) == 45)) { eneg = s.charCodeAt(q) == 45; q++; }
		let ed = 0;
		let ev = 0;
		while (q < end && isDigit(s.charCodeAt(q))) { if (ev < 100000) ev = ev * 10 + (s.charCodeAt(q) - 48); q++; ed++; }
		if (ed == 0) return NaN;
		exp10 += eneg ? -ev : ev;
	}
	if (q != end) return NaN;
	let v: f64;
	if (mant == 0) {
		v = 0;
	} else if (mantDigits <= 15 && exp10 >= -22 && exp10 <= 22) {
		/////////////////////////////// exact fast path (Clinger)
		v = <f64>mant;
		if (exp10 >= 0) v *= unchecked(POW10[exp10]); else v /= unchecked(POW10[-exp10]);
	} else {
		v = parseFloat(s.substring(start, end));
	}
	return neg ? -v : v;
}

/** Recognizes a numeric literal (without spaces) as a user would write it in a query */
export function isNumericLiteral(s: string): bool {
	const n = s.length;
	if (n == 0) return false;
	let p = 0;
	const c = s.charCodeAt(0);
	if (c == 43 || c == 45) p = 1;
	if (p >= n) return false;
	return !isNaN(parseDecimal(s, p, n, false));
}

/////////////////////////////////////////////////////////////////////////////////////////////
/** JavaScript String(number) */
export function numToStr(x: f64): string {
	if (isNaN(x)) return "NaN";
	if (x == Infinity) return "Infinity";
	if (x == -Infinity) return "-Infinity";
	if (x == Math.floor(x) && Math.abs(x) < 1e21) {
		if (x == 0) return "0";
		if (Math.abs(x) < 9007199254740992) return (<i64>x).toString();
	}
	/////////////////////////////// shortest representation: delegated to JS (rare)
	const len = numStrJs(x);
	return String.UTF8.decodeUnsafe(changetype<usize>(numBuf), <usize>len);
}

/** JavaScript String(value) (null -> "" like Array.join) */
export function toStr(v: Val): string {
	switch (v.k) {
		case K_NULL: return "";
		case K_NUM: return numToStr(v.n);
		default: return v.s;
	}
}

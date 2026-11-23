/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - I/O with JavaScript.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 *  - inBuf: UTF-8 buffer written by JS (TextEncoder.encodeInto) and read by the JSON parser
 *  - Out:   UTF-8 writer for the answers (read by JS with TextDecoder + JSON.parse)
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { Val, K_NULL, K_NUM, K_STR, K_BOOL, K_RAW, POW10 } from "./value";

/////////////////////////////////////////////////////////////////////////////////////////////
export let inBuf = new StaticArray<u8>(4096);

export function ensureIn(n: i32): usize {
	if (inBuf.length < n) {
		let cap = inBuf.length;
		while (cap < n) cap <<= 1;
		inBuf = new StaticArray<u8>(cap);
	}
	return changetype<usize>(inBuf);
}

/////////////////////////////////////////////////////////////////////////////////////////////
export class Out {
	buf: StaticArray<u8> = new StaticArray<u8>(65536);
	len: i32 = 0;

	@inline reset(): void { this.len = 0; }

	grow(n: i32): void {
		if (this.len + n <= this.buf.length) return;
		let cap = this.buf.length << 1;
		while (cap < this.len + n) cap <<= 1;
		const nb = new StaticArray<u8>(cap);
		memory.copy(changetype<usize>(nb), changetype<usize>(this.buf), <usize>this.len);
		this.buf = nb;
	}

	@inline byte(b: i32): void {
		this.grow(1);
		unchecked(this.buf[this.len++] = <u8>b);
	}

	/** Known ASCII text (keys, keywords) */
	ascii(s: string): void {
		const n = s.length;
		this.grow(n);
		for (let i = 0; i < n; i++) unchecked(this.buf[this.len++] = <u8>s.charCodeAt(i));
	}

	/** Any text as UTF-8, without escaping (used for raw JSON) */
	raw(s: string): void {
		const n = String.UTF8.byteLength(s);
		this.grow(n);
		String.UTF8.encodeUnsafe(changetype<usize>(s), s.length, changetype<usize>(this.buf) + <usize>this.len);
		this.len += n;
	}

	/** Escaped JSON string */
	str(s: string): void {
		const n = s.length;
		this.grow(n * 6 + 2);
		const base = changetype<usize>(this.buf);
		let p = this.len;
		store<u8>(base + p++, 34);
		for (let i = 0; i < n; i++) {
			const c = s.charCodeAt(i);
			if (c < 0x80) {
				if (c == 34 || c == 92) { store<u8>(base + p++, 92); store<u8>(base + p++, <u8>c); }
				else if (c < 0x20) {
					store<u8>(base + p++, 92);
					if (c == 10) store<u8>(base + p++, 110);
					else if (c == 13) store<u8>(base + p++, 114);
					else if (c == 9) store<u8>(base + p++, 116);
					else if (c == 8) store<u8>(base + p++, 98);
					else if (c == 12) store<u8>(base + p++, 102);
					else { p = this.hex4(base, p, c); }
				}
				else store<u8>(base + p++, <u8>c);
			} else if (c < 0x800) {
				store<u8>(base + p++, <u8>(0xC0 | (c >> 6)));
				store<u8>(base + p++, <u8>(0x80 | (c & 63)));
			} else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < n && s.charCodeAt(i + 1) >= 0xDC00 && s.charCodeAt(i + 1) <= 0xDFFF) {
				const cp = 0x10000 + ((c - 0xD800) << 10) + (s.charCodeAt(i + 1) - 0xDC00);
				i++;
				store<u8>(base + p++, <u8>(0xF0 | (cp >> 18)));
				store<u8>(base + p++, <u8>(0x80 | ((cp >> 12) & 63)));
				store<u8>(base + p++, <u8>(0x80 | ((cp >> 6) & 63)));
				store<u8>(base + p++, <u8>(0x80 | (cp & 63)));
			} else if (c >= 0xD800 && c <= 0xDFFF) {
				/////////////////////////////// lone surrogate -> \uXXXX
				store<u8>(base + p++, 92);
				p = this.hex4(base, p, c);
			} else {
				store<u8>(base + p++, <u8>(0xE0 | (c >> 12)));
				store<u8>(base + p++, <u8>(0x80 | ((c >> 6) & 63)));
				store<u8>(base + p++, <u8>(0x80 | (c & 63)));
			}
		}
		store<u8>(base + p++, 34);
		this.len = p;
	}

	private hex4(base: usize, p: i32, c: i32): i32 {
		store<u8>(base + p++, 117);
		for (let sh = 12; sh >= 0; sh -= 4) {
			const d = (c >> sh) & 15;
			store<u8>(base + p++, <u8>(d < 10 ? 48 + d : 87 + d));
		}
		return p;
	}

	/** JSON number (exact round-trip; NaN/Infinity -> null like JSON.stringify) */
	num(x: f64): void {
		if (!isFinite(x)) { this.ascii("null"); return; }
		if (x == Math.floor(x) && Math.abs(x) < 9007199254740992) {
			this.int(<i64>x);
			return;
		}
		this.ascii(x.toString());
	}

	int(v: i64): void {
		this.grow(21);
		if (v < 0) { unchecked(this.buf[this.len++] = 45); v = -v; }
		if (v == 0) { unchecked(this.buf[this.len++] = 48); return; }
		let digits = 0;
		let t = v;
		while (t > 0) { t /= 10; digits++; }
		let p = this.len + digits;
		this.len = p;
		while (v > 0) { unchecked(this.buf[--p] = <u8>(48 + <i32>(v % 10))); v /= 10; }
	}

	/** Cell value as JSON */
	val(k: u8, n: f64, s: string): void {
		switch (k) {
			case K_NULL: this.ascii("null"); break;
			case K_NUM: this.num(n); break;
			case K_STR: this.str(s); break;
			case K_BOOL: this.ascii(s); break;
			default: this.raw(s); break;
		}
	}
}

export const out = new Out();

/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Minimal JSON parser (the input always comes from JSON.stringify, so it is valid).
 */
export class JP {
	p: usize;
	e: usize;
	/////////////////////////////// last key read with keyRange()
	ks: usize = 0;
	ke: usize = 0;
	kEsc: bool = false;

	constructor(p: usize, e: usize) { this.p = p; this.e = e; }

	@inline peek(): i32 { return this.p < this.e ? <i32>load<u8>(this.p) : 0; }

	ws(): void {
		while (this.p < this.e) {
			const c = load<u8>(this.p);
			if (c == 32 || c == 9 || c == 10 || c == 13) this.p++; else break;
		}
	}

	expect(c: i32): void {
		this.ws();
		if (this.peek() != c) abort("invalid JSON input");
		this.p++;
	}

	/** Consumes the character if present */
	eat(c: i32): bool {
		this.ws();
		if (this.peek() == c) { this.p++; return true; }
		return false;
	}

	/** Is the next token null? (consumes it) */
	eatNull(): bool {
		this.ws();
		if (this.peek() == 110) { this.p += 4; return true; }
		return false;
	}

	/** Reads a JSON string */
	str(): string {
		this.ws();
		if (this.peek() != 34) abort("invalid JSON input: string expected");
		this.p++;
		const start = this.p;
		let esc = false;
		while (this.p < this.e) {
			const c = load<u8>(this.p);
			if (c == 34) break;
			if (c == 92) { esc = true; this.p += 2; continue; }
			this.p++;
		}
		const end = this.p;
		this.p++;
		if (!esc) return String.UTF8.decodeUnsafe(start, end - start);
		return decodeEscaped(start, end);
	}

	/** String or null */
	strOrNull(): string | null {
		if (this.eatNull()) return null;
		return this.str();
	}

	/** Reads an object key as a byte range (without allocating), also consumes ':' */
	keyRange(): void {
		this.ws();
		this.p++; // "
		this.ks = this.p;
		this.kEsc = false;
		while (this.p < this.e) {
			const c = load<u8>(this.p);
			if (c == 34) break;
			if (c == 92) { this.kEsc = true; this.p += 2; continue; }
			this.p++;
		}
		this.ke = this.p;
		this.p++;
		this.expect(58);
	}

	keyString(): string {
		if (!this.kEsc) return String.UTF8.decodeUnsafe(this.ks, this.ke - this.ks);
		return decodeEscaped(this.ks, this.ke);
	}

	/** JSON number */
	num(): f64 {
		this.ws();
		const start = this.p;
		let neg = false;
		if (load<u8>(this.p) == 45) { neg = true; this.p++; }
		let mant: u64 = 0;
		let md = 0;
		let exp10 = 0;
		let simple = true;
		while (this.p < this.e) {
			const c = <i32>load<u8>(this.p);
			if (c >= 48 && c <= 57) {
				if (md < 19) { if (mant != 0 || c != 48) { mant = mant * 10 + <u64>(c - 48); if (mant != 0) md++; } } else exp10++;
				this.p++;
			} else break;
		}
		if (this.p < this.e && load<u8>(this.p) == 46) {
			this.p++;
			while (this.p < this.e) {
				const c = <i32>load<u8>(this.p);
				if (c >= 48 && c <= 57) {
					if (md < 19) { mant = mant * 10 + <u64>(c - 48); if (mant != 0) md++; exp10--; }
					this.p++;
				} else break;
			}
		}
		if (this.p < this.e && (load<u8>(this.p) | 32) == 101) {
			simple = false;
			this.p++;
			while (this.p < this.e) {
				const c = <i32>load<u8>(this.p);
				if ((c >= 48 && c <= 57) || c == 43 || c == 45) this.p++; else break;
			}
		}
		if (simple && md <= 15 && exp10 >= -22 && exp10 <= 22) {
			let v = <f64>mant;
			if (exp10 >= 0) v *= unchecked(POW10[exp10]); else v /= unchecked(POW10[-exp10]);
			return neg ? -v : v;
		}
		return parseFloat(String.UTF8.decodeUnsafe(start, this.p - start));
	}

	/** Skips any value */
	skip(): void {
		this.ws();
		const c = this.peek();
		if (c == 34) { this.str(); return; }
		if (c == 123 || c == 91) {
			let depth = 0;
			while (this.p < this.e) {
				const d = load<u8>(this.p);
				if (d == 34) { this.str(); continue; }
				this.p++;
				if (d == 123 || d == 91) depth++;
				else if (d == 125 || d == 93) { depth--; if (depth == 0) return; }
			}
			return;
		}
		while (this.p < this.e) {
			const d = load<u8>(this.p);
			if (d == 44 || d == 93 || d == 125 || d == 32 || d == 10 || d == 13 || d == 9) break;
			this.p++;
		}
	}

	/** Reads any value into v */
	val(v: Val): void {
		this.ws();
		const c = this.peek();
		if (c == 34) { v.setStr(this.str()); return; }
		if (c == 110) { this.p += 4; v.setNull(); return; }
		if (c == 116) { this.p += 4; v.k = K_BOOL; v.n = 1; v.s = "true"; return; }
		if (c == 102) { this.p += 5; v.k = K_BOOL; v.n = 0; v.s = "false"; return; }
		if (c == 123 || c == 91) {
			const start = this.p;
			this.skip();
			v.k = K_RAW; v.n = NaN; v.s = String.UTF8.decodeUnsafe(start, this.p - start);
			return;
		}
		v.setNum(this.num());
	}
}

/////////////////////////////////////////////////////////////////////////////////////////////
function hexVal(c: i32): i32 {
	if (c >= 48 && c <= 57) return c - 48;
	return (c | 32) - 87;
}

/** Decodes a JSON string with escape sequences */
function decodeEscaped(start: usize, end: usize): string {
	let res = "";
	let seg = start;
	let p = start;
	while (p < end) {
		const c = load<u8>(p);
		if (c != 92) { p++; continue; }
		if (p > seg) res += String.UTF8.decodeUnsafe(seg, p - seg);
		const e = <i32>load<u8>(p + 1);
		p += 2;
		if (e == 110) res += "\n";
		else if (e == 116) res += "\t";
		else if (e == 114) res += "\r";
		else if (e == 98) res += "\b";
		else if (e == 102) res += "\f";
		else if (e == 117) {
			const code = (hexVal(load<u8>(p)) << 12) | (hexVal(load<u8>(p + 1)) << 8) | (hexVal(load<u8>(p + 2)) << 4) | hexVal(load<u8>(p + 3));
			p += 4;
			res += String.fromCharCode(code);
		}
		else res += String.fromCharCode(e);
		seg = p;
	}
	if (end > seg) res += String.UTF8.decodeUnsafe(seg, end - seg);
	return res;
}

/** Compares the UTF-8 bytes [s,e) with a name (precomputed bytes) */
export function bytesEq(s: usize, e: usize, name: StaticArray<u8>): bool {
	const n = <usize>name.length;
	if (e - s != n) return false;
	return memory.compare(s, changetype<usize>(name), n) == 0;
}

export function utf8Bytes(s: string): StaticArray<u8> {
	const n = String.UTF8.byteLength(s);
	const b = new StaticArray<u8>(n);
	String.UTF8.encodeUnsafe(changetype<usize>(s), s.length, changetype<usize>(b));
	return b;
}


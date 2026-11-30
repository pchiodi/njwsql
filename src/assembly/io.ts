/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - I/O with JavaScript.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 *  - inBuf:		UTF-8 buffer written by JS (TextEncoder.encodeInto) and read by JsonReader
 *  - JsonWriter:	UTF-8 writer of the answers (read by JS with TextDecoder + JSON.parse), one instance: out
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { Val, K_NULL, K_NUM, K_STR, K_BOOL, K_RAW, POW10 } from './value';
/////////////////////////////////////////////////////////////////////////////////////////////
/** Input buffer, written by JS */
export let inBuf = new StaticArray<u8>(4096);
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Grows the input buffer to at least n bytes and returns its address.
 * @param n
 * @return
*/
export function inBufEnsure( n:i32 ):usize{
	///////////////////////////////
	if( inBuf.length<n ){
		let cap = inBuf.length;
		while( cap<n ){
			cap <<= 1;
		}
		inBuf = new StaticArray<u8>(cap);
	}
	///////////////////////////////
	return changetype<usize>(inBuf);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Writer of the JSON answers (UTF-8).
*/
export class JsonWriter{
	/////////////////////////////////////////////////////////////////////////////////////////////
	buf:StaticArray<u8> = new StaticArray<u8>(65536);
	len:i32 = 0;		// bytes written
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Starts a new answer.
	*/
	@inline
	reset():void{
		///////////////////////////////
		this.len = 0;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Makes room for n more bytes.
	 * @param n
	*/
	grow( n:i32 ):void{
		///////////////////////////////
		if( this.len + n<=this.buf.length ){
			return;
		}
		let cap = this.buf.length << 1;
		while( cap<this.len + n ){
			cap <<= 1;
		}
		const nb = new StaticArray<u8>(cap);
		memory.copy(changetype<usize>(nb), changetype<usize>(this.buf), <usize>this.len);
		this.buf = nb;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Writes one byte (an ASCII character).
	 * @param b
	*/
	@inline
	byte( b:i32 ):void{
		///////////////////////////////
		this.grow(1);
		unchecked(this.buf[this.len++] = <u8>b);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Writes a known ASCII text (keys, keywords), without escaping.
	 * @param s
	*/
	ascii( s:string ):void{
		///////////////////////////////
		const n = s.length;
		this.grow(n);
		for( let i=0; i<n; i++ ){
			unchecked(this.buf[this.len++] = <u8>s.charCodeAt(i));
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Writes any text as UTF-8, without escaping (raw JSON of the json columns).
	 * @param s
	*/
	raw( s:string ):void{
		///////////////////////////////
		const n = String.UTF8.byteLength(s);
		this.grow(n);
		String.UTF8.encodeUnsafe(changetype<usize>(s), s.length, changetype<usize>(this.buf) + <usize>this.len);
		this.len += n;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Writes a JSON string: quotes, escapes and UTF-8 encoding.
	 * @param s
	*/
	str( s:string ):void{
		///////////////////////////////
		const n = s.length;
		this.grow(n * 6 + 2);
		const base = changetype<usize>(this.buf);
		let p = this.len;
		store<u8>(base + p++, 34);
		for( let i=0; i<n; i++ ){
			const c = s.charCodeAt(i);
			if( c<0x80 ){
				/////////////////////////////// ASCII: " and \ escaped, control characters as \n \r \t \b \f or \uXXXX
				if( c==34 || c==92 ){
					store<u8>(base + p++, 92);
					store<u8>(base + p++, <u8>c);
				} else if( c<0x20 ){
					store<u8>(base + p++, 92);
					switch( c ){
						case 10:	store<u8>(base + p++, 110);	break;
						case 13:	store<u8>(base + p++, 114);	break;
						case 9:		store<u8>(base + p++, 116);	break;
						case 8:		store<u8>(base + p++, 98);	break;
						case 12:	store<u8>(base + p++, 102);	break;
						default:	p = this.hex4(base, p, c);
					}
				} else {
					store<u8>(base + p++, <u8>c);
				}
			} else if( c<0x800 ){
				/////////////////////////////// 2 bytes
				store<u8>(base + p++, <u8>(0xC0 | (c >> 6)));
				store<u8>(base + p++, <u8>(0x80 | (c & 63)));
			} else if( c>=0xD800 && c<=0xDBFF && i + 1<n && s.charCodeAt(i + 1)>=0xDC00 && s.charCodeAt(i + 1)<=0xDFFF ){
				/////////////////////////////// surrogate pair: 4 bytes
				const cp = 0x10000 + ((c - 0xD800) << 10) + (s.charCodeAt(i + 1) - 0xDC00);
				i++;
				store<u8>(base + p++, <u8>(0xF0 | (cp >> 18)));
				store<u8>(base + p++, <u8>(0x80 | ((cp >> 12) & 63)));
				store<u8>(base + p++, <u8>(0x80 | ((cp >> 6) & 63)));
				store<u8>(base + p++, <u8>(0x80 | (cp & 63)));
			} else if( c>=0xD800 && c<=0xDFFF ){
				/////////////////////////////// lone surrogate -> \uXXXX
				store<u8>(base + p++, 92);
				p = this.hex4(base, p, c);
			} else {
				/////////////////////////////// 3 bytes
				store<u8>(base + p++, <u8>(0xE0 | (c >> 12)));
				store<u8>(base + p++, <u8>(0x80 | ((c >> 6) & 63)));
				store<u8>(base + p++, <u8>(0x80 | (c & 63)));
			}
		}
		store<u8>(base + p++, 34);
		this.len = p;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Writes "uXXXX" (the \ is already written) at position p and returns the next position.
	 * @param base
	 * @param p
	 * @param c character code
	 * @return
	*/
	private hex4( base:usize, p:i32, c:i32 ):i32{
		///////////////////////////////
		store<u8>(base + p++, 117);
		for( let sh=12; sh>=0; sh -= 4 ){
			const d = (c >> sh) & 15;
			store<u8>(base + p++, <u8>(d<10 ? 48 + d : 87 + d));
		}
		///////////////////////////////
		return p;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Writes a JSON number: exact round-trip, NaN / Infinity -> null (like JSON.stringify).
	 * @param x
	*/
	num( x:f64 ):void{
		///////////////////////////////
		if( !isFinite(x) ){
			this.ascii('null');
			return;
		}
		if( x==Math.floor(x) && Math.abs(x)<9007199254740992 ){
			this.int(<i64>x);
			return;
		}
		///////////////////////////////
		this.ascii(x.toString());
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Writes an integer.
	 * @param v
	*/
	int( v:i64 ):void{
		///////////////////////////////
		this.grow(21);
		if( v<0 ){
			unchecked(this.buf[this.len++] = 45);
			v = -v;
		}
		if( v==0 ){
			unchecked(this.buf[this.len++] = 48);
			return;
		}
		/////////////////////////////// digits written from the last one
		let digits = 0;
		let t = v;
		while( t>0 ){
			t /= 10;
			digits++;
		}
		let p = this.len + digits;
		this.len = p;
		while( v>0 ){
			unchecked(this.buf[--p] = <u8>(48 + <i32>(v % 10)));
			v /= 10;
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Writes the value of a cell as JSON.
	 * @param k kind (K_...)
	 * @param n number
	 * @param s text
	*/
	val( k:u8, n:f64, s:string ):void{
		///////////////////////////////
		switch( k ){
			case K_NULL:	this.ascii('null');	break;
			case K_NUM:		this.num(n);		break;
			case K_STR:		this.str(s);		break;
			case K_BOOL:	this.ascii(s);		break;
			default:		this.raw(s);		break;
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/** The writer of the answers */
export const out = new JsonWriter();
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Minimal JSON reader on a range of memory. The input always comes from JSON.stringify, so it is valid:
 * the checks are few, and an unexpected character aborts.
*/
export class JsonReader{
	/////////////////////////////////////////////////////////////////////////////////////////////
	p:usize;					// current position
	e:usize;					// end
	keyStart:usize = 0;			// last key read with keyRange(): [keyStart, keyEnd)
	keyEnd:usize = 0;
	keyEscaped:bool = false;	// the key has escapes (keyString decodes them)
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Reads the bytes [p, e).
	 * @param p
	 * @param e
	*/
	constructor( p:usize, e:usize ){
		///////////////////////////////
		this.p = p;
		this.e = e;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Next byte, without consuming it (0 at the end).
	 * @return
	*/
	@inline
	peek():i32{
		///////////////////////////////
		return this.p<this.e ? <i32>load<u8>(this.p) : 0;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Skips the white space.
	*/
	ws():void{
		///////////////////////////////
		while( this.p<this.e ){
			const c = load<u8>(this.p);
			if( c==32 || c==9 || c==10 || c==13 ){
				this.p++;
			} else {
				break;
			}
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Consumes the character c, or aborts.
	 * @param c
	*/
	expect( c:i32 ):void{
		///////////////////////////////
		this.ws();
		if( this.peek()!=c ){
			abort('invalid JSON input');
		}
		this.p++;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Consumes the character c if it is the next one.
	 * @param c
	 * @return true if consumed
	*/
	eat( c:i32 ):bool{
		///////////////////////////////
		this.ws();
		if( this.peek()==c ){
			this.p++;
			return true;
		}
		///////////////////////////////
		return false;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Consumes a null if it is the next token.
	 * @return true if consumed
	*/
	eatNull():bool{
		///////////////////////////////
		this.ws();
		if( this.peek()==110 ){
			this.p += 4;
			return true;
		}
		///////////////////////////////
		return false;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Reads a JSON string.
	 * @return
	*/
	str():string{
		///////////////////////////////
		this.ws();
		if( this.peek()!=34 ){
			abort('invalid JSON input: string expected');
		}
		this.p++;
		const start = this.p;
		let esc = false;
		while( this.p<this.e ){
			const c = load<u8>(this.p);
			if( c==34 ){
				break;
			}
			if( c==92 ){
				esc = true;
				this.p += 2;
				continue;
			}
			this.p++;
		}
		const end = this.p;
		this.p++;
		/////////////////////////////// without escapes: decoded directly
		if( !esc ){
			return String.UTF8.decodeUnsafe(start, end - start);
		}
		///////////////////////////////
		return decodeEscaped(start, end);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Reads a JSON string or null.
	 * @return
	*/
	strOrNull():string | null{
		///////////////////////////////
		if( this.eatNull() ){
			return null;
		}
		///////////////////////////////
		return this.str();
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Reads an object key as a range of bytes (keyStart, keyEnd), without allocating, and consumes ':'.
	*/
	keyRange():void{
		///////////////////////////////
		this.ws();
		this.p++;	// "
		this.keyStart = this.p;
		this.keyEscaped = false;
		while( this.p<this.e ){
			const c = load<u8>(this.p);
			if( c==34 ){
				break;
			}
			if( c==92 ){
				this.keyEscaped = true;
				this.p += 2;
				continue;
			}
			this.p++;
		}
		this.keyEnd = this.p;
		this.p++;
		this.expect(58);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * The last key read with keyRange(), as a string.
	 * @return
	*/
	keyString():string{
		///////////////////////////////
		if( !this.keyEscaped ){
			return String.UTF8.decodeUnsafe(this.keyStart, this.keyEnd - this.keyStart);
		}
		///////////////////////////////
		return decodeEscaped(this.keyStart, this.keyEnd);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Reads a JSON number. It reads the bytes directly (value.ts parseDecimal reads a string): set() reads
	 * one number per cell, so a string for each one would be too slow.
	 * @return
	*/
	num():f64{
		///////////////////////////////
		this.ws();
		const start = this.p;
		let neg = false;
		if( load<u8>(this.p)==45 ){
			neg = true;
			this.p++;
		}
		let mant:u64 = 0;
		let md = 0;		// digits in the mantissa
		let exp10 = 0;
		let simple = true;
		/////////////////////////////// integer part (at most 19 significant digits in the mantissa)
		while( this.p<this.e ){
			const c = <i32>load<u8>(this.p);
			if( c<48 || c>57 ){
				break;
			}
			if( md<19 ){
				if( mant!=0 || c!=48 ){
					mant = mant * 10 + <u64>(c - 48);
					if( mant!=0 ){
						md++;
					}
				}
			} else {
				exp10++;
			}
			this.p++;
		}
		/////////////////////////////// decimal part
		if( this.p<this.e && load<u8>(this.p)==46 ){
			this.p++;
			while( this.p<this.e ){
				const c = <i32>load<u8>(this.p);
				if( c<48 || c>57 ){
					break;
				}
				if( md<19 ){
					mant = mant * 10 + <u64>(c - 48);
					if( mant!=0 ){
						md++;
					}
					exp10--;
				}
				this.p++;
			}
		}
		/////////////////////////////// exponent: read by parseFloat
		if( this.p<this.e && (load<u8>(this.p) | 32)==101 ){
			simple = false;
			this.p++;
			while( this.p<this.e ){
				const c = <i32>load<u8>(this.p);
				if( (c>=48 && c<=57) || c==43 || c==45 ){
					this.p++;
				} else {
					break;
				}
			}
		}
		/////////////////////////////// exact fast path (Clinger), otherwise parseFloat
		if( simple && md<=15 && exp10>=-22 && exp10<=22 ){
			let v = <f64>mant;
			if( exp10>=0 ){
				v *= unchecked(POW10[exp10]);
			} else {
				v /= unchecked(POW10[-exp10]);
			}
			return neg ? -v : v;
		}
		///////////////////////////////
		return parseFloat(String.UTF8.decodeUnsafe(start, this.p - start));
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Skips any value (string, number, object, array, true, false, null).
	*/
	skip():void{
		///////////////////////////////
		this.ws();
		const c = this.peek();
		if( c==34 ){
			this.str();
			return;
		}
		/////////////////////////////// object or array: up to the matching closing bracket
		if( c==123 || c==91 ){
			let depth = 0;
			while( this.p<this.e ){
				const d = load<u8>(this.p);
				if( d==34 ){
					this.str();
					continue;
				}
				this.p++;
				if( d==123 || d==91 ){
					depth++;
				} else if( d==125 || d==93 ){
					depth--;
					if( depth==0 ){
						return;
					}
				}
			}
			return;
		}
		/////////////////////////////// number, true, false, null: up to the next separator
		while( this.p<this.e ){
			const d = load<u8>(this.p);
			if( d==44 || d==93 || d==125 || d==32 || d==10 || d==13 || d==9 ){
				break;
			}
			this.p++;
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Reads any value into v (objects and arrays as raw JSON).
	 * @param v
	*/
	val( v:Val ):void{
		///////////////////////////////
		this.ws();
		const c = this.peek();
		switch( c ){
			case 34:	v.setStr(this.str());	return;		// "
			case 110:	this.p += 4;	v.setNull();	return;		// null
			case 116:	this.p += 4;	v.k = K_BOOL;	v.n = 1;	v.s = 'true';	return;
			case 102:	this.p += 5;	v.k = K_BOOL;	v.n = 0;	v.s = 'false';	return;
		}
		/////////////////////////////// object or array: raw JSON
		if( c==123 || c==91 ){
			const start = this.p;
			this.skip();
			v.k = K_RAW;
			v.n = NaN;
			v.s = String.UTF8.decodeUnsafe(start, this.p - start);
			return;
		}
		///////////////////////////////
		v.setNum(this.num());
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Value of a hexadecimal digit.
 * @param c character code
 * @return
*/
function hexVal( c:i32 ):i32{
	///////////////////////////////
	if( c>=48 && c<=57 ){
		return c - 48;
	}
	///////////////////////////////
	return (c | 32) - 87;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Decodes the bytes [start, end) of a JSON string with escape sequences.
 * @param start
 * @param end
 * @return
*/
function decodeEscaped( start:usize, end:usize ):string{
	///////////////////////////////
	let res = '';
	let seg = start;
	let p = start;
	while( p<end ){
		const c = load<u8>(p);
		if( c!=92 ){
			p++;
			continue;
		}
		/////////////////////////////// text before the escape, then the escaped character
		if( p>seg ){
			res += String.UTF8.decodeUnsafe(seg, p - seg);
		}
		const e = <i32>load<u8>(p + 1);
		p += 2;
		switch( e ){
			case 110:	res += '\n';	break;
			case 116:	res += '\t';	break;
			case 114:	res += '\r';	break;
			case 98:	res += '\b';	break;
			case 102:	res += '\f';	break;
			case 117: {
				const code = (hexVal(load<u8>(p)) << 12) | (hexVal(load<u8>(p + 1)) << 8) | (hexVal(load<u8>(p + 2)) << 4) | hexVal(load<u8>(p + 3));
				p += 4;
				res += String.fromCharCode(code);
				break;
			}
			default:	res += String.fromCharCode(e);
		}
		seg = p;
	}
	if( end>seg ){
		res += String.UTF8.decodeUnsafe(seg, end - seg);
	}
	///////////////////////////////
	return res;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * True if the UTF-8 bytes [s, e) are equal to a name (bytes precomputed with utf8Bytes).
 * @param s
 * @param e
 * @param name
 * @return
*/
export function bytesEq( s:usize, e:usize, name:StaticArray<u8> ):bool{
	///////////////////////////////
	const n = <usize>name.length;
	if( e - s!=n ){
		return false;
	}
	///////////////////////////////
	return memory.compare(s, changetype<usize>(name), n)==0;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * UTF-8 bytes of a string.
 * @param s
 * @return
*/
export function utf8Bytes( s:string ):StaticArray<u8>{
	///////////////////////////////
	const n = String.UTF8.byteLength(s);
	const b = new StaticArray<u8>(n);
	String.UTF8.encodeUnsafe(changetype<usize>(s), s.length, changetype<usize>(b));
	///////////////////////////////
	return b;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////

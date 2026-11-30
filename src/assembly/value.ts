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
 * Conversions between numbers and text are all here (toNumber, numToStr, toStr).
 */
/////////////////////////////////////////////////////////////////////////////////////////////
/** Kinds of value */
export const K_NULL:u8 =	0;
export const K_NUM:u8 =		1;
export const K_STR:u8 =		2;
export const K_BOOL:u8 =	3;
export const K_RAW:u8 =		4;	// raw JSON (objects/arrays), e.g. "json" columns
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Import of the wrapper: writes String(x) in numBuf and returns its length.
 * @param x
 * @return
*/
@external('env', 'numStr')
declare function numStrJs( x:f64 ):i32;
/////////////////////////////////////////////////////////////////////////////////////////////
/** Buffer for the text of a number written by numStrJs */
export const numBuf =	new StaticArray<u8>(64);
/////////////////////////////////////////////////////////////////////////////////////////////
/** Powers of 10 that are exact as f64 (fast path of the number parsing) */
export const POW10:StaticArray<f64> = [1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11,
	1e12, 1e13, 1e14, 1e15, 1e16, 1e17, 1e18, 1e19, 1e20, 1e21, 1e22];
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * A value: kind, number (ToNumber of the value) and text.
*/
export class Val{
	/////////////////////////////////////////////////////////////////////////////////////////////
	k:u8 = K_NULL;
	n:f64 = 0;		// precomputed ToNumber(value) (null -> 0)
	s:string = '';	// text (strings, bools, json)
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Sets NULL.
	*/
	@inline
	setNull():void{
		///////////////////////////////
		this.k = K_NULL;
		this.n = 0;
		this.s = '';
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Sets a number.
	 * @param x
	*/
	@inline
	setNum( x:f64 ):void{
		///////////////////////////////
		this.k = K_NUM;
		this.n = x;
		this.s = '';
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Sets a string (the number is its ToNumber).
	 * @param x
	*/
	@inline
	setStr( x:string ):void{
		///////////////////////////////
		this.k = K_STR;
		this.n = toNumber(x);
		this.s = x;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Copies another value.
	 * @param o
	*/
	@inline
	copy( o:Val ):void{
		///////////////////////////////
		this.k = o.k;
		this.n = o.n;
		this.s = o.s;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * New copy of the value.
	 * @return
	*/
	clone():Val{
		///////////////////////////////
		const v = new Val();
		v.copy(this);
		///////////////////////////////
		return v;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * New number value.
	 * @param x
	 * @return
	*/
	static ofNum( x:f64 ):Val{
		///////////////////////////////
		const v = new Val();
		v.setNum(x);
		///////////////////////////////
		return v;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * New string value.
	 * @param x
	 * @return
	*/
	static ofStr( x:string ):Val{
		///////////////////////////////
		const v = new Val();
		v.setStr(x);
		///////////////////////////////
		return v;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * True for the kinds compared as text (strings and raw JSON).
 * @param k
 * @return
*/
@inline
export function isStringy( k:u8 ):bool{
	///////////////////////////////
	return k==K_STR || k==K_RAW;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Loose equal: a == b (JavaScript). NULL is equal only to NULL (used also for IS NULL and by the indexes).
 * @param a
 * @param b
 * @return
*/
export function looseEq( a:Val, b:Val ):bool{
	///////////////////////////////
	if( a.k==K_NULL || b.k==K_NULL ){
		return a.k==b.k;
	}
	if( isStringy(a.k) && isStringy(b.k) ){
		return a.s==b.s;
	}
	///////////////////////////////
	return a.n==b.n;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Greater than: a > b (JavaScript). NULL counts as 0: the callers exclude NULL first (as in SQL).
 * @param a
 * @param b
 * @return
*/
export function jsGt( a:Val, b:Val ):bool{
	///////////////////////////////
	if( isStringy(a.k) && isStringy(b.k) ){
		return a.s>b.s;
	}
	///////////////////////////////
	return a.n>b.n;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Less than: a < b (JavaScript). NULL counts as 0: the callers exclude NULL first (as in SQL).
 * @param a
 * @param b
 * @return
*/
export function jsLt( a:Val, b:Val ):bool{
	///////////////////////////////
	if( isStringy(a.k) && isStringy(b.k) ){
		return a.s<b.s;
	}
	///////////////////////////////
	return a.n<b.n;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Greater than or equal: a >= b (JavaScript). NULL counts as 0: the callers exclude NULL first (as in SQL).
 * @param a
 * @param b
 * @return
*/
export function jsGe( a:Val, b:Val ):bool{
	///////////////////////////////
	if( isStringy(a.k) && isStringy(b.k) ){
		return a.s>=b.s;
	}
	///////////////////////////////
	return a.n>=b.n;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Less than or equal: a <= b (JavaScript). NULL counts as 0: the callers exclude NULL first (as in SQL).
 * @param a
 * @param b
 * @return
*/
export function jsLe( a:Val, b:Val ):bool{
	///////////////////////////////
	if( isStringy(a.k) && isStringy(b.k) ){
		return a.s<=b.s;
	}
	///////////////////////////////
	return a.n<=b.n;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * White space recognized by JavaScript (StringToNumber, String.trim).
 * @param c character code
 * @return
*/
export function isWhiteSpace( c:i32 ):bool{
	///////////////////////////////
	return c==32 || (c>=9 && c<=13) || c==0xA0 || c==0xFEFF || c==0x1680 ||
		(c>=0x2000 && c<=0x200A) || c==0x2028 || c==0x2029 || c==0x202F || c==0x205F || c==0x3000;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * True for the digits 0-9.
 * @param c character code
 * @return
*/
@inline
function isDigit( c:i32 ):bool{
	///////////////////////////////
	return c>=48 && c<=57;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * JavaScript Number(string): NaN if not numeric, "" -> 0.
 * @param s
 * @return
*/
export function toNumber( s:string ):f64{
	///////////////////////////////
	let i = 0;
	let j = s.length;
	while( i<j && isWhiteSpace(s.charCodeAt(i)) ){
		i++;
	}
	while( j>i && isWhiteSpace(s.charCodeAt(j - 1)) ){
		j--;
	}
	if( i==j ){
		return 0;
	}
	/////////////////////////////// first character: digit, +, -, . or I (Infinity)
	const c = s.charCodeAt(i);
	if( !isDigit(c) && c!=43 && c!=45 && c!=46 && c!=73 ){
		return NaN;
	}
	/////////////////////////////// 0x / 0o / 0b
	if( c==48 && j - i>2 ){
		const c2 = s.charCodeAt(i + 1) | 32;
		let radix = 0;
		switch( c2 ){
			case 120:	radix = 16;	break;
			case 111:	radix = 8;	break;
			case 98:	radix = 2;	break;
		}
		if( radix>0 ){
			let v:f64 = 0;
			for( let p=i + 2; p<j; p++ ){
				let d = s.charCodeAt(p);
				if( isDigit(d) ){
					d -= 48;
				} else if( (d | 32)>=97 && (d | 32)<=102 ){
					d = (d | 32) - 87;
				} else {
					return NaN;
				}
				if( d>=radix ){
					return NaN;
				}
				v = v * radix + d;
			}
			return v;
		}
	}
	/////////////////////////////// sign / Infinity
	let p = i;
	let neg = false;
	if( c==43 || c==45 ){
		neg = c==45;
		p++;
	}
	if( j - p==8 && s.substring(p, j)=='Infinity' ){
		return neg ? -Infinity : Infinity;
	}
	///////////////////////////////
	return parseDecimal(s, p, j, neg);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Strict parsing of a JS decimal ([0-9]+[.[0-9]*] | .[0-9]+)([eE][+-]?[0-9]+)?: NaN if not valid.
 * @param s
 * @param start first character (after the sign)
 * @param end
 * @param neg
 * @return
*/
export function parseDecimal( s:string, start:i32, end:i32, neg:bool ):f64{
	///////////////////////////////
	let q = start;
	let digits = 0;
	let mant:u64 = 0;
	let mantDigits = 0;
	let exp10 = 0;
	let leading = true;
	/////////////////////////////// integer part (at most 19 significant digits in the mantissa)
	while( q<end && isDigit(s.charCodeAt(q)) ){
		const d = s.charCodeAt(q) - 48;
		if( !(leading && d==0) ){
			leading = false;
			if( mantDigits<19 ){
				mant = mant * 10 + <u64>d;
				mantDigits++;
			} else {
				exp10++;
			}
		}
		q++;
		digits++;
	}
	/////////////////////////////// decimal part
	if( q<end && s.charCodeAt(q)==46 ){
		q++;
		while( q<end && isDigit(s.charCodeAt(q)) ){
			const d = s.charCodeAt(q) - 48;
			if( !(leading && d==0) ){
				leading = false;
				if( mantDigits<19 ){
					mant = mant * 10 + <u64>d;
					mantDigits++;
					exp10--;
				}
			} else {
				exp10--;
			}
			q++;
			digits++;
		}
	}
	if( digits==0 ){
		return NaN;
	}
	/////////////////////////////// exponent
	if( q<end && (s.charCodeAt(q) | 32)==101 ){
		q++;
		let eneg = false;
		if( q<end && (s.charCodeAt(q)==43 || s.charCodeAt(q)==45) ){
			eneg = s.charCodeAt(q)==45;
			q++;
		}
		let ed = 0;
		let ev = 0;
		while( q<end && isDigit(s.charCodeAt(q)) ){
			if( ev<100000 ){
				ev = ev * 10 + (s.charCodeAt(q) - 48);
			}
			q++;
			ed++;
		}
		if( ed==0 ){
			return NaN;
		}
		exp10 += eneg ? -ev : ev;
	}
	if( q!=end ){
		return NaN;
	}
	/////////////////////////////// value: exact fast path (Clinger), otherwise parseFloat
	let v:f64;
	if( mant==0 ){
		v = 0;
	} else if( mantDigits<=15 && exp10>=-22 && exp10<=22 ){
		v = <f64>mant;
		if( exp10>=0 ){
			v *= unchecked(POW10[exp10]);
		} else {
			v /= unchecked(POW10[-exp10]);
		}
	} else {
		v = parseFloat(s.substring(start, end));
	}
	///////////////////////////////
	return neg ? -v : v;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Recognizes a numeric literal (without spaces) as a user would write it in a query.
 * @param s
 * @return
*/
export function isNumericLiteral( s:string ):bool{
	///////////////////////////////
	const n = s.length;
	if( n==0 ){
		return false;
	}
	let p = 0;
	const c = s.charCodeAt(0);
	if( c==43 || c==45 ){
		p = 1;
	}
	if( p>=n ){
		return false;
	}
	///////////////////////////////
	return !isNaN(parseDecimal(s, p, n, false));
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * JavaScript String(number).
 * @param x
 * @return
*/
export function numToStr( x:f64 ):string{
	///////////////////////////////
	if( isNaN(x) ){
		return 'NaN';
	}
	if( x==Infinity ){
		return 'Infinity';
	}
	if( x==-Infinity ){
		return '-Infinity';
	}
	/////////////////////////////// exact integers: computed here
	if( x==Math.floor(x) && Math.abs(x)<9007199254740992 ){
		return numKey(x);
	}
	/////////////////////////////// shortest representation: delegated to JS (rare)
	const len = numStrJs(x);
	///////////////////////////////
	return String.UTF8.decodeUnsafe(changetype<usize>(numBuf), <usize>len);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Text of a number used as a key (groups, identities), without calling JS: exact integers as String(x)
 * ("-0" -> "0"), the other numbers with the exact form of AssemblyScript (not always the shortest).
 * @param x
 * @return
*/
export function numKey( x:f64 ):string{
	///////////////////////////////
	if( x==Math.floor(x) && Math.abs(x)<9007199254740992 ){
		return (<i64>x).toString();
	}
	///////////////////////////////
	return x.toString();
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * JavaScript String(value) (null -> "" like Array.join).
 * @param v
 * @return
*/
export function toStr( v:Val ):string{
	///////////////////////////////
	switch( v.k ){
		case K_NULL:	return '';
		case K_NUM:		return numToStr(v.n);
		default:return v.s;
	}
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////

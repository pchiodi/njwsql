/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - SQL tokenizer and list splitting.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Replaces the "quote/comma/bracket" regexes of the original JavaScript version: quoted strings,
 * brackets and commas are recognized once, in a single linear pass.
 * Strings follow MySQL: "..." or '...', with \ escapes and doubled quotes.
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { isNumericLiteral, isWhiteSpace, toNumber } from './value';
/////////////////////////////////////////////////////////////////////////////////////////////
/** Kinds of token (T = token) */
export const T_EOF =	0;	// end of the text
export const T_WORD =	1;	// identifier / keyword
export const T_NUM =	2;	// number
export const T_STR =	3;	// string in quotes
export const T_LP =		4;	// left parenthesis (
export const T_RP =		5;	// right parenthesis )
export const T_COMMA =	6;	// ,
export const T_OP =		7;	// = <> != >= <= > <
export const T_BAD =	8;	// unterminated string / invalid character
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * A token of the query text.
*/
export class Tok{
	/////////////////////////////////////////////////////////////////////////////////////////////
	t:i32;				// kind (T_...)
	s:string;			// text (for T_STR: content without quotes, escapes resolved)
	raw:string = '';	// T_STR: source text with quotes and escapes (used by LIKE)
	u:string;			// upper-case text (T_WORD: keywords)
	n:f64 = 0;			// T_NUM: value
	pos:i32;			// position in the source
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Creates a token.
	 * @param t kind (T_...)
	 * @param s text
	 * @param pos position in the source
	*/
	constructor( t:i32, s:string, pos:i32 ){
		///////////////////////////////
		this.t = t;
		this.s = s;
		this.u = t==T_WORD ? s.toUpperCase() : '';
		this.pos = pos;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * True if the token is the keyword kw (upper case).
	 * @param kw
	 * @return
	*/
	@inline
	is( kw:string ):bool{
		///////////////////////////////
		return this.t==T_WORD && this.u==kw;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * True for the characters that end a word: white space ( ) , " ' = < > !
 * @param c character code
 * @return
*/
@inline
function isSpecial( c:i32 ):bool{
	///////////////////////////////
	return isWhiteSpace(c) || c==40 || c==41 || c==44 || c==34 || c==39 || c==61 || c==60 || c==62 || c==33;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Index of the closing quote of the string opened at i (" or '), -1 if not closed.
 * A backslash escapes the next character, a doubled quote is a quote (as in MySQL).
 * @param src
 * @param i position of the opening quote
 * @return
*/
export function quoteEnd( src:string, i:i32 ):i32{
	///////////////////////////////
	const q = src.charCodeAt(i);
	const n = src.length;
	let j = i + 1;
	while( j<n ){
		const c = src.charCodeAt(j);
		if( c==92 ){
			j += 2;
			continue;
		}
		if( c==q ){
			if( j + 1<n && src.charCodeAt(j + 1)==q ){
				j += 2;
				continue;
			}
			return j;
		}
		j++;
	}
	///////////////////////////////
	return -1;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Content of the string between the quotes at i and end, with the escapes resolved:
 * \n \t \r, a doubled quote is a quote, any other \x is x (as in MySQL).
 * With like true, \% and \\ stay escaped: likeMatch reads them as a literal % and \.
 * @param src
 * @param i position of the opening quote
 * @param end position of the closing quote
 * @param like
 * @return
*/
export function unquote( src:string, i:i32, end:i32, like:bool=false ):string{
	///////////////////////////////
	const q = src.charCodeAt(i);
	const raw = src.substring(i + 1, end);
	/////////////////////////////// fast path: nothing to resolve
	if( raw.indexOf('\\')<0 && raw.indexOf(String.fromCharCode(q))<0 ){
		return raw;
	}
	///////////////////////////////
	let out = '';
	for( let j=i + 1; j<end; j++ ){
		let c = src.charCodeAt(j);
		if( c==92 && j + 1<end ){
			j++;
			c = src.charCodeAt(j);
			switch( c ){
				case 110:	c = 10;	break;		// \n
				case 116:	c = 9;	break;		// \t
				case 114:	c = 13;	break;		// \r
				case 37:
				case 92:
					/////////////////////////////// \% and \\ stay escaped for likeMatch
					if( like ){
						out += '\\';
					}
					break;
			}
		} else if( c==q ){
			/////////////////////////////// doubled quote
			j++;
		}
		out += String.fromCharCode(c);
	}
	///////////////////////////////
	return out;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Splits the query text into tokens, ending with T_EOF (or with T_BAD for an unterminated string).
 * @param src
 * @return
*/
export function tokenize( src:string ):Array<Tok>{
	///////////////////////////////
	const toks = new Array<Tok>();
	const n = src.length;
	let i = 0;
	while( i<n ){
		///////////////////////////////
		const c = src.charCodeAt(i);
		if( isWhiteSpace(c) ){
			i++;
			continue;
		}
		/////////////////////////////// ( ) ,
		if( c==40 ){
			toks.push(new Tok(T_LP, '(', i));
			i++;
			continue;
		}
		if( c==41 ){
			toks.push(new Tok(T_RP, ')', i));
			i++;
			continue;
		}
		if( c==44 ){
			toks.push(new Tok(T_COMMA, ',', i));
			i++;
			continue;
		}
		/////////////////////////////// string "..." or '...' (with \ escapes and doubled quotes)
		if( c==34 || c==39 ){
			const j = quoteEnd(src, i);
			if( j<0 ){
				toks.push(new Tok(T_BAD, src.substring(i), i));
				return toks;
			}
			const t = new Tok(T_STR, unquote(src, i, j), i);
			t.raw = src.substring(i, j + 1);
			toks.push(t);
			i = j + 1;
			continue;
		}
		/////////////////////////////// operators = < > ! (also <> <= >= !=)
		if( c==61 || c==60 || c==62 || c==33 ){
			const c2 = i + 1<n ? src.charCodeAt(i + 1) : 0;
			let op = '';
			if( c==61 ){
				op = '=';
			} else if( c==60 ){
				op = c2==62 ? '<>' : (c2==61 ? '<=' : '<');
			} else if( c==62 ){
				op = c2==61 ? '>=' : '>';
			} else if( c2==61 ){
				op = '!=';
			}
			if( op=='' ){
				toks.push(new Tok(T_BAD, '!', i));
				i++;
				continue;
			}
			toks.push(new Tok(T_OP, op, i));
			i += op.length;
			continue;
		}
		/////////////////////////////// word or number
		let j = i;
		while( j<n && !isSpecial(src.charCodeAt(j)) ){
			j++;
		}
		const w = src.substring(i, j);
		if( isNumericLiteral(w) ){
			const t = new Tok(T_NUM, w, i);
			t.n = toNumber(w);
			toks.push(t);
		} else {
			toks.push(new Tok(T_WORD, w, i));
		}
		i = j;
		///////////////////////////////
	}
	toks.push(new Tok(T_EOF, '', n));
	///////////////////////////////
	return toks;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Splits a list on commas, with trim and removal of empty items: for data values
 * (value IN column), where quotes are plain characters.
 * @param src
 * @return
*/
export function splitCommas( src:string ):Array<string>{
	///////////////////////////////
	const res = new Array<string>();
	const parts = src.split(',');
	for( let i=0, ti=parts.length; i<ti; i++ ){
		const part = parts[i].trim();
		if( part.length>0 ){
			res.push(part);
		}
	}
	///////////////////////////////
	return res;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Splits a list on top-level commas (outside brackets and quotes), with trim
 * and removal of empty items (like regexpCommaValues of the original).
 * @param src
 * @return
*/
export function splitTopCommas( src:string ):Array<string>{
	///////////////////////////////
	const res = new Array<string>();
	let depth = 0;
	let seg = 0;
	const n = src.length;
	for( let i=0; i<n; i++ ){
		const c = src.charCodeAt(i);
		if( c==34 || c==39 ){
			/////////////////////////////// skip the string (an unterminated one goes to the end)
			const j = quoteEnd(src, i);
			if( j<0 ){
				break;
			}
			i = j;
			continue;
		}
		if( c==40 ){
			depth++;
		} else if( c==41 ){
			if( depth>0 ){
				depth--;
			}
		} else if( c==44 && depth==0 ){
			const part = src.substring(seg, i).trim();
			if( part.length>0 ){
				res.push(part);
			}
			seg = i + 1;
		}
	}
	/////////////////////////////// last item
	const last = src.substring(seg).trim();
	if( last.length>0 ){
		res.push(last);
	}
	///////////////////////////////
	return res;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Position of a top-level " AS " (case-insensitive, outside brackets and quotes), -1 if missing.
 * @param src
 * @return
*/
export function findAs( src:string ):i32{
	///////////////////////////////
	let depth = 0;
	const n = src.length;
	for( let i=0; i + 3<n; i++ ){
		const c = src.charCodeAt(i);
		if( c==34 || c==39 ){
			const j = quoteEnd(src, i);
			if( j<0 ){
				break;
			}
			i = j;
			continue;
		}
		if( c==40 ){
			depth++;
			continue;
		}
		if( c==41 ){
			if( depth>0 ){
				depth--;
			}
			continue;
		}
		/////////////////////////////// space, a or A, s or S, space
		if( depth==0 && isWhiteSpace(c) && (src.charCodeAt(i + 1) | 32)==97 && (src.charCodeAt(i + 2) | 32)==115 && isWhiteSpace(src.charCodeAt(i + 3)) ){
			return i;
		}
	}
	///////////////////////////////
	return -1;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * True if the brackets outside quotes (" and ') are balanced.
 * @param src
 * @return
*/
export function bracketsBalanced( src:string ):bool{
	///////////////////////////////
	let open = 0;
	let close = 0;
	for( let i=0, ti=src.length; i<ti; i++ ){
		const c = src.charCodeAt(i);
		if( c==34 || c==39 ){
			const j = quoteEnd(src, i);
			if( j<0 ){
				break;
			}
			i = j;
			continue;
		}
		if( c==40 ){
			open++;
		} else if( c==41 ){
			close++;
		}
	}
	///////////////////////////////
	return open==close;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////

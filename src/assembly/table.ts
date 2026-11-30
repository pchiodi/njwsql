/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - Tables (column storage) and hash indexes.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Every column keeps three arrays (kind, number, text) instead of one object per cell.
 * The hash indexes are built on request (indexGet) and dropped by every change of the table.
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { Val, K_NULL, K_NUM, K_STR, K_RAW, isStringy, toNumber, toStr, numToStr } from './value';
import { utf8Bytes } from './io';
import { fail } from './errors';
/////////////////////////////////////////////////////////////////////////////////////////////
/** Date type of a column (DT = date type) */
export const DT_NONE =		0;
export const DT_DATE =		1;
export const DT_DATETIME =	2;
/////////////////////////////////////////////////////////////////////////////////////////////
/** Type of a column (C = column), for the checks of the values */
const C_PRIMARY =	0;
const C_INT =		1;
const C_NUMBER =	2;
const C_STRING =	3;
const C_DATE =		4;
const C_DATETIME =	5;
const C_JSON =		6;
/////////////////////////////////////////////////////////////////////////////////////////////
/** Empty list of rows */
const EMPTY_ROWS:Array<i32> = [];
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/** Position after the last number read by dateDigits */
let datePos = 0;
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Number made of minLen to maxLen digits at position p of s; the position after it goes in datePos.
 * @param s
 * @param p
 * @param minLen
 * @param maxLen
 * @return the number, -1 if there are fewer than minLen digits
*/
function dateDigits( s:string, p:i32, minLen:i32, maxLen:i32 ):i32{
	///////////////////////////////
	let v = 0;
	let n = 0;
	while( p<s.length && n<maxLen ){
		const c = s.charCodeAt(p);
		if( c<48 || c>57 ){
			break;
		}
		v = v * 10 + (c - 48);
		p++;
		n++;
	}
	datePos = p;
	///////////////////////////////
	return n>=minLen ? v : -1;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Two digits of a part of a date ("05").
 * @param n
 * @return
*/
function datePad2( n:i32 ):string{
	///////////////////////////////
	return n<10 ? '0' + n.toString() : n.toString();
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Checks a date as the wrapper does (dateParse): Y-m-d with month and day of 1 or 2 digits, an optional time
 * " H:i[:s]" (also "T" instead of the space), a day that exists. The text after it is ignored.
 * @param value
 * @param withTime dateTime column
 * @return the date as Y-m-d (date) or Y-m-d H:i:s (dateTime), null if it is not valid
*/
function dateNormalize( value:string, withTime:bool ):string | null{
	///////////////////////////////
	const s = value.trim();
	const n = s.length;
	/////////////////////////////// Y-m-d
	const Y = dateDigits(s, 0, 4, 4);
	if( Y<0 || datePos>=n || s.charCodeAt(datePos)!=45 ){
		return null;
	}
	const m = dateDigits(s, datePos + 1, 1, 2);
	const mEnd = datePos;
	if( m<0 || datePos>=n || s.charCodeAt(datePos)!=45 ){
		return null;
	}
	const d = dateDigits(s, datePos + 1, 1, 2);
	if( d<0 ){
		return null;
	}
	/////////////////////////////// already in the canonical form: no new text
	let canon = s.length==value.length && mEnd==7 && datePos==10;
	/////////////////////////////// optional time
	let hh = 0;
	let mi = 0;
	let ss = 0;
	let hasTime = false;
	const sep = datePos<n ? s.charCodeAt(datePos) : 0;
	if( sep==32 || sep==84 ){
		const sepPos = datePos;
		const h = dateDigits(s, sepPos + 1, 1, 2);
		const hEnd = datePos;
		if( h>=0 && datePos<n && s.charCodeAt(datePos)==58 ){
			const i = dateDigits(s, datePos + 1, 1, 2);
			const iEnd = datePos;
			if( i>=0 ){
				hh = h;
				mi = i;
				hasTime = true;
				let sEnd = -1;
				if( datePos<n && s.charCodeAt(datePos)==58 ){
					const sec = dateDigits(s, datePos + 1, 1, 2);
					if( sec>=0 ){
						ss = sec;
						sEnd = datePos;
					}
				}
				canon = canon && withTime && sep==32 && hEnd==13 && iEnd==16 && sEnd==19 && n==19;
			}
		}
	}
	if( !hasTime ){
		canon = canon && !withTime && n==10;
	}
	/////////////////////////////// a date that exists
	if( m<1 || m>12 || d<1 || hh>23 || mi>59 || ss>59 ){
		return null;
	}
	const leap = (Y % 4==0 && Y % 100!=0) || Y % 400==0;
	const days = m==2 ? (leap ? 29 : 28) : ((m==4 || m==6 || m==9 || m==11) ? 30 : 31);
	if( d>days ){
		return null;
	}
	if( canon ){
		return value;
	}
	/////////////////////////////// Y-m-d [H:i:s]
	let res = Y.toString();
	while( res.length<4 ){
		res = '0' + res;
	}
	res += '-' + datePad2(m) + '-' + datePad2(d);
	if( withTime ){
		res += ' ' + datePad2(hh) + ':' + datePad2(mi) + ':' + datePad2(ss);
	}
	///////////////////////////////
	return res;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * A column: name, type and the values of all the rows.
*/
export class Column{
	/////////////////////////////////////////////////////////////////////////////////////////////
	name:string;
	type:string;
	nameBytes:StaticArray<u8>;	// UTF-8 name, to find the column of a JSON key without allocating
	numeric:bool;				// primary / int / number
	dateType:i32;				// DT_NONE, DT_DATE, DT_DATETIME
	typeKind:i32;				// C_...
	kind:Array<u8> = [];
	num:Array<f64> = [];
	str:Array<string> = [];
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Creates an empty column.
	 * @param name
	 * @param type primary, int, number, string, date, dateTime, json
	*/
	constructor( name:string, type:string ){
		///////////////////////////////
		this.name = name;
		this.type = type;
		this.nameBytes = utf8Bytes(name);
		this.numeric = type=='primary' || type=='int' || type=='number';
		this.dateType = type=='date' ? DT_DATE : (type=='dateTime' ? DT_DATETIME : DT_NONE);
		switch( type ){
			case 'primary':		this.typeKind = C_PRIMARY;	break;
			case 'int':			this.typeKind = C_INT;		break;
			case 'number':		this.typeKind = C_NUMBER;	break;
			case 'date':		this.typeKind = C_DATE;		break;
			case 'dateTime':	this.typeKind = C_DATETIME;	break;
			case 'json':		this.typeKind = C_JSON;		break;
			default:			this.typeKind = C_STRING;
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Checks a value loaded by set() and converts it to the type of the column, with the rules of insert
	 * (checkColValue of the wrapper): numbers in a string column become text, numeric text in a numeric column
	 * becomes a number, an empty value in a numeric column becomes NULL, dates become Y-m-d [H:i:s].
	 * A value of the wrong type stops the module with the error of insert.
	 * @param v the value, converted in place
	 * @param tableName for the error messages
	*/
	valueCheck( v:Val, tableName:string ):void{
		///////////////////////////////
		if( v.k==K_NULL ){
			return;
		}
		switch( this.typeKind ){
			/////////////////////////////// text: numbers become text
			case C_STRING: {
				if( v.k==K_NUM ){
					v.setStr(numToStr(v.n));
				} else if( v.k!=K_STR ){
					/////////////////////////////// Value "#0#" is not a string in column "#1#.#2#"!
					fail('valueCheck', 'JS-004160', [toStr(v), tableName, this.name]);
				}
				return;
			}
			/////////////////////////////// numbers: numeric text becomes a number (also with a comma as decimal separator), '' becomes NULL
			case C_PRIMARY:
			case C_INT:
			case C_NUMBER: {
				const isInt = this.typeKind!=C_NUMBER;
				if( v.k==K_STR ){
					if( v.s=='' ){
						v.setNull();
						return;
					}
					const x = toNumber(v.s.replace(',', '.'));
					if( !isNaN(x) ){
						v.setNum(x);
					}
				}
				if( v.k!=K_NUM || (isInt && v.n!=Math.floor(v.n)) ){
					if( isInt ){
						/////////////////////////////// Value "#0#" is not an integer in column "#1#.#2#"!
						fail('valueCheck', 'JS-004122', [toStr(v), tableName, this.name]);
					}
					/////////////////////////////// Value "#0#" is not a number in column "#1#.#2#"!
					fail('valueCheck', 'JS-004162', [toStr(v), tableName, this.name]);
				}
				return;
			}
			/////////////////////////////// dates: '' is no date, the others are checked and written as Y-m-d [H:i:s]
			case C_DATE:
			case C_DATETIME: {
				if( v.k==K_STR && v.s=='' ){
					return;
				}
				const d = v.k==K_STR ? dateNormalize(v.s, this.typeKind==C_DATETIME) : null;
				if( d===null ){
					/////////////////////////////// Value "#0#" is not a date in column "#1#.#2#"!
					fail('valueCheck', 'JS-004163', [toStr(v), tableName, this.name]);
				}
				if( d!=v.s ){
					v.setStr(d!);
				}
				return;
			}
			/////////////////////////////// json: a plain object (or '')
			case C_JSON: {
				if( v.k==K_STR && v.s=='' ){
					return;
				}
				if( v.k!=K_RAW || v.s.charCodeAt(0)!=123 ){
					/////////////////////////////// Value "#0#" is not a valid json object in column "#1#.#2#"!
					fail('valueCheck', 'JS-004164', [toStr(v), tableName, this.name]);
				}
				return;
			}
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Adds a NULL value at the end.
	*/
	@inline
	pushNull():void{
		///////////////////////////////
		this.kind.push(K_NULL);
		this.num.push(0);
		this.str.push('');
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Writes the value of row r.
	 * @param r
	 * @param v
	*/
	@inline
	set( r:i32, v:Val ):void{
		///////////////////////////////
		unchecked(this.kind[r] = v.k);
		unchecked(this.num[r] = v.n);
		unchecked(this.str[r] = v.s);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Hash index on a column, consistent with the JS loose equality: a cell is found by its number
 * (numbers, bools, numeric strings) and, if it is a text, also by its text.
*/
export class HashIndex{
	/////////////////////////////////////////////////////////////////////////////////////////////
	byNum:Map<f64, Array<i32>> = new Map();		// cells with a valid ToNumber
	byStr:Map<string, Array<i32>> = new Map();	// text cells
	nulls:Array<i32> = [];						// NULL cells
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Builds the index of the first n rows of a column.
	 * @param col
	 * @param n
	*/
	constructor( col:Column, n:i32 ){
		///////////////////////////////
		for( let r=0; r<n; r++ ){
			///////////////////////////////
			const k = unchecked(col.kind[r]);
			if( k==K_NULL ){
				this.nulls.push(r);
				continue;
			}
			/////////////////////////////// by text
			if( isStringy(k) ){
				const s = unchecked(col.str[r]);
				if( this.byStr.has(s) ){
					this.byStr.get(s).push(r);
				} else {
					this.byStr.set(s, [r]);
				}
			}
			/////////////////////////////// by number (-0 -> 0)
			let x = unchecked(col.num[r]);
			if( !isNaN(x) ){
				if( x==0 ){
					x = 0;
				}
				if( this.byNum.has(x) ){
					this.byNum.get(x).push(r);
				} else {
					this.byNum.set(x, [r]);
				}
			}
			///////////////////////////////
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * A table: columns, rows and hash indexes.
*/
export class Table{
	/////////////////////////////////////////////////////////////////////////////////////////////
	name:string;
	cols:Array<Column> = [];
	colIdx:Map<string, i32> = new Map();		// column name -> index in cols
	n:i32 = 0;									// rows
	capacity:i32 = 0;							// rows allocated in the columns (>= n)
	primary:i32 = -1;							// index of the primary column, -1 if none
	primaryMax:f64 = 0;							// highest primary key (next automatic key = primaryMax + 1)
	indexes:Map<i32, HashIndex> = new Map();	// column index -> hash index
	indexRequests:Map<i32, i32> = new Map();	// column index -> requests of an index not built yet
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Creates an empty table.
	 * @param name
	*/
	constructor( name:string ){
		///////////////////////////////
		this.name = name;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Adds a column.
	 * @param name
	 * @param type
	*/
	addColumn( name:string, type:string ):void{
		///////////////////////////////
		const ci = this.cols.length;
		this.cols.push(new Column(name, type));
		this.colIdx.set(name, ci);
		if( type=='primary' ){
			this.primary = ci;
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Reads the value of column ci, row r.
	 * @param ci
	 * @param r
	 * @param dst
	*/
	@inline
	read( ci:i32, r:i32, dst:Val ):void{
		///////////////////////////////
		const c = unchecked(this.cols[ci]);
		dst.k = unchecked(c.kind[r]);
		dst.n = unchecked(c.num[r]);
		dst.s = unchecked(c.str[r]);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Adds an empty row (all NULL) and returns its index.
	 * @return
	*/
	addRow():i32{
		///////////////////////////////
		if( this.n<this.capacity ){
			return this.n++;
		}
		for( let c=0, tc=this.cols.length; c<tc; c++ ){
			unchecked(this.cols[c]).pushNull();
		}
		this.capacity++;
		///////////////////////////////
		return this.n++;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Allocates n empty rows in advance (used by addRow).
	 * @param n
	*/
	reserve( n:i32 ):void{
		///////////////////////////////
		if( n<=this.capacity ){
			return;
		}
		for( let c=0, tc=this.cols.length; c<tc; c++ ){
			const col = unchecked(this.cols[c]);
			col.kind.length = n;
			col.num.length = n;
			const str = col.str;
			for( let r=str.length; r<n; r++ ){
				str.push('');
			}
		}
		this.capacity = n;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Deletes the marked rows.
	 * @param del true for the rows to delete
	*/
	deleteRows( del:StaticArray<bool> ):void{
		///////////////////////////////
		let w = 0;
		const tc = this.cols.length;
		for( let r=0; r<this.n; r++ ){
			if( unchecked(del[r]) ){
				continue;
			}
			if( w!=r ){
				for( let c=0; c<tc; c++ ){
					const col = unchecked(this.cols[c]);
					unchecked(col.kind[w] = col.kind[r]);
					unchecked(col.num[w] = col.num[r]);
					unchecked(col.str[w] = col.str[r]);
				}
			}
			w++;
		}
		/////////////////////////////// shorter columns
		for( let c=0; c<tc; c++ ){
			const col = unchecked(this.cols[c]);
			col.kind.length = w;
			col.num.length = w;
			col.str.length = w;
		}
		this.n = w;
		this.capacity = w;
		this.indexesDrop();
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Recomputes primaryMax from the rows.
	*/
	updatePrimaryMax():void{
		///////////////////////////////
		let m:f64 = 0;
		if( this.primary>=0 ){
			const c = this.cols[this.primary];
			for( let r=0; r<this.n; r++ ){
				const x = unchecked(c.num[r]);
				if( unchecked(c.kind[r])!=K_NULL && x>m ){
					m = x;
				}
			}
		}
		this.primaryMax = m;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Hash index of column ci, built when it is worth it: after minReq requests (1 = immediately).
	 * @param ci
	 * @param minReq
	 * @return the index, or null if not built yet
	*/
	indexGet( ci:i32, minReq:i32 ):HashIndex | null{
		///////////////////////////////
		if( this.indexes.has(ci) ){
			return this.indexes.get(ci);
		}
		const req = this.indexRequests.has(ci) ? this.indexRequests.get(ci) + 1 : 1;
		this.indexRequests.set(ci, req);
		if( req<minReq ){
			return null;
		}
		///////////////////////////////
		const h = new HashIndex(this.cols[ci], this.n);
		this.indexes.set(ci, h);
		///////////////////////////////
		return h;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Candidate rows (sorted) for "column == v", with the loose equality of JS.
	 * @param h
	 * @param v
	 * @return
	*/
	indexLookup( h:HashIndex, v:Val ):Array<i32>{
		///////////////////////////////
		if( v.k==K_NULL ){
			return h.nulls;
		}
		let x = v.n;
		if( x==0 ){
			x = 0;
		}
		const numList = !isNaN(x) && h.byNum.has(x) ? h.byNum.get(x) : EMPTY_ROWS;
		if( !isStringy(v.k) ){
			return numList;
		}
		/////////////////////////////// a text: the rows with the same number and the rows with the same text
		const strList = h.byStr.has(v.s) ? h.byStr.get(v.s) : EMPTY_ROWS;
		if( numList.length==0 ){
			return strList;
		}
		if( strList.length==0 ){
			return numList;
		}
		///////////////////////////////
		return mergeSorted(numList, strList);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Drops the indexes: called after every change of the rows.
	*/
	indexesDrop():void{
		///////////////////////////////
		this.indexes.clear();
		this.indexRequests.clear();
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Merges two sorted lists of rows, without repeating the rows in both.
 * @param a
 * @param b
 * @return
*/
function mergeSorted( a:Array<i32>, b:Array<i32> ):Array<i32>{
	///////////////////////////////
	const res = new Array<i32>(0);
	let i = 0;
	let j = 0;
	while( i<a.length || j<b.length ){
		if( j>=b.length || (i<a.length && unchecked(a[i])<unchecked(b[j])) ){
			res.push(unchecked(a[i++]));
		} else if( i>=a.length || unchecked(b[j])<unchecked(a[i]) ){
			res.push(unchecked(b[j++]));
		} else {
			res.push(unchecked(a[i]));
			i++;
			j++;
		}
	}
	///////////////////////////////
	return res;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/** The database: table name -> table */
export let DB = new Map<string, Table>();
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Drops all the tables.
*/
export function dbClear():void{
	///////////////////////////////
	DB = new Map<string, Table>();
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Adds a table, or replaces the table with the same name.
 * @param t
*/
export function dbPut( t:Table ):void{
	///////////////////////////////
	DB.set(t.name, t);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////

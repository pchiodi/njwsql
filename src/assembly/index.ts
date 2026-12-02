/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - Module exports.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Protocol: JS writes a JSON document (UTF-8) into the input buffer (inAlloc) and calls
 * the function with its length; the JSON answer is read from outPtr()/outLen().
 *
 *  tableSet:		["name", [["col","type"],...], rowCount, [{row}, ...]]
 *  run:			["select"|"selectrow", select, from, fromMax, where, groupBy, having, order, limit]
 *					["delete", from, where, order, limit]
 *					["insert", from, [[["col", value], ...], ...]]
 *					["update", from, fromMax, where, order, limit, [["table", [["col", value], ...]], ...]]
 *					["from", from, fromMax]
 *  exportTable:	"name"
 *
 * fromMax is the highest number of tables in from (_cfg.from.max of the wrapper); insert and delete use one table.
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { Val, K_NULL, K_NUM, numBuf, jsGt, toStr } from './value';
import { inBuf, inBufEnsure, out, JsonReader, bytesEq } from './io';
import { Table, DB, dbClear, dbPut } from './table';
import { fail } from './errors';
import { Query } from './query';
import { execute, writeSelect, identKey } from './exec';
import {
	debugSet, debugPhase,
	P_RESULT_UPDATE, P_RESULT_INSERT, P_RESULT_DELETE
} from './debug';
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Address of the input buffer, grown to at least n bytes: JS writes the request there.
 * @param n
 * @return
*/
export function inAlloc( n:i32 ):usize{
	///////////////////////////////
	return inBufEnsure(n);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Address of the answer.
 * @return
*/
export function outPtr():usize{
	///////////////////////////////
	return changetype<usize>(out.buf);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Length of the answer in bytes.
 * @return
*/
export function outLen():i32{
	///////////////////////////////
	return out.len;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Address of the buffer where the "numStr" import writes the text of a number.
 * @return
*/
export function numBufPtr():usize{
	///////////////////////////////
	return changetype<usize>(numBuf);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Drops all the tables.
*/
export function dbReset():void{
	///////////////////////////////
	dbClear();
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Turns the debug (phases and row statistics) on (1) or off (0).
 * @param on
*/
export function setDebug( on:i32 ):void{
	///////////////////////////////
	debugSet(on!=0);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Reader of the request: the first len bytes of the input buffer.
 * @param len
 * @return
*/
@inline
function jsonReader( len:i32 ):JsonReader{
	///////////////////////////////
	const p = changetype<usize>(inBuf);
	///////////////////////////////
	return new JsonReader(p, p + <usize>len);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Loads a table: ["name", [["col","type"],...], rowCount, [{row}, ...]]. A table with the same name is replaced.
 * Answer: {"rows": n, "pm": primaryMax}.
 * @param len length of the request
*/
export function tableSet( len:i32 ):void{
	///////////////////////////////
	const json = jsonReader(len);
	json.expect(91);
	const name = json.str();
	const t = new Table(name);
	/////////////////////////////// columns
	json.expect(44);
	json.expect(91);
	if( !json.eat(93) ){
		do {
			json.expect(91);
			const cname = json.str();
			json.expect(44);
			const ctype = json.str();
			json.expect(93);
			t.addColumn(cname, ctype);
		} while( json.eat(44) );
		json.expect(93);
	}
	/////////////////////////////// row count (pre-allocation)
	json.expect(44);
	t.reserve(<i32>json.num());
	/////////////////////////////// rows (objects): the keys are found by their UTF-8 bytes, usually in the order of the columns
	json.expect(44);
	json.expect(91);
	const v = new Val();
	const nc = t.cols.length;
	if( !json.eat(93) ){
		do {
			const r = t.addRow();
			json.expect(123);
			if( !json.eat(125) ){
				let k = 0;
				do {
					json.keyRange();
					let ci = -1;
					if( !json.keyEscaped ){
						if( k<nc && bytesEq(json.keyStart, json.keyEnd, unchecked(t.cols[k]).nameBytes) ){
							ci = k;
						} else {
							for( let c=0; c<nc; c++ ){
								if( bytesEq(json.keyStart, json.keyEnd, unchecked(t.cols[c]).nameBytes) ){
									ci = c;
									break;
								}
							}
						}
					} else {
						const ks = json.keyString();
						if( t.colIdx.has(ks) ){
							ci = t.colIdx.get(ks);
						}
					}
					/////////////////////////////// keys that are not columns are skipped
					if( ci>=0 ){
						json.val(v);
						const col = unchecked(t.cols[ci]);
						col.valueCheck(v, name);
						col.set(r, v);
					} else {
						json.skip();
					}
					k++;
				} while( json.eat(44) );
				json.expect(125);
			}
		} while( json.eat(44) );
		json.expect(93);
	}
	/////////////////////////////// Duplicate primary key "#0#" in the data of table "#1#"!
	const dup = primaryDuplicate(t);
	if( dup>=0 ){
		t.read(t.primary, dup, v);
		fail('tableSet', 'JS-004002', [toStr(v), name]);
	}
	///////////////////////////////
	t.updatePrimaryMax();
	dbPut(t);
	out.reset();
	out.ascii('{"rows":');
	out.int(t.n);
	out.ascii(',"pm":');
	out.num(t.primaryMax);
	out.byte(125);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * First row whose primary key is already in a previous row (NULL keys are not checked).
 * @param t
 * @return the row, -1 if there are no duplicates
*/
function primaryDuplicate( t:Table ):i32{
	///////////////////////////////
	if( t.primary<0 ){
		return -1;
	}
	const col = t.cols[t.primary];
	const nums = new Set<f64>();
	const strs = new Set<string>();
	for( let r=0; r<t.n; r++ ){
		const k = unchecked(col.kind[r]);
		if( k==K_NULL ){
			continue;
		}
		/////////////////////////////// numbers by value (-0 = 0), the rest by text
		if( k==K_NUM ){
			let x = unchecked(col.num[r]);
			if( x==0 ){
				x = 0;
			}
			if( nums.has(x) ){
				return r;
			}
			nums.add(x);
		} else {
			const s = unchecked(col.str[r]);
			if( strs.has(s) ){
				return r;
			}
			strs.add(s);
		}
	}
	///////////////////////////////
	return -1;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Exports a table: "name". Answer: {"pm": primaryMax, "data": [{row}, ...]}.
 * @param len length of the request
*/
export function exportTable( len:i32 ):void{
	///////////////////////////////
	const json = jsonReader(len);
	const name = json.str();
	if( !DB.has(name) ){
		/////////////////////////////// Table name "#0#" is not valid!
		fail('exportTable', 'JS-004001', [name]);
	}
	const t = DB.get(name);
	///////////////////////////////
	out.reset();
	out.ascii('{"pm":');
	out.num(t.primaryMax);
	out.ascii(',"data":[');
	const v = new Val();
	for( let r=0; r<t.n; r++ ){
		if( r>0 ){
			out.byte(44);
		}
		out.byte(123);
		for( let c=0, tc=t.cols.length; c<tc; c++ ){
			if( c>0 ){
				out.byte(44);
			}
			out.str(t.cols[c].name);
			out.byte(58);
			t.read(c, r, v);
			out.val(v.k, v.n, v.s);
		}
		out.byte(125);
	}
	out.ascii(']}');
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Runs a command: ["select"|"selectrow"|"delete"|"insert"|"update"|"from", ...] (see the protocol above).
 * @param len length of the request
*/
export function run( len:i32 ):void{
	///////////////////////////////
	const json = jsonReader(len);
	json.expect(91);
	///////////////////////////////
	const cmd = json.str();
	switch( cmd ){
		case 'select':
		case 'selectrow':	runSelect(json);	break;
		case 'delete':		runDelete(json);	break;
		case 'insert':		runInsert(json);	break;
		case 'update':		runUpdate(json);	break;
		case 'from':		runFrom(json);		break;
		default:			abort('unknown command "' + cmd + '"');
	}
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Reads the next argument of the request: a string or null.
 * @param json
 * @return
*/
@inline
function nextStr( json:JsonReader ):string | null{
	///////////////////////////////
	json.expect(44);
	///////////////////////////////
	return json.strOrNull();
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Reads the next argument of the request: a number.
 * @param json
 * @return
*/
@inline
function nextInt( json:JsonReader ):i32{
	///////////////////////////////
	json.expect(44);
	///////////////////////////////
	return <i32>json.num();
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * SELECT: ["select", select, from, fromMax, where, groupBy, having, order, limit].
 * A phase is recorded only if its clause is in the query.
 * @param json
*/
function runSelect( json:JsonReader ):void{
	///////////////////////////////
	const select = nextStr(json);
	const fromStr = nextStr(json);
	const fromMax = nextInt(json);
	const where = nextStr(json);
	const groupBy = nextStr(json);
	const having = nextStr(json);
	const order = nextStr(json);
	const limit = nextStr(json);
	/////////////////////////////// from first (the columns), then select (the aliases), then the clauses that use them
	const q = new Query();
	q.parseFrom(fromStr, fromMax);
	q.parseSelect(select);
	q.parseOrder(order);
	q.parseWhere(where);
	q.parseLimit(limit);
	q.parseGroupBy(groupBy);
	q.parseHaving(having);
	///////////////////////////////
	const rows = execute(q);
	writeSelect(q, rows);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Tables of a from: ["from", from, fromMax]. Answer: ["table", ...]. Used by the wrapper to check the
 * data of insert and update.
 * @param json
*/
function runFrom( json:JsonReader ):void{
	///////////////////////////////
	const fromStr = nextStr(json);
	const fromMax = nextInt(json);
	const q = new Query();
	q.parseFrom(fromStr, fromMax);
	///////////////////////////////
	out.reset();
	out.byte(91);
	for( let i=0, ti=q.froms.length; i<ti; i++ ){
		if( i>0 ){
			out.byte(44);
		}
		out.str(q.froms[i].name);
	}
	out.byte(93);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * DELETE of the rows found by where, order and limit (all the rows without where), in one table:
 * ["delete", from, where, order, limit]. Answer: {"del": {"table": [ids]}, "n": rows left}.
 * @param json
*/
function runDelete( json:JsonReader ):void{
	///////////////////////////////
	const fromStr = nextStr(json);
	const where = nextStr(json);
	const order = nextStr(json);
	const limit = nextStr(json);
	const q = new Query();
	q.parseFrom(fromStr, 1);
	const t = q.tables[0];
	if( t.primary<0 ){
		/////////////////////////////// The primary key of table "#0#" is required to run the query!
		fail('runDelete', 'JS-004031', [t.name]);
	}
	q.parseOrder(order);
	q.parseWhere(where);
	q.parseLimit(limit);
	/////////////////////////////// rows to delete, in selection order
	const rows = execute(q);
	const del = new StaticArray<bool>(t.n);
	const ids = new Array<Val>();
	for( let i=0, ti=rows.length; i<ti; i++ ){
		const r = unchecked(rows[i].rowIdx[0]);
		if( del[r] ){
			continue;
		}
		del[r] = true;
		const v = new Val();
		t.read(t.primary, r, v);
		ids.push(v);
	}
	if( ids.length>0 ){
		t.deleteRows(del);
	}
	debugPhase(P_RESULT_DELETE);
	/////////////////////////////// answer
	out.reset();
	out.ascii('{"del":{');
	out.str(t.name);
	out.ascii(':[');
	for( let i=0, ti=ids.length; i<ti; i++ ){
		if( i>0 ){
			out.byte(44);
		}
		out.val(ids[i].k, ids[i].n, ids[i].s);
	}
	out.ascii(']},"n":');
	out.int(t.n);
	out.byte(125);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Reads a list [["col", value], ...] of table t into column indexes and values.
 * @param json
 * @param t
 * @param cis column indexes (output)
 * @param vals values (output)
*/
function readPairs( json:JsonReader, t:Table, cis:Array<i32>, vals:Array<Val> ):void{
	///////////////////////////////
	json.expect(91);
	if( json.eat(93) ){
		return;
	}
	do {
		json.expect(91);
		const key = json.str();
		json.expect(44);
		const v = new Val();
		json.val(v);
		json.expect(93);
		if( !t.colIdx.has(key) ){
			/////////////////////////////// Column "#0#" not found in table "#1#"!
			fail('readPairs', 'JS-004030', [key, t.name]);
		}
		cis.push(t.colIdx.get(key));
		vals.push(v);
	} while( json.eat(44) );
	json.expect(93);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * INSERT of one or more rows: ["insert", from, [[["col", value], ...], ...]].
 * All the keys are checked before writing (all or nothing): a primary key 0 or missing is automatic,
 * an explicit one is used if it is free (JS-004035 if it exists, also twice in the same call).
 * Answer: {"ids": [ids], "n": rows, "pm": primaryMax}.
 * @param json
*/
function runInsert( json:JsonReader ):void{
	///////////////////////////////
	const fromStr = nextStr(json);
	const q = new Query();
	q.parseFrom(fromStr, 1);
	const t = q.tables[0];
	if( t.primary<0 ){
		/////////////////////////////// The primary key of table "#0#" is required to run the query!
		fail('runInsert', 'JS-004031', [t.name]);
	}
	/////////////////////////////// rows
	const rowCis = new Array<Array<i32>>();
	const rowVals = new Array<Array<Val>>();
	json.expect(44);
	json.expect(91);
	if( !json.eat(93) ){
		do {
			const cis = new Array<i32>();
			const vals = new Array<Val>();
			readPairs(json, t, cis, vals);
			rowCis.push(cis);
			rowVals.push(vals);
		} while( json.eat(44) );
		json.expect(93);
	}
	/////////////////////////////// keys: explicit (> 0) or automatic
	const zero = Val.ofNum(0);
	const nr = rowCis.length;
	const explicit = new StaticArray<f64>(nr);
	let anyExplicit = false;
	for( let i=0; i<nr; i++ ){
		const cis = rowCis[i];
		for( let k=0, tk=cis.length; k<tk; k++ ){
			if( cis[k]==t.primary && jsGt(rowVals[i][k], zero) ){
				explicit[i] = rowVals[i][k].n;
				anyExplicit = true;
			}
		}
	}
	/////////////////////////////// keys already used: only when an explicit key has to be checked
	const used = new Set<string>();
	const cell = new Val();
	if( anyExplicit ){
		for( let r=0; r<t.n; r++ ){
			t.read(t.primary, r, cell);
			used.add(identKey(cell));
		}
	}
	const ids = new StaticArray<f64>(nr);
	let pm = t.primaryMax;
	for( let i=0; i<nr; i++ ){
		let id = explicit[i];
		if( id>0 ){
			const key = identKey(Val.ofNum(id));
			if( used.has(key) ){
				/////////////////////////////// Duplicate primary key "#0#" in table "#1#"!
				fail('runInsert', 'JS-004035', [toStr(Val.ofNum(id)), t.name]);
			}
			used.add(key);
			if( id>pm ){
				pm = id;
			}
		} else {
			pm += 1;
			id = pm;
			if( anyExplicit ){
				used.add(identKey(Val.ofNum(id)));
			}
		}
		ids[i] = id;
	}
	/////////////////////////////// write (columns not given are NULL, as in set() and in SQL)
	const empty = new Val();
	for( let i=0; i<nr; i++ ){
		const cis = rowCis[i];
		const vals = rowVals[i];
		const r = t.addRow();
		for( let c=0, tc=t.cols.length; c<tc; c++ ){
			if( c==t.primary ){
				t.cols[c].set(r, Val.ofNum(ids[i]));
				continue;
			}
			let set = false;
			for( let k=0, tk=cis.length; k<tk; k++ ){
				if( cis[k]==c ){
					t.cols[c].set(r, vals[k]);
					set = true;
				}
			}
			if( !set ){
				t.cols[c].set(r, empty);
			}
		}
	}
	t.primaryMax = pm;
	if( nr>0 ){
		t.indexesDrop();
	}
	debugPhase(P_RESULT_INSERT);
	/////////////////////////////// answer
	out.reset();
	out.ascii('{"ids":[');
	for( let i=0; i<nr; i++ ){
		if( i>0 ){
			out.byte(44);
		}
		out.num(ids[i]);
	}
	out.ascii('],"n":');
	out.int(t.n);
	out.ascii(',"pm":');
	out.num(t.primaryMax);
	out.byte(125);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * UPDATE of the rows found by where (all the rows without where), also on more tables with joins:
 * ["update", from, fromMax, where, order, limit, [["table", [["col", value], ...]], ...]].
 * The rows are found first, then written: a row found more than once by a join is written once,
 * the NULL side of a LEFT JOIN is not written. ORDER and LIMIT only with one table (JS-004036).
 * Answer: {"upd": {"table": [ids], ...}}.
 * @param json
*/
function runUpdate( json:JsonReader ):void{
	///////////////////////////////
	const fromStr = nextStr(json);
	const fromMax = nextInt(json);
	const where = nextStr(json);
	const order = nextStr(json);
	const limit = nextStr(json);
	const q = new Query();
	q.parseFrom(fromStr, fromMax);
	if( q.froms.length>1 && (order!==null || limit!==null) ){
		/////////////////////////////// ORDER and LIMIT cannot be used to update more than one table!
		fail('runUpdate', 'JS-004036');
	}
	/////////////////////////////// data, grouped by table
	const upTi = new Array<i32>();
	const upCis = new Array<Array<i32>>();
	const upVals = new Array<Array<Val>>();
	json.expect(44);
	json.expect(91);
	if( !json.eat(93) ){
		do {
			json.expect(91);
			const name = json.str();
			json.expect(44);
			if( !q.fromTable.has(name) ){
				/////////////////////////////// Table "#0#" not found!
				fail('runUpdate', 'JS-004053', [name]);
			}
			const ti = q.fromTable.get(name);
			const t = q.tables[ti];
			if( t.primary<0 ){
				/////////////////////////////// The primary key of table "#0#" is required to run the query!
				fail('runUpdate', 'JS-004031', [t.name]);
			}
			const cis = new Array<i32>();
			const vals = new Array<Val>();
			readPairs(json, t, cis, vals);
			json.expect(93);
			/////////////////////////////// the primary key cannot be changed (the wrapper turns it into where)
			for( let k=0, tk=cis.length; k<tk; k++ ){
				if( cis[k]==t.primary ){
					/////////////////////////////// Primary key "#0#" in data cannot be used with more than one table: use WHERE!
					fail('runUpdate', 'JS-004034', [t.cols[t.primary].name]);
				}
			}
			upTi.push(ti);
			upCis.push(cis);
			upVals.push(vals);
		} while( json.eat(44) );
		json.expect(93);
	}
	/////////////////////////////// clauses
	q.parseOrder(order);
	q.parseWhere(where);
	q.parseLimit(limit);
	/////////////////////////////// rows to write for each table: each row once, in selection order
	const rows = execute(q);
	const targets = new Array<Array<i32>>();
	for( let u=0, tu=upTi.length; u<tu; u++ ){
		const ti = upTi[u];
		const seen = new StaticArray<bool>(q.tables[ti].n);
		const list = new Array<i32>();
		for( let i=0, ti2=rows.length; i<ti2; i++ ){
			const r = unchecked(rows[i].rowIdx[ti]);
			if( r<0 || seen[r] ){
				continue;
			}
			seen[r] = true;
			list.push(r);
		}
		targets.push(list);
	}
	/////////////////////////////// write, and answer {"upd": {"table": [ids], ...}}
	const cell = new Val();
	out.reset();
	out.ascii('{"upd":{');
	for( let u=0, tu=upTi.length; u<tu; u++ ){
		const t = q.tables[upTi[u]];
		const cis = upCis[u];
		const vals = upVals[u];
		const list = targets[u];
		if( u>0 ){
			out.byte(44);
		}
		out.str(t.name);
		out.ascii(':[');
		for( let i=0, ti=list.length; i<ti; i++ ){
			const r = list[i];
			for( let k=0, tk=cis.length; k<tk; k++ ){
				t.cols[cis[k]].set(r, vals[k]);
			}
			if( i>0 ){
				out.byte(44);
			}
			t.read(t.primary, r, cell);
			out.val(cell.k, cell.n, cell.s);
		}
		out.byte(93);
		if( list.length>0 ){
			t.indexesDrop();
		}
	}
	out.ascii('}}');
	debugPhase(P_RESULT_UPDATE);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////

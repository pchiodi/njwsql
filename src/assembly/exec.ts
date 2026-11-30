/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - Execution of the compiled query.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * A result row is a tuple of row indexes (one per FROM table, -1 = NULL side of a
 * LEFT JOIN) plus the values computed by the functions: no objects are copied while
 * scanning, cells are read only when needed.
 * Steps of execute: join (joinLevel / rowEmit, with the where conditions pushed down), groups, having,
 * order, limit. writeSelect writes the answer of a select.
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { Val, K_NULL, K_NUM, K_STR, isStringy, looseEq, jsGt, jsLt, jsGe, jsLe, toStr, numKey } from './value';
import { Table, DT_DATE } from './table';
import { out } from './io';
import { splitCommas } from './lexer';
import { debugPhase, debugIsOn, P_ROWS_REQUEST, P_RESULT_ORDER, P_RESULT_LIMIT, P_RESULT_HAVING } from './debug';
import {
	Query, Expr, Operand, Slot, Func,
	S_COL,
	O_LIT, O_COL, O_FUNC, O_LIST,
	X_AND, X_OR, X_EQ, X_NE, X_GT, X_GE, X_LT, X_LE, X_LIKE, X_IN,
	F_CONCAT, F_COUNT, F_MAX, F_MIN, F_SUM, J_LEFT,
	likeMatch
} from './query';
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * A row of the result: the row index of each table and the values of the functions.
*/
export class ResultRow{
	/////////////////////////////////////////////////////////////////////////////////////////////
	rowIdx:StaticArray<i32>;				// row of each table of the from (-1 = NULL side of a LEFT JOIN)
	funcVals:Array<Val | null> | null;		// values of the functions (index = Query.funcs), null if none
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Creates a row of the result.
	 * @param rowIdx
	 * @param funcVals
	*/
	constructor( rowIdx:StaticArray<i32>, funcVals:Array<Val | null> | null ){
		///////////////////////////////
		this.rowIdx = rowIdx;
		this.funcVals = funcVals;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/** State of the current execution (one query at a time) */
let curQuery:Query = new Query();
let curTables:Array<Table> = [];									// curQuery.tables
let curTableCount:i32 = 0;
let curRow:StaticArray<i32> = new StaticArray<i32>(0);				// bound row of each table (-1 = NULL side)
let curFuncVals:Array<Val | null> | null = null;					// values of the functions of the bound row
let results:Array<ResultRow> = [];									// rows found
/////////////////////////////////////////////////////////////////////////////////////////////
/** Row statistics, sent only with the debug on */
let statProcessed:i32 = 0;		// rows read at the last level of the join
let statFound:i32 = 0;			// rows that passed where
/////////////////////////////////////////////////////////////////////////////////////////////
/** Values reused while evaluating (no allocations in the loops) */
const valA = new Val();
const valB = new Val();
const valC = new Val();
const valProbe = new Val();
/////////////////////////////////////////////////////////////////////////////////////////////
/** Empty list of candidate rows */
const EMPTY_ROWS:Array<i32> = [];
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Binds a row of the result: its rows and function values become the current ones.
 * @param rr
*/
@inline
function rowBind( rr:ResultRow ):void{
	///////////////////////////////
	curRow = rr.rowIdx;
	curFuncVals = rr.funcVals;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Value of an operand for the current row.
 * @param o
 * @param dst
*/
function operandEval( o:Operand, dst:Val ):void{
	///////////////////////////////
	switch( o.k ){
		case O_LIT: {
			dst.copy(o.v);
			return;
		}
		case O_COL: {
			const r = unchecked(curRow[o.ti]);
			if( r<0 ){
				dst.setNull();
			} else {
				unchecked(curTables[o.ti]).read(o.ci, r, dst);
			}
			return;
		}
		case O_FUNC: {
			const f = curFuncVals;
			if( f===null ){
				dst.setNull();
				return;
			}
			const v = unchecked(f[o.fi]);
			if( v===null ){
				dst.setNull();
			} else {
				dst.copy(v);
			}
			return;
		}
	}
	///////////////////////////////
	dst.setNull();
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Value of a slot for the current row.
 * @param s
 * @param dst
*/
function slotRead( s:Slot, dst:Val ):void{
	///////////////////////////////
	if( s.kind==S_COL ){
		const r = unchecked(curRow[s.ti]);
		if( r<0 ){
			dst.setNull();
		} else {
			unchecked(curTables[s.ti]).read(s.ci, r, dst);
		}
		return;
	}
	/////////////////////////////// function
	const f = curFuncVals;
	if( f===null ){
		dst.setNull();
		return;
	}
	const v = unchecked(f[s.fi]);
	if( v===null ){
		dst.setNull();
	} else {
		dst.copy(v);
	}
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Evaluates a condition on the current row. A comparison with NULL is false, also when negated (as in SQL).
 * @param e
 * @return
*/
function exprEval( e:Expr ):bool{
	///////////////////////////////
	switch( e.op ){
		case X_AND:
			return exprEval(e.a!) && exprEval(e.b!);
		case X_OR:
			return exprEval(e.a!) || exprEval(e.b!);
		case X_LIKE: {
			operandEval(e.l!, valA);
			if( valA.k==K_NULL ){
				return false;
			}
			return likeMatch(toStr(valA), e.pat)!=e.not;
		}
		case X_IN: {
			operandEval(e.l!, valA);
			if( valA.k==K_NULL ){
				return false;
			}
			const r = e.r!;
			let found = false;
			if( r.k==O_LIST ){
				/////////////////////////////// IN (values)
				const list = r.list;
				for( let i=0, ti=list.length; i<ti; i++ ){
					if( looseEq(valA, unchecked(list[i])) ){
						found = true;
						break;
					}
				}
			} else {
				/////////////////////////////// value IN column: comma-separated list in the column
				operandEval(r, valB);
				if( valB.k==K_NULL ){
					return false;
				}
				const parts = splitCommas(toStr(valB));
				for( let i=0, ti=parts.length; i<ti; i++ ){
					valC.setStr(parts[i]);
					if( looseEq(valA, valC) ){
						found = true;
						break;
					}
				}
			}
			return found!=e.not;
		}
	}
	/////////////////////////////// IS [NOT] NULL
	operandEval(e.l!, valA);
	if( e.isNull ){
		return (valA.k==K_NULL)!=e.not;
	}
	/////////////////////////////// comparisons
	operandEval(e.r!, valB);
	if( valA.k==K_NULL || valB.k==K_NULL ){
		return false;
	}
	let res = false;
	switch( e.op ){
		case X_EQ:	res = looseEq(valA, valB);	break;
		case X_NE:	res = !looseEq(valA, valB);	break;
		case X_GT:	res = jsGt(valA, valB);		break;
		case X_GE:	res = jsGe(valA, valB);		break;
		case X_LT:	res = jsLt(valA, valB);		break;
		case X_LE:	res = jsLe(valA, valB);		break;
	}
	///////////////////////////////
	return res!=e.not;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * True if all the conditions of the list are true for the current row.
 * @param list
 * @return
*/
@inline
function exprAllTrue( list:Array<Expr> ):bool{
	///////////////////////////////
	for( let i=0, ti=list.length; i<ti; i++ ){
		if( !exprEval(unchecked(list[i])) ){
			return false;
		}
	}
	///////////////////////////////
	return true;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Value of a function computed on the row (CONCAT, RAND).
 * @param f
 * @return
*/
function rowFuncCompute( f:Func ):Val{
	///////////////////////////////
	if( f.kind==F_CONCAT ){
		let s = '';
		for( let i=0, ti=f.args.length; i<ti; i++ ){
			operandEval(unchecked(f.args[i]), valC);
			s += toStr(valC);
		}
		return Val.ofStr(s);
	}
	/////////////////////////////// RAND
	return Val.ofNum(Math.random());
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * The current rows of all the tables are joined: computes the row functions, checks the conditions on
 * them (level nT) and adds the row to the result or to its group.
*/
function rowEmit():void{
	/////////////////////////////// functions computed on the row
	let rowVals:Array<Val | null> | null = null;
	const funcs = curQuery.rowFuncs;
	if( funcs.length>0 ){
		const vals = new Array<Val | null>(curQuery.funcs.length);
		rowVals = vals;
		curFuncVals = vals;
		for( let i=0, ti=funcs.length; i<ti; i++ ){
			const fi = unchecked(funcs[i]);
			vals[fi] = rowFuncCompute(unchecked(curQuery.funcs[fi]));
		}
	} else {
		curFuncVals = null;
	}
	/////////////////////////////// conditions on the functions
	if( !exprAllTrue(unchecked(curQuery.levelConj[curTableCount])) ){
		return;
	}
	statFound++;
	if( grpOn ){
		groupAdd();
		return;
	}
	/////////////////////////////// new row of the result
	const idx = new StaticArray<i32>(curTableCount);
	for( let i=0; i<curTableCount; i++ ){
		unchecked(idx[i] = curRow[i]);
	}
	results.push(new ResultRow(idx, rowVals));
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Nested loop of the join, level L = table L: its candidate rows (all, or the rows found by the index
 * probe), the ON conditions, the where conditions of this level, then the next level.
 * A LEFT JOIN without matching rows goes on with the NULL row (-1).
 * @param L
*/
function joinLevel( L:i32 ):void{
	///////////////////////////////
	if( L==curTableCount ){
		rowEmit();
		return;
	}
	const f = unchecked(curQuery.froms[L]);
	const t = unchecked(curTables[L]);
	const pushed = unchecked(curQuery.levelConj[L]);
	const on = f.onConj;
	/////////////////////////////// candidate rows: by the index probe, if the index is there
	let cand:Array<i32> = EMPTY_ROWS;
	let useCand = false;
	const probe = f.probe;
	if( probe!==null ){
		const h = t.indexGet(f.probeCi, f.minReq);
		if( h!==null ){
			operandEval(probe, valProbe);
			cand = t.indexLookup(h, valProbe);
			useCand = true;
		}
	}
	/////////////////////////////// rows of the table
	let matched = false;
	const n = useCand ? cand.length : t.n;
	if( L==curTableCount - 1 ){
		statProcessed += n;
	}
	for( let i=0; i<n; i++ ){
		unchecked(curRow[L] = useCand ? unchecked(cand[i]) : i);
		if( on.length>0 && !exprAllTrue(on) ){
			continue;
		}
		matched = true;
		if( exprAllTrue(pushed) ){
			joinLevel(L + 1);
		}
	}
	/////////////////////////////// LEFT JOIN without matching rows: the NULL row
	if( f.kind==J_LEFT && !matched ){
		unchecked(curRow[L] = -1);
		if( exprAllTrue(pushed) ){
			joinLevel(L + 1);
		}
	}
	unchecked(curRow[L] = -1);
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Streaming aggregation: the rows are aggregated while scanning, without keeping them.
 * A group is a ResultRow (its first row: values of the columns not aggregated) plus, for every aggregate,
 * an accumulator in grpNums / grpStrs / grpHas at index group * aggregates + aggregate.
*/
let grpOn = false;									// the query has groups
let grpSingle = false;								// groupBy on one slot: keys by number or by text
let grpSlot0:Slot | null = null;					// that slot
let grpByStr = new Map<string, i32>();				// key -> group
let grpByNum = new Map<f64, i32>();					// numeric key -> group
let grpNull = -1;									// group of the NULL key (groupBy on one slot)
let grpRows = new Array<ResultRow>();				// the groups
let grpNums = new Array<f64>();						// accumulators: COUNT, SUM, MIN, MAX of numbers
let grpStrs = new Array<string>();					// accumulators: MIN, MAX of dates (Y-m-d text)
let grpHas = new Array<bool>();						// the accumulator has a value
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Prepares the groups of the current query.
*/
function groupInit():void{
	///////////////////////////////
	grpOn = curQuery.groupBy.length>0 || curQuery.implicitGroup;
	if( !grpOn ){
		return;
	}
	grpSingle = curQuery.groupBy.length==1;
	grpSlot0 = grpSingle ? curQuery.slots[curQuery.groupBy[0]] : null;
	grpByStr = new Map<string, i32>();
	grpByNum = new Map<f64, i32>();
	grpNull = -1;
	grpRows = new Array<ResultRow>();
	grpNums = new Array<f64>();
	grpStrs = new Array<string>();
	grpHas = new Array<bool>();
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Adds the empty accumulators of a new group.
*/
function groupAccumulatorsAdd():void{
	///////////////////////////////
	for( let a=0, ta=curQuery.aggFuncs.length; a<ta; a++ ){
		grpNums.push(0);
		grpStrs.push('');
		grpHas.push(false);
	}
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Text of a value in a group key.
 * @param v
 * @return
*/
function groupKeyPart( v:Val ):string{
	///////////////////////////////
	if( v.k==K_NULL ){
		return '\u0000';
	}
	if( v.k==K_NUM ){
		return numKey(v.n);
	}
	///////////////////////////////
	return v.s;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * True for a string in the canonical form of a number ("12", "3.5"): it is grouped with that number
 * (like Array.join in the original JavaScript version).
 * @param v
 * @return
*/
function isCanonNumStr( v:Val ):bool{
	///////////////////////////////
	if( v.k!=K_STR || v.s.length==0 || !isFinite(v.n) ){
		return false;
	}
	const c = v.s.charCodeAt(0);
	if( !((c>=48 && c<=57) || c==45) ){
		return false;
	}
	///////////////////////////////
	return numKey(v.n)==v.s;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Adds the current row to its group (a new group for a new key) and updates the aggregates.
*/
function groupAdd():void{
	///////////////////////////////
	const gb = curQuery.groupBy;
	const aggs = curQuery.aggFuncs;
	const na = aggs.length;
	/////////////////////////////// find the group
	let gi = -1;
	let mode = 0;		// 0 = no groupBy or NULL key, 1 = numeric key, 2 = text key
	let keyN:f64 = 0;
	let keyS = '';
	if( gb.length==0 ){
		gi = grpRows.length>0 ? 0 : -1;
	} else if( grpSingle ){
		slotRead(grpSlot0!, valA);
		if( valA.k==K_NULL ){
			gi = grpNull;
		} else if( (valA.k==K_NUM && !isNaN(valA.n)) || isCanonNumStr(valA) ){
			mode = 1;
			keyN = valA.n==0 ? 0 : valA.n;		// -0 -> 0
			if( grpByNum.has(keyN) ){
				gi = grpByNum.get(keyN);
			}
		} else {
			mode = 2;
			keyS = groupKeyPart(valA);
			if( grpByStr.has(keyS) ){
				gi = grpByStr.get(keyS);
			}
		}
	} else {
		/////////////////////////////// more slots: one text key
		mode = 2;
		for( let g=0, tg=gb.length; g<tg; g++ ){
			slotRead(unchecked(curQuery.slots[unchecked(gb[g])]), valA);
			keyS += groupKeyPart(valA);
			keyS += '\u0001';
		}
		if( grpByStr.has(keyS) ){
			gi = grpByStr.get(keyS);
		}
	}
	/////////////////////////////// new group: its first row gives the values of the columns not aggregated
	if( gi<0 ){
		gi = grpRows.length;
		if( mode==1 ){
			grpByNum.set(keyN, gi);
		} else if( mode==2 ){
			grpByStr.set(keyS, gi);
		} else if( gb.length>0 ){
			grpNull = gi;
		}
		const idx = new StaticArray<i32>(curTableCount);
		for( let i=0; i<curTableCount; i++ ){
			unchecked(idx[i] = curRow[i]);
		}
		const nf = curQuery.funcs.length;
		const vals = new Array<Val | null>(nf);
		const src = curFuncVals;
		if( src!==null ){
			for( let i=0; i<nf; i++ ){
				vals[i] = src[i];
			}
		}
		grpRows.push(new ResultRow(idx, vals));
		groupAccumulatorsAdd();
	}
	/////////////////////////////// aggregates
	const base = gi * na;
	for( let a=0; a<na; a++ ){
		const f = unchecked(curQuery.funcs[unchecked(aggs[a])]);
		const arg = unchecked(f.args[0]);
		operandEval(arg, valA);
		const p = base + a;
		/////////////////////////////// COUNT: the rows with a value (COUNT(*), COUNT(1): all the rows)
		if( f.kind==F_COUNT ){
			if( arg.k==O_LIT || valA.k!=K_NULL ){
				unchecked(grpNums[p] += 1);
				unchecked(grpHas[p] = true);
			}
			continue;
		}
		/////////////////////////////// MIN / MAX of dates, as text; NULL and '' (no date) are skipped, as NULL in SQL
		if( f.dateType>0 ){
			if( valA.k==K_NULL || valA.s=='' ){
				continue;
			}
			const s = valA.s;
			if( !unchecked(grpHas[p]) || (f.kind==F_MIN ? s<unchecked(grpStrs[p]) : s>unchecked(grpStrs[p])) ){
				unchecked(grpStrs[p] = s);
				unchecked(grpHas[p] = true);
			}
			continue;
		}
		/////////////////////////////// SUM, MIN, MAX of numbers; NULL is skipped
		if( valA.k==K_NULL ){
			continue;
		}
		const x = valA.n;
		if( !unchecked(grpHas[p]) ){
			unchecked(grpNums[p] = x);
			unchecked(grpHas[p] = true);
		} else if( f.kind==F_MAX ){
			unchecked(grpNums[p] = Math.max(grpNums[p], x));
		} else if( f.kind==F_MIN ){
			unchecked(grpNums[p] = Math.min(grpNums[p], x));
		} else if( f.kind==F_SUM ){
			unchecked(grpNums[p] += x);
		}
	}
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Writes the aggregates in the groups, which become the result.
 * Aggregates without groupBy always give one row, also when no row passes the filter: COUNT is 0,
 * SUM / MIN / MAX are NULL (as in SQL).
*/
function groupFinish():void{
	///////////////////////////////
	const aggs = curQuery.aggFuncs;
	const na = aggs.length;
	if( curQuery.implicitGroup && grpRows.length==0 ){
		const idx = new StaticArray<i32>(curTableCount);
		for( let i=0; i<curTableCount; i++ ){
			unchecked(idx[i] = -1);
		}
		grpRows.push(new ResultRow(idx, new Array<Val | null>(curQuery.funcs.length)));
		groupAccumulatorsAdd();
	}
	/////////////////////////////// accumulators -> values of the functions
	for( let g=0, tg=grpRows.length; g<tg; g++ ){
		const vals = grpRows[g].funcVals!;
		for( let a=0; a<na; a++ ){
			const fi = aggs[a];
			const p = g * na + a;
			if( curQuery.funcs[fi].kind==F_COUNT ){
				vals[fi] = Val.ofNum(grpNums[p]);
			} else if( curQuery.funcs[fi].dateType>0 ){
				vals[fi] = grpHas[p] ? Val.ofStr(grpStrs[p]) : null;
			} else {
				vals[fi] = grpHas[p] ? Val.ofNum(grpNums[p]) : null;
			}
		}
	}
	/////////////////////////////// the groups are the result; the state is released
	results = grpRows;
	grpRows = new Array<ResultRow>();
	grpByStr = new Map<string, i32>();
	grpByNum = new Map<f64, i32>();
	grpNums = new Array<f64>();
	grpStrs = new Array<string>();
	grpHas = new Array<bool>();
	grpOn = false;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * ORDER: the keys are read once into arrays (row r, key k at r * sortKeys + k), then an array of
 * indexes is sorted: stable merge sort, or top-K selection when there is a LIMIT.
*/
let sortKind:StaticArray<u8> = new StaticArray<u8>(0);		// kind of each key
let sortNum:StaticArray<f64> = new StaticArray<f64>(0);		// number of each key
let sortStr:Array<string> = [];								// text of each key
let sortDesc:StaticArray<bool> = new StaticArray<bool>(0);	// DESC of each key of order
let sortKeys:i32 = 0;										// keys of order
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Compares the rows i and j of the result by the keys of order.
 * NULL is the smallest value (first with ASC, last with DESC), as in MySQL.
 * @param i
 * @param j
 * @return <0, 0, >0
*/
function sortCompare( i:i32, j:i32 ):i32{
	///////////////////////////////
	const pi = i * sortKeys;
	const pj = j * sortKeys;
	for( let k=0; k<sortKeys; k++ ){
		const ka = unchecked(sortKind[pi + k]);
		const kb = unchecked(sortKind[pj + k]);
		/////////////////////////////// NULL
		if( ka==K_NULL || kb==K_NULL ){
			if( ka==kb ){
				continue;
			}
			const nullCmp:i32 = ka==K_NULL ? -1 : 1;
			return unchecked(sortDesc[k]) ? -nullCmp : nullCmp;
		}
		/////////////////////////////// two texts: as text; otherwise as numbers
		const both = isStringy(ka) && isStringy(kb);
		let eq:bool;
		if( both ){
			eq = unchecked(sortStr[pi + k])==unchecked(sortStr[pj + k]);
		} else {
			eq = unchecked(sortNum[pi + k])==unchecked(sortNum[pj + k]);
		}
		if( eq ){
			continue;
		}
		if( unchecked(sortDesc[k]) ){
			const lt = both ? unchecked(sortStr[pi + k])<unchecked(sortStr[pj + k]) : unchecked(sortNum[pi + k])<unchecked(sortNum[pj + k]);
			return lt ? 1 : -1;
		}
		const gt = both ? unchecked(sortStr[pi + k])>unchecked(sortStr[pj + k]) : unchecked(sortNum[pi + k])>unchecked(sortNum[pj + k]);
		return gt ? 1 : -1;
	}
	///////////////////////////////
	return 0;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Sorts the result by order.
*/
function sortRows():void{
	///////////////////////////////
	const n = results.length;
	sortKeys = curQuery.order.length;
	if( n<2 || sortKeys==0 ){
		return;
	}
	/////////////////////////////// keys
	sortKind = new StaticArray<u8>(n * sortKeys);
	sortNum = new StaticArray<f64>(n * sortKeys);
	sortStr = new Array<string>(0);
	sortDesc = new StaticArray<bool>(sortKeys);
	const kslots = new Array<Slot>(0);
	for( let k=0; k<sortKeys; k++ ){
		kslots.push(curQuery.slots[curQuery.order[k]]);
		sortDesc[k] = curQuery.orderDesc[k];
	}
	for( let r=0; r<n; r++ ){
		rowBind(unchecked(results[r]));
		for( let k=0; k<sortKeys; k++ ){
			slotRead(unchecked(kslots[k]), valA);
			unchecked(sortKind[r * sortKeys + k] = valA.k);
			unchecked(sortNum[r * sortKeys + k] = valA.n);
			sortStr.push(valA.s);
		}
	}
	/////////////////////////////// rows needed (LIMIT): top-K when they are few
	let need = -1;
	const lim = curQuery.limit;
	if( lim.length==1 ){
		need = max(lim[0], 0);
	} else if( lim.length==2 ){
		need = max(lim[0], 0) + max(lim[1], 0);
	}
	let perm:StaticArray<i32>;
	if( need>=0 && need<(n >> 2) ){
		perm = sortTopK(n, need);
	} else {
		perm = new StaticArray<i32>(n);
		for( let i=0; i<n; i++ ){
			unchecked(perm[i] = i);
		}
		sortMerge(perm);
	}
	/////////////////////////////// sorted result
	const sorted = new Array<ResultRow>(0);
	for( let i=0, ti=perm.length; i<ti; i++ ){
		sorted.push(unchecked(results[perm[i]]));
	}
	results = sorted;
	sortStr = [];
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * The first k rows in order (stable), by insertion in a sorted buffer of k.
 * @param n rows
 * @param k
 * @return indexes of the rows
*/
function sortTopK( n:i32, k:i32 ):StaticArray<i32>{
	///////////////////////////////
	const buf = new StaticArray<i32>(k);
	let len = 0;
	if( k==0 ){
		return buf;
	}
	for( let i=0; i<n; i++ ){
		/////////////////////////////// not better than the last one: skipped
		if( len==k && sortCompare(i, unchecked(buf[k - 1]))>=0 ){
			continue;
		}
		/////////////////////////////// position: after the equal elements (stability)
		let lo = 0;
		let hi = len;
		while( lo<hi ){
			const mid = (lo + hi) >> 1;
			if( sortCompare(i, unchecked(buf[mid]))<0 ){
				hi = mid;
			} else {
				lo = mid + 1;
			}
		}
		let j = len<k ? len : k - 1;
		while( j>lo ){
			unchecked(buf[j] = buf[j - 1]);
			j--;
		}
		unchecked(buf[lo] = i);
		if( len<k ){
			len++;
		}
	}
	///////////////////////////////
	return buf;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Stable merge sort of an array of row indexes: insertion sort on runs of 16, then merges.
 * @param a
*/
function sortMerge( a:StaticArray<i32> ):void{
	///////////////////////////////
	const n = a.length;
	const RUN = 16;
	/////////////////////////////// runs
	for( let lo=0; lo<n; lo += RUN ){
		const hi = min(lo + RUN, n);
		for( let i=lo + 1; i<hi; i++ ){
			const x = unchecked(a[i]);
			let j = i - 1;
			while( j>=lo && sortCompare(unchecked(a[j]), x)>0 ){
				unchecked(a[j + 1] = a[j]);
				j--;
			}
			unchecked(a[j + 1] = x);
		}
	}
	/////////////////////////////// merges of runs of growing width
	let src = a;
	let dst = new StaticArray<i32>(n);
	for( let w=RUN; w<n; w <<= 1 ){
		for( let lo=0; lo<n; lo += w << 1 ){
			const mid = min(lo + w, n);
			const hi = min(lo + (w << 1), n);
			let i = lo;
			let j = mid;
			let k = lo;
			while( i<mid && j<hi ){
				if( sortCompare(unchecked(src[j]), unchecked(src[i]))<0 ){
					unchecked(dst[k++] = src[j++]);
				} else {
					unchecked(dst[k++] = src[i++]);
				}
			}
			while( i<mid ){
				unchecked(dst[k++] = src[i++]);
			}
			while( j<hi ){
				unchecked(dst[k++] = src[j++]);
			}
		}
		const tmp = src;
		src = dst;
		dst = tmp;
	}
	if( src!==a ){
		memory.copy(changetype<usize>(a), changetype<usize>(src), <usize>n << 2);
	}
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * LIMIT: "count" or "offset, count" on the result.
*/
function limitApply():void{
	///////////////////////////////
	const lim = curQuery.limit;
	if( lim.length==1 ){
		if( results.length>lim[0] ){
			results.length = max(lim[0], 0);
		}
	} else if( lim.length==2 ){
		const ofs = max(lim[0], 0);
		const cnt = max(lim[1], 0);
		results = results.slice(ofs, ofs + cnt);
	}
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Runs a compiled query: from / where, groups, having, order, limit. A phase is recorded only if its
 * clause is in the query.
 * @param q
 * @return the rows found
*/
export function execute( q:Query ):Array<ResultRow>{
	///////////////////////////////
	curQuery = q;
	curTables = q.tables;
	curTableCount = q.froms.length;
	curRow = new StaticArray<i32>(curTableCount);
	for( let i=0; i<curTableCount; i++ ){
		curRow[i] = -1;
	}
	curFuncVals = null;
	results = [];
	q.groupByFinish();
	q.plan();
	statProcessed = 0;
	statFound = 0;
	/////////////////////////////// join and where (and groups while scanning)
	groupInit();
	joinLevel(0);
	if( grpOn ){
		groupFinish();
	}
	debugPhase(P_ROWS_REQUEST);
	/////////////////////////////// HAVING: on the groups (or on the rows, without groupBy)
	if( q.havingConj.length>0 ){
		const kept = new Array<ResultRow>(0);
		for( let i=0, ti=results.length; i<ti; i++ ){
			const rr = unchecked(results[i]);
			rowBind(rr);
			if( exprAllTrue(q.havingConj) ){
				kept.push(rr);
			}
		}
		results = kept;
		debugPhase(P_RESULT_HAVING);
	}
	/////////////////////////////// ORDER and LIMIT
	if( q.order.length>0 ){
		if( results.length>1 ){
			sortRows();
		}
		debugPhase(P_RESULT_ORDER);
	}
	if( q.limit.length>0 ){
		limitApply();
		debugPhase(P_RESULT_LIMIT);
	}
	///////////////////////////////
	return results;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Visible slots, in the order of the select.
 * @param q
 * @return indexes in q.slots
*/
function slotsVisible( q:Query ):Array<i32>{
	///////////////////////////////
	const vis = new Array<i32>();
	for( let i=0, ti=q.slotSelOrder.length; i<ti; i++ ){
		const si = q.slotSelOrder[i];
		if( !q.slots[si].purge ){
			vis.push(si);
		}
	}
	///////////////////////////////
	return vis;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Answer of a select: {"cols":[...],"fmt":[[alias,"Date"],...],"stats":[...],"rows":[[...],...]}.
 * fmt: the date columns, formatted by the wrapper; stats (debug on only): [possible, processed, found,
 * returned, [rows of each table]].
 * @param q
 * @param rows
*/
export function writeSelect( q:Query, rows:Array<ResultRow> ):void{
	///////////////////////////////
	const vis = slotsVisible(q);
	const nv = vis.length;
	const vslots = new Array<Slot>(nv);
	for( let i=0; i<nv; i++ ){
		vslots[i] = q.slots[vis[i]];
	}
	/////////////////////////////// columns
	out.reset();
	out.ascii('{"cols":[');
	for( let i=0; i<nv; i++ ){
		if( i>0 ){
			out.byte(44);
		}
		out.str(vslots[i].alias);
	}
	/////////////////////////////// date formats: date / dateTime columns and MIN / MAX of them
	out.ascii('],"fmt":[');
	let first = true;
	for( let i=0; i<nv; i++ ){
		const s = vslots[i];
		const dt = s.kind==S_COL ? q.tables[s.ti].cols[s.ci].dateType : q.funcs[s.fi].dateType;
		if( dt==0 ){
			continue;
		}
		if( !first ){
			out.byte(44);
		}
		first = false;
		out.byte(91);
		out.str(s.alias);
		out.ascii(dt==DT_DATE ? ',"Date"]' : ',"DateTime"]');
	}
	out.byte(93);
	/////////////////////////////// statistics
	if( debugIsOn() ){
		let possible:f64 = 0;
		for( let t=0, tt=q.tables.length; t<tt; t++ ){
			possible = t==0 ? <f64>q.tables[t].n : possible * <f64>q.tables[t].n;
		}
		out.ascii(',"stats":[');
		out.num(possible);
		out.byte(44);
		out.int(statProcessed);
		out.byte(44);
		out.int(statFound);
		out.byte(44);
		out.int(rows.length);
		out.ascii(',[');
		for( let t=0, tt=q.tables.length; t<tt; t++ ){
			if( t>0 ){
				out.byte(44);
			}
			out.int(q.tables[t].n);
		}
		out.ascii(']]');
	}
	/////////////////////////////// rows
	out.ascii(',"rows":[');
	for( let r=0, tr=rows.length; r<tr; r++ ){
		if( r>0 ){
			out.byte(44);
		}
		rowBind(unchecked(rows[r]));
		out.byte(91);
		for( let i=0; i<nv; i++ ){
			if( i>0 ){
				out.byte(44);
			}
			slotRead(unchecked(vslots[i]), valA);
			out.val(valA.k, valA.n, valA.s);
		}
		out.byte(93);
	}
	out.ascii(']}');
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Identity key of a value: numbers by value ("n" + number), NULL "z", the other kinds by kind and text.
 * Used to find duplicate primary keys.
 * @param v
 * @return
*/
export function identKey( v:Val ):string{
	///////////////////////////////
	if( v.k==K_NULL ){
		return 'z';
	}
	if( v.k==K_NUM ){
		return 'n' + numKey(v.n);
	}
	///////////////////////////////
	return v.k.toString() + v.s;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////

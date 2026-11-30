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
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { Val, K_NULL, K_NUM, K_STR, isStringy, looseEq, jsGt, jsLt, jsGe, jsLe, toStr } from "./value";
import { Table } from "./table";
import { out } from "./io";
import { splitCommas } from "./lexer";
import { perf, isDbg, P_ROWS_REQUEST, P_RESULT_ORDER, P_RESULT_LIMIT, P_RESULT_HAVING } from "./debug";
import {
	Query, Expr, Operand, Slot, Func,
	S_COL, S_FUNC, 
	O_LIT, O_COL, O_FUNC, O_LIST,
	X_AND, X_OR, X_EQ, X_NE, X_GT, X_GE, X_LT, X_LE, X_LIKE, X_IN,
	F_CONCAT, F_COUNT, F_MAX, F_MIN, F_SUM, J_LEFT, 
	likeMatch
} from "./query";

/////////////////////////////////////////////////////////////////////////////////////////////
export class RRow {
	idx: StaticArray<i32>;
	fv: Array<Val | null> | null;
	constructor(idx: StaticArray<i32>, fv: Array<Val | null> | null) { this.idx = idx; this.fv = fv; }
}

let Q: Query = new Query();
let T: Array<Table> = [];
let nT: i32 = 0;
let cur: StaticArray<i32> = new StaticArray<i32>(0);
let fv: Array<Val | null> | null = null;
let results: Array<RRow> = [];

/////////////////////////////// statistics (returned only with debug on)
export let stProcessed: i32 = 0;
export let stFound: i32 = 0;

const A = new Val();
const B = new Val();
const C = new Val();
const P = new Val();
const EMPTY: Array<i32> = [];

/////////////////////////////////////////////////////////////////////////////////////////////
@inline function bind(rr: RRow): void { cur = rr.idx; fv = rr.fv; }

function evalOp(o: Operand, dst: Val): void {
	switch (o.k) {
		case O_LIT: dst.copy(o.v); return;
		case O_COL: {
			const r = unchecked(cur[o.ti]);
			if (r < 0) dst.setNull(); else unchecked(T[o.ti]).read(o.ci, r, dst);
			return;
		}
		case O_FUNC: {
			const f = fv;
			if (f === null) { dst.setNull(); return; }
			const v = unchecked(f[o.fi]);
			if (v === null) dst.setNull(); else dst.copy(v);
			return;
		}
		default: dst.setNull();
	}
}

function readSlot(s: Slot, dst: Val): void {
	if (s.kind == S_COL) {
		const r = unchecked(cur[s.ti]);
		if (r < 0) dst.setNull(); else unchecked(T[s.ti]).read(s.ci, r, dst);
		return;
	}
	const f = fv;
	if (f === null) { dst.setNull(); return; }
	const v = unchecked(f[s.fi]);
	if (v === null) dst.setNull(); else dst.copy(v);
}

function evalExpr(e: Expr): bool {
	switch (e.op) {
		case X_AND: return evalExpr(e.a!) && evalExpr(e.b!);
		case X_OR: return evalExpr(e.a!) || evalExpr(e.b!);
		/////////////////////////////// a comparison with NULL is false, also when negated (as in SQL)
		case X_LIKE: {
			evalOp(e.l!, A);
			if (A.k == K_NULL) return false;
			return likeMatch(toStr(A), e.pat) != e.not;
		}
		case X_IN: {
			evalOp(e.l!, A);
			if (A.k == K_NULL) return false;
			const r = e.r!;
			let found = false;
			if (r.k == O_LIST) {
				const list = r.list;
				for (let i = 0; i < list.length; i++) if (looseEq(A, unchecked(list[i]))) { found = true; break; }
			} else {
				evalOp(r, B);
				if (B.k == K_NULL) return false;
				const parts = splitCommas(toStr(B));
				for (let i = 0; i < parts.length; i++) {
					C.setStr(parts[i]);
					if (looseEq(A, C)) { found = true; break; }
				}
			}
			return found != e.not;
		}
		default: break;
	}
	evalOp(e.l!, A);
	/////////////////////////////// IS [NOT] NULL
	if (e.isNull) return (A.k == K_NULL) != e.not;
	evalOp(e.r!, B);
	if (A.k == K_NULL || B.k == K_NULL) return false;
	let res = false;
	switch (e.op) {
		case X_EQ: res = looseEq(A, B); break;
		case X_NE: res = !looseEq(A, B); break;
		case X_GT: res = jsGt(A, B); break;
		case X_GE: res = jsGe(A, B); break;
		case X_LT: res = jsLt(A, B); break;
		case X_LE: res = jsLe(A, B); break;
	}
	return res != e.not;
}

@inline function allTrue(list: Array<Expr>): bool {
	for (let i = 0, n = list.length; i < n; i++) if (!evalExpr(unchecked(list[i]))) return false;
	return true;
}

/////////////////////////////////////////////////////////////////////////////////////////////
// Scan / join
/////////////////////////////////////////////////////////////////////////////////////////////
function computeItem(f: Func): Val {
	if (f.kind == F_CONCAT) {
		let s = "";
		for (let i = 0; i < f.args.length; i++) {
			evalOp(unchecked(f.args[i]), C);
			s += toStr(C);
		}
		return Val.ofStr(s);
	}
	return Val.ofNum(Math.random());
}

function emit(): void {
	let rowFv: Array<Val | null> | null = null;
	const items = Q.itemFuncs;
	if (items.length > 0) {
		const nf = Q.funcs.length;
		const arr = new Array<Val | null>(nf);
		rowFv = arr;
		fv = arr;
		for (let i = 0; i < items.length; i++) {
			const fi = unchecked(items[i]);
			arr[fi] = computeItem(unchecked(Q.funcs[fi]));
		}
	} else {
		fv = null;
	}
	if (!allTrue(unchecked(Q.levelConj[nT]))) return;
	stFound++;
	if (G_on) { groupAdd(); return; }
	const idx = new StaticArray<i32>(nT);
	for (let i = 0; i < nT; i++) unchecked(idx[i] = cur[i]);
	results.push(new RRow(idx, rowFv));
}

function level(L: i32): void {
	if (L == nT) { emit(); return; }
	const f = unchecked(Q.froms[L]);
	const t = unchecked(T[L]);
	const pushed = unchecked(Q.levelConj[L]);
	const on = f.onConj;
	let cand: Array<i32> = EMPTY;
	let useCand = false;
	const probe = f.probe;
	if (probe !== null) {
		const h = t.index(f.probeCi, f.minReq);
		if (h !== null) {
			evalOp(probe, P);
			cand = t.lookup(h, P);
			useCand = true;
		}
	}
	let matched = false;
	const n = useCand ? cand.length : t.n;
	if (L == nT - 1) stProcessed += n;
	for (let i = 0; i < n; i++) {
		unchecked(cur[L] = useCand ? unchecked(cand[i]) : i);
		if (on.length > 0 && !allTrue(on)) continue;
		matched = true;
		if (allTrue(pushed)) level(L + 1);
	}
	if (f.kind == J_LEFT && !matched) {
		unchecked(cur[L] = -1);
		if (allTrue(pushed)) level(L + 1);
	}
	unchecked(cur[L] = -1);
}

/////////////////////////////////////////////////////////////////////////////////////////////
// GROUP BY
/////////////////////////////////////////////////////////////////////////////////////////////
function keyPart(v: Val): string {
	if (v.k == K_NULL) return "\u0000";
	if (v.k == K_NUM) {
		const x = v.n;
		if (x == Math.floor(x) && Math.abs(x) < 9007199254740992) return x == 0 ? "0" : (<i64>x).toString();
		return x.toString();
	}
	return v.s;
}

/** Canonical numeric string ("12", "3.5"): grouped with the number (like Array.join in the original JavaScript version) */
function canonNumStr(v: Val): bool {
	if (v.k != K_STR || v.s.length == 0 || !isFinite(v.n)) return false;
	const c = v.s.charCodeAt(0);
	if (!((c >= 48 && c <= 57) || c == 45)) return false;
	const t = new Val();
	t.setNum(v.n);
	return keyPart(t) == v.s;
}

// Streaming aggregation: rows are aggregated while scanning,
// without materializing the intermediate rows.
let G_on = false;
let G_single = false;
let G_slot0: Slot | null = null;
let G_mapS = new Map<string, i32>();
let G_mapN = new Map<f64, i32>();
let G_null = -1;
let G_groups = new Array<RRow>();
let G_vals = new Array<f64>();
let G_strs = new Array<string>();
let G_has = new Array<bool>();

function groupInit(): void {
	G_on = Q.groupBy.length > 0 || Q.implicitGroup;
	if (!G_on) return;
	G_single = Q.groupBy.length == 1;
	G_slot0 = G_single ? Q.slots[Q.groupBy[0]] : null;
	G_mapS = new Map<string, i32>();
	G_mapN = new Map<f64, i32>();
	G_null = -1;
	G_groups = new Array<RRow>();
	G_vals = new Array<f64>();
	G_strs = new Array<string>();
	G_has = new Array<bool>();
}

/** Adds the current row (cur/fv) to its group */
function groupAdd(): void {
	const gb = Q.groupBy;
	const aggs = Q.aggFuncs;
	const na = aggs.length;
	/////////////////////////////// find the group
	let gi = -1;
	let mode = 0;		// 0 = single/null, 1 = numeric, 2 = string
	let keyN: f64 = 0;
	let keyS = "";
	if (gb.length == 0) {
		gi = G_groups.length > 0 ? 0 : -1;
	} else if (G_single) {
		readSlot(G_slot0!, A);
		if (A.k == K_NULL) {
			gi = G_null;
		} else if ((A.k == K_NUM && !isNaN(A.n)) || canonNumStr(A)) {
			mode = 1;
			keyN = A.n == 0 ? 0 : A.n;
			if (G_mapN.has(keyN)) gi = G_mapN.get(keyN);
		} else {
			mode = 2;
			keyS = keyPart(A);
			if (G_mapS.has(keyS)) gi = G_mapS.get(keyS);
		}
	} else {
		mode = 2;
		for (let g = 0; g < gb.length; g++) {
			readSlot(unchecked(Q.slots[unchecked(gb[g])]), A);
			keyS += keyPart(A);
			keyS += "\u0001";
		}
		if (G_mapS.has(keyS)) gi = G_mapS.get(keyS);
	}
	/////////////////////////////// new group (first row = values of the non-aggregated columns)
	if (gi < 0) {
		gi = G_groups.length;
		if (mode == 1) G_mapN.set(keyN, gi);
		else if (mode == 2) G_mapS.set(keyS, gi);
		else if (gb.length > 0) G_null = gi;
		const idx = new StaticArray<i32>(nT);
		for (let i = 0; i < nT; i++) unchecked(idx[i] = cur[i]);
		const nf = Q.funcs.length;
		const nfv = new Array<Val | null>(nf);
		const src = fv;
		if (src !== null) for (let i = 0; i < nf; i++) nfv[i] = src[i];
		G_groups.push(new RRow(idx, nfv));
		for (let a = 0; a < na; a++) { 
			G_vals.push(0); 
			G_strs.push(''); 
			G_has.push(false); 
		}
	}
	/////////////////////////////// aggregates
	const base = gi * na;
	for (let a = 0; a < na; a++) {
		const f = unchecked(Q.funcs[unchecked(aggs[a])]);
		const arg = unchecked(f.args[0]);
		evalOp(arg, A);
		const p = base + a;
		if (f.kind == F_COUNT) {
			if (arg.k == O_LIT || A.k != K_NULL) { unchecked(G_vals[p] += 1); unchecked(G_has[p] = true); }
			continue;
		}
		if (f.dateType > 0) {
			/////////////////////////////// dates as text; null and '' (no date) are skipped, as NULL in SQL
			if (A.k == K_NULL || A.s == "") continue;
			const s = A.s;
			if (!unchecked(G_has[p]) || (f.kind == F_MIN ? s < unchecked(G_strs[p]) : s > unchecked(G_strs[p]))) {
				unchecked(G_strs[p] = s);
				unchecked(G_has[p] = true);
			}
			continue;
		}
		if (A.k == K_NULL) continue;
		const x = A.n;
		if (!unchecked(G_has[p])) { unchecked(G_vals[p] = x); unchecked(G_has[p] = true); }
		else if (f.kind == F_MAX) unchecked(G_vals[p] = Math.max(G_vals[p], x));
		else if (f.kind == F_MIN) unchecked(G_vals[p] = Math.min(G_vals[p], x));
		else if (f.kind == F_SUM) unchecked(G_vals[p] += x);
	}
}

function groupFinish(): void {
	///////////////////////////////
	const aggs = Q.aggFuncs;
	const na = aggs.length;
	/////////////////////////////// Aggregates without groupBy always give one row, also when no row passes the filter: COUNT is 0, SUM / MIN / MAX are null (as in SQL)
	if( Q.implicitGroup && G_groups.length==0 ){
		const idx = new StaticArray<i32>(nT);
		for (let i = 0; i < nT; i++) unchecked(idx[i] = -1);
		G_groups.push(new RRow(idx, new Array<Val | null>(Q.funcs.length)));
		for( let a=0; a<na; a++ ){ 
			G_vals.push(0); 
			G_strs.push(''); 
			G_has.push(false); 
		}
	}
	///////////////////////////////
	for (let g = 0; g < G_groups.length; g++) {
		const gfv = G_groups[g].fv!;
		for (let a = 0; a < na; a++) {
			const fi = aggs[a];
			const p = g * na + a;
			if( Q.funcs[fi].kind==F_COUNT ){ 
				gfv[fi] = Val.ofNum(G_vals[p]);
			} else if( Q.funcs[fi].dateType>0 ){
				gfv[fi] = G_has[p] ? Val.ofStr(G_strs[p]) : null;
			} else {
				gfv[fi] = G_has[p] ? Val.ofNum(G_vals[p]) : null;
			}
		}
	}
	results = G_groups;
	G_groups = new Array<RRow>();
	G_mapS = new Map<string, i32>();
	G_mapN = new Map<f64, i32>();
	G_vals = new Array<f64>();
	G_strs = new Array<string>();
	G_has = new Array<bool>();
	G_on = false;
}

/////////////////////////////////////////////////////////////////////////////////////////////
// ORDER: keys extracted once, stable sort of an index array
// (merge sort; top-K selection when there is a LIMIT)
/////////////////////////////////////////////////////////////////////////////////////////////
let SK: StaticArray<u8> = new StaticArray<u8>(0);
let SN: StaticArray<f64> = new StaticArray<f64>(0);
let SS: Array<string> = [];
let SD: StaticArray<bool> = new StaticArray<bool>(0);
let NK: i32 = 0;

function cmpIdx(i: i32, j: i32): i32 {
	const pi = i * NK, pj = j * NK;
	for (let k = 0; k < NK; k++) {
		const ka = unchecked(SK[pi + k]), kb = unchecked(SK[pj + k]);
		const both = isStringy(ka) && isStringy(kb);
		/////////////////////////////// NULL is the smallest value (first with ASC, last with DESC), as in MySQL
		if (ka == K_NULL || kb == K_NULL) {
			if (ka == kb) continue;
			const nullCmp: i32 = ka == K_NULL ? -1 : 1;
			return unchecked(SD[k]) ? -nullCmp : nullCmp;
		}
		let eq: bool;
		if (both) eq = unchecked(SS[pi + k]) == unchecked(SS[pj + k]);
		else eq = unchecked(SN[pi + k]) == unchecked(SN[pj + k]);
		if (eq) continue;
		if (unchecked(SD[k])) {
			const lt = both ? unchecked(SS[pi + k]) < unchecked(SS[pj + k]) : unchecked(SN[pi + k]) < unchecked(SN[pj + k]);
			return lt ? 1 : -1;
		}
		const gt = both ? unchecked(SS[pi + k]) > unchecked(SS[pj + k]) : unchecked(SN[pi + k]) > unchecked(SN[pj + k]);
		return gt ? 1 : -1;
	}
	return 0;
}

function sortRows(): void {
	const n = results.length;
	NK = Q.order.length;
	if (n < 2 || NK == 0) return;
	/////////////////////////////// key extraction
	SK = new StaticArray<u8>(n * NK);
	SN = new StaticArray<f64>(n * NK);
	SS = new Array<string>(0);
	SD = new StaticArray<bool>(NK);
	const kslots = new Array<Slot>(0);
	for (let k = 0; k < NK; k++) { kslots.push(Q.slots[Q.order[k]]); SD[k] = Q.orderDesc[k]; }
	for (let r = 0; r < n; r++) {
		bind(unchecked(results[r]));
		for (let k = 0; k < NK; k++) {
			readSlot(unchecked(kslots[k]), A);
			unchecked(SK[r * NK + k] = A.k);
			unchecked(SN[r * NK + k] = A.n);
			SS.push(A.s);
		}
	}
	/////////////////////////////// how many rows are needed (LIMIT)
	let need = -1;
	const lim = Q.limit;
	if (lim.length == 1) need = max(lim[0], 0);
	else if (lim.length == 2) need = max(lim[0], 0) + max(lim[1], 0);
	let perm: StaticArray<i32>;
	if (need >= 0 && need < (n >> 2)) {
		perm = topK(n, need);
	} else {
		perm = new StaticArray<i32>(n);
		for (let i = 0; i < n; i++) unchecked(perm[i] = i);
		mergeSort(perm);
	}
	const sorted = new Array<RRow>(0);
	for (let i = 0; i < perm.length; i++) sorted.push(unchecked(results[perm[i]]));
	results = sorted;
	SS = [];
}

/** The first k elements in order (stable) */
function topK(n: i32, k: i32): StaticArray<i32> {
	const buf = new StaticArray<i32>(k);
	let len = 0;
	if (k == 0) return buf;
	for (let i = 0; i < n; i++) {
		if (len == k && cmpIdx(i, unchecked(buf[k - 1])) >= 0) continue;
		/////////////////////////////// position: after the equal elements (stability)
		let lo = 0, hi = len;
		while (lo < hi) {
			const mid = (lo + hi) >> 1;
			if (cmpIdx(i, unchecked(buf[mid])) < 0) hi = mid; else lo = mid + 1;
		}
		let j = len < k ? len : k - 1;
		while (j > lo) { unchecked(buf[j] = buf[j - 1]); j--; }
		unchecked(buf[lo] = i);
		if (len < k) len++;
	}
	return buf;
}

function mergeSort(a: StaticArray<i32>): void {
	const n = a.length;
	const RUN = 16;
	for (let lo = 0; lo < n; lo += RUN) {
		const hi = min(lo + RUN, n);
		for (let i = lo + 1; i < hi; i++) {
			const x = unchecked(a[i]);
			let j = i - 1;
			while (j >= lo && cmpIdx(unchecked(a[j]), x) > 0) { unchecked(a[j + 1] = a[j]); j--; }
			unchecked(a[j + 1] = x);
		}
	}
	let src = a;
	let dst = new StaticArray<i32>(n);
	for (let w = RUN; w < n; w <<= 1) {
		for (let lo = 0; lo < n; lo += w << 1) {
			const mid = min(lo + w, n), hi = min(lo + (w << 1), n);
			let i = lo, j = mid, k = lo;
			while (i < mid && j < hi) {
				if (cmpIdx(unchecked(src[j]), unchecked(src[i])) < 0) unchecked(dst[k++] = src[j++]);
				else unchecked(dst[k++] = src[i++]);
			}
			while (i < mid) unchecked(dst[k++] = src[i++]);
			while (j < hi) unchecked(dst[k++] = src[j++]);
		}
		const tmp = src; src = dst; dst = tmp;
	}
	if (src !== a) memory.copy(changetype<usize>(a), changetype<usize>(src), <usize>n << 2);
}

/////////////////////////////////////////////////////////////////////////////////////////////
function applyLimit(): void {
	const lim = Q.limit;
	if (lim.length == 1) {
		if (results.length > lim[0]) results.length = max(lim[0], 0);
	} else if (lim.length == 2) {
		const ofs = max(lim[0], 0);
		const cnt = max(lim[1], 0);
		results = results.slice(ofs, ofs + cnt);
	}
}

/////////////////////////////////////////////////////////////////////////////////////////////
/** Runs FROM/WHERE/GROUP/ORDER/LIMIT and leaves the rows in `results` */
export function execute(q: Query): Array<RRow> {
	Q = q;
	T = q.tables;
	nT = q.froms.length;
	cur = new StaticArray<i32>(nT);
	for (let i = 0; i < nT; i++) cur[i] = -1;
	fv = null;
	results = [];
	q.finishGroupBy();
	q.plan();
	stProcessed = 0;
	stFound = 0;
	groupInit();
	level(0);
	if (G_on) groupFinish();
	perf(P_ROWS_REQUEST);
	/////////////////////////////// HAVING: on the groups (or on the rows, without groupBy), before ORDER and LIMIT
	if (Q.havingConj.length > 0) {
		const kept = new Array<RRow>(0);
		for (let i = 0; i < results.length; i++) {
			const rr = unchecked(results[i]);
			bind(rr);
			if (allTrue(Q.havingConj)) kept.push(rr);
		}
		results = kept;
		perf(P_RESULT_HAVING);
	}
	/////////////////////////////// a phase is recorded only if its clause is in the query
	if (Q.order.length > 0) {
		if (results.length > 1) sortRows();
		perf(P_RESULT_ORDER);
	}
	if (Q.limit.length > 0) {
		applyLimit();
		perf(P_RESULT_LIMIT);
	}
	return results;
}

/////////////////////////////////////////////////////////////////////////////////////////////
/** Visible columns in the order of the select */
function visibleSlots(q: Query): Array<i32> {
	const vis = new Array<i32>();
	for( let i=0; i<q.slotSelOrder.length; i++ ){
		const si = q.slotSelOrder[i];
		if( !q.slots[si].purge ){
			vis.push(si);
		}
	}
	return vis;
}

/** {"cols":[...],"all":[...],"fmt":[[alias,"Date"],...],"types":[...],"stats":[...],"rows":[[...],...]} */
export function writeSelect(q: Query, rows: Array<RRow>): void {
	const vis = visibleSlots(q);
	out.reset();
	out.ascii('{"cols":[');
	for (let i = 0; i < vis.length; i++) { if (i > 0) out.byte(44); out.str(q.slots[vis[i]].alias); }
	out.ascii('],"all":[');
	for (let i = 0; i < q.slots.length; i++) { if (i > 0) out.byte(44); out.str(q.slots[i].alias); }
	out.ascii('],"fmt":[');
	let first = true;
	for (let i = 0; i < vis.length; i++) {
		const s = q.slots[vis[i]];
		const dt = s.kind == S_COL ? q.tables[s.ti].cols[s.ci].dateType : (s.kind == S_FUNC ? q.funcs[s.fi].dateType : 0);
		if (dt == 0) continue;
		if (!first) out.byte(44);
		first = false;
		out.byte(91);
		out.str(s.alias);
		out.ascii(dt == 1 ? ',"Date"]' : ',"DateTime"]');
	}
	out.ascii('],"types":[');
	for (let i = 0; i < vis.length; i++) {
		if (i > 0) out.byte(44);
		const s = q.slots[vis[i]];
		out.str(s.kind == S_COL ? q.tables[s.ti].cols[s.ci].type : "");
	}
	out.byte(93);
	if (isDbg()) {
		/////////////////////////////// [possible, processed, found, returned, [rows per table]]
		let possible: f64 = 0;
		for (let t = 0; t < q.tables.length; t++) possible = t == 0 ? <f64>q.tables[t].n : possible * <f64>q.tables[t].n;
		out.ascii(',"stats":[');
		out.num(possible);
		out.byte(44);
		out.int(stProcessed);
		out.byte(44);
		out.int(stFound);
		out.byte(44);
		out.int(rows.length);
		out.ascii(",[");
		for (let t = 0; t < q.tables.length; t++) { if (t > 0) out.byte(44); out.int(q.tables[t].n); }
		out.ascii("]]");
	}
	out.ascii(',"rows":[');
	const nv = vis.length;
	const vslots = new Array<Slot>(nv);
	for (let i = 0; i < nv; i++) vslots[i] = q.slots[vis[i]];
	for (let r = 0; r < rows.length; r++) {
		if (r > 0) out.byte(44);
		bind(unchecked(rows[r]));
		out.byte(91);
		for (let i = 0; i < nv; i++) {
			if (i > 0) out.byte(44);
			readSlot(unchecked(vslots[i]), A);
			out.val(A.k, A.n, A.s);
		}
		out.byte(93);
	}
	out.ascii("]}");
}

/////////////////////////////////////////////////////////////////////////////////////////////
/** Identity key for the DELETE Set */
export function identKey(v: Val): string {
	if (v.k == K_NULL) return "z";
	if (v.k == K_NUM) return "n" + keyPart(v);
	return v.k.toString() + v.s;
}

/** Primary key values of the selected rows (table 0) */
export function bindAndRead(rr: RRow, ti: i32, ci: i32, dst: Val): void {
	bind(rr);
	const r = rr.idx[ti];
	if (r < 0) dst.setNull(); else q0Table(ti).read(ci, r, dst);
}

function q0Table(ti: i32): Table { return T[ti]; }

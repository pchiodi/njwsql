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
 *  tableSet:    ["name", [["col","type"],...], rowCount, [{row}, ...]]
 *  run:         ["select"|"selectrow", select, from, where, groupBy, having, order, limit]
 *               ["delete", from, where, order, limit]
 *               ["insert", from, [[["col", value], ...], ...]]
 *               ["update", from, where, order, limit, [["table", [["col", value], ...]], ...]]
 *               ["from", from, limit]
 *  exportTable: "name"
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { Val, numBuf, looseEq, jsGt, toStr } from "./value";
import { inBuf, ensureIn, out, JP, bytesEq } from "./io";
import { Table, DB, dbClear, dbPut } from "./table";
import { fail } from "./errors";
import { Query } from "./query";
import { execute, writeSelect, identKey, bindAndRead } from "./exec";
import {
	setDbg, perf, P_QUERY_FROM, P_QUERY_SELECT, P_QUERY_ORDER, P_QUERY_WHERE, P_QUERY_LIMIT, P_QUERY_GROUP,
	P_QUERY_HAVING, P_RESULT_UPDATE, P_RESULT_INSERT, P_RESULT_DELETE
} from "./debug";

const FROM_MAX = 6;

/////////////////////////////////////////////////////////////////////////////////////////////
export function inAlloc(n: i32): usize { return ensureIn(n); }
export function outPtr(): usize { return changetype<usize>(out.buf); }
export function outLen(): i32 { return out.len; }
export function numBufPtr(): usize { return changetype<usize>(numBuf); }

export function dbReset(): void { dbClear(); }
export function setDebug(on: i32): void { setDbg(on != 0); }

@inline function reader(len: i32): JP {
	const p = changetype<usize>(inBuf);
	return new JP(p, p + <usize>len);
}

/////////////////////////////////////////////////////////////////////////////////////////////
export function tableSet(len: i32): void {
	const jp = reader(len);
	jp.expect(91);
	const name = jp.str();
	const t = new Table(name);
	/////////////////////////////// columns
	jp.expect(44);
	jp.expect(91);
	if (!jp.eat(93)) {
		do {
			jp.expect(91);
			const cname = jp.str();
			jp.expect(44);
			const ctype = jp.str();
			jp.expect(93);
			t.addColumn(cname, ctype);
		} while (jp.eat(44));
		jp.expect(93);
	}
	/////////////////////////////// row count (pre-allocation)
	jp.expect(44);
	t.reserve(<i32>jp.num());
	/////////////////////////////// rows (objects)
	jp.expect(44);
	jp.expect(91);
	const v = new Val();
	const nc = t.cols.length;
	if (!jp.eat(93)) {
		do {
			const r = t.addRow();
			jp.expect(123);
			if (!jp.eat(125)) {
				let k = 0;
				do {
					jp.keyRange();
					let ci = -1;
					if (!jp.kEsc) {
						if (k < nc && bytesEq(jp.ks, jp.ke, unchecked(t.cols[k]).nameBytes)) ci = k;
						else {
							for (let c = 0; c < nc; c++) {
								if (bytesEq(jp.ks, jp.ke, unchecked(t.cols[c]).nameBytes)) { ci = c; break; }
							}
						}
					} else {
						const ks = jp.keyString();
						if (t.colIdx.has(ks)) ci = t.colIdx.get(ks);
					}
					if (ci >= 0) {
						jp.val(v);
						unchecked(t.cols[ci]).set(r, v);
					} else {
						jp.skip();
					}
					k++;
				} while (jp.eat(44));
				jp.expect(125);
			}
		} while (jp.eat(44));
		jp.expect(93);
	}
	t.updatePrimaryMax();
	dbPut(t);
	out.reset();
	out.ascii('{"rows":');
	out.int(t.n);
	out.ascii(',"pm":');
	out.num(t.primaryMax);
	out.byte(125);
}

/////////////////////////////////////////////////////////////////////////////////////////////
export function exportTable(len: i32): void {
	const jp = reader(len);
	const name = jp.str();
	if (!DB.has(name)) fail("export", "JS-004001", [name]);
	const t = DB.get(name);
	out.reset();
	out.ascii('{"pm":');
	out.num(t.primaryMax);
	out.ascii(',"data":[');
	const v = new Val();
	for (let r = 0; r < t.n; r++) {
		if (r > 0) out.byte(44);
		out.byte(123);
		for (let c = 0; c < t.cols.length; c++) {
			if (c > 0) out.byte(44);
			out.str(t.cols[c].name);
			out.byte(58);
			t.read(c, r, v);
			out.val(v.k, v.n, v.s);
		}
		out.byte(125);
	}
	out.ascii("]}");
}

/////////////////////////////////////////////////////////////////////////////////////////////
export function run(len: i32): void {
	const jp = reader(len);
	jp.expect(91);
	const cmd = jp.str();
	if (cmd == "select" || cmd == "selectrow") { runSelect(jp); return; }
	if (cmd == "delete") { runDelete(jp); return; }
	if (cmd == "insert") { runInsert(jp); return; }
	if (cmd == "update") { runUpdate(jp); return; }
	if (cmd == "from") { runFrom(jp); return; }
	abort("unknown command \"" + cmd + "\"");
}

@inline function nextStr(jp: JP): string | null {
	jp.expect(44);
	return jp.strOrNull();
}

function runSelect(jp: JP): void {
	const select = nextStr(jp);
	const fromStr = nextStr(jp);
	const where = nextStr(jp);
	const groupBy = nextStr(jp);
	const having = nextStr(jp);
	const order = nextStr(jp);
	const limit = nextStr(jp);
	/////////////////////////////// same order as commandSelect; a phase is recorded only if its clause is in the query
	const q = new Query();
	q.parseFrom(fromStr !== null ? fromStr : "", FROM_MAX);
	perf(P_QUERY_FROM);
	if (select !== null) q.parseSelect(select);
	perf(P_QUERY_SELECT);
	if (order !== null) { q.parseOrder(order); perf(P_QUERY_ORDER); }
	if (where !== null) { q.parseWhere(where); if (q.whereConj.length > 0) perf(P_QUERY_WHERE); }
	if (limit !== null) { q.parseLimit(limit); perf(P_QUERY_LIMIT); }
	if (groupBy !== null) { q.parseGroupBy(groupBy); if (q.groupBy.length > 0) perf(P_QUERY_GROUP); }
	if (having !== null) { q.parseHaving(having); if (q.havingConj.length > 0) perf(P_QUERY_HAVING); }
	const rows = execute(q);
	writeSelect(q, rows);
}

function runFrom(jp: JP): void {
	const fromStr = nextStr(jp);
	jp.expect(44);
	const limit = <i32>jp.num();
	const q = new Query();
	q.parseFrom(fromStr !== null ? fromStr : "", limit);
	perf(P_QUERY_FROM);
	out.reset();
	out.byte(91);
	for (let i = 0; i < q.froms.length; i++) {
		if (i > 0) out.byte(44);
		out.str(q.froms[i].name);
	}
	out.byte(93);
}

/////////////////////////////////////////////////////////////////////////////////////////////
function runDelete(jp: JP): void {
	const fromStr = nextStr(jp);
	const where = nextStr(jp);
	const order = nextStr(jp);
	const limit = nextStr(jp);
	const q = new Query();
	q.parseFrom(fromStr !== null ? fromStr : "", 1);
	perf(P_QUERY_FROM);
	const t = q.tables[0];
	if (t.primary < 0) fail("commandDelete", "JS-004031", [t.name]);
	const pkName = t.cols[t.primary].name;
	q.addSlot(q.colAliasGet(pkName, t.name), 0, 0, t.primary, -1, false);
	if (order !== null) { q.parseOrder(order); perf(P_QUERY_ORDER); }
	if (where !== null) { q.parseWhere(where); if (q.whereConj.length > 0) perf(P_QUERY_WHERE); }
	if (limit !== null) { q.parseLimit(limit); perf(P_QUERY_LIMIT); }
	const rows = execute(q);
	/////////////////////////////// keys to delete (Set, in selection order)
	const keys = new Set<string>();
	const ids = new Array<Val>();
	const v = new Val();
	for (let i = 0; i < rows.length; i++) {
		bindAndRead(rows[i], 0, t.primary, v);
		const k = identKey(v);
		if (!keys.has(k)) { keys.add(k); ids.push(v.clone()); }
	}
	const del = new StaticArray<bool>(t.n);
	let any = false;
	for (let r = 0; r < t.n; r++) {
		t.read(t.primary, r, v);
		if (keys.has(identKey(v))) { del[r] = true; any = true; }
	}
	if (any) t.deleteRows(del);
	perf(P_RESULT_DELETE);
	out.reset();
	out.ascii('{"del":{');
	out.str(t.name);
	out.ascii(":[");
	for (let i = 0; i < ids.length; i++) {
		if (i > 0) out.byte(44);
		out.val(ids[i].k, ids[i].n, ids[i].s);
	}
	out.ascii(']},"n":');
	out.int(t.n);
	out.byte(125);
}

/////////////////////////////////////////////////////////////////////////////////////////////
/** Reads a list of [["col", value], ...] of table t into column indexes and values */
function readPairs(jp: JP, t: Table, cis: Array<i32>, vals: Array<Val>): void {
	jp.expect(91);
	if (jp.eat(93)) return;
	do {
		jp.expect(91);
		const key = jp.str();
		jp.expect(44);
		const v = new Val();
		jp.val(v);
		jp.expect(93);
		if (!t.colIdx.has(key)) fail("data", "JS-004030", [key, t.name]);
		cis.push(t.colIdx.get(key));
		vals.push(v);
	} while (jp.eat(44));
	jp.expect(93);
}

/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * INSERT of one or more rows: ["insert", from, [[["col", value], ...], ...]].
 * All the keys are checked before writing (all or nothing): a primary key 0 or missing is automatic,
 * an explicit one is used if it is free (JS-004035 if it exists, also twice in the same call).
 */
function runInsert(jp: JP): void {
	const fromStr = nextStr(jp);
	const q = new Query();
	q.parseFrom(fromStr !== null ? fromStr : "", 1);
	const t = q.tables[0];
	if (t.primary < 0) fail("data", "JS-004031", [t.name]);
	/////////////////////////////// rows
	const rowCis = new Array<Array<i32>>();
	const rowVals = new Array<Array<Val>>();
	jp.expect(44);
	jp.expect(91);
	if (!jp.eat(93)) {
		do {
			const cis = new Array<i32>();
			const vals = new Array<Val>();
			readPairs(jp, t, cis, vals);
			rowCis.push(cis);
			rowVals.push(vals);
		} while (jp.eat(44));
		jp.expect(93);
	}
	/////////////////////////////// keys: explicit (> 0) or automatic
	const zero = Val.ofNum(0);
	const nr = rowCis.length;
	const explicit = new StaticArray<f64>(nr);
	let anyExplicit = false;
	for (let i = 0; i < nr; i++) {
		const cis = rowCis[i];
		for (let k = 0; k < cis.length; k++) {
			if (cis[k] == t.primary && jsGt(rowVals[i][k], zero)) { explicit[i] = rowVals[i][k].n; anyExplicit = true; }
		}
	}
	/////////////////////////////// keys already used: only when an explicit key has to be checked
	const used = new Set<string>();
	const cell = new Val();
	if (anyExplicit) {
		for (let r = 0; r < t.n; r++) { t.read(t.primary, r, cell); used.add(identKey(cell)); }
	}
	const ids = new StaticArray<f64>(nr);
	let pm = t.primaryMax;
	for (let i = 0; i < nr; i++) {
		let id = explicit[i];
		if (id > 0) {
			const key = identKey(Val.ofNum(id));
			/////////////////////////////// Duplicate primary key "#0#" in table "#1#"!
			if (used.has(key)) fail("data", "JS-004035", [toStr(Val.ofNum(id)), t.name]);
			used.add(key);
			if (id > pm) pm = id;
		} else {
			pm += 1;
			id = pm;
			if (anyExplicit) used.add(identKey(Val.ofNum(id)));
		}
		ids[i] = id;
	}
	/////////////////////////////// write (columns not given are empty)
	const empty = Val.ofStr("");
	for (let i = 0; i < nr; i++) {
		const cis = rowCis[i];
		const vals = rowVals[i];
		const r = t.addRow();
		for (let c = 0; c < t.cols.length; c++) {
			if (c == t.primary) { t.cols[c].set(r, Val.ofNum(ids[i])); continue; }
			let set = false;
			for (let k = 0; k < cis.length; k++) {
				if (cis[k] == c) { t.cols[c].set(r, vals[k]); set = true; }
			}
			if (!set) t.cols[c].set(r, empty);
		}
	}
	t.primaryMax = pm;
	if (nr > 0) t.invalidate();
	perf(P_RESULT_INSERT);
	out.reset();
	out.ascii('{"ids":[');
	for (let i = 0; i < nr; i++) {
		if (i > 0) out.byte(44);
		out.num(ids[i]);
	}
	out.ascii('],"n":');
	out.int(t.n);
	out.ascii(',"pm":');
	out.num(t.primaryMax);
	out.byte(125);
}

/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * UPDATE of the rows found by where (all the rows without where), also on more tables with joins:
 * ["update", from, where, order, limit, [["table", [["col", value], ...]], ...]].
 * The rows are found first, then written: a row found more than once by a join is written once,
 * the NULL side of a LEFT JOIN is not written. ORDER and LIMIT only with one table (JS-004036).
 */
function runUpdate(jp: JP): void {
	const fromStr = nextStr(jp);
	const where = nextStr(jp);
	const order = nextStr(jp);
	const limit = nextStr(jp);
	const q = new Query();
	q.parseFrom(fromStr !== null ? fromStr : "", FROM_MAX);
	/////////////////////////////// ORDER and LIMIT cannot be used to update more than one table!
	if (q.froms.length > 1 && (order !== null || limit !== null)) fail("commandUpdate", "JS-004036");
	/////////////////////////////// data, grouped by table
	const upTi = new Array<i32>();
	const upCis = new Array<Array<i32>>();
	const upVals = new Array<Array<Val>>();
	jp.expect(44);
	jp.expect(91);
	if (!jp.eat(93)) {
		do {
			jp.expect(91);
			const name = jp.str();
			jp.expect(44);
			/////////////////////////////// Table "#0#" not found!
			if (!q.fromTable.has(name)) fail("queryFrom", "JS-004053", [name]);
			const ti = q.fromTable.get(name);
			const t = q.tables[ti];
			if (t.primary < 0) fail("data", "JS-004031", [t.name]);
			const cis = new Array<i32>();
			const vals = new Array<Val>();
			readPairs(jp, t, cis, vals);
			jp.expect(93);
			/////////////////////////////// the primary key cannot be changed (the wrapper turns it into where)
			for (let k = 0; k < cis.length; k++) {
				if (cis[k] == t.primary) fail("data", "JS-004034", [t.cols[t.primary].name]);
			}
			upTi.push(ti);
			upCis.push(cis);
			upVals.push(vals);
			q.addSlot(q.colAliasGet(t.cols[t.primary].name, t.name), 0, ti, t.primary, -1, false);
		} while (jp.eat(44));
		jp.expect(93);
	}
	if (order !== null) { q.parseOrder(order); perf(P_QUERY_ORDER); }
	if (where !== null) { q.parseWhere(where); if (q.whereConj.length > 0) perf(P_QUERY_WHERE); }
	if (limit !== null) { q.parseLimit(limit); perf(P_QUERY_LIMIT); }
	const rows = execute(q);
	/////////////////////////////// rows to write for each table: each row once, in selection order
	const targets = new Array<Array<i32>>();
	for (let u = 0; u < upTi.length; u++) {
		const ti = upTi[u];
		const seen = new StaticArray<bool>(q.tables[ti].n);
		const list = new Array<i32>();
		for (let i = 0; i < rows.length; i++) {
			const r = unchecked(rows[i].idx[ti]);
			if (r < 0 || seen[r]) continue;
			seen[r] = true;
			list.push(r);
		}
		targets.push(list);
	}
	/////////////////////////////// write and answer {"upd": {"table": [ids], ...}}
	const cell = new Val();
	out.reset();
	out.ascii('{"upd":{');
	for (let u = 0; u < upTi.length; u++) {
		const t = q.tables[upTi[u]];
		const cis = upCis[u];
		const vals = upVals[u];
		const list = targets[u];
		if (u > 0) out.byte(44);
		out.str(t.name);
		out.ascii(":[");
		for (let i = 0; i < list.length; i++) {
			const r = list[i];
			for (let k = 0; k < cis.length; k++) t.cols[cis[k]].set(r, vals[k]);
			if (i > 0) out.byte(44);
			t.read(t.primary, r, cell);
			out.val(cell.k, cell.n, cell.s);
		}
		out.byte(93);
		if (list.length > 0) t.invalidate();
	}
	out.ascii("}}");
	perf(P_RESULT_UPDATE);
}


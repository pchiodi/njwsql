/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - Query compilation.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * The query text is parsed once and turned into structures (output slots,
 * functions, condition tree) ready for execution:
 * no eval() and no regex while scanning the rows.
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { Val, toNumber } from "./value";
import { Table, DB } from "./table";
import { fail } from "./errors";
import { Tok, tokenize, splitTopCommas, findAs, bracketsBalanced, quoteEnd, unquote, T_EOF, T_WORD, T_NUM, T_STR, T_LP, T_RP, T_COMMA, T_OP } from "./lexer";

export const ALIAS_TABLE = "__alias__";

/////////////////////////////////////////////////////////////////////////////////////////////
// Slot = column of the result row (visible, or "purge" = internal use only)
export const S_COL = 0;
export const S_FUNC = 1;

export class Slot {
	alias: string;
	kind: i32;
	ti: i32;
	ci: i32;
	fi: i32;
	purge: bool;

	constructor(alias: string, kind: i32, ti: i32, ci: i32, fi: i32, purge: bool) {
		this.alias = alias; this.kind = kind; this.ti = ti; this.ci = ci; this.fi = fi; this.purge = purge;
	}
}

/////////////////////////////////////////////////////////////////////////////////////////////
// Condition operands and function arguments
export const O_LIT = 0;
export const O_COL = 1;
export const O_FUNC = 2;
export const O_LIST = 3;

export class Operand {
	k: i32;
	v: Val = new Val();
	ti: i32 = -1;
	ci: i32 = -1;
	fi: i32 = -1;
	list: Array<Val> = [];
	text: string;

	constructor(k: i32, text: string) { this.k = k; this.text = text; }
}

/////////////////////////////////////////////////////////////////////////////////////////////
// Nodes of the condition tree
export const X_AND = 0;
export const X_OR = 1;
export const X_NOT = 2;	// not used in the tree: NOT is pushed down to the comparisons (negate)
export const X_EQ = 3;
export const X_NE = 4;
export const X_GT = 5;
export const X_GE = 6;
export const X_LT = 7;
export const X_LE = 8;
export const X_LIKE = 9;
export const X_IN = 10;

export class Expr {
	op: i32;
	a: Expr | null = null;
	b: Expr | null = null;
	l: Operand | null = null;
	r: Operand | null = null;
	not: bool = false;		// negated comparison (NOT is pushed down to the comparisons, see negate)
	isNull: bool = false;	// IS [NOT] NULL: the only comparison that is true with a NULL operand
	pat: string = "";

	constructor(op: i32) { this.op = op; }
}

/**
 * NOT pushed down to the comparisons (De Morgan): NOT (a AND b) = NOT a OR NOT b, and each comparison
 * gets the not flag. A comparison with a NULL operand is false also when negated (as in SQL), so
 * NOT (n = 9) does not find the rows where n is NULL.
 */
function negate(e: Expr): Expr {
	if (e.op == X_AND || e.op == X_OR) {
		e.op = e.op == X_AND ? X_OR : X_AND;
		e.a = negate(e.a!);
		e.b = negate(e.b!);
	} else {
		e.not = !e.not;
	}
	return e;
}

/////////////////////////////////////////////////////////////////////////////////////////////
// Select functions
export const F_CONCAT = 0;
export const F_COUNT = 1;
export const F_MAX = 2;
export const F_MIN = 3;
export const F_SUM = 4;
export const F_RAND = 5;

const F_NAMES: StaticArray<string> = ["CONCAT", "COUNT", "MAX", "MIN", "SUM", "RAND"];
const F_CFG: StaticArray<string> = ["selFuncConcat", "selFuncCount", "selFuncMax", "selFuncMin", "selFuncSum", "selFuncRand"];

export class Func {
	kind: i32;
	alias: string;
	args: Array<Operand> = [];
	agg: bool;
	dateType: i32 = 0;	// MIN / MAX of a date or dateTime column: compared as text, formatted like the column

	constructor(kind: i32, alias: string) {
		this.kind = kind;
		this.alias = alias;
		this.agg = kind == F_COUNT || kind == F_MAX || kind == F_MIN || kind == F_SUM;
	}
}

/////////////////////////////////////////////////////////////////////////////////////////////
export const J_BASE = 0;	// first table or cross join (comma)
export const J_LEFT = 1;	// LEFT JOIN ... ON
export const J_INNER = 2;	// [INNER] JOIN ... ON

export class FromT {
	table: Table;
	name: string;
	kind: i32;
	onConj: Array<Expr> = [];
	probeCi: i32 = -1;
	probe: Operand | null = null;
	minReq: i32 = 1;

	constructor(table: Table, kind: i32) { this.table = table; this.name = table.name; this.kind = kind; }
}

/////////////////////////////////////////////////////////////////////////////////////////////
const NUMERIC_TYPES: StaticArray<string> = ["primary", "int", "number"];

function isNumericType(t: string): bool {
	for (let i = 0; i < NUMERIC_TYPES.length; i++) if (NUMERIC_TYPES[i] == t) return true;
	return false;
}

function lowerLike(c: i32): i32 {
	if (c >= 65 && c <= 90) return c + 32;
	if (c >= 0xC0 && c <= 0xDE && c != 0xD7) return c + 32;
	return c;
}

export function likeLower(s: string): string {
	let res = "";
	let changed = false;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (lowerLike(c) != c) { changed = true; break; }
	}
	if (!changed) return s;
	for (let i = 0; i < s.length; i++) res += String.fromCharCode(lowerLike(s.charCodeAt(i)));
	return res;
}

/** Case-insensitive LIKE with % as wildcard (any position); \% is a literal %, \\ a literal \, _ is not a wildcard */
export function likeMatch(s: string, pat: string): bool {
	const sn = s.length, pn = pat.length;
	let si = 0, pi = 0, star = -1, mark = 0;
	while (si < sn) {
		if (pi < pn) {
			let pc = pat.charCodeAt(pi);
			if (pc == 37) { star = pi++; mark = si; continue; }
			/////////////////////////////// \% and \\: the next character is literal
			const esc = pc == 92 && pi + 1 < pn;
			if (esc) pc = pat.charCodeAt(pi + 1);
			if (pc == lowerLike(s.charCodeAt(si))) { pi += esc ? 2 : 1; si++; continue; }
		}
		if (star >= 0) { pi = star + 1; si = ++mark; continue; }
		return false;
	}
	while (pi < pn && pat.charCodeAt(pi) == 37) pi++;
	return pi == pn;
}

/////////////////////////////////////////////////////////////////////////////////////////////
export class Query {
	froms: Array<FromT> = [];
	tables: Array<Table> = [];
	fromTable: Map<string, i32> = new Map();
	fromColumn: Map<string, Array<string>> = new Map();

	slots: Array<Slot> = [];
	slotByAlias: Map<string, i32> = new Map();
	slotSelOrder: Array<i32> = [];

	funcs: Array<Func> = [];
	funcByAlias: Map<string, i32> = new Map();
	itemFuncs: Array<i32> = [];
	aggFuncs: Array<i32> = [];

	whereConj: Array<Expr> = [];
	levelConj: Array<Array<Expr>> = [];
	havingConj: Array<Expr> = [];	// HAVING: evaluated on the groups (or on the rows, without groupBy)

	groupBy: Array<i32> = [];
	implicitGroup: bool = false;

	order: Array<i32> = [];
	orderDesc: Array<bool> = [];

	limit: Array<i32> = [];

	/////////////////////////////// condition parser state
	toks: Array<Tok> = [];
	tp: i32 = 0;
	ctx: string = "queryWhere";

	/////////////////////////////////////////////////////////////////////////////////////////
	// FROM
	/////////////////////////////////////////////////////////////////////////////////////////
	fromColumnAdd(key: string, tableName: string): i32 {
		if (!this.fromColumn.has(key)) this.fromColumn.set(key, []);
		const list = this.fromColumn.get(key);
		list.push(tableName);
		return list.length;
	}

	private addFromTable(name: string, kind: i32): FromT {
		if (!DB.has(name)) fail("queryFrom", "JS-004053", [name]);
		if (this.fromTable.has(name)) fail("queryFrom", "JS-004055", [name]);
		const t = DB.get(name);
		const f = new FromT(t, kind);
		this.fromTable.set(name, this.froms.length);
		this.froms.push(f);
		this.tables.push(t);
		for (let c = 0; c < t.cols.length; c++) this.fromColumnAdd(t.cols[c].name, name);
		return f;
	}

	parseFrom(src: string, limit: i32): void {
		const s = src.trim();
		if (s.length == 0) fail("queryFrom", "JS-004050");
		this.toks = tokenize(s);
		this.tp = 0;
		while (true) {
			const itemStart = this.tok().pos;
			let t = this.tok();
			if (t.t != T_WORD) fail("queryFrom", "JS-004053", [this.segment(s, itemStart)]);
			this.tp++;
			this.addFromTable(t.s, J_BASE);
			/////////////////////////////// JOIN
			while (true) {
				t = this.tok();
				let kind = -1;
				if (t.is("LEFT")) {
					this.tp++;
					if (this.tok().is("OUTER")) this.tp++;
					if (!this.tok().is("JOIN")) fail("queryFrom", "JS-004053", [this.segment(s, itemStart)]);
					this.tp++;
					kind = J_LEFT;
				} else if (t.is("INNER")) {
					this.tp++;
					if (!this.tok().is("JOIN")) fail("queryFrom", "JS-004053", [this.segment(s, itemStart)]);
					this.tp++;
					kind = J_INNER;
				} else if (t.is("JOIN")) {
					this.tp++;
					kind = J_INNER;
				}
				if (kind < 0) break;
				const nt = this.tok();
				if (nt.t != T_WORD) fail("queryFrom", "JS-004053", [this.segment(s, itemStart)]);
				this.tp++;
				const f = this.addFromTable(nt.s, kind);
				if (this.tok().is("ON")) {
					this.tp++;
					this.ctx = "queryFrom";
					const e = this.parseOr();
					this.flatten(e, f.onConj);
				} else {
					f.kind = J_BASE;
				}
			}
			t = this.tok();
			if (t.t == T_COMMA) { this.tp++; continue; }
			if (t.t == T_EOF) break;
			fail("queryFrom", "JS-004053", [this.segment(s, itemStart)]);
		}
		if (this.froms.length > limit) fail("queryFrom", "JS-004051", [this.froms.length.toString(), limit.toString()]);
		this.toks = [];
	}

	/** Text from the start of the FROM item up to the next comma */
	private segment(s: string, start: i32): string {
		let end = s.indexOf(",", start);
		if (end < 0) end = s.length;
		return s.substring(start, end).trim();
	}

	/////////////////////////////////////////////////////////////////////////////////////////
	// Column and slot resolution
	/////////////////////////////////////////////////////////////////////////////////////////
	/** Resolves "column" or "table.column" (also function aliases) into an operand */
	resolveCol(text: string, func: string): Operand {
		const parts = text.split(".");
		const key = parts[parts.length - 1];
		let table = parts.length > 1 ? parts[parts.length - 2] : "";
		if (!this.fromColumn.has(key)) fail(func, "JS-004061", [key]);
		const list = this.fromColumn.get(key);
		if (list.length == 1) {
			if (table == "") table = list[0];
			else if (!list.includes(table)) fail(func, "JS-004064", [text, table, list.join('", "')]);
		} else {
			if (table == "") fail(func, "JS-004063", [text, list.join('", "')]);
			if (!list.includes(table)) fail(func, "JS-004064", [text, table, list.join('", "')]);
		}
		if (table == ALIAS_TABLE) {
			const o = new Operand(O_FUNC, text);
			o.fi = this.funcByAlias.get(key);
			return o;
		}
		const o = new Operand(O_COL, text);
		o.ti = this.fromTable.get(table);
		o.ci = this.tables[o.ti].colIdx.get(key);
		return o;
	}

	addSlot(alias: string, kind: i32, ti: i32, ci: i32, fi: i32, purge: bool): i32 {
		if (this.slotByAlias.has(alias)) {
			const i = this.slotByAlias.get(alias);
			if (!purge) {
				const s = this.slots[i];
				s.purge = false;
				s.kind = kind; s.ti = ti; s.ci = ci; s.fi = fi;
				if (!this.slotSelOrder.includes(i)) this.slotSelOrder.push(i);
			}
			return i;
		}
		const i = this.slots.length;
		this.slots.push(new Slot(alias, kind, ti, ci, fi, purge));
		this.slotByAlias.set(alias, i);
		if (!purge) this.slotSelOrder.push(i);
		return i;
	}

	/** Slot for a column/function operand */
	slotForOperand(alias: string, o: Operand, purge: bool): i32 {
		if (o.k == O_FUNC) return this.addSlot(alias, S_FUNC, -1, -1, o.fi, purge);
		return this.addSlot(alias, S_COL, o.ti, o.ci, -1, purge);
	}

	/** Slot for ORDER / GROUP BY: by alias first, then as a column */
	slotByNameOrCol(name: string): i32 {
		if (this.slotByAlias.has(name)) return this.slotByAlias.get(name);
		const o = this.resolveCol(name, "selectColDataTable");
		return this.slotForOperand(name, o, true);
	}

	colAliasGet(key: string, tableName: string): string {
		if (this.fromColumn.get(key).length > 1) return tableName + "." + key;
		return key;
	}

	/////////////////////////////////////////////////////////////////////////////////////////
	// SELECT
	/////////////////////////////////////////////////////////////////////////////////////////
	parseSelect(src: string): void {
		const s = src.trim();
		let items: Array<string>;
		if (s == "*") {
			items = [];
			for (let t = 0; t < this.froms.length; t++) items.push(this.froms[t].name + ".*");
		} else {
			items = splitTopCommas(s);
		}
		/////////////////////////////// expansion of "table.*"
		const list = new Array<string>();
		for (let i = 0; i < items.length; i++) {
			const it = items[i];
			if (it.endsWith(".*")) {
				const tname = it.substring(0, it.length - 2);
				if (!this.fromTable.has(tname)) fail("queryFrom", "JS-004061", [it]);
				const t = this.tables[this.fromTable.get(tname)];
				for (let c = 0; c < t.cols.length; c++) list.push(this.colAliasGet(t.cols[c].name, tname));
			} else {
				list.push(it);
			}
		}
		for (let i = 0; i < list.length; i++) this.selectItem(list[i]);
	}

	private selectItem(text: string): void {
		const asPos = findAs(text);
		const expr = asPos >= 0 ? text.substring(0, asPos).trim() : text.trim();
		const hasAlias = asPos >= 0;
		const alias = hasAlias ? text.substring(asPos + 4).trim() : expr;
		const fk = funcKind(expr);
		if (fk >= 0) {
			this.selectFunc(expr, hasAlias ? alias : "", hasAlias, fk);
			return;
		}
		const o = this.resolveCol(expr, "selectColDataTable");
		/////////////////////////////// the same alias for something else already in the select
		if (this.slotByAlias.has(alias)) {
			const s = this.slots[this.slotByAlias.get(alias)];
			const same = o.k == O_FUNC ? (s.kind == S_FUNC && s.fi == o.fi) : (s.kind == S_COL && s.ti == o.ti && s.ci == o.ci);
			if (!s.purge && !same) fail("selectColDataTable", "JS-004065", [alias]);
		}
		this.slotForOperand(alias, o, false);
	}

	private selectFunc(expr: string, alias: string, hasAlias: bool, fk: i32): void {
		if (hasAlias) {
			if (this.fromColumnAdd(alias, ALIAS_TABLE) > 1) fail("selectColDataFunc", "JS-004065", [alias]);
			/////////////////////////////// alias already used by a column of the select
			if (this.slotByAlias.has(alias) && !this.slots[this.slotByAlias.get(alias)].purge) fail("selectColDataFunc", "JS-004065", [alias]);
		}
		const f = new Func(fk, alias);
		/////////////////////////////// arguments
		const open = expr.indexOf("(");
		const close = expr.lastIndexOf(")");
		const inner = expr.substring(open + 1, close);
		const args = splitTopCommas(inner);
		for (let i = 0; i < args.length; i++) {
			const a = args[i];
			if( a=='*' && fk==F_COUNT ){
				// COUNT(*) counts every row, like COUNT(1)
				const o = new Operand(O_LIT, a);
				o.v.setNum(1);
				f.args.push(o);
			} else if (a.length >= 2 && (a.charCodeAt(0) == 34 || a.charCodeAt(0) == 39) && quoteEnd(a, 0) == a.length - 1) {
				/////////////////////////////// string "..." or '...' (with \ escapes and doubled quotes)
				const o = new Operand(O_LIT, a);
				o.v.setStr(unquote(a, 0, a.length - 1));
				f.args.push(o);
			} else if (isNumberArg(a)) {
				const o = new Operand(O_LIT, a);
				o.v.setNum(toNumber(a));
				f.args.push(o);
			} else {
				const o = this.resolveCol(a, "selectColDataTable");
				this.slotForOperand(a, o, true);
				f.args.push(o);
			}
		}
		/////////////////////////////// validation (like selFunc*Init)
		const msg = this.funcInitCheck(f, hasAlias);
		if (msg != "") fail("selectColDataFunc", "JS-004070", [F_CFG[fk], msg]);
		/////////////////////////////// registration
		const fi = this.funcs.length;
		this.funcs.push(f);
		if (hasAlias) this.funcByAlias.set(alias, fi);
		if (f.agg) this.aggFuncs.push(fi); else this.itemFuncs.push(fi);
		this.addSlot(alias, S_FUNC, -1, -1, fi, false);
	}

	private funcInitCheck(f: Func, hasAlias: bool): string {
		const n = f.args.length;
		switch (f.kind) {
			case F_CONCAT:
				if (n == 0) return "No columns/parameters found!";
				if (!hasAlias) return "Alias is required!";
				return "";
			case F_COUNT:
				if (!hasAlias) return "Alias is required!";
				if (n != 1) return "Column count must be 1!";
				return "";
			case F_MAX:
			case F_MIN:
				if (!hasAlias) return "Alias is required!";
				if (n != 1) return "Column count must be 1!";
				/////////////////////////////// date / dateTime columns: Y-m-d strings, the text order is the date order
				const o = f.args[0];
				if (o.k == O_COL && this.tables[o.ti].cols[o.ci].dateType > 0) {
					f.dateType = this.tables[o.ti].cols[o.ci].dateType;
					return '';
				}
				return this.typeCheck(f.args, 1);
			case F_SUM:
				if (n != 1) return "Column count must be 1!";
				if (!hasAlias) return "Alias is required!";
				return this.typeCheck(f.args, n);
			default:
				if (!hasAlias) return "Alias is required!";
				return "";
		}
	}

	private typeCheck(args: Array<Operand>, n: i32): string {
		for (let i = 0; i < n; i++) {
			const o = args[i];
			if (o.k == O_COL) {
				const type = this.tables[o.ti].cols[o.ci].type;
				if (!isNumericType(type)) return 'Invalid column "' + o.text + '" type ("' + type + '")!';
			} else if (o.k == O_FUNC) {
				return 'Invalid column "' + o.text + '" type ("alias")!';
			} else if (o.v.k != 1) {
				return 'Invalid column "undefined" type ("string")!';
			}
		}
		return "";
	}

	/////////////////////////////////////////////////////////////////////////////////////////
	// ORDER / GROUP BY / LIMIT
	/////////////////////////////////////////////////////////////////////////////////////////
	parseOrder(src: string): void {
		const items = splitTopCommas(src);
		for (let i = 0; i < items.length; i++) {
			const words = splitWords(items[i]);
			const name = words[0];
			let desc = false;
			if( words.length > 2 ) fail('parseOrder', 'JS-004095', [items[i]]);
			if( words.length > 1 ){
				if( words[1].toUpperCase()=='DESC' ){
					desc = true;
				} else if( words[1].toUpperCase()!='ASC' ){
					fail('parseOrder', 'JS-004095', [words[1]]);
				}
			}
			this.order.push(this.slotByNameOrCol(name));
			this.orderDesc.push(desc);
		}
	}

	parseGroupBy(src: string): void {
		const items = splitTopCommas(src);
		for (let i = 0; i < items.length; i++) this.groupBy.push(this.slotByNameOrCol(items[i]));
	}

	finishGroupBy(): void {
		if (this.groupBy.length == 0 && this.aggFuncs.length > 0) this.implicitGroup = true;
	}

	parseLimit(src: string): void {
		const items = splitTopCommas(src);
		const ti = Math.min(items.length, 2);

		if( items.length>ti ) fail('queryLimit', 'JS-004100', [src]);

		for( let i=0; i<ti; i++ ){
			const it = items[i].trim();
			const n = toNumber(it);
			const ncheck = ((i==0 && ti==1) || i==1)?1:0;
			if( n!=parseInt(it) || n<ncheck ){
				if( i==0 && ti>1) fail('queryLimit', 'JS-004102', [items[i]]);
				fail('queryLimit', 'JS-004101', [items[i]]);
			}
			this.limit.push(<i32>n);
		}
	}

	/////////////////////////////////////////////////////////////////////////////////////////
	// WHERE
	/////////////////////////////////////////////////////////////////////////////////////////
	parseWhere(src: string): void {
		const s = src.trim();
		if (s.length == 0) return;
		if (s.length <= 2) fail("queryWhere", "JS-004080", [s]);
		this.parseConditions(s, "queryWhere", this.whereConj);
	}

	/** HAVING: the same conditions as WHERE, also on the aliases of the aggregates (after the select and groupBy) */
	parseHaving(src: string): void {
		const s = src.trim();
		if (s.length == 0) return;
		if (s.length <= 2) fail("queryHaving", "JS-004085", [s]);
		this.parseConditions(s, "queryHaving", this.havingConj);
	}

	/** Parses a list of conditions (WHERE, HAVING) and splits the top-level ANDs into dst */
	private parseConditions(s: string, ctx: string, dst: Array<Expr>): void {
		if (!bracketsBalanced(s)) fail(ctx, "JS-004191");
		this.toks = tokenize(s);
		this.tp = 0;
		this.ctx = ctx;
		const e = this.parseOr();
		const t = this.tok();
		if (t.t != T_EOF) {
			if (t.t == T_RP || t.t == T_LP) fail(ctx, "JS-004191");
			fail("whereDataOperand", "JS-004083", [t.s]);
		}
		this.flatten(e, dst);
		this.toks = [];
	}

	/** Splits the top-level ANDs */
	private flatten(e: Expr, dst: Array<Expr>): void {
		if (e.op == X_AND) {
			this.flatten(e.a!, dst);
			this.flatten(e.b!, dst);
		} else {
			dst.push(e);
		}
	}

	@inline private tok(): Tok { return unchecked(this.toks[this.tp]); }

	private parseOr(): Expr {
		let e = this.parseAnd();
		while (this.tok().is("OR")) {
			this.tp++;
			const n = new Expr(X_OR);
			n.a = e;
			n.b = this.parseAnd();
			e = n;
		}
		return e;
	}

	private parseAnd(): Expr {
		let e = this.parseFactor();
		while (this.tok().is("AND")) {
			this.tp++;
			const n = new Expr(X_AND);
			n.a = e;
			n.b = this.parseFactor();
			e = n;
		}
		return e;
	}

	private parseFactor(): Expr {
		const t = this.tok();
		if (t.t == T_LP) {
			this.tp++;
			const e = this.parseOr();
			if (this.tok().t != T_RP) fail(this.ctx, "JS-004191");
			this.tp++;
			return e;
		}
		if (t.is("NOT")) {
			this.tp++;
			return negate(this.parseFactor());
		}
		return this.parsePredicate();
	}

	private parsePredicate(): Expr {
		const l = this.parseOperand();
		const t = this.tok();
		if (t.t == T_OP) {
			this.tp++;
			let op = X_EQ;
			if (t.s == "<>" || t.s == "!=") op = X_NE;
			else if (t.s == ">") op = X_GT;
			else if (t.s == ">=") op = X_GE;
			else if (t.s == "<") op = X_LT;
			else if (t.s == "<=") op = X_LE;
			const e = new Expr(op);
			e.l = l;
			e.r = this.parseOperand();
			return e;
		}
		let not = false;
		if (t.is("NOT")) {
			const nx = unchecked(this.toks[this.tp + 1]);
			if (nx.is("LIKE") || nx.is("IN")) { not = true; this.tp++; }
		}
		const k = this.tok();
		if (k.is("LIKE")) {
			this.tp++;
			const p = this.tok();
			if (p.t != T_STR) fail("reqFuncLike", "JS-004150");
			this.tp++;
			const e = new Expr(X_LIKE);
			e.l = l;
			e.not = not;
			/////////////////////////////// pattern from the source text: \% (literal %) and \\ stay escaped
			e.pat = likeLower(unquote(p.raw, 0, p.raw.length - 1, true));
			return e;
		}
		if (k.is("IN")) {
			this.tp++;
			const e = new Expr(X_IN);
			e.l = l;
			e.not = not;
			if (this.tok().t == T_LP) {
				this.tp++;
				const o = new Operand(O_LIST, "");
				while (true) {
					const it = this.tok();
					if (it.t == T_RP) { this.tp++; break; }
					if (it.t == T_COMMA) { this.tp++; continue; }
					if (it.t == T_STR) o.list.push(Val.ofStr(it.s));
					else if (it.t == T_NUM) o.list.push(Val.ofNum(it.n));
					/////////////////////////////// a word without quotes (also SELECT of a subquery)
					else if (it.t == T_WORD) fail("reqFuncIn", "JS-004153", [it.s]);
					else fail("reqFuncIn", "JS-004152");
					this.tp++;
				}
				e.r = o;
			} else {
				const r = this.parseOperand();
				if (r.k != O_COL && r.k != O_FUNC) fail("reqFuncIn", "JS-004152");
				e.r = r;
			}
			return e;
		}
		if (k.is("IS")) {
			this.tp++;
			let isNot = false;
			if (this.tok().is("NOT")) { isNot = true; this.tp++; }
			if (!this.tok().is("NULL")) fail("whereReqDataVar", "JS-004089", [this.tok().s]);
			this.tp++;
			const e = new Expr(X_EQ);
			e.l = l;
			e.r = new Operand(O_LIT, "NULL");
			e.isNull = true;
			e.not = isNot;
			return e;
		}
		if (k.t == T_EOF || k.t == T_RP || k.is("AND") || k.is("OR")) fail("whereDataRequest", "JS-004088");
		fail("whereReqDataVar", "JS-004089", [k.s]);
		return new Expr(X_EQ);
	}

	private parseOperand(): Operand {
		const t = this.tok();
		if (t.t == T_STR) {
			this.tp++;
			const o = new Operand(O_LIT, t.s);
			o.v.setStr(t.s);
			return o;
		}
		if (t.t == T_NUM) {
			this.tp++;
			const o = new Operand(O_LIT, t.s);
			o.v.setNum(t.n);
			return o;
		}
		if (t.t == T_WORD && !t.is("AND") && !t.is("OR")) {
			this.tp++;
			if (t.u == "NULL") return new Operand(O_LIT, "NULL");
			const o = this.resolveCol(t.s, "selectColDataTable");
			if (o.k == O_COL) this.addSlot(t.s, S_COL, o.ti, o.ci, -1, true);
			/////////////////////////////// an aggregate is computed after WHERE: only HAVING can use it
			if (o.k == O_FUNC && this.ctx != "queryHaving" && this.funcs[o.fi].agg) fail(this.ctx, "JS-004084", [t.s]);
			return o;
		}
		if (t.t == T_EOF) fail("whereDataRequest", "JS-004088");
		fail("whereReqDataVar", "JS-004089", [t.s]);
		return new Operand(O_LIT, "");
	}

	/////////////////////////////////////////////////////////////////////////////////////////
	// Execution plan
	/////////////////////////////////////////////////////////////////////////////////////////
	/** Lowest level at which a condition can be evaluated (table index; nT = after the functions) */
	private exprLevel(e: Expr): i32 {
		const nT = this.froms.length;
		let lv = 0;
		if (e.a !== null) lv = max(lv, this.exprLevel(e.a!));
		if (e.b !== null) lv = max(lv, this.exprLevel(e.b!));
		if (e.l !== null) lv = max(lv, opLevel(e.l!, nT));
		if (e.r !== null) lv = max(lv, opLevel(e.r!, nT));
		return lv;
	}

	plan(): void {
		const nT = this.froms.length;
		this.levelConj = [];
		for (let i = 0; i <= nT; i++) this.levelConj.push([]);
		for (let i = 0; i < this.whereConj.length; i++) {
			const e = this.whereConj[i];
			this.levelConj[this.exprLevel(e)].push(e);
		}
		/////////////////////////////// index probes (col = value)
		for (let L = 0; L < nT; L++) {
			const f = this.froms[L];
			if (f.kind != J_BASE || L == 0) {
				if (this.pickProbe(f, f.onConj, L)) continue;
			}
			if (f.kind != J_LEFT) this.pickProbe(f, this.levelConj[L], L);
		}
	}

	private pickProbe(f: FromT, conj: Array<Expr>, L: i32): bool {
		for (let i = 0; i < conj.length; i++) {
			const e = conj[i];
			/////////////////////////////// only col = value and col IS NULL (not negated: NOT pushed down, IS NOT NULL)
			if (e.op != X_EQ || e.not) continue;
			const l = e.l!, r = e.r!;
			let col: Operand | null = null;
			let other: Operand | null = null;
			if (l.k == O_COL && l.ti == L && probeable(r, L)) { col = l; other = r; }
			else if (r.k == O_COL && r.ti == L && probeable(l, L)) { col = r; other = l; }
			if (col === null) continue;
			f.probeCi = col.ci;
			f.probe = other;
			f.minReq = other!.k == O_LIT ? 2 : 1;
			return true;
		}
		return false;
	}
}

/////////////////////////////////////////////////////////////////////////////////////////////
function opLevel(o: Operand, nT: i32): i32 {
	if (o.k == O_COL) return o.ti;
	if (o.k == O_FUNC) return nT;
	return 0;
}

function probeable(o: Operand, L: i32): bool {
	if (o.k == O_LIT) return true;
	return o.k == O_COL && o.ti < L;
}

function funcKind(expr: string): i32 {
	if (!expr.endsWith(")")) return -1;
	const open = expr.indexOf("(");
	if (open <= 0) return -1;
	const name = expr.substring(0, open).trim().toUpperCase();
	for (let i = 0; i < F_NAMES.length; i++) if (F_NAMES[i] == name) return i;
	return -1;
}

function isNumberArg(a: string): bool {
	if (a.length == 0) return false;
	const c = a.charCodeAt(0);
	if (!((c >= 48 && c <= 57) || c == 45 || c == 43 || c == 46)) return false;
	return !isNaN(toNumber(a));
}

function splitWords(s: string): Array<string> {
	const res = new Array<string>();
	let i = 0;
	const n = s.length;
	while (i < n) {
		while (i < n && s.charCodeAt(i) <= 32) i++;
		const st = i;
		while (i < n && s.charCodeAt(i) > 32) i++;
		if (i > st) res.push(s.substring(st, i));
	}
	if (res.length == 0) res.push("");
	return res;
}


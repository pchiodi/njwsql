/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - Tables (column storage) and hash indexes.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { Val, K_NULL, isStringy } from "./value";
import { utf8Bytes } from "./io";

export const DT_NONE = 0;
export const DT_DATE = 1;
export const DT_DATETIME = 2;

/////////////////////////////////////////////////////////////////////////////////////////////
export class Column {
	name: string;
	type: string;
	nameBytes: StaticArray<u8>;
	numeric: bool;		// primary / int / number
	dateType: i32;
	kind: Array<u8> = [];
	num: Array<f64> = [];
	str: Array<string> = [];

	constructor(name: string, type: string) {
		this.name = name;
		this.type = type;
		this.nameBytes = utf8Bytes(name);
		this.numeric = type == "primary" || type == "int" || type == "number";
		this.dateType = type == "date" ? DT_DATE : (type == "dateTime" ? DT_DATETIME : DT_NONE);
	}

	@inline pushNull(): void { this.kind.push(K_NULL); this.num.push(0); this.str.push(""); }
	@inline set(r: i32, v: Val): void {
		unchecked(this.kind[r] = v.k);
		unchecked(this.num[r] = v.n);
		unchecked(this.str[r] = v.s);
	}
}

/////////////////////////////////////////////////////////////////////////////////////////////
/** Hash index on a column, consistent with JS loose equality */
export class HIdx {
	num: Map<f64, Array<i32>> = new Map();		// cells with a valid ToNumber (numbers, bools, numeric strings)
	str: Map<string, Array<i32>> = new Map();	// string cells
	nul: Array<i32> = [];

	constructor(col: Column, n: i32) {
		for (let r = 0; r < n; r++) {
			const k = unchecked(col.kind[r]);
			if (k == K_NULL) { this.nul.push(r); continue; }
			if (isStringy(k)) {
				const s = unchecked(col.str[r]);
				if (this.str.has(s)) this.str.get(s).push(r); else this.str.set(s, [r]);
			}
			let x = unchecked(col.num[r]);
			if (!isNaN(x)) {
				if (x == 0) x = 0; // -0 -> 0
				if (this.num.has(x)) this.num.get(x).push(r); else this.num.set(x, [r]);
			}
		}
	}
}

const EMPTY: Array<i32> = [];

/////////////////////////////////////////////////////////////////////////////////////////////
export class Table {
	name: string;
	cols: Array<Column> = [];
	colIdx: Map<string, i32> = new Map();
	n: i32 = 0;
	cap: i32 = 0;		// rows allocated in the columns (>= n)
	primary: i32 = -1;
	primaryMax: f64 = 0;
	idx: Map<i32, HIdx> = new Map();
	idxReq: Map<i32, i32> = new Map();

	constructor(name: string) { this.name = name; }

	addColumn(name: string, type: string): void {
		const ci = this.cols.length;
		this.cols.push(new Column(name, type));
		this.colIdx.set(name, ci);
		if (type == "primary") this.primary = ci;
	}

	@inline read(ci: i32, r: i32, dst: Val): void {
		const c = unchecked(this.cols[ci]);
		dst.k = unchecked(c.kind[r]);
		dst.n = unchecked(c.num[r]);
		dst.s = unchecked(c.str[r]);
	}

	/** Adds an empty row (all null) and returns its index */
	addRow(): i32 {
		if (this.n < this.cap) return this.n++;
		for (let c = 0; c < this.cols.length; c++) unchecked(this.cols[c]).pushNull();
		this.cap++;
		return this.n++;
	}

	/** Pre-allocates n empty rows (used by addRow) */
	reserve(n: i32): void {
		if (n <= this.cap) return;
		for (let c = 0; c < this.cols.length; c++) {
			const col = unchecked(this.cols[c]);
			col.kind.length = n;
			col.num.length = n;
			const str = col.str;
			for (let r = str.length; r < n; r++) str.push("");
		}
		this.cap = n;
	}

	invalidate(): void { this.idx.clear(); this.idxReq.clear(); }

	/** Recomputes primaryMax */
	updatePrimaryMax(): void {
		let m: f64 = 0;
		if (this.primary >= 0) {
			const c = this.cols[this.primary];
			for (let r = 0; r < this.n; r++) {
				const x = unchecked(c.num[r]);
				if (unchecked(c.kind[r]) != K_NULL && x > m) m = x;
			}
		}
		this.primaryMax = m;
	}

	/**
	 * Returns the column index if it is worth using.
	 * minReq: number of requests before building it (1 = immediately).
	 */
	index(ci: i32, minReq: i32): HIdx | null {
		if (this.idx.has(ci)) return this.idx.get(ci);
		let req = this.idxReq.has(ci) ? this.idxReq.get(ci) + 1 : 1;
		this.idxReq.set(ci, req);
		if (req < minReq) return null;
		const h = new HIdx(this.cols[ci], this.n);
		this.idx.set(ci, h);
		return h;
	}

	/** Candidate rows (sorted) for "column == v" */
	lookup(h: HIdx, v: Val): Array<i32> {
		if (v.k == K_NULL) return h.nul;
		let x = v.n;
		if (x == 0) x = 0;
		const numList = !isNaN(x) && h.num.has(x) ? h.num.get(x) : EMPTY;
		if (!isStringy(v.k)) return numList;
		const strList = h.str.has(v.s) ? h.str.get(v.s) : EMPTY;
		if (numList.length == 0) return strList;
		if (strList.length == 0) return numList;
		return mergeSorted(numList, strList);
	}

	/** Deletes the marked rows */
	deleteRows(del: StaticArray<bool>): void {
		let w = 0;
		for (let r = 0; r < this.n; r++) {
			if (unchecked(del[r])) continue;
			if (w != r) {
				for (let c = 0; c < this.cols.length; c++) {
					const col = unchecked(this.cols[c]);
					unchecked(col.kind[w] = col.kind[r]);
					unchecked(col.num[w] = col.num[r]);
					unchecked(col.str[w] = col.str[r]);
				}
			}
			w++;
		}
		for (let c = 0; c < this.cols.length; c++) {
			const col = unchecked(this.cols[c]);
			col.kind.length = w;
			col.num.length = w;
			col.str.length = w;
		}
		this.n = w;
		this.cap = w;
		this.invalidate();
	}
}

function mergeSorted(a: Array<i32>, b: Array<i32>): Array<i32> {
	const res = new Array<i32>(0);
	let i = 0, j = 0;
	while (i < a.length || j < b.length) {
		if (j >= b.length || (i < a.length && unchecked(a[i]) < unchecked(b[j]))) res.push(unchecked(a[i++]));
		else if (i >= a.length || unchecked(b[j]) < unchecked(a[i])) res.push(unchecked(b[j++]));
		else { res.push(unchecked(a[i])); i++; j++; }
	}
	return res;
}

/////////////////////////////////////////////////////////////////////////////////////////////
export let DB = new Map<string, Table>();
export let DBorder = new Array<string>();

export function dbClear(): void {
	DB = new Map<string, Table>();
	DBorder = new Array<string>();
}

export function dbPut(t: Table): void {
	if (!DB.has(t.name)) DBorder.push(t.name);
	DB.set(t.name, t);
}


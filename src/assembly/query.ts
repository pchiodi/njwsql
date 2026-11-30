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
 * Every parse... function records its debug phase, only when its clause is in the query.
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { Val, K_NUM, isWhiteSpace, isNumericLiteral, toNumber } from './value';
import { Table, DB } from './table';
import { fail } from './errors';
import { debugPhase, P_QUERY_FROM, P_QUERY_SELECT, P_QUERY_ORDER, P_QUERY_WHERE, P_QUERY_LIMIT, P_QUERY_GROUP, P_QUERY_HAVING } from './debug';
import { Tok, tokenize, splitTopCommas, findAs, bracketsBalanced, quoteEnd, unquote, T_EOF, T_WORD, T_NUM, T_STR, T_LP, T_RP, T_COMMA, T_OP } from './lexer';
/////////////////////////////////////////////////////////////////////////////////////////////
/** Pseudo table of the function aliases in Query.fromColumn: "COUNT(*) AS n" is the column n of this table */
export const ALIAS_TABLE = '__alias__';
/////////////////////////////////////////////////////////////////////////////////////////////
/** Kinds of slot (S = slot): a column of a table, or a function of the select */
export const S_COL =	0;
export const S_FUNC =	1;
/////////////////////////////////////////////////////////////////////////////////////////////
/** Kinds of operand (O = operand) */
export const O_LIT =	0;	// literal value (string, number, NULL)
export const O_COL =	1;	// column of a table
export const O_FUNC =	2;	// function of the select, by its alias
export const O_LIST =	3;	// list of values of IN (...)
/////////////////////////////////////////////////////////////////////////////////////////////
/** Kinds of node of the condition tree (X = expression) */
export const X_AND =	0;
export const X_OR =		1;
export const X_EQ =		2;	// =, also IS NULL (Expr.isNull)
export const X_NE =		3;	// <> !=
export const X_GT =		4;	// >
export const X_GE =		5;	// >=
export const X_LT =		6;	// <
export const X_LE =		7;	// <=
export const X_LIKE =	8;
export const X_IN =		9;
/////////////////////////////////////////////////////////////////////////////////////////////
/** Functions of the select (F = function) */
export const F_CONCAT =	0;
export const F_COUNT =	1;
export const F_MAX =	2;
export const F_MIN =	3;
export const F_SUM =	4;
export const F_RAND =	5;
/////////////////////////////////////////////////////////////////////////////////////////////
/** Names of the functions, in the order of the F_... constants */
const F_NAMES:StaticArray<string> = ['CONCAT', 'COUNT', 'MAX', 'MIN', 'SUM', 'RAND'];
/////////////////////////////////////////////////////////////////////////////////////////////
/** Kinds of join (J = join) */
export const J_BASE =	0;	// first table, or cross join (comma, JOIN without ON)
export const J_LEFT =	1;	// LEFT [OUTER] JOIN ... ON
export const J_INNER =	2;	// [INNER] JOIN ... ON
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Slot: a column of the result row, visible (select) or internal ("purge": used only by order and groupBy).
*/
export class Slot{
	/////////////////////////////////////////////////////////////////////////////////////////////
	alias:string;	// name in the result (for the internal slots: the text of the column)
	kind:i32;		// S_COL, S_FUNC
	ti:i32;			// S_COL: index of the table in from
	ci:i32;			// S_COL: index of the column in the table
	fi:i32;			// S_FUNC: index of the function in Query.funcs
	purge:bool;		// internal, not in the result
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Creates a slot.
	 * @param alias
	 * @param kind S_COL, S_FUNC
	 * @param ti
	 * @param ci
	 * @param fi
	 * @param purge
	*/
	constructor( alias:string, kind:i32, ti:i32, ci:i32, fi:i32, purge:bool ){
		///////////////////////////////
		this.alias = alias;
		this.kind = kind;
		this.ti = ti;
		this.ci = ci;
		this.fi = fi;
		this.purge = purge;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Operand of a condition or argument of a function: a literal, a column, a function alias or a list.
*/
export class Operand{
	/////////////////////////////////////////////////////////////////////////////////////////////
	k:i32;					// O_LIT, O_COL, O_FUNC, O_LIST
	v:Val = new Val();		// O_LIT: the value
	ti:i32 = -1;			// O_COL: index of the table in from
	ci:i32 = -1;			// O_COL: index of the column in the table
	fi:i32 = -1;			// O_FUNC: index of the function in Query.funcs
	list:Array<Val> = [];	// O_LIST: the values
	text:string;			// source text (for the error messages)
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Creates an operand.
	 * @param k O_LIT, O_COL, O_FUNC, O_LIST
	 * @param text source text
	*/
	constructor( k:i32, text:string ){
		///////////////////////////////
		this.k = k;
		this.text = text;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Node of the condition tree: AND / OR (a, b) or a comparison (l, r).
*/
export class Expr{
	/////////////////////////////////////////////////////////////////////////////////////////////
	op:i32;						// X_...
	a:Expr | null = null;		// AND / OR: left condition
	b:Expr | null = null;		// AND / OR: right condition
	l:Operand | null = null;	// comparison: left operand
	r:Operand | null = null;	// comparison: right operand (O_LIST for IN (...))
	not:bool = false;			// negated comparison (NOT is pushed down to the comparisons, see negate)
	isNull:bool = false;		// IS [NOT] NULL: the only comparison that is true with a NULL operand
	pat:string = '';			// LIKE: lower-case pattern
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Creates a node.
	 * @param op X_...
	*/
	constructor( op:i32 ){
		///////////////////////////////
		this.op = op;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Function of the select.
*/
export class Func{
	/////////////////////////////////////////////////////////////////////////////////////////////
	kind:i32;						// F_...
	alias:string;
	args:Array<Operand> = [];
	agg:bool;						// aggregate (COUNT, MAX, MIN, SUM): computed on the groups
	dateType:i32 = 0;				// MIN / MAX of a date or dateTime column: compared as text, formatted like the column
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Creates a function.
	 * @param kind F_...
	 * @param alias
	*/
	constructor( kind:i32, alias:string ){
		///////////////////////////////
		this.kind = kind;
		this.alias = alias;
		this.agg = kind==F_COUNT || kind==F_MAX || kind==F_MIN || kind==F_SUM;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Table of the from, with its join and the index probe chosen by the plan.
*/
export class FromItem{
	/////////////////////////////////////////////////////////////////////////////////////////////
	table:Table;
	name:string;
	kind:i32;						// J_BASE, J_LEFT, J_INNER
	onConj:Array<Expr> = [];		// conditions of ON, joined by AND (conjuncts)
	probeCi:i32 = -1;				// index probe: column of this table...
	probe:Operand | null = null;	// ...and the value to look up (a literal or a column of a previous table)
	minReq:i32 = 1;					// requests before building the index (see Table.indexGet)
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Creates an item of the from.
	 * @param table
	 * @param kind J_BASE, J_LEFT, J_INNER
	*/
	constructor( table:Table, kind:i32 ){
		///////////////////////////////
		this.table = table;
		this.name = table.name;
		this.kind = kind;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * NOT pushed down to the comparisons (De Morgan): NOT (a AND b) = NOT a OR NOT b, and each comparison
 * gets the not flag. A comparison with a NULL operand is false also when negated (as in SQL), so
 * NOT (n = 9) does not find the rows where n is NULL.
 * @param e
 * @return
*/
function negate( e:Expr ):Expr{
	///////////////////////////////
	if( e.op==X_AND || e.op==X_OR ){
		e.op = e.op==X_AND ? X_OR : X_AND;
		e.a = negate(e.a!);
		e.b = negate(e.b!);
	} else {
		e.not = !e.not;
	}
	///////////////////////////////
	return e;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Lower case for LIKE: A-Z and the Latin-1 letters À-Þ (except ×).
 * @param c character code
 * @return
*/
function likeLowerChar( c:i32 ):i32{
	///////////////////////////////
	if( c>=65 && c<=90 ){
		return c + 32;
	}
	if( c>=0xC0 && c<=0xDE && c!=0xD7 ){
		return c + 32;
	}
	///////////////////////////////
	return c;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Lower case of a LIKE pattern (see likeLowerChar).
 * @param s
 * @return
*/
function likeLower( s:string ):string{
	///////////////////////////////
	let changed = false;
	for( let i=0, ti=s.length; i<ti; i++ ){
		const c = s.charCodeAt(i);
		if( likeLowerChar(c)!=c ){
			changed = true;
			break;
		}
	}
	if( !changed ){
		return s;
	}
	///////////////////////////////
	let res = '';
	for( let i=0, ti=s.length; i<ti; i++ ){
		res += String.fromCharCode(likeLowerChar(s.charCodeAt(i)));
	}
	///////////////////////////////
	return res;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Case-insensitive LIKE with % as wildcard (any position); \% is a literal %, \\ a literal \, _ is not a wildcard.
 * @param s text
 * @param pat lower-case pattern (likeLower)
 * @return
*/
export function likeMatch( s:string, pat:string ):bool{
	///////////////////////////////
	const sn = s.length;
	const pn = pat.length;
	let si = 0;
	let pi = 0;
	let star = -1;		// position of the last % in the pattern
	let mark = 0;		// position in the text where that % started
	while( si<sn ){
		if( pi<pn ){
			let pc = pat.charCodeAt(pi);
			if( pc==37 ){
				star = pi++;
				mark = si;
				continue;
			}
			/////////////////////////////// \% and \\: the next character is literal
			const esc = pc==92 && pi + 1<pn;
			if( esc ){
				pc = pat.charCodeAt(pi + 1);
			}
			if( pc==likeLowerChar(s.charCodeAt(si)) ){
				pi += esc ? 2 : 1;
				si++;
				continue;
			}
		}
		/////////////////////////////// mismatch: the last % takes one more character, or no match
		if( star>=0 ){
			pi = star + 1;
			si = ++mark;
			continue;
		}
		return false;
	}
	/////////////////////////////// only % left in the pattern
	while( pi<pn && pat.charCodeAt(pi)==37 ){
		pi++;
	}
	///////////////////////////////
	return pi==pn;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * A compiled query: tables, slots, functions, conditions, groups, order and limit.
*/
export class Query{
	/////////////////////////////////////////////////////////////////////////////////////////////
	froms:Array<FromItem> = [];							// tables of from, in order
	tables:Array<Table> = [];							// the same tables (froms[i].table)
	fromTable:Map<string, i32> = new Map();				// table name -> index in froms
	fromColumn:Map<string, Array<string>> = new Map();	// column name -> tables that have it (ALIAS_TABLE: function aliases)
	slots:Array<Slot> = [];								// visible and internal slots
	slotByAlias:Map<string, i32> = new Map();			// alias -> index in slots
	slotSelOrder:Array<i32> = [];						// visible slots, in the order of the select
	funcs:Array<Func> = [];								// functions of the select
	funcByAlias:Map<string, i32> = new Map();			// alias -> index in funcs
	rowFuncs:Array<i32> = [];							// functions computed on every row (CONCAT, RAND)
	aggFuncs:Array<i32> = [];							// aggregates (COUNT, MAX, MIN, SUM)
	whereConj:Array<Expr> = [];							// conditions of where, joined by AND (conjuncts)
	levelConj:Array<Array<Expr>> = [];					// whereConj by the level where they are evaluated (see plan)
	havingConj:Array<Expr> = [];						// conditions of having, evaluated on the groups
	groupBy:Array<i32> = [];							// slots of groupBy
	implicitGroup:bool = false;							// aggregates without groupBy: one group of all the rows
	order:Array<i32> = [];								// slots of order
	orderDesc:Array<bool> = [];							// DESC of each slot of order
	limit:Array<i32> = [];								// [count] or [offset, count]
	toks:Array<Tok> = [];								// parser state: the tokens...
	tp:i32 = 0;											// ...and the position
	inHaving:bool = false;								// parsing having: the aggregates can be used
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Current token.
	 * @return
	*/
	@inline
	private tok():Tok{
		///////////////////////////////
		return unchecked(this.toks[this.tp]);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////




	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Registers a column name for a table (or for ALIAS_TABLE) and returns how many tables have it.
	 * @param key column name
	 * @param tableName
	 * @return
	*/
	fromColumnAdd( key:string, tableName:string ):i32{
		///////////////////////////////
		if( !this.fromColumn.has(key) ){
			this.fromColumn.set(key, []);
		}
		const list = this.fromColumn.get(key);
		list.push(tableName);
		///////////////////////////////
		return list.length;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Adds a table to the from.
	 * @param name
	 * @param kind J_BASE, J_LEFT, J_INNER
	 * @return
	*/
	private addFromTable( name:string, kind:i32 ):FromItem{
		///////////////////////////////
		if( !DB.has(name) ){
			/////////////////////////////// Table "#0#" not found!
			fail('addFromTable', 'JS-004053', [name]);
		}
		if( this.fromTable.has(name) ){
			/////////////////////////////// Table "#0#" appears twice in FROM!
			fail('addFromTable', 'JS-004055', [name]);
		}
		///////////////////////////////
		const t = DB.get(name);
		const f = new FromItem(t, kind);
		this.fromTable.set(name, this.froms.length);
		this.froms.push(f);
		this.tables.push(t);
		for( let c=0, tc=t.cols.length; c<tc; c++ ){
			this.fromColumnAdd(t.cols[c].name, name);
		}
		///////////////////////////////
		return f;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * FROM: "a, b", "a [INNER] JOIN b ON ...", "a LEFT [OUTER] JOIN b ON ...".
	 * @param src
	 * @param limit highest number of tables
	*/
	parseFrom( src:string | null, limit:i32 ):void{
		///////////////////////////////
		const s = src!==null ? src.trim() : '';
		if( s.length==0 ){
			/////////////////////////////// FROM clause not found!
			fail('parseFrom', 'JS-004050');
		}
		this.toks = tokenize(s);
		this.tp = 0;
		while( true ){
			/////////////////////////////// first table of an item
			const itemStart = this.tok().pos;
			let t = this.tok();
			if( t.t!=T_WORD ){
				/////////////////////////////// Table "#0#" not found!
				fail('parseFrom', 'JS-004053', [this.segment(s, itemStart)]);
			}
			this.tp++;
			this.addFromTable(t.s, J_BASE);
			/////////////////////////////// joins
			while( true ){
				t = this.tok();
				let kind = -1;
				if( t.is('LEFT') ){
					this.tp++;
					if( this.tok().is('OUTER') ){
						this.tp++;
					}
					if( !this.tok().is('JOIN') ){
						fail('parseFrom', 'JS-004053', [this.segment(s, itemStart)]);
					}
					this.tp++;
					kind = J_LEFT;
				} else if( t.is('INNER') ){
					this.tp++;
					if( !this.tok().is('JOIN') ){
						fail('parseFrom', 'JS-004053', [this.segment(s, itemStart)]);
					}
					this.tp++;
					kind = J_INNER;
				} else if( t.is('JOIN') ){
					this.tp++;
					kind = J_INNER;
				}
				if( kind<0 ){
					break;
				}
				const nt = this.tok();
				if( nt.t!=T_WORD ){
					fail('parseFrom', 'JS-004053', [this.segment(s, itemStart)]);
				}
				this.tp++;
				const f = this.addFromTable(nt.s, kind);
				if( this.tok().is('ON') ){
					this.tp++;
					this.inHaving = false;
					this.flatten(this.parseOr(), f.onConj);
				} else if( kind==J_LEFT ){
					/////////////////////////////// LEFT JOIN of table "#0#" needs an ON condition!
					fail('parseFrom', 'JS-004056', [nt.s]);
				} else {
					/////////////////////////////// JOIN without ON: cross join (as in MySQL)
					f.kind = J_BASE;
				}
			}
			/////////////////////////////// next item, or the end
			t = this.tok();
			if( t.t==T_COMMA ){
				this.tp++;
				continue;
			}
			if( t.t==T_EOF ){
				break;
			}
			fail('parseFrom', 'JS-004053', [this.segment(s, itemStart)]);
		}
		if( this.froms.length>limit ){
			/////////////////////////////// Too many tables selected: #0# (limit #1#)!
			fail('parseFrom', 'JS-004051', [this.froms.length.toString(), limit.toString()]);
		}
		this.toks = [];
		///////////////////////////////
		debugPhase(P_QUERY_FROM);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Text from the start of a from item up to the next comma (for the error messages).
	 * @param s
	 * @param start
	 * @return
	*/
	private segment( s:string, start:i32 ):string{
		///////////////////////////////
		let end = s.indexOf(',', start);
		if( end<0 ){
			end = s.length;
		}
		///////////////////////////////
		return s.substring(start, end).trim();
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////




	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Resolves "column" or "table.column" (also a function alias) into an operand.
	 * @param text
	 * @return
	*/
	resolveCol( text:string ):Operand{
		///////////////////////////////
		const parts = text.split('.');
		const key = parts[parts.length - 1];
		if( parts.length>2 || !this.fromColumn.has(key) ){
			/////////////////////////////// Column "#0#" not found in any table!
			fail('resolveCol', 'JS-004061', [parts.length>2 ? text : key]);
		}
		let table = parts.length>1 ? parts[0] : '';
		const list = this.fromColumn.get(key);
		if( list.length==1 ){
			if( table=='' ){
				table = list[0];
			} else if( !list.includes(table) ){
				/////////////////////////////// Column "#0#" has a wrong table name "#1#"! Valid names: "#2#".
				fail('resolveCol', 'JS-004064', [text, table, list.join('", "')]);
			}
		} else {
			if( table=='' ){
				/////////////////////////////// Column "#0#" needs the table name: the name is ambiguous between "#1#".
				fail('resolveCol', 'JS-004063', [text, list.join('", "')]);
			}
			if( !list.includes(table) ){
				fail('resolveCol', 'JS-004064', [text, table, list.join('", "')]);
			}
		}
		/////////////////////////////// function alias
		if( table==ALIAS_TABLE ){
			const o = new Operand(O_FUNC, text);
			o.fi = this.funcByAlias.get(key);
			return o;
		}
		/////////////////////////////// column of a table
		const o = new Operand(O_COL, text);
		o.ti = this.fromTable.get(table);
		o.ci = this.tables[o.ti].colIdx.get(key);
		///////////////////////////////
		return o;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Column of a condition (where, having): a column of the tables or a function alias (resolveCol),
	 * or else the alias of a column of the select ("title AS t": t).
	 * @param name
	 * @return
	*/
	private resolveCondCol( name:string ):Operand{
		///////////////////////////////
		if( name.indexOf('.')<0 && !this.fromColumn.has(name) && this.slotByAlias.has(name) ){
			const s = this.slots[this.slotByAlias.get(name)];
			if( s.kind==S_COL && !s.purge ){
				const o = new Operand(O_COL, name);
				o.ti = s.ti;
				o.ci = s.ci;
				return o;
			}
		}
		///////////////////////////////
		return this.resolveCol(name);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Adds a slot, or returns the slot with the same alias (a visible slot replaces an internal one).
	 * @param alias
	 * @param kind S_COL, S_FUNC
	 * @param ti
	 * @param ci
	 * @param fi
	 * @param purge internal
	 * @return index in slots
	*/
	addSlot( alias:string, kind:i32, ti:i32, ci:i32, fi:i32, purge:bool ):i32{
		///////////////////////////////
		if( this.slotByAlias.has(alias) ){
			const i = this.slotByAlias.get(alias);
			if( !purge ){
				const s = this.slots[i];
				s.purge = false;
				s.kind = kind;
				s.ti = ti;
				s.ci = ci;
				s.fi = fi;
				if( !this.slotSelOrder.includes(i) ){
					this.slotSelOrder.push(i);
				}
			}
			return i;
		}
		///////////////////////////////
		const i = this.slots.length;
		this.slots.push(new Slot(alias, kind, ti, ci, fi, purge));
		this.slotByAlias.set(alias, i);
		if( !purge ){
			this.slotSelOrder.push(i);
		}
		///////////////////////////////
		return i;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Slot for a column or function operand.
	 * @param alias
	 * @param o
	 * @param purge internal
	 * @return index in slots
	*/
	slotForOperand( alias:string, o:Operand, purge:bool ):i32{
		///////////////////////////////
		if( o.k==O_FUNC ){
			return this.addSlot(alias, S_FUNC, -1, -1, o.fi, purge);
		}
		///////////////////////////////
		return this.addSlot(alias, S_COL, o.ti, o.ci, -1, purge);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Slot for order and groupBy: by alias first, then as a column (internal slot).
	 * @param name
	 * @return index in slots
	*/
	slotByNameOrCol( name:string ):i32{
		///////////////////////////////
		if( this.slotByAlias.has(name) ){
			return this.slotByAlias.get(name);
		}
		///////////////////////////////
		return this.slotForOperand(name, this.resolveCol(name), true);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Name of a column in the result: "table.column" when more tables of the from have that column.
	 * @param key column name
	 * @param tableName
	 * @return
	*/
	columnAlias( key:string, tableName:string ):string{
		///////////////////////////////
		if( this.fromColumn.get(key).length>1 ){
			return tableName + '.' + key;
		}
		///////////////////////////////
		return key;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////




	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * SELECT: "*", "table.*", columns, functions, "... AS alias".
	 * @param src
	*/
	parseSelect( src:string | null ):void{
		///////////////////////////////
		if( src===null ){
			return;
		}
		const s = src.trim();
		let items:Array<string>;
		if( s=='*' ){
			items = [];
			for( let t=0, tt=this.froms.length; t<tt; t++ ){
				items.push(this.froms[t].name + '.*');
			}
		} else {
			items = splitTopCommas(s);
		}
		/////////////////////////////// expansion of "table.*"
		const list = new Array<string>();
		for( let i=0, ti=items.length; i<ti; i++ ){
			const it = items[i];
			if( it.endsWith('.*') ){
				const tname = it.substring(0, it.length - 2);
				if( !this.fromTable.has(tname) ){
					/////////////////////////////// Column "#0#" not found in any table!
					fail('parseSelect', 'JS-004061', [it]);
				}
				const t = this.tables[this.fromTable.get(tname)];
				for( let c=0, tc=t.cols.length; c<tc; c++ ){
					list.push(this.columnAlias(t.cols[c].name, tname));
				}
			} else {
				list.push(it);
			}
		}
		for( let i=0, ti=list.length; i<ti; i++ ){
			this.selectItem(list[i]);
		}
		///////////////////////////////
		debugPhase(P_QUERY_SELECT);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * An item of the select: a column or a function, with or without " AS alias".
	 * @param text
	*/
	private selectItem( text:string ):void{
		///////////////////////////////
		const asPos = findAs(text);
		const expr = asPos>=0 ? text.substring(0, asPos).trim() : text.trim();
		const alias = asPos>=0 ? text.substring(asPos + 4).trim() : expr;
		const fk = funcKind(expr);
		if( fk>=0 ){
			this.selectFunc(expr, asPos>=0 ? alias : '', fk);
			return;
		}
		/////////////////////////////// a column: the same alias for something else already in the select
		const o = this.resolveCol(expr);
		if( this.slotByAlias.has(alias) ){
			const s = this.slots[this.slotByAlias.get(alias)];
			const same = o.k==O_FUNC ? (s.kind==S_FUNC && s.fi==o.fi) : (s.kind==S_COL && s.ti==o.ti && s.ci==o.ci);
			if( !s.purge && !same ){
				/////////////////////////////// Duplicate select alias "#0#"!
				fail('selectItem', 'JS-004065', [alias]);
			}
		}
		///////////////////////////////
		this.slotForOperand(alias, o, false);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * A function of the select: "NAME(arguments)", alias required.
	 * @param expr
	 * @param alias '' if missing
	 * @param fk F_...
	*/
	private selectFunc( expr:string, alias:string, fk:i32 ):void{
		///////////////////////////////
		if( alias!='' ){
			/////////////////////////////// Duplicate select alias "#0#"! (of another function, or of a column of the select)
			if( this.fromColumnAdd(alias, ALIAS_TABLE)>1 ){
				fail('selectFunc', 'JS-004065', [alias]);
			}
			if( this.slotByAlias.has(alias) && !this.slots[this.slotByAlias.get(alias)].purge ){
				fail('selectFunc', 'JS-004065', [alias]);
			}
		}
		const f = new Func(fk, alias);
		/////////////////////////////// arguments: *, strings, numbers, columns
		const inner = expr.substring(expr.indexOf('(') + 1, expr.lastIndexOf(')'));
		const args = splitTopCommas(inner);
		for( let i=0, ti=args.length; i<ti; i++ ){
			const a = args[i];
			if( a=='*' && fk==F_COUNT ){
				/////////////////////////////// COUNT(*) counts every row, like COUNT(1)
				const o = new Operand(O_LIT, a);
				o.v.setNum(1);
				f.args.push(o);
			} else if( a.length>=2 && (a.charCodeAt(0)==34 || a.charCodeAt(0)==39) && quoteEnd(a, 0)==a.length - 1 ){
				/////////////////////////////// string "..." or '...' (with \ escapes and doubled quotes)
				const o = new Operand(O_LIT, a);
				o.v.setStr(unquote(a, 0, a.length - 1));
				f.args.push(o);
			} else if( isNumericLiteral(a) ){
				/////////////////////////////// number, written as in where
				const o = new Operand(O_LIT, a);
				o.v.setNum(toNumber(a));
				f.args.push(o);
			} else {
				f.args.push(this.resolveCol(a));
			}
		}
		/////////////////////////////// Error in select function "#0#": #1#
		const msg = this.funcCheck(f);
		if( msg!='' ){
			fail('selectFunc', 'JS-004070', [F_NAMES[fk], msg]);
		}
		/////////////////////////////// registration
		const fi = this.funcs.length;
		this.funcs.push(f);
		this.funcByAlias.set(alias, fi);
		if( f.agg ){
			this.aggFuncs.push(fi);
		} else {
			this.rowFuncs.push(fi);
		}
		this.addSlot(alias, S_FUNC, -1, -1, fi, false);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Checks alias and arguments of a function.
	 * @param f
	 * @return the error, '' if valid
	*/
	private funcCheck( f:Func ):string{
		///////////////////////////////
		const n = f.args.length;
		if( f.alias=='' ){
			return 'Alias is required!';
		}
		///////////////////////////////
		switch( f.kind ){
			case F_CONCAT:
				return n==0 ? 'No columns/parameters found!' : '';
			case F_COUNT:
				return n!=1 ? 'Column count must be 1!' : '';
			case F_MAX:
			case F_MIN: {
				if( n!=1 ){
					return 'Column count must be 1!';
				}
				/////////////////////////////// date / dateTime columns: Y-m-d strings, the text order is the date order
				const o = f.args[0];
				if( o.k==O_COL && this.tables[o.ti].cols[o.ci].dateType>0 ){
					f.dateType = this.tables[o.ti].cols[o.ci].dateType;
					return '';
				}
				return this.funcNumericArg(o);
			}
			case F_SUM:
				return n!=1 ? 'Column count must be 1!' : this.funcNumericArg(f.args[0]);
			case F_RAND:
				return n!=0 ? 'No arguments allowed!' : '';
		}
		///////////////////////////////
		return '';
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Checks a numeric argument (SUM, MIN, MAX): a numeric column or a number.
	 * @param o
	 * @return the error, '' if valid
	*/
	private funcNumericArg( o:Operand ):string{
		///////////////////////////////
		if( o.k==O_COL ){
			const col = this.tables[o.ti].cols[o.ci];
			if( !col.numeric ){
				return 'Invalid column "' + o.text + '" type ("' + col.type + '")!';
			}
		} else if( o.k==O_FUNC ){
			return 'Invalid column "' + o.text + '" type ("alias")!';
		} else if( o.v.k!=K_NUM ){
			return 'Invalid value ' + o.text + ': a number is required!';
		}
		///////////////////////////////
		return '';
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////




	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * ORDER: "column [ASC|DESC], ...", by alias or column.
	 * @param src
	*/
	parseOrder( src:string | null ):void{
		///////////////////////////////
		if( src===null ){
			return;
		}
		const items = splitTopCommas(src);
		for( let i=0, ti=items.length; i<ti; i++ ){
			const words = splitWords(items[i]);
			if( words.length>2 ){
				/////////////////////////////// Invalid order value "#0#"!
				fail('parseOrder', 'JS-004095', [items[i]]);
			}
			let desc = false;
			if( words.length>1 ){
				const dir = words[1].toUpperCase();
				if( dir=='DESC' ){
					desc = true;
				} else if( dir!='ASC' ){
					fail('parseOrder', 'JS-004095', [words[1]]);
				}
			}
			this.order.push(this.slotByNameOrCol(words[0]));
			this.orderDesc.push(desc);
		}
		///////////////////////////////
		if( this.order.length>0 ){
			debugPhase(P_QUERY_ORDER);
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * GROUP BY: "column, ...", by alias or column.
	 * @param src
	*/
	parseGroupBy( src:string | null ):void{
		///////////////////////////////
		if( src===null ){
			return;
		}
		const items = splitTopCommas(src);
		for( let i=0, ti=items.length; i<ti; i++ ){
			const si = this.slotByNameOrCol(items[i]);
			const s = this.slots[si];
			if( s.kind==S_FUNC && this.funcs[s.fi].agg ){
				/////////////////////////////// Aggregate "#0#" cannot be used in GROUP BY! (it is computed on the groups)
				fail('parseGroupBy', 'JS-004096', [items[i]]);
			}
			this.groupBy.push(si);
		}
		///////////////////////////////
		if( this.groupBy.length>0 ){
			debugPhase(P_QUERY_GROUP);
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * After the parsing: aggregates without groupBy make one group of all the rows.
	*/
	groupByFinish():void{
		///////////////////////////////
		if( this.groupBy.length==0 && this.aggFuncs.length>0 ){
			this.implicitGroup = true;
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * LIMIT: "count" or "offset, count", digits only; the count is at least 1, the offset can be 0.
	 * @param src
	*/
	parseLimit( src:string | null ):void{
		///////////////////////////////
		if( src===null ){
			return;
		}
		const items = splitTopCommas(src);
		if( items.length>2 ){
			/////////////////////////////// Limit "#0#" can have at most two arguments separated by a comma!
			fail('parseLimit', 'JS-004100', [src]);
		}
		for( let i=0, ti=items.length; i<ti; i++ ){
			const n = digitsValue(items[i]);
			const isOffset = ti==2 && i==0;
			const lowest = isOffset ? 0 : 1;
			if( n<lowest ){
				if( isOffset ){
					/////////////////////////////// Limit offset "#0#" must be a positive integer or 0!
					fail('parseLimit', 'JS-004102', [items[i]]);
				}
				/////////////////////////////// Limit count "#0#" must be a positive integer!
				fail('parseLimit', 'JS-004101', [items[i]]);
			}
			this.limit.push(n);
		}
		///////////////////////////////
		if( this.limit.length>0 ){
			debugPhase(P_QUERY_LIMIT);
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////




	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * WHERE: conditions on the rows.
	 * @param src
	*/
	parseWhere( src:string | null ):void{
		///////////////////////////////
		if( src===null ){
			return;
		}
		const s = src.trim();
		if( s.length==0 ){
			return;
		}
		if( s.length<=2 ){
			/////////////////////////////// WHERE clause "#0#" is too short!
			fail('parseWhere', 'JS-004080', [s]);
		}
		this.parseConditions(s, false, this.whereConj);
		///////////////////////////////
		debugPhase(P_QUERY_WHERE);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * HAVING: the same conditions as where, on the groups; also on the aliases of the aggregates.
	 * @param src
	*/
	parseHaving( src:string | null ):void{
		///////////////////////////////
		if( src===null ){
			return;
		}
		const s = src.trim();
		if( s.length==0 ){
			return;
		}
		if( s.length<=2 ){
			/////////////////////////////// HAVING clause "#0#" is too short!
			fail('parseHaving', 'JS-004085', [s]);
		}
		this.parseConditions(s, true, this.havingConj);
		///////////////////////////////
		debugPhase(P_QUERY_HAVING);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Parses a list of conditions (where, having) and splits the top-level ANDs into dst.
	 * @param s
	 * @param having the aggregates can be used
	 * @param dst
	*/
	private parseConditions( s:string, having:bool, dst:Array<Expr> ):void{
		///////////////////////////////
		if( !bracketsBalanced(s) ){
			/////////////////////////////// Unbalanced brackets!
			fail('parseConditions', 'JS-004191');
		}
		this.toks = tokenize(s);
		this.tp = 0;
		this.inHaving = having;
		const e = this.parseOr();
		/////////////////////////////// something left after the conditions
		const t = this.tok();
		if( t.t!=T_EOF ){
			if( t.t==T_RP || t.t==T_LP ){
				fail('parseConditions', 'JS-004191');
			}
			/////////////////////////////// Invalid query operand "#0#"!
			fail('parseConditions', 'JS-004083', [t.s]);
		}
		this.flatten(e, dst);
		this.toks = [];
		this.inHaving = false;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Splits the top-level ANDs of a condition into dst (conjuncts).
	 * @param e
	 * @param dst
	*/
	private flatten( e:Expr, dst:Array<Expr> ):void{
		///////////////////////////////
		if( e.op==X_AND ){
			this.flatten(e.a!, dst);
			this.flatten(e.b!, dst);
		} else {
			dst.push(e);
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * condition OR condition ...
	 * @return
	*/
	private parseOr():Expr{
		///////////////////////////////
		let e = this.parseAnd();
		while( this.tok().is('OR') ){
			this.tp++;
			const n = new Expr(X_OR);
			n.a = e;
			n.b = this.parseAnd();
			e = n;
		}
		///////////////////////////////
		return e;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * condition AND condition ...
	 * @return
	*/
	private parseAnd():Expr{
		///////////////////////////////
		let e = this.parseFactor();
		while( this.tok().is('AND') ){
			this.tp++;
			const n = new Expr(X_AND);
			n.a = e;
			n.b = this.parseFactor();
			e = n;
		}
		///////////////////////////////
		return e;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * ( conditions ), NOT condition, or a comparison.
	 * @return
	*/
	private parseFactor():Expr{
		///////////////////////////////
		const t = this.tok();
		if( t.t==T_LP ){
			this.tp++;
			const e = this.parseOr();
			if( this.tok().t!=T_RP ){
				/////////////////////////////// Unbalanced brackets!
				fail('parseFactor', 'JS-004191');
			}
			this.tp++;
			return e;
		}
		if( t.is('NOT') ){
			this.tp++;
			return negate(this.parseFactor());
		}
		///////////////////////////////
		return this.parsePredicate();
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * A comparison: a = b (and <> != > >= < <=), [NOT] LIKE "...", [NOT] IN (...), [NOT] IN column, IS [NOT] NULL.
	 * @return
	*/
	private parsePredicate():Expr{
		///////////////////////////////
		const l = this.parseOperand();
		const t = this.tok();
		/////////////////////////////// operators
		if( t.t==T_OP ){
			this.tp++;
			let op = X_EQ;
			if( t.s=='<>' || t.s=='!=' ){
				op = X_NE;
			} else if( t.s=='>' ){
				op = X_GT;
			} else if( t.s=='>=' ){
				op = X_GE;
			} else if( t.s=='<' ){
				op = X_LT;
			} else if( t.s=='<=' ){
				op = X_LE;
			}
			const e = new Expr(op);
			e.l = l;
			e.r = this.parseOperand();
			return e;
		}
		/////////////////////////////// NOT LIKE, NOT IN
		let not = false;
		if( t.is('NOT') ){
			const nx = unchecked(this.toks[this.tp + 1]);
			if( nx.is('LIKE') || nx.is('IN') ){
				not = true;
				this.tp++;
			}
		}
		const k = this.tok();
		/////////////////////////////// LIKE: pattern from the source text, \% (literal %) and \\ stay escaped
		if( k.is('LIKE') ){
			this.tp++;
			const p = this.tok();
			if( p.t!=T_STR ){
				/////////////////////////////// LIKE parsing error: the value after LIKE must be a string in quotes.
				fail('parsePredicate', 'JS-004150');
			}
			this.tp++;
			const e = new Expr(X_LIKE);
			e.l = l;
			e.not = not;
			e.pat = likeLower(unquote(p.raw, 0, p.raw.length - 1, true));
			return e;
		}
		/////////////////////////////// IN (values separated by commas) or IN column
		if( k.is('IN') ){
			this.tp++;
			const e = new Expr(X_IN);
			e.l = l;
			e.not = not;
			if( this.tok().t==T_LP ){
				this.tp++;
				const o = new Operand(O_LIST, '');
				while( true ){
					const it = this.tok();
					if( it.t==T_STR ){
						o.list.push(Val.ofStr(it.s));
					} else if( it.t==T_NUM ){
						o.list.push(Val.ofNum(it.n));
					} else if( it.t==T_WORD ){
						/////////////////////////////// IN parsing error: value "#0#" must be a string in quotes or a number! (also SELECT of a subquery)
						fail('parsePredicate', 'JS-004153', [it.s]);
					} else {
						/////////////////////////////// IN parsing error: the value after IN must be a list of values in round brackets.
						fail('parsePredicate', 'JS-004152');
					}
					this.tp++;
					/////////////////////////////// a comma and the next value, or the end of the list
					const sep = this.tok();
					this.tp++;
					if( sep.t==T_RP ){
						break;
					}
					if( sep.t!=T_COMMA ){
						fail('parsePredicate', 'JS-004152');
					}
				}
				e.r = o;
			} else {
				const r = this.parseOperand();
				if( r.k!=O_COL && r.k!=O_FUNC ){
					fail('parsePredicate', 'JS-004152');
				}
				e.r = r;
			}
			return e;
		}
		/////////////////////////////// IS [NOT] NULL
		if( k.is('IS') ){
			this.tp++;
			let isNot = false;
			if( this.tok().is('NOT') ){
				isNot = true;
				this.tp++;
			}
			if( !this.tok().is('NULL') ){
				/////////////////////////////// Malformed value "#0#"!
				fail('parsePredicate', 'JS-004089', [this.tok().s]);
			}
			this.tp++;
			const e = new Expr(X_EQ);
			e.l = l;
			e.r = new Operand(O_LIT, 'NULL');
			e.isNull = true;
			e.not = isNot;
			return e;
		}
		/////////////////////////////// No condition found (missing operator)!
		if( k.t==T_EOF || k.t==T_RP || k.is('AND') || k.is('OR') ){
			fail('parsePredicate', 'JS-004088');
		}
		/////////////////////////////// Malformed value "#0#"!
		fail('parsePredicate', 'JS-004089', [k.s]);
		///////////////////////////////
		return new Expr(X_EQ);
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * An operand: string, number, NULL, column, alias.
	 * @return
	*/
	private parseOperand():Operand{
		///////////////////////////////
		const t = this.tok();
		if( t.t==T_STR ){
			this.tp++;
			const o = new Operand(O_LIT, t.s);
			o.v.setStr(t.s);
			return o;
		}
		if( t.t==T_NUM ){
			this.tp++;
			const o = new Operand(O_LIT, t.s);
			o.v.setNum(t.n);
			return o;
		}
		if( t.t==T_WORD && !t.is('AND') && !t.is('OR') ){
			this.tp++;
			if( t.u=='NULL' ){
				return new Operand(O_LIT, 'NULL');
			}
			const o = this.resolveCondCol(t.s);
			if( o.k==O_FUNC && !this.inHaving && this.funcs[o.fi].agg ){
				/////////////////////////////// Aggregate "#0#" cannot be used in WHERE: use HAVING! (it is computed after where)
				fail('parseOperand', 'JS-004084', [t.s]);
			}
			return o;
		}
		/////////////////////////////// No condition found (missing operator)!
		if( t.t==T_EOF ){
			fail('parseOperand', 'JS-004088');
		}
		/////////////////////////////// Malformed value "#0#"!
		fail('parseOperand', 'JS-004089', [t.s]);
		///////////////////////////////
		return new Operand(O_LIT, '');
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////




	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Lowest level at which a condition can be evaluated: the last table it uses (nT = after the functions).
	 * @param e
	 * @return
	*/
	private exprLevel( e:Expr ):i32{
		///////////////////////////////
		const nT = this.froms.length;
		let lv = 0;
		if( e.a!==null ){
			lv = max(lv, this.exprLevel(e.a!));
		}
		if( e.b!==null ){
			lv = max(lv, this.exprLevel(e.b!));
		}
		if( e.l!==null ){
			lv = max(lv, operandLevel(e.l!, nT));
		}
		if( e.r!==null ){
			lv = max(lv, operandLevel(e.r!, nT));
		}
		///////////////////////////////
		return lv;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Execution plan: every condition of where at the level of its last table (predicate push-down),
	 * and an index probe for the tables with a "column = value" condition.
	*/
	plan():void{
		///////////////////////////////
		const nT = this.froms.length;
		this.levelConj = [];
		for( let i=0; i<=nT; i++ ){
			this.levelConj.push([]);
		}
		for( let i=0, ti=this.whereConj.length; i<ti; i++ ){
			const e = this.whereConj[i];
			this.levelConj[this.exprLevel(e)].push(e);
		}
		/////////////////////////////// index probes: ON first; where only for the tables that are not LEFT JOIN
		for( let L=0; L<nT; L++ ){
			const f = this.froms[L];
			if( f.kind!=J_BASE || L==0 ){
				if( this.probePick(f, f.onConj, L) ){
					continue;
				}
			}
			if( f.kind!=J_LEFT ){
				this.probePick(f, this.levelConj[L], L);
			}
		}
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
	/**
	 * Chooses the index probe of table L: the first "column of L = value" (or IS NULL) of the conditions.
	 * The condition stays in the list: it is evaluated again on the rows found.
	 * @param f
	 * @param conj
	 * @param L
	 * @return true if found
	*/
	private probePick( f:FromItem, conj:Array<Expr>, L:i32 ):bool{
		///////////////////////////////
		for( let i=0, ti=conj.length; i<ti; i++ ){
			const e = conj[i];
			/////////////////////////////// only col = value and col IS NULL (not negated: NOT pushed down, IS NOT NULL)
			if( e.op!=X_EQ || e.not ){
				continue;
			}
			const l = e.l!;
			const r = e.r!;
			let col:Operand | null = null;
			let other:Operand | null = null;
			if( l.k==O_COL && l.ti==L && isProbeValue(r, L) ){
				col = l;
				other = r;
			} else if( r.k==O_COL && r.ti==L && isProbeValue(l, L) ){
				col = r;
				other = l;
			}
			if( col===null ){
				continue;
			}
			/////////////////////////////// an index for a literal only from the second request (one scan costs less)
			f.probeCi = col.ci;
			f.probe = other;
			f.minReq = other!.k==O_LIT ? 2 : 1;
			return true;
		}
		///////////////////////////////
		return false;
		///////////////////////////////
	}
	/////////////////////////////////////////////////////////////////////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////




/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Level of an operand: the table of a column, nT for a function, 0 for a literal or a list.
 * @param o
 * @param nT
 * @return
*/
function operandLevel( o:Operand, nT:i32 ):i32{
	///////////////////////////////
	if( o.k==O_COL ){
		return o.ti;
	}
	if( o.k==O_FUNC ){
		return nT;
	}
	///////////////////////////////
	return 0;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * True if the operand can be the value of an index probe at level L: a literal or a column of a previous table.
 * @param o
 * @param L
 * @return
*/
function isProbeValue( o:Operand, L:i32 ):bool{
	///////////////////////////////
	if( o.k==O_LIT ){
		return true;
	}
	///////////////////////////////
	return o.k==O_COL && o.ti<L;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Kind of function of "NAME(...)" (F_...), -1 if it is not a function.
 * @param expr
 * @return
*/
function funcKind( expr:string ):i32{
	///////////////////////////////
	if( !expr.endsWith(')') ){
		return -1;
	}
	const open = expr.indexOf('(');
	if( open<=0 ){
		return -1;
	}
	const name = expr.substring(0, open).trim().toUpperCase();
	for( let i=0, ti=F_NAMES.length; i<ti; i++ ){
		if( F_NAMES[i]==name ){
			return i;
		}
	}
	///////////////////////////////
	return -1;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Value of a text made only of digits (at most 2147483647), -1 otherwise.
 * @param s
 * @return
*/
function digitsValue( s:string ):i32{
	///////////////////////////////
	const n = s.length;
	if( n==0 ){
		return -1;
	}
	let v:i64 = 0;
	for( let i=0; i<n; i++ ){
		const c = s.charCodeAt(i);
		if( c<48 || c>57 ){
			return -1;
		}
		if( v<2147483647 ){
			v = v * 10 + (c - 48);
		}
	}
	///////////////////////////////
	return v>2147483647 ? 2147483647 : <i32>v;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Words of a text separated by white space.
 * @param s
 * @return
*/
function splitWords( s:string ):Array<string>{
	///////////////////////////////
	const res = new Array<string>();
	const n = s.length;
	let i = 0;
	while( i<n ){
		while( i<n && isWhiteSpace(s.charCodeAt(i)) ){
			i++;
		}
		const start = i;
		while( i<n && !isWhiteSpace(s.charCodeAt(i)) ){
			i++;
		}
		if( i>start ){
			res.push(s.substring(start, i));
		}
	}
	///////////////////////////////
	return res;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////

---
name: njwsql
description: Write, review and debug code that uses NJWsql (npm package njwsql, class njwsqlService), an in-memory SQL engine for JSON data in the browser and Node, powered by WebAssembly. Use it when code calls njwsqlService, $JDB.set(), $JDB.query() or export(), when the user wants SQL-like queries (select, joins, group by, insert, update, delete) on JavaScript arrays of objects, or when an error message starts with a code like JS-004061.
---

# NJWsql

NJWsql loads arrays of JavaScript objects as tables and runs SQL-like queries on them, in memory. The engine is
compiled to WebAssembly and embedded in one JavaScript file, with no dependencies.

**The most important rule: a query is a JavaScript object, not an SQL string.** The SQL clauses are its keys:

```js
$JDB.query({ command: 'select', select: 'title, year', from: 'book', where: 'year >= 2010', order: 'year DESC', limit: 10 });
```

`$JDB.query('SELECT * FROM book')` does not work (`JS-004009`).

## Setup

Each `new njwsqlService()` is an independent database. `$JDB` is only the name used in the examples.

```html
<script src="node_modules/njwsql/dist/njwsql.min.js"></script>   <!-- classic script: global njwsqlService -->
<script>
	const $JDB = new njwsqlService();
</script>
```

```js
import njwsqlService from 'njwsql';            // ES module (bundlers, Node). Also: import { njwsqlService } from 'njwsql'
const njwsqlService = require('njwsql');       // CommonJS (Node)
const $JDB = new njwsqlService();
```

The WebAssembly module is instantiated synchronously: every method can be called right after `new`. All the
methods are synchronous.

## Tables: `set(config)`

```js
$JDB.set({
	name: 'library',            // storage key: 'njwsqlService-library'
	storage: false,             // see Storage
	reset: false,               // true: drop all the tables (and the saved copy) before loading
	formatDate: { from: { date: 'd/m/Y', dateTime: 'd/m/Y H:i' } },   // OUTPUT format of date columns
	debug: false,               // true: logs in the console; a function: receives the logs
	stats: false,               // true: measures every call, read with debugStats()
	db: {
		book: {
			column: {
				IDbook: { type: 'primary' },
				autID:  { type: 'int' },
				title:  { type: 'string' },
				price:  { type: 'number' },
				added:  { type: 'date' },
			},
			data: [
				{ IDbook: 1, autID: 1, title: 'The Silent Harbour', price: 12.5, added: '2026-01-05' },
			],
		},
	},
});
```

| Type | Values |
|---|---|
| `primary` | integer primary key, one per table, automatic on `insert`. Needed by `insert`, `update`, `delete` |
| `int`, `number` | numbers; numeric text is converted; `''` is `NULL` |
| `string` | text; numbers are converted to text |
| `date`, `dateTime` | text `Y-m-d` / `Y-m-d H:i:s`, `''` = no date |
| `json` | plain objects (stored and returned, not usable in `where`) |

- `set()` can be called more than once: a table with the same name is replaced, the others stay. Without
  `stats` / `debug` / `storage` keys it keeps the current setting.
- The data is **copied** into the engine: changing the original array later has no effect. Read the current data
  with `export()`.
- Every value is checked against its column type: a wrong value throws (`JS-004122`, `JS-004160`, `JS-004162`,
  `JS-004163`, `JS-004164`) and the table is not loaded. Two rows with the same primary key: `JS-004002`.
- **Dates**: in `set()` they must be in the saved format `Y-m-d` / `Y-m-d H:i:s`. On output they are formatted
  with `formatDate.from` (default `d/m/Y` and `d/m/Y H:i:s`). In `where` they are compared as `Y-m-d` text:
  `where: 'added >= "2026-01-01"'`. `insert` and `update` also accept the `formatDate` format and `Date` objects.

## Storage

Saves all the tables after every `insert`, `update`, `delete`; the next `set()` with the same `name` loads the
saved copy instead of `db`.

| `storage` | Saves in |
|---|---|
| `false` (default) | nothing, memory only |
| `{ type: 'web', mode: 'local' }` / `{ type: 'web', mode: 'session' }` | `localStorage` / `sessionStorage` (browser only) |
| `{ type: 'handle', get, set, remove }` | your synchronous functions, called with the key: `get(key)` returns `{ db }` or `null`, `set(key, data)`, `remove(key)` |

`storage: true` is not valid (`JS-004020`). In Node use `type: 'handle'` (`type: 'web'` throws `JS-004021`):

```js
import fs from 'node:fs';
const storage = {
	type: 'handle',
	get: (key) => fs.existsSync(key + '.json') ? JSON.parse(fs.readFileSync(key + '.json', 'utf8')) : null,
	set: (key, data) => fs.writeFileSync(key + '.json', JSON.stringify(data)),
	remove: (key) => fs.rmSync(key + '.json', { force: true }),
};
$JDB.set({ name: 'library', storage, db: { /* used only the first time */ } });
```

## Queries: `query(q)`

| `command` | Required | Optional | Returns |
|---|---|---|---|
| `select` | `select`, `from` | `where`, `groupBy`, `having`, `order`, `limit`, `format` | `{ command, rows: [ {...} ] }` |
| `selectrow` | `select`, `from` | `where`, `groupBy`, `having`, `order`, `format` | `{ command, row }`: first row or `false` |
| `insert` | `from`, `data` | | `{ command, inserted: [ids] }` |
| `update` | `from`, `data` | `where`, `order`, `limit` | `{ command, updated: { table: [ids] } }` |
| `delete` | `from` | `where`, `order`, `limit` | `{ command, deleted: { table: [ids] } }` |

Destructure the result: `const { rows } = $JDB.query({...})`, `const { row } = ...`. There is no default `limit`.

```js
// join, group, having, order
const { rows } = $JDB.query({
	command: 'select',
	select:  'author.surname, COUNT(book.IDbook) AS books, SUM(book.price) AS total',
	from:    'author LEFT JOIN book ON book.autID = author.IDaut',
	where:   'author.country = "Italy"',
	groupBy: 'author.surname',
	having:  'books > 1',
	order:   'books DESC, author.surname',
	limit:   '0, 20',
});
// rows: [ { 'author.surname': 'Marconetti', books: 2, total: 31.4 }, ... ]  (table.col keys keep the table name)

$JDB.query({ command: 'insert', from: 'book', data: { title: 'New', price: 9 } });            // inserted: [16]
$JDB.query({ command: 'insert', from: 'book', data: [{ title: 'A' }, { title: 'B' }] });     // inserted: [17, 18]
$JDB.query({ command: 'update', from: 'book', data: { IDbook: 3, price: 17.5 } });         // primary key = where IDbook = 3
$JDB.query({ command: 'update', from: 'loan', where: 'returned = ""', data: { fine: 5 } });
$JDB.query({ command: 'delete', from: 'loan', where: 'returned = ""', limit: 10 });
```

## Rules that differ from plain SQL

Follow these, they are the usual mistakes:

1. **Strings in `where` are in quotes** (`"…"` or `'…'`): `where: 'country = "Italy"'`. A word without quotes is
   read as a column (`JS-004061`). Inside a JS string escape the quotes: `'title = "The \\"Lighthouse\\""'`.
2. **Every function in `select` needs an alias with `AS`**: `COUNT(*) AS n` (without it `JS-004070`).
   `AS` is required for columns too (`title t` is not accepted).
3. **An alias cannot be the name of a column**: `SUM(price) AS price` throws `JS-004065`; use `AS total`.
4. **Aggregates are filtered with `having`, not `where`**: `having: 'n > 1'` (`where: 'n > 1'` throws
   `JS-004084`). The alias of an aggregate cannot be in `groupBy` (`JS-004096`).
5. **`LEFT JOIN` needs `ON`** (`JS-004056`). There is no `RIGHT JOIN`: swap the tables. A table cannot appear
   twice in `from` and there are no table aliases (no self-joins).
6. **`limit`** is `n` or `'offset, count'` (as MySQL `LIMIT 20, 10`). `LIMIT n OFFSET m` is not supported.
7. **`update` with the primary key in `data`** updates that row; do not add `where` too (`JS-004033`). Key `0`
   is not an insert (`JS-004032`): use `command: 'insert'`. Without key and without `where` all rows are updated.
8. **Update of more tables**: `data` grouped by table, `{ loan: { fine: 0 }, book: { price: 10 } }`, and no
   `order` / `limit`.
9. **Result keys** are the names written in `select`: `'book.title'` stays `'book.title'`; use `AS` for short keys.
10. **`NULL`** works as in SQL: `n <> 9` does not find rows where `n` is `NULL`; add `OR n IS NULL`. `''` in a
    text or date column is a value, not `NULL`; in a numeric column `''` becomes `NULL`. A column missing from a
    row (in `set()` or `insert`) is `NULL`: to find "empty" values use `(col = "" OR col IS NULL)`.
11. **Text comparison** is case-sensitive (`=`), `LIKE` is case-insensitive. In `LIKE` only `%` is a wildcard
    (`_` is a normal character, `\%` a literal `%`). Comparisons follow JavaScript (`"5" = 5` is true).
12. **Not supported yet**: `DISTINCT` (use `groupBy`), `AVG`, `BETWEEN` (use `>=` and `<=`), arithmetic
    (`price * qty`), `CASE`, `IFNULL` / `COALESCE`, string and date functions (`UPPER`, `YEAR`, …), subqueries,
    `UNION`, parameters `?`. Workarounds: compute on the result with a custom `format` function, or in JavaScript.
13. **Values from users** go into the query strings: escape `\` and quotes before putting them in a condition.

Keywords (`AND`, `LIKE`, `DESC`, …) are case-insensitive.

## Formatting the result: `format`

```js
njwsqlService.prototype.formatColStatus = function( row, format ){
	return format.labels[row[format.alias]] || '';
};
$JDB.query({ command: 'select', select: 'IDloan, status', from: 'loan',
	format: { status: { func: 'Status', labels: { 1: 'Open', 2: 'Returned' } } } });
```

`func: 'Name'` calls `formatColName( row, format )` on each row; the column must be in the result. Built-in:
`Date`, `DateTime`.

## Other methods

- `export(query = {}, stringify = true)`: the tables (`{ table: { column, data } }`) as a JSON string;
  `export({ from: 'book' }, false)` returns an object with only `book`.
- `reset(config)`: drops all the tables (and the saved copy), then runs `set(config)`.
- `debugStats(log = true)`: the measure of the last call (needs `stats: true`).
- `debugTable(tables = [], log = true)`: columns, types and row count of the tables.

## Errors

Errors are thrown as `Error` with the message `CODE function: text`, e.g.
`JS-004053 wasm.addFromTable: Table "boook" not found!`. Read the code to find the cause:
see [reference/errors.md](reference/errors.md).

## References

- [reference/query.md](reference/query.md): every clause, operator and function, with examples. Read it when
  writing a non-trivial query.
- [reference/mysql-differences.md](reference/mysql-differences.md): what MySQL has and NJWsql does not, and the
  workarounds. Read it when porting SQL code or when a feature may be missing.
- [reference/errors.md](reference/errors.md): every error code with its cause and fix. Read it when an error
  starts with `JS-`.

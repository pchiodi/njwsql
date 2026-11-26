# NJWsql

**SQL queries on JSON data, like a MySQL database in memory. Client and server, powered by WebAssembly.**

NJWsql lets you load plain arrays of objects as tables and query them with a familiar SQL syntax
(`SELECT`, `WHERE`, joins, `GROUP BY`, aggregates, `ORDER BY`, `LIMIT`, plus insert, update and delete)
directly in the browser, with no server and no dependencies.

```js
const $JDB = new njwsqlService();

$JDB.set({
	db: {
		book: { 
			column: { 
				IDbook: {type: 'primary'}, 
				autID: 	{type: 'int'}, 
				title: 	{type: 'string'}, 
				year: 	{type: 'int'} 
			},
		    data: [ 
				{IDbook: 1, autID: 1, title: 'The Silent Harbour', year: 2011}, 
				/* ... */ 
			] 
		},
		author: { 
			column: { 
				IDaut: 	 {type: 'primary'}, 
				surname: {type: 'string'} 
			},
		    data: [ 
				{IDaut: 1, surname: 'Marconetti'}, 
				/* ... */ 
			] 
		},
	}
});

$JDB.query({
	command: 'select',
	select:  'author.surname, COUNT(book.IDbook) AS books',
	from:    'author LEFT JOIN book ON book.autID = author.IDaut',
	where:   'author.surname LIKE "M%"',
	groupBy: 'author.surname',
	order:   'books DESC',
	limit:   10,
});
// → { command: 'select', rows: [ { 'author.surname': 'Marconetti', books: 2 }, ... ] }
```

## Why

Many front-end applications keep data on the client (catalogues, offline apps, dashboards, prototypes,
small admin tools) and end up with hand-written chains of `filter`, `map`, `reduce` and nested loops
for every join and grouping. NJWsql replaces them with one declarative query, and runs it fast:

- **One file, no dependencies**: `dist/njwsql.min.js` (122 KB, 36 KB with brotli). The WebAssembly module is
  embedded and instantiated synchronously, so `new njwsqlService()` works as soon as the script has run.
- **Fast**: queries are compiled once into an execution plan, data is stored in columns inside the
  WebAssembly module, and joins and equality filters use hash indexes. See [Performance](#performance).
- **Familiar**: if you know SQL, you already know how to use it.

## Demo

`examples/index.html` is an interactive demo on a small library database (1,000 books, 400 members, 3,000 loans,
all made up): click an example to run it and see the rows, the time of every phase and the row statistics.

Try it online at https://pchiodi.github.io/njwsql/, or run it locally:

```sh
npm install
npm run serve      # http://127.0.0.1:8000/examples/
```

## Getting started

```html
<script src="dist/njwsql.min.js"></script>
<script>
	const $JDB = new njwsqlService();
	$JDB.set({ db: { /* tables */ } });
	const { rows } = $JDB.query({ command: 'select', select: '*', from: 'book', where: 'year >= 2010' });
</script>
```

The script defines the `njwsqlService` class. Each instance is an independent database: create as many as you need.

The same build is available in three formats:

| File | Format | Use |
|---|---|---|
| `dist/njwsql.min.js` (`dist/njwsql.js`) | classic script, defines the global `njwsqlService` | `<script>` tag, CDN |
| `dist/njwsql.mjs` | ES module | `import njwsqlService from 'njwsql'` (bundlers, Node) |
| `dist/njwsql.cjs` | CommonJS | `const njwsqlService = require('njwsql')` (Node) |

```js
import njwsqlService from 'njwsql';            // or: import { njwsqlService } from 'njwsql'
const db = new njwsqlService();
```

In Node the engine works the same way. The `storage` option needs `localStorage`, which Node does not have:
there it does nothing.

### Defining tables: `set(config)`

```js
$JDB.set({
	name: 'library',                  // used as localStorage key when storage is on
	storage: false,                   // true: changes are saved in localStorage and reloaded by set()
	reset: false,                     // true: drop all tables (and the saved copy) before loading
	formatDate: { from: { date: 'd/m/Y', dateTime: 'd/m/Y H:i' } },   // output format of date columns
	debug: false,                     // true: logs in the console. A function: receives the logs (see Debug)
	stats: false,                     // true: measures every call (phase times, row statistics), see Debug
	db: {
		tableName: {
			column: { colName: { type: 'primary' }, /* ... */ },
			data:   [ { colName: 1, /* ... */ }, /* ... */ ],
		},
	},
});
```

| Column type | Values |
|---|---|
| `primary` | integer primary key (one per table, auto-incremented on insert) |
| `int`, `number` | numbers |
| `string` | strings |
| `date`, `dateTime` | strings `Y-m-d` / `Y-m-d H:i:s`. Formatted on output with `formatDate.from` |
| `json` | plain objects |

The data is copied into the engine: later changes to the original arrays have no effect. Use `export()` to read
the current data back.

### Querying: `query(q)`

`query()` returns an object with the `command` and its result:

| `command` | Required | Optional | Returns |
|---|---|---|---|
| `select` | `select`, `from` | `where`, `groupBy`, `order`, `limit`, `format` | `{ command: 'select', rows: [rows] }`: an array of row objects |
| `selectrow` | `select`, `from` | `where`, `groupBy`, `order`, `format` | `{ command: 'selectrow', row }`: the first row, or `false` |
| `update` | `from`, `data` | | `{ command: 'update', updated: [id] }`: the ID of the updated row. With a primary key of `0` (or empty) it inserts a new row and returns `[newId]` |
| `delete` | `from` | `where`, `order`, `limit` | `{ command: 'delete', deleted: { table: [ids] } }` |

```js
$JDB.query({ command: 'update', from: 'book', data: { IDbook: 3, price: 17.5 } });            // update: updated [3]
$JDB.query({ command: 'update', from: 'book', data: { IDbook: 0, title: 'New', year: 2026 } }); // insert: updated [newId]
$JDB.query({ command: 'delete', from: 'loan', where: 'returned = ""', limit: 10 });
```

Invalid queries throw an `Error` whose message starts with a code, e.g.
`JS-004053 njwsqlService.queryFrom: Table "boook" not found!`. The texts are in `_cfg.lang.error`.

### Supported syntax

| Clause | Supported |
|---|---|
| `from` | `a, b` (cross join filtered by `where`), `a LEFT [OUTER] JOIN b ON …`, `a [INNER] JOIN b ON …`, up to 6 tables |
| `select` | `*`, `table.*`, `col`, `table.col`, `… AS alias`, `CONCAT(…)`, `COUNT(…)`, `SUM(…)`, `MAX(…)`, `MIN(…)`, `RAND()` |
| `where` | `=` `<>` `!=` `>` `>=` `<` `<=`, `LIKE "%…%"`, `NOT LIKE`, `IN (1, 2, "a")`, `NOT IN`, `value IN column` (comma-separated list in a column), `IS [NOT] NULL`, `AND`, `OR`, `NOT`, brackets |
| `groupBy` | one or more columns or aliases. Aggregates without `groupBy` produce a single row |
| `order` | `col [ASC|DESC], …` (stable sort) |
| `limit` | `n` or `offset, count`: positive integers (the offset can also be 0) |

Values are strings in double (or single) quotes or numbers. Comparisons follow JavaScript semantics
(`"5" == 5`). Dates in `Y-m-d` format compare correctly as strings.

## Performance

Median times on Node 24. The reference is the previous pure-JavaScript implementation of the same API
(not included in this repository):

| Scenario | JavaScript | WebAssembly | Speed-up |
|---|---:|---:|---:|
| `WHERE year > 2000 AND price < 20` on 100,000 rows (16k results) | 135 ms | 7.1 ms | **19×** |
| `WHERE year = 2015 AND pages > 800` on 100,000 rows (hash index) | 127 ms | 0.11 ms | **> 1000×** |
| `LIKE "%…%"` on 100,000 rows | 58 ms | 5.0 ms | **11×** |
| `ORDER BY price DESC, IDbook LIMIT 10` on 100,000 rows | 135 ms | 6.7 ms | **20×** |
| `GROUP BY` + `COUNT` on 100,000 rows | 31 ms | 4.3 ms | **7×** |
| `LEFT JOIN` 200 × 2,000 rows | 266 ms | 0.55 ms | **~480×** |
| query on a 15-row table | 0.05 ms | 0.05 ms | same |
| `set()` loading 102,200 rows | 20 ms | 77 ms | 0.3× |

In the demo, the 3-table join "Loans not yet returned" (3,000 × 1,000 × 400 rows) takes about **1.3 ms** with
WebAssembly. The JavaScript engine did not finish within 2 minutes.

Trade-offs:

- `set()` is slower, because the data is serialized and copied into the engine (the JavaScript version only
  keeps a reference). You pay it once, when loading.
- The file is larger: 36 KB instead of 8 KB (brotli).
- On tiny tables both engines are equally fast. The difference shows up from a few thousand rows, and with joins.

How it works is described in [docs/internals.md](docs/internals.md).

## Debug

Two independent options:

- `stats: true` measures every public call (`set()`, `reset()`, `query()`, `export()`): the time of each
  phase and, for a select, the row statistics. `debugStats(log = true)` returns the measure of the last call (`false` with stats off)
  and, with debug on, logs it again: `debugStats(false)` only reads it.
- `debug` decides where the measures go: `true` prints them in the console, a function receives them.
  With debug off nothing is logged, but `debugStats()` still works.

```js
$JDB.set({ stats: true, debug: true });              // measures, logged in the console
$JDB.set({ stats: true, debug: (log) => myLogger(log) }); // measures passed to your function
$JDB.set({ stats: true, debug: false });             // measures, read them with debugStats()
$JDB.set({ stats: false });                          // off (default)
```

`set()` without the `stats` or `debug` key keeps the current setting.

The measure of a call (from `debugStats()`, or the log with `type: 'stats'`):

| Key | Content |
|---|---|
| `func` | the call: `set`, `select`, `update`, …; an inner call is appended, e.g. `update -> export` when storage saves the data |
| `info` | the query object (`query()`, `export()`), otherwise `false` |
| `start`, `end`, `time` | start and end (`performance.now()`), total time in ms |
| `data` | the phases, in order: `[{func, time, info}]`, time in ms |
| `result` | select only: `possible`, `processed`, `finded` and `returned` rows; otherwise `false` |
| `error` | `{code, func, message}` when the call throws, otherwise `false` |

With `stats: false` the engine makes no extra calls and does not count the rows.

`debugTable(tables = [], log = true)` returns the structure of the tables listed in the array `tables` (all of them when it is empty):
columns, types, the last value of the primary key and the number of rows. It returns the list of
`{title, data}` and, with debug on and `log` true, logs each one as `{type: 'table', title, data}`.
Example: `debugTable(['book', 'loan'], false)`.

## Browser support

Any browser with WebAssembly, `TextEncoder` and ES2018: current Chrome, Edge, Firefox and Safari. Node 18 or later.

## Development

```sh
npm install
npm run build        # src/ → dist/njwsql.wasm, .js, .min.js, .mjs, .cjs
npm test             # runs the test cases (test/cases.mjs) on dist/, and import / require of the package
npm run demo-data    # regenerates examples/js/data.js (deterministic)
```

```
dist/            build output (committed, ready to use)
src/assembly/    query engine in AssemblyScript (compiled to WebAssembly)
src/njwsql.js    JavaScript wrapper: public API, validation, dates, storage, debug
test/            test cases, expected results, test data
examples/        interactive demo and its database
docs/            internals
```

## Contributing

Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Contributions require
accepting the [Contributor License Agreement](CLA.md), once. Security problems: see [SECURITY.md](SECURITY.md).

## License

Copyright (c) 2026 Paolo Chiodi. Released under the [Mozilla Public License 2.0](LICENSE).

In short: you can use NJWsql for free in any project, including commercial and closed-source ones. If you
distribute a modified version of NJWsql's own files, you must make the source of those files available under
the same license. Your own code that uses NJWsql is not affected.

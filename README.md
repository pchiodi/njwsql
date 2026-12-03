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

- **One file, no dependencies**: `dist/njwsql.min.js` (less than 150 KB, about 40 KB with brotli). The WebAssembly module is
  embedded and instantiated synchronously, so `new njwsqlService()` works as soon as the script has run.
- **Fast**: queries are compiled once into an execution plan, data is stored in columns inside the
  WebAssembly module, and joins and equality filters use hash indexes. See [Performance](#performance).
- **Familiar**: if you know SQL, you already know how to use it.

## Where to use it

NJWsql fits wherever data is already in JavaScript and you want to ask it questions in SQL, without setting
up a database server:

- **Dashboards and reports in the browser**: load the data once from your API, then group, count, sum and
  filter it instantly on every click, with no round trip to the server. 100,000 rows are filtered in a few
  milliseconds.
- **Catalogues, product lists and search pages**: filters, sorting and pagination (`limit: '20, 10'`) on the
  client, while the user types.
- **Offline-first apps and PWAs**: the data stays on the device and the queries keep working without a
  network; with `storage: { type: 'web', mode: 'local' }` the tables are saved in `localStorage` and reloaded
  at the next visit.
- **Admin tools and back offices**: build the screens before the back end exists, with queries that read like
  the MySQL ones you will write later (see the [MySQL compatibility](docs/mysql-compatibility.md)).
- **Fast prototyping**: put some JSON in a page and you have a working data layer
  in minutes: tables, joins, filters, inserts and updates, all in the browser. Show the prototype, change the
  data model on the fly, and move the same queries to a real database when the idea is confirmed.
- **Node scripts and data processing**: join and aggregate JSON exports, API responses or converted CSV files
  in a few lines, without installing and loading a database.
- **An in-memory read model on the server**: keep a lookup table or a cache in a Node process and query it
  with joins and indexes instead of nested loops.
- **Teaching and learning SQL**: a page with the [Playground](https://pchiodi.github.io/njwsql/) is all you
  need: no installation, no server, results in the browser.
- **Teams coming from PHP and MySQL**: the same way of thinking about tables, joins and `GROUP BY`, now on the
  front end.

When **not** to use it: data that does not fit in memory, many users writing the same data at the same time,
or when you need transactions and durable storage. That is the job of a real database server: NJWsql is a fast,
light SQL engine for the data you already have in JavaScript.

## Demo

`examples/index.html` is an interactive demo on a small library database (1,000 books, 400 members, 3,000 loans,
all made up): click an example to run it and see the rows, the time of every phase and the row statistics.

Try it online at https://pchiodi.github.io/njwsql/, or run it locally:

```sh
npm install
npm run serve      # http://127.0.0.1:8000/examples/
```

## Getting started

### Installation

With npm, for Node and for bundlers:

```sh
npm install njwsql
```

In the browser, without installing anything, from a CDN (`@1` follows the latest 1.x version; write the full
version, e.g. `@1.0.0`, to pin it):

```html
<script src="https://cdn.jsdelivr.net/npm/njwsql@1/dist/njwsql.min.js"></script>
<!-- or: https://unpkg.com/njwsql@1/dist/njwsql.min.js -->
```

Or download `dist/njwsql.min.js` from the [releases](https://github.com/pchiodi/njwsql/releases) and serve it with
your pages.

### First query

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

In Node the engine works the same way. To save the tables there, use `storage` with `type: 'handle'` (see
[Saving the tables](#saving-the-tables-storage)): `type: 'web'` needs the browser.

### Defining tables: `set(config)`

```js
$JDB.set({
	name: 'library',                  // storage key: 'njwsqlService-library'
	storage: false,                   // or an object with a type: see Saving the tables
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
| `int`, `number` | numbers; numeric text is converted (`"7"`, `"2,5"`); an empty value `''` is `NULL` |
| `string` | strings; numbers are converted to text |
| `date`, `dateTime` | strings `Y-m-d` / `Y-m-d H:i:s`, `''` for no date. Formatted on output with `formatDate.from` |
| `json` | plain objects |

The data is copied into the engine: later changes to the original arrays have no effect. Use `export()` to read
the current data back. The values are checked and converted to the type of their column, as by `insert`: a value
of the wrong type throws an error and the table is not loaded. In `set()` the dates are in the saved format
(`Y-m-d`, `Y-m-d H:i:s`, also `2026-1-5` or `2026-11-28T10:30`); `insert` and `update` also accept the
`formatDate` format and `Date` objects.

### Saving the tables: `storage`

With `storage` the tables are saved after every `insert`, `update` and `delete`, and the next `set()` loads the
saved copy instead of `db`. `reset: true` removes the saved copy. The key is `'njwsqlService-' + name`.

| `storage` | Saves in |
|---|---|
| `false` (default) | nothing: the data lives only in memory |
| `{ type: 'web', mode: 'local' }` | `localStorage` of the browser |
| `{ type: 'web', mode: 'session' }` | `sessionStorage` of the browser |
| `{ type: 'handle', get, set, remove }` | your own functions: a file, IndexedDB, a server… |

With `type: 'handle'` the three functions are called synchronously with the storage key: `get(key)` returns the
saved object (`{ db: {...} }`) or `null`, `set(key, data)` saves it, `remove(key)` deletes it. A function can
start an asynchronous job and return at once: for example in Node, saving to a file.

```js
import fs from 'node:fs';

db.set({
	name: 'library',
	storage: {
		type: 'handle',
		get: (key) => fs.existsSync(key + '.json') ? JSON.parse(fs.readFileSync(key + '.json', 'utf8')) : null,
		set: (key, data) => fs.writeFileSync(key + '.json', JSON.stringify(data)),
		remove: (key) => fs.rmSync(key + '.json', { force: true }),
	},
	db: { /* tables used the first time */ },
});
```

`set()` checks `storage` at once (`JS-004020`, `JS-004021` in Node with `type: 'web'`). If the browser refuses
to save, for example because the quota of about 5 MB is full, the query throws `JS-004022`: its change is done in
memory but not saved.

### Querying: `query(q)`

`query()` returns an object with the `command` and its result:

| `command` | Required | Optional | Returns |
|---|---|---|---|
| `select` | `select`, `from` | `where`, `groupBy`, `having`, `order`, `limit`, `format` | `{ command: 'select', rows: [rows] }`: an array of row objects |
| `selectrow` | `select`, `from` | `where`, `groupBy`, `having`, `order`, `format` | `{ command: 'selectrow', row }`: the first row, or `false` |
| `insert` | `from`, `data` | | `{ command: 'insert', inserted: [ids] }`: the IDs of the new rows |
| `update` | `from`, `data` | `where`, `order`, `limit` | `{ command: 'update', updated: { table: [ids] } }`: the IDs of the updated rows |
| `delete` | `from` | `where`, `order`, `limit` | `{ command: 'delete', deleted: { table: [ids] } }` |

```js
// insert: one row (an object) or more rows (an array), in one table
$JDB.query({ command: 'insert', from: 'book', data: { title: 'New', year: 2026 } });             // inserted: [16]
$JDB.query({ command: 'insert', from: 'book', data: [{ title: 'A' }, { title: 'B' }] });          // inserted: [17, 18]

// update: the rows found by where (all the rows without where)
$JDB.query({ command: 'update', from: 'loan', where: 'returned = ""', data: { fine: 5 } });        // updated: { loan: [12, 13] }
// a primary key in data, without where, updates that row
$JDB.query({ command: 'update', from: 'book', data: { IDbook: 3, price: 17.5 } });              // updated: { book: [3] }
// more tables with a join: data grouped by table
$JDB.query({ command: 'update', from: 'loan, book', where: 'loan.bookID = book.IDbook AND loan.returned = ""',
	data: { loan: { fine: 5 }, book: { price: 10 } } });

$JDB.query({ command: 'delete', from: 'loan', where: 'returned = ""', limit: 10 });
```

- **insert**: a primary key `0`, empty or missing is automatic; an explicit key is used if it is free
  (`JS-004035` if it exists). Columns that are not given are `NULL`, as in `set()`: find them with `IS NULL`
  (`returned = ""` finds only the empty strings).
- **update**: the primary key cannot be changed. In `data` it is a shortcut for `where` (`IDbook: 3` =
  `where: 'IDbook = 3'`): not together with `where` (`JS-004033`), not `0` (`JS-004032`: use `insert`).
  With more tables `data` is grouped by table, `order` and `limit` cannot be used, a row found more than once
  by the join is written once and the `NULL` side of a `LEFT JOIN` is not written.
- All the values are checked before writing: an error writes nothing.

### Formatting the result: `format`

`format` formats columns of the result, by name or alias: `{ column: { func: 'Name', ...options } }` calls
`formatColName( row, format )` on every row and puts the value it returns in the column. `row` is the whole row,
`format` the object of the query with `alias` added, so the function can read its own options. The built-in
functions are `Date` and `DateTime` (`formatDate.from`), applied automatically to the date columns: a format of
the query replaces them for that column, and receives the stored `Y-m-d` value. Add your own functions to the
prototype:

```js
njwsqlService.prototype.formatColStatus = function( row, format ){
	return format.labels[row[format.alias]] || '';
};
$JDB.query({
	command: 'select',
	select:  'IDloan, status',
	from:    'loan',
	format:  { status: { func: 'Status', labels: { 1: 'Open', 2: 'Returned' } } },
});
```

Invalid queries throw an `Error` whose message starts with a code, then the function that found the problem
(`njwsqlService.<function>` in the JavaScript wrapper, `wasm.<function>` in the WebAssembly engine), e.g.
`JS-004053 wasm.addFromTable: Table "boook" not found!`. The texts are in `_cfg.lang.error`.

### Supported syntax

The full list of MySQL commands, clauses, operators, functions and types, with what NJWsql supports, supports
with differences, plans or does not plan, is in [docs/mysql-compatibility.md](docs/mysql-compatibility.md).

| Clause | Supported |
|---|---|
| `from` | `a, b` (cross join filtered by `where`), `a LEFT [OUTER] JOIN b ON …`, `a [INNER] JOIN b ON …`, up to 61 tables (as in MySQL) |
| `select` | `*`, `table.*`, `col`, `table.col`, `… AS alias`, `CONCAT(…)`, `COUNT(…)`, `COUNT(*)`, `SUM(…)`, `MAX(…)`, `MIN(…)` (numbers, also dates for `MAX` / `MIN`), `RAND()` |
| `where` | `=` `<>` `!=` `>` `>=` `<` `<=`, `LIKE "%…%"`, `NOT LIKE`, `IN (1, 2, "a")` (strings in quotes), `NOT IN`, `value IN column` (comma-separated list in a column), `IS [NOT] NULL`, `AND`, `OR`, `NOT`, brackets |
| `groupBy` | one or more columns or aliases. Aggregates without `groupBy` produce a single row |
| `having` | the conditions of `where`, applied to the groups: also on the aliases of `COUNT`, `SUM`, `MIN`, `MAX` (`having: 'n > 1'`), which `where` cannot use |
| `order` | `col [ASC\|DESC], …` (stable sort) |
| `limit` | `n` or `offset, count`: positive integers (the offset can also be 0) |

Values are strings in double (or single) quotes or numbers. Comparisons follow JavaScript semantics
(`"5" == 5`). Dates in `Y-m-d` format compare correctly as strings.

`NULL` (a missing value) works as in SQL: a comparison with `NULL` is never true, also when negated, so
`n <> 9`, `NOT (n = 9)` and `n NOT IN (9)` do not find the rows where `n` is `NULL`. Use `IS NULL` /
`IS NOT NULL`: `n <> 9 OR n IS NULL`. An empty string `''` is a value, not `NULL`. In `CONCAT`, unlike SQL,
`NULL` is an empty string (as in MySQL `CONCAT_WS`).

Inside a string, as in MySQL, `\"`, `\'` and `\\` are a quote and a backslash, a doubled quote (`""` or `''`) is
a quote, `\n`, `\r` and `\t` are a new line, a carriage return and a tab, and a backslash before any other
character is removed. In `LIKE`, `%` is the wildcard and `\%` a literal `%`; unlike MySQL, `_` is not a
wildcard, and `\\` is a literal backslash.

```js
$JDB.query({ command: 'select', select: 'title', from: 'book', where: 'title = "The \\"Lighthouse\\""' });
$JDB.query({ command: 'select', select: 'title', from: 'book', where: 'title LIKE "%50\\%%"' });   // contains "50%"
```

In a JavaScript string the backslash itself is written `\\`.

## Performance

Median times on Node 24, with `stats` off. The reference is the previous pure-JavaScript implementation of
the same API (not included in this repository):

| Scenario | JavaScript | WebAssembly | Speed-up |
|---|---:|---:|---:|
| 3 tables `a, b, c` + `WHERE`: 3,000 × 1,000 × 400 rows | > 120 s | 0.23 ms | **> 500,000×** |
| 3 tables `LEFT JOIN`: 3,000 × 1,000 × 400 rows | 2,621 ms | 0.26 ms | **~10,000×** |
| `WHERE year = 2015 AND pages > 800` on 100,000 rows (hash index) | 126 ms | 0.20 ms | **~640×** |
| 2 tables `LEFT JOIN`: 200 × 1,000 rows | 120 ms | 0.38 ms | **~320×** |
| 2 tables `a, b` + `WHERE`: 1,000 × 200 rows | 130 ms | 0.49 ms | **~260×** |
| `WHERE year > 2000 AND price < 20` on 100,000 rows | 134 ms | 6.5 ms | **21×** |
| `ORDER BY price DESC, IDbook LIMIT 10` on 100,000 rows | 131 ms | 7.1 ms | **19×** |
| `LIKE "%…%"` on 100,000 rows | 57 ms | 5.1 ms | **11×** |
| `GROUP BY` + `COUNT` on 100,000 rows | 34 ms | 4.4 ms | **8×** |
| query on a 15-row table | 0.05 ms | 0.02 ms | same |
| `set()` loading 104,615 rows | 22 ms | 83 ms | 0.3× |

The more tables a query joins, the larger the gain. With commas the JavaScript engine tries every combination
of rows (1.2 billion with the three tables above), and with `LEFT JOIN` it compares each row with all the rows
of the joined table. The WebAssembly engine uses hash indexes on the join conditions and reads only the
matching rows.

Trade-offs:

- `set()` is slower, because the data is serialized and copied into the engine (the JavaScript version only
  keeps a reference). You pay it once, when loading.
- The file is larger: about 40 KB instead of 8 KB (minified, brotli).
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
| `result` | select only: `possible`, `processed`, `found` and `returned` rows; otherwise `false` |
| `error` | `{code, func, message}` when the call throws, otherwise `false` |

With `stats: false` the engine makes no extra calls and does not count the rows.

`debugTable(tables = [], log = true)` returns the structure of the tables listed in the array `tables` (all of them when it is empty):
columns, types, the last value of the primary key and the number of rows. It returns the list of
`{title, data}` and, with debug on and `log` true, logs each one as `{type: 'table', title, data}`.
Example: `debugTable(['book', 'loan'], false)`.

## Using NJWsql with an AI assistant

[`skills/njwsql/`](skills/njwsql/SKILL.md) is an [Agent Skill](https://docs.claude.com/en/docs/agents-and-tools/agent-skills/overview):
instructions that help an AI assistant write correct code with NJWsql (queries as objects, the differences from
MySQL, the error codes). It is included in the npm package. To use it with Claude Code, copy the folder into the
skills of your project:

```sh
mkdir -p .claude/skills && cp -r node_modules/njwsql/skills/njwsql .claude/skills/
```

The files are plain Markdown, so they also work as a quick reference for people. [`llms.txt`](llms.txt) is a
short summary of the project for AI tools.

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
skills/njwsql/   Agent Skill for AI assistants (checked by npm test against the error codes)
```

## Contributing

Bug reports, ideas and pull requests are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md). Contributions require
accepting the [Contributor License Agreement](CLA.md), once. Security problems: see [SECURITY.md](SECURITY.md).

## License

Copyright (c) 2026 Paolo Chiodi. Released under the [Mozilla Public License 2.0](LICENSE).

In short: you can use NJWsql for free in any project, including commercial and closed-source ones. If you
distribute a modified version of NJWsql's own files, you must make the source of those files available under
the same license. Your own code that uses NJWsql is not affected.

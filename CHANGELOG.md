# Changelog

All notable changes to this project are documented in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/): from version 1.0.0 a change that breaks the API needs a new major
version.

## [Unreleased]

## [1.0.0] - 2026-12-02

First stable release: the API (`set()`, `query()`, `export()`, `reset()`, `debugStats()`, `debugTable()`, the query
object and its results, the error codes) follows Semantic Versioning from now on.

### Added

- `docs/mysql-compatibility.md`: the MySQL commands, clauses, operators, functions and column types, with what
  NJWsql supports, supports with differences, plans or does not plan.
- `having`, as `HAVING` in SQL: the conditions of `where` applied to the groups, also on the aliases of the
  aggregates (`having: 'n > 1'` with `COUNT(*) AS n`). Without `groupBy` it filters the one row of the
  aggregates, or the rows on the aliases of the select. It runs before `order` and `limit`.
- Statistics: the phases `query having` and `result having`.
- `insert`: adds one row (`data` an object) or more rows (`data` an array) to a table and returns
  `{ command: 'insert', inserted: [ids] }`. A primary key `0`, empty or missing is automatic, an explicit key is
  used if it is free (`JS-004035` if it exists). All the rows are checked before writing: an error writes no row.
- `update` with `where`, `order` and `limit`: the values of `data` are written in all the rows found (all the rows
  of the table without `where`), also on more tables joined as in a select, with `data` grouped by table
  (`{ loan: { fine: 0 }, book: { price: 10 } }`). A row found more than once by the join is written once, the
  `NULL` side of a `LEFT JOIN` is not written.
- `skills/njwsql/`: an Agent Skill for AI assistants (`SKILL.md` and references on queries, MySQL differences and
  error codes), included in the npm package. `npm test` checks that it cites only existing error codes and
  lists all of them with their message.
- `llms.txt`: a short summary of the project for AI tools.
- `package.json`: `files` publishes only `dist/`, `skills/` and `llms.txt` (with README and LICENSE).
- `storage: { type: 'web', mode: 'session' }`: the tables can be saved in `sessionStorage`.
- `storage: { type: 'handle', get, set, remove }`: the tables are saved by functions of the user, called
  synchronously with the storage key (a file in Node, IndexedDB, a server…).

### Changed

- **Breaking:** `storage` is `false` or an object with a `type`: `storage: true` becomes
  `storage: { type: 'web', mode: 'local' }`. `set()` checks it at once: a wrong option throws `JS-004020`, a Web
  Storage that does not exist (Node) `JS-004021`. Before `storage: true` in Node did nothing.
- When the browser refuses to save the tables (quota full) the query throws `JS-004022`; before the error was
  ignored and the data was not saved.

- **Breaking:** `set()` checks and converts the values to the type of their column, as `insert` does: numbers
  in a `string` column become text, numeric text in an `int` / `number` column becomes a number, dates are written
  as `Y-m-d` / `Y-m-d H:i:s`. A value of the wrong type throws its error (`JS-004122`, `JS-004160`, `JS-004162`,
  `JS-004163`, `JS-004164`) and the table is not loaded. Before the values were loaded as they were, so a text column
  with numbers could not be ordered and a wrong date stayed in the table.
- **Breaking:** an empty value `''` in an `int` or `number` column is `NULL` (in `set()`, `insert` and `update`):
  `SUM`, `MIN`, `MAX` and `COUNT` skip it. Before it was stored as `''` and counted as `0`. In `date` and `dateTime`
  columns `''` is still "no date".
- Error messages name the function that found the problem: `njwsqlService.<function>` in the wrapper,
  `wasm.<function>` in the WebAssembly engine (e.g. `JS-004053 wasm.addFromTable: …`). Before most of them named
  functions of the reference implementation. The codes are the same. `JS-004070` names the SQL function (`MAX`).
- The alias of a column of the select can be used in `where` and `having` (`title AS t`, `where: 't LIKE "A%"'`),
  like the aliases of the functions. Before it threw `JS-004061`.
- The alias of an aggregate in `groupBy` throws `JS-004096`, as in MySQL. Before all the rows went into one group,
  because the aggregate is computed after the groups.
- `LEFT JOIN` without `ON` throws `JS-004056`; before it was a cross join. `JOIN` without `ON` is still a cross join.
- Stricter syntax: `RAND()` takes no arguments (`JS-004070`), the values of `IN (…)` are separated by commas and
  the list is not empty (`JS-004152`), `limit` accepts only digits (`'+5'` throws `JS-004101`). Numbers in the
  arguments of the functions are written as in `where` (`0x10` is no longer a number).
- Statistics: `insert` and `update` also record the phase `query from`; `query order` and `query limit` are
  recorded only when the clause has items.
- A query can join up to 61 tables, as in MySQL (`_cfg.from.max`); before the limit was 6, needed by the reference
  implementation but not by the WebAssembly engine.
- `set()` throws `JS-004002` when two rows of a table have the same primary key, and does not load the table.
  Before the duplicate rows were loaded, and a `delete` with `limit` could remove both.
- `delete` removes the rows found, not every row with the same primary key.
- **Breaking:** `update` returns `{ command: 'update', updated: { table: [ids] } }`, like `delete`, instead of
  `updated: [id]`.
- **Breaking:** `update` no longer inserts: a primary key `0` or empty throws `JS-004032`, use `insert`. A primary
  key `> 0` in `data` is still a shortcut for `where` (`IDbook: 3` = `where: 'IDbook = 3'`); not together with
  `where` (`JS-004033`) and not with more tables (`JS-004034`).
- **Breaking:** `update` without the primary key in `data` and without `where` updates all the rows, as in SQL.
  Before it threw `JS-004031`.
- The alias of an aggregate in `where` throws `JS-004084` (use `having`). Before the condition was false for
  every row, because `where` runs before the groups: the query returned no rows, without an error.
- A word without quotes in an `IN` list throws `JS-004153`. Before it was read as a string, so a subquery
  (`IN (SELECT …)`) was a list of words and returned no rows, without an error.
- Statistics: `query group by`, `result order` and `result limit` are recorded only when the query has
  `groupBy`, `order` and `limit`. Before they were recorded also without those clauses.
- The message of `JS-004150` says "a string in quotes": single quotes are accepted too.

### Fixed

- `insert`: the columns not given are `NULL`, as in `set()` and in SQL. Before they were the empty string `''` in
  every column type, so in a numeric column `year < 2015` found the row (`''` compared as `0`) and
  `year IS NULL` did not. In text and date columns a row inserted without the value is now found by `IS NULL`,
  no longer by `= ""`.
- `query()` with something that is not an object throws `JS-004009`. Before `null` or no argument threw a generic
  `TypeError`, an SQL string threw `JS-004010` (key "0") and an array or a number `JS-004012`.

## [0.3.0] - 2026-11-28

### Added

- `COUNT(*)` counts all the rows, like `COUNT` of the primary key. In a `LEFT JOIN` it also counts the rows
  without a match. Before it threw `JS-004061 Column "*" not found`.
- `MIN` and `MAX` of `date` and `dateTime` columns. The values are compared as `Y-m-d` text, empty values
  are skipped and the result is formatted with `formatDate`, like the column. Before they threw `JS-004070`.
- Custom formats: `format: { column: { func: 'Name', ...options } }` calls `formatColName( row, format )`, a
  function added to `njwsqlService.prototype`, with the whole row and the format object (with `alias`). It
  replaces the automatic date format of that column.
- Escapes in strings, as in MySQL: `\"`, `\'`, `\\`, a doubled quote (`""`, `''`), `\n`, `\r`, `\t`. Before a
  quote always closed the string, and `"a \"b\""` threw `JS-004083`. In `LIKE`, `\%` is a literal `%`.

### Changed

- The row statistics of a select use `found` instead of `finded`: `debugStats().result` is
  `{ possible, processed, found, returned }`.
- The columns of the result follow the order of `select`, as in SQL. Before the columns of the tables came
  first, in the order of `from`, then the functions and the aggregates: `select: 'book.title, loan.dateFrom'`
  with `from: 'loan, book'` gave `loan.dateFrom` first. `*` and `table.*` keep the order of `from` and of the
  column definitions.
- **Breaking:** a backslash in a string escapes the next character and is removed, as in MySQL:
  `"C:\temp"` is `C:<tab>emp`, a backslash is written `\\`. Before it was a plain character.
- **Breaking:** `NULL` in `where` and `ON` works as in SQL: a comparison with `NULL` is never true, also when
  negated. `n <> 9`, `NOT (n = 9)`, `n NOT IN (9)` and `txt NOT LIKE "a%"` no longer find the rows where the
  value is `NULL`, `n > -5` no longer takes `NULL` as `0`, `txt LIKE "%"` no longer takes it as `''`, and two
  `NULL` keys no longer match in a join. Use `IS NULL`: `n <> 9 OR n IS NULL`.
- `value IN column` splits the value of the column on commas only: quotes in the data are plain characters.
- `formatColDate` and `formatColDateTime` receive `( row, format )` instead of the value. A `format` on a
  hidden column (used only by `order` or `where`) throws `JS-004060` instead of being ignored.

### Fixed

- Aggregates without `groupBy` always return one row, as in SQL: when no row passes the `where` filter,
  `COUNT` is `0` and `SUM`, `MIN` and `MAX` are `null`. Before the query returned no rows. With `groupBy`
  there are still no rows.
- `order` on a column with `NULL` values: `NULL` is the smallest value, as in MySQL, first with `ASC` and last
  with `DESC`. Before its position depended on the order of the rows.
- A bracket inside a single-quoted string (`txt = '(a'`) no longer throws `JS-004191 Unbalanced brackets`.
- `CONCAT` accepts strings in single quotes: `CONCAT(name, ' ', surname)` threw `JS-004061`.

## [0.2.0] - 2026-11-26

### Added

- Examples organised in pages with a side menu (`examples/index.html` and `examples/views/`): Getting started,
  Select & filters, Joins, Grouping & functions, Changing data, Dates & formats, Debug & performance, Errors
  and a Playground where you can write and run your own queries. Each example shows the query, the result and
  the measure of every call; code blocks have a copy button.
- `reset(config)`: drops all the tables (and the saved copy) and loads `config`, like
  `set({...config, reset: true})`, without changing the object it receives.
- `npm run dev`: builds and starts the local server without opening the browser.

### Fixed

- `set()` without `name` no longer changes the `localStorage` key to `njwsqlService-undefined`: the current
  name is kept.
- `limit` accepts only positive integers (the offset of `'offset, count'` can also be 0) and at most two
  values: decimals such as `1.5` were rounded, negative values were accepted and a third value was ignored.
  The errors now have their own codes: `JS-004100` more than two values, `JS-004101` invalid count (it was
  `JS-004100`), `JS-004102` invalid offset.
- `order` accepts only `ASC` and `DESC` after the column: any other word (`year UP`, a typo such as
  `year DSC`) was taken as `ASC`, and the words after the direction were ignored. It now throws `JS-004095`.
- The same alias for two different columns (`title AS t, year AS t`) overwrote the first one without an
  error. It now throws `JS-004065`, like two functions with the same alias.
- `selectrow` no longer adds `limit: '1'` to the query object it receives.

### Changed

- **Breaking:** `query()` returns an object with the command and its result: `{ command: 'select', rows }`,
  `{ command: 'selectrow', row }`, `{ command: 'update', updated }`, `{ command: 'delete', deleted }`.
  Before it returned only the rows, the row, the IDs or the deleted IDs. Read them with, for example,
  `const { rows } = $JDB.query(...)`.
- Debug and statistics are one system. `stats: true` measures every public call (`set()`, `reset()`,
  `query()`, `export()`): one object with the time of each phase, the row statistics of a select and the
  error, if any. `debugStats()` returns the last measure. `debug` only decides where the measures are logged
  (console or a function), and with debug off they can still be read with `debugStats()`. Before, timings and
  statistics were two separate logs, and `export()` added its phases to the previous measure.
  `debugPerformanceGet()` has been removed.
- `logTable(...names)` is now `debugTable(tables = [], log = true)`, with the names in an array.
  `debugStats(log = true)` returns the last measure, and logs it only with `log` true. `logQuerySelect()`,
  `logUpdate()`, `logClear()` and `queryGet()` have been removed: the rows are in the result of `query()`, the
  phases and the counts in `debugStats()`.
- `delete` returns the IDs of the deleted rows as an array for each table (`{ table: [ids] }`), like
  `update`, instead of a `Set`.
- The demo moved from `index.html` and `demo/` to `examples/` (`examples/index.html`, `examples/js/data.js`, `examples/css/theme.css`).
- The examples are published on GitHub Pages by a GitHub Action (`.github/workflows/pages.yml`).
- New project description: "SQL queries on JSON data, like a MySQL database in memory. Client and server, powered by WebAssembly".

## [0.1.0] - 2026-11-23

First public release.

### Added

- `njwsqlService` class: SQL-like queries on in-memory JavaScript tables (arrays of objects).
- Commands `select`, `selectrow`, `update` (also insert) and `delete`.
- Query syntax: cross joins, `LEFT [OUTER] JOIN` and `[INNER] JOIN … ON` (up to 6 tables), `*` and `table.*`,
  aliases, `CONCAT`, `COUNT`, `SUM`, `MAX`, `MIN`, `RAND`, `WHERE` with `= <> != > >= < <=`, `LIKE`, `NOT LIKE`,
  `IN`, `NOT IN`, `IS [NOT] NULL`, `AND`, `OR`, `NOT` and brackets, `GROUP BY`, `ORDER BY` (stable), `LIMIT`.
- Column types `primary`, `int`, `number`, `string`, `date`, `dateTime`, `json`, with value checks on insert
  and update and date formatting on output.
- Query engine written in AssemblyScript and compiled to WebAssembly: compiled queries, column storage, hash
  indexes for joins and equality filters, streaming aggregation, top-K selection for `ORDER BY` + `LIMIT`.
- Optional storage of the tables in `localStorage` (browser).
- Debug logs (phase timings, row statistics, tables) printed in the console or passed to a function.
- Builds: classic script (`dist/njwsql.js`, `dist/njwsql.min.js`), ES module (`dist/njwsql.mjs`) and CommonJS
  (`dist/njwsql.cjs`), with the WebAssembly module embedded. Works in the browser and in Node 18 or later.
- Interactive demo (`index.html`) on a sample library database.
- Error messages with a code (`JS-0040xx`) for every invalid query.

[Unreleased]: https://github.com/pchiodi/njwsql/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/pchiodi/njwsql/compare/v0.3.0...v1.0.0
[0.3.0]: https://github.com/pchiodi/njwsql/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/pchiodi/njwsql/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/pchiodi/njwsql/releases/tag/v0.1.0

# NJWsql internals

This document describes how the WebAssembly engine works and how it differs from the original
pure-JavaScript implementation (the reference, not included in this repository), which has the same public API.

## Architecture

```
src/njwsql.js         JavaScript wrapper (the public API)
  ├─ validates the query object, checks and normalizes values on insert/update, formats dates
  ├─ storage (localStorage, sessionStorage or the user's functions), error messages, statistics and debug logs
  └─ talks to the module with JSON documents (UTF-8) through shared memory buffers
src/assembly/       engine, compiled to dist/njwsql.wasm
  value.ts      values and comparisons with JavaScript semantics (==, <, >)
  io.ts         input/output buffers, JSON parser and writer
  table.ts      column storage, hash indexes
  lexer.ts      SQL tokenizer
  query.ts      query compilation: FROM, SELECT, functions, WHERE, ORDER, GROUP BY, LIMIT, plan
  exec.ts       execution: joins, filters, aggregation, sorting, output
  errors.ts     errors → JavaScript exception with the JS-0040xx codes
  debug.ts      phase markers for the debug logs
  index.ts      exported functions and call protocol
```

`scripts/build.mjs` compiles the module with AssemblyScript (`--runtime minimal`) and embeds it as base64 in
the wrapper. The same code is written as a classic script (`dist/njwsql.js`, minified in `dist/njwsql.min.js`),
as an ES module (`dist/njwsql.mjs`) and as CommonJS (`dist/njwsql.cjs`): the module versions only add the
export at the end. The `exports` map of `package.json` points `import` and `require` of `njwsql` to them.
The WASM module is compiled and instantiated synchronously, so `new njwsqlService()` can be used right after
the script tag or the import.

### Calls between JavaScript and WebAssembly

The wrapper writes a JSON document into the module input buffer (`TextEncoder.encodeInto`), calls an
exported function with its length, and reads the JSON answer from the output buffer (`TextDecoder` +
`JSON.parse`, both native and fast):

| Export | Input | Output |
|---|---|---|
| `tableSet` | `["name", [["col","type"],…], rowCount, [{row},…]]` | `{rows, pm}` |
| `run` | `["select", select, from, fromMax, where, groupBy, having, order, limit]` | `{cols, all, fmt, types, stats?, rows: [[…],…]}` |
| `run` | `["delete", from, where, order, limit]` | `{del: {table: [ids]}, n}` |
| `run` | `["insert", from, [[["col", value],…],…]]` | `{ids, n, pm}` |
| `run` | `["update", from, fromMax, where, order, limit, [["table", [["col", value],…]],…]]` | `{upd: {table: [ids]}}` |
| `run` | `["from", from, fromMax]` | `["table",…]` |
| `exportTable` | `"name"` | `{pm, data: [{row},…]}` |

Errors: AssemblyScript has no `try/catch`. The module writes `[function, code, [arguments]]` to the output
buffer and calls the imported `jsqlThrow`, which throws the JavaScript exception and unwinds the module. The
`minimal` runtime keeps no shadow stack, so the module state stays consistent. Its garbage collector only
runs when the wrapper calls `__collect()`, which it does after a call has grown the memory.

## How queries run

- **Column storage**: every column keeps three arrays (kind, number, string). Numbers are not boxed, and
  the numeric value of string cells is computed once at load time.
- **Compiled queries**: the query text is tokenized once and compiled into an expression tree, with no
  `eval()` and no regular expressions while scanning rows. The reference implementation builds a string and
  calls `eval()` for every row.
- **Rows as index tuples**: a result row is a tuple of row indexes, one per table in `FROM` (`-1` = the NULL
  side of a LEFT JOIN). Cells are read only when needed, and no objects are copied while scanning.
- **Predicate push-down**: each condition of the `WHERE` is evaluated as soon as the tables it uses have been
  bound, not only at the end of the join.
- **Hash indexes**: equalities used by joins (`ON a.x = b.y`, or `WHERE a.x = b.y` in a cross join) and by
  filters (`col = value`) look up a hash index. The index is built on first use (on the second use for
  constant filters) and dropped by insert, update and delete. It is consistent with JavaScript loose
  equality (`5 == "5"`).
- **Writes**: `insert` (`runInsert`) checks every key before writing the first row, so an error writes
  nothing; the existing keys are read only when an explicit key has to be checked. `update` (`runUpdate`)
  runs like a select (`execute`, also with joins), collects the rows of every table of `data` (each row once,
  not the `NULL` side of a `LEFT JOIN`), then writes them. The wrapper turns a primary key in `data` into the
  `where` and always sends `data` grouped by table. Indexes of the changed tables are invalidated once per call.
- **Streaming aggregation**: `GROUP BY` aggregates rows while scanning instead of materializing them.
- **HAVING**: its conditions (`Query.havingConj`, parsed like `WHERE`) are evaluated on the groups after the
  aggregation (or on the rows, without `groupBy`), before `ORDER` and `LIMIT`. `WHERE` runs before the groups,
  so the alias of an aggregate there throws `JS-004084`.
- **Sorting**: sort keys are extracted once into typed arrays. Sorting is a stable merge sort on an index
  array, or a top-K selection when there is a `LIMIT`.
- **Comparisons** follow JavaScript semantics (`==`, `<`, `>`), so results match the reference.

## Fixed bugs of the reference implementation

All covered by `npm test` (the `[fix]` cases):

1. `>=`, `<=` and `<>` are recognized (the reference matches `=` first, so `year>=2010` fails).
2. `LIKE` is deterministic: the reference regex has the `g` flag, keeps `lastIndex` between rows and skips
   rows. `%` works as a wildcard anywhere in the pattern (the reference removes it from the middle).
3. `IN` with numbers: `IDgen IN (1, 3, 5)` and `9 IN genIDs` found nothing (strict string/number comparison).
4. Decimal numbers in `WHERE`: `price = 18.50` was not recognized as a number.
5. Several aggregates in the same select: from the second one on, the reference read the wrong row.
6. `MAX`/`MIN`/`SUM` ignored an accumulator equal to 0. `COUNT(1)` returned 0.
7. Insert lost falsy values (`0` became `''`).
8. `LEFT JOIN` + `WHERE` dropped the rows without a match. A `LEFT JOIN` that was not the last table ended
   the row without the following tables.
9. A column used both in a function and in the `WHERE` appeared in the output.
10. A column named like a function (`COUNTRY`) was taken for `COUNT(…)`.
11. Dates: an empty `dateTime` was shown as today's date. `Date.fromStr("2009-06-18")` returns 1923-11-30.
    Input dates are accepted as `Y-m-d [H:i[:s]]` or in the `formatDate.from` format.
12. `checkColJson` returned an undefined variable. `table.col` with a wrong table name and a `WHERE` on a
    function alias threw a `TypeError` instead of a NJWsql error.
13. `GROUP BY` no longer puts `null` and `''` in the same group. `LIMIT` is applied to one-row results too.
14. `LIMIT` accepts only positive integers (the offset of `offset, count` can also be 0) and at most two
    values. The reference used `-1` as the "invalid" value, so it rejected `-1` but accepted other negative
    numbers, rounded decimals and ignored a third value. Each case has its own code: `JS-004100` more than two
    values, `JS-004101` invalid count, `JS-004102` invalid offset. In the reference an invalid count was
    `JS-004100`.
15. `ORDER BY` accepts only `ASC` and `DESC` (`JS-004095`): the reference took any other word as `ASC` and
    ignored the words after the direction.
16. The same alias for two different columns of the select throws `JS-004065`: the reference kept only the
    last one. `selectrow` no longer changes the query object it receives (the reference added `limit`).
17. `COUNT(*)` counts all the rows: the reference threw `JS-004061` (column `*` not found). The parser turns
    `*` into the literal `1`, so it is never `null` and in a `LEFT JOIN` the rows without a match are counted
    too. `*` in the other functions is still `JS-004061`.
18. Aggregates without `groupBy` always give one row: with no matching row `COUNT` is `0` and `SUM`, `MIN`,
    `MAX` and the other columns are `null`, as in SQL. The reference returned no rows. With `groupBy` there are
    still no groups and no rows.
19. `ORDER BY` on a column with `NULL` values: the comparison of `NULL` with a value was false both ways
    (`NULL` was taken as `0` but not equal to it), so the sort put `NULL` in a position that depended on the
    order of the rows. `NULL` is now the smallest value, as in MySQL: first with `ASC`, last with `DESC`, and
    before the empty string (`sortCompare` in `exec.ts`, used by the merge sort and by the top-K selection).
20. Quotes inside strings: a string ended at the first quote of the same kind, so `"a \"b\""` was cut and threw
    `JS-004083`; `bracketsBalanced` skipped only double-quoted strings (`txt = '(a'` threw `JS-004191`);
    `CONCAT` accepted only double-quoted strings. `quoteEnd` and `unquote` in `lexer.ts` read every string,
    with the escapes of MySQL (see Behaviour differences).

## Extensions

`INNER JOIN` / `JOIN … ON`, `LEFT OUTER JOIN`, `NOT LIKE`, `NOT IN`, `IS [NOT] NULL`, `NOT`, `!=`,
single-quoted strings, case-insensitive keywords, `COUNT(*)`, `MIN` / `MAX` of `date` and `dateTime` columns
(compared as `Y-m-d` text, empty values skipped, result formatted like the column: `Func.dateType` is added to
`fmt` in the output of the module), `having`, the aliases of the select (of columns and of functions, not of
aggregates) in `where`, which MySQL does not allow (`Query.resolveCondCol`).

## Behaviour differences

- The data passed to `set()` is copied. Changing those arrays later has no effect, and `update` does not
  modify the original objects. Use `export()` to read the data back.
- The columns of the result follow the order of `select` (`Query.slotSelOrder`). The reference put the table
  columns first, in the order of `from`, then the row functions and the aggregates.
- Formats (`rowsBuild`): one map `alias → format`, filled with the date formats of the module (`fmt`) and
  then with `query.format`, applied in a single pass per row as `row[alias] = this['formatCol' + func]( row,
  {...format, alias} )`, as in the reference. A format of the query replaces the date format of the same column,
  so it receives the stored `Y-m-d` value; the reference applied both, and the function received the value
  already formatted. A format on a column that is not in the result (also a hidden one, used only by `order`
  or `where`) throws `JS-004060`.
- Strings, as in MySQL: `\"`, `\'`, `\\`, `""`, `''`, `\n`, `\r`, `\t`; a backslash before another character is
  removed (in the reference it was a plain character). `Tok.raw` keeps the source text of a string for
  `LIKE`: there `unquote(…, like = true)` keeps `\%` and `\\` escaped, and `likeMatch` reads them as literal
  characters. Unlike MySQL, `_` is not a wildcard, `\\` in `LIKE` is a backslash (MySQL needs `\\\\`), and
  `LIKE` is always case-insensitive.
- `NULL` in `where` and `ON`, as in SQL: a comparison with a `NULL` operand is false, also when negated
  (`IS [NOT] NULL` excepted, `Expr.isNull`). The parser pushes `NOT` down to the comparisons with De Morgan
  (`negate` in `query.ts`, `Expr.not`), so the third value "unknown" of SQL is never needed: with `NOT` above
  them, comparisons with `NULL` stay false. A negated `=` is not used as an index probe. The reference used
  the JavaScript semantics (`null != 9` true, `null` as `0` in `>` and `<`, as `''` in `LIKE`).
- `CONCAT` takes `NULL` as an empty string (in SQL the result is `NULL`; like MySQL `CONCAT_WS`). Numbers use the
  JavaScript form (`1e-7`, MySQL `0.0000001`). A text compared with a number is converted with the JavaScript
  rules (`"50% off" > 9` is false, `NaN`; MySQL reads `50`).
- `value IN column` splits the value on commas only, with trim (`splitCommas`): it is data, not SQL, so quotes
  are plain characters. Unlike `FIND_IN_SET`, the items are trimmed.
- Only the columns declared in `column` are read. Missing keys become `null`.
- `set()` converts every value to the type of its column while reading it (`Column.valueCheck` in `table.ts`, with
  the rules of `checkColValue` of the wrapper and the same error codes); dates are checked and normalized by
  `dateNormalize` like `dateParse` of the wrapper, without the `formatDate` format and `Date` objects, which only
  `insert` and `update` accept. The reference loaded the values as they were. An empty value in a numeric column
  is `NULL` (in the reference `''`, counted as `0` by the aggregates).
- Storage format: `{db: {table: {column, data}}}` under the key `njwsqlService-<name>`. As in the reference,
  it is written only after insert, update and delete.
- `delete` returns `{table: [ids]}` with an array of IDs, instead of the `Set` of the reference.
- No dependencies, and no automatic instance: create it with `new njwsqlService()`. Error messages are in
  `_cfg.lang.error`.
- Debug logs are plain objects, printed in the console or passed to a function (see below), instead of
  calls to an external debugger.

## Debug

`set({stats: true})` turns the measures on and enables the phase markers in the module (`setDebug`). Each
public call (`set`, `reset`, `query`, `export`) is one measure, kept in `this.stats` and returned by
`debugStats()`: `statsStart` opens it, `statsAdd` records a phase, `statsResults` stores the row statistics of a
select, `statsEnd` closes it. A public call made inside another (`reset` → `set`, `update` → `export` for the
storage) is appended to `func` and increases `depth`, so the measure is closed only by the outer call. An
error (`throwError` → `statsError`) records `error` and closes the measure at any depth.

`debug` only decides where a closed measure goes: `set({debug: true})` prints it in the console,
`set({debug: fn})` passes it to `fn` as `{type: 'stats', …}`, with debug off it is not logged.

- Timings: at the end of each phase the module calls the imported `performance(id)`, where `id` is the value
  of a `P_…` constant of `src/assembly/debug.ts`. The wrapper measures the elapsed time and records it with the
  label found in `_cfg.lang.performance['p' + id]` (`query from`, `query where`, `rows request`,
  `result order`, …). The extra phases `wasm input` / `wasm output` are the JSON transfer to and from the
  module. `npm test` checks that every constant has its label. With `stats: false` no call is made. A phase
  is recorded only when the query has its clause: `query group by`, `query having`, `result having`,
  `result order`, `result limit` are missing from a query without `groupBy`, `having`, `order`, `limit`.
  Each `parse…` method of `Query` records its own phase. `insert` and `update` show `query from` twice: the
  wrapper first asks the module for the tables of `from` (to check the data), then runs the command.
- Errors name the function that found them: `fail( 'resolveCol', … )` in the module becomes
  `wasm.resolveCol`, `throwError( 'checkColValue', … )` in the wrapper `njwsqlService.checkColValue`. `npm test`
  checks that every named function exists.
- Statistics (possible, processed, found, returned rows) are counted by the module only with `stats: true`
  and stored in `result` of the select measure. With indexes the "processed" rows are fewer than in the
  reference.

Compared with the reference: "Returned" is correct for one-row results too (the reference shows 0), "Found"
includes LEFT JOIN rows without a match.

## Tests

`npm test` (`test/run.mjs`) runs the cases of `test/cases.mjs` on `dist/njwsql.js` with the fixed data of
`test/data.mjs`:

- the queries of `SAME`, in sequence, compared with `test/expected.json`. The expected results were checked
  against the reference implementation, query by query;
- the fixed bugs (`EARLY`, `FIXED`), with their expected results written explicitly;
- every error code (`ERRORS`), each case on a new database. A check extracts all the `JS-` codes thrown by
  `src/njwsql.js` and `src/assembly/` and fails if one is not caused by any test or has no text in
  `_cfg.lang.error`. `JS-004030` and `JS-004180` cannot be caused through the public API, so their cases call
  the module directly;
- `export()`, the alignment of the debug phases with `src/assembly/debug.ts`, and the debug logs.

`node test/run.mjs --update` regenerates `test/expected.json` from the current results: run it only after
checking that the change in the results is intended.

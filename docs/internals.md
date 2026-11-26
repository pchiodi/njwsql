# NJWsql internals

This document describes how the WebAssembly engine works and how it differs from the original
pure-JavaScript implementation (the reference, not included in this repository), which has the same public API.

## Architecture

```
src/njwsql.js         JavaScript wrapper (the public API)
  ├─ validates the query object, checks and normalizes values on insert/update, formats dates
  ├─ storage (localStorage), error messages, statistics and debug logs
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
| `run` | `["select", select, from, where, groupBy, order, limit]` | `{cols, all, fmt, types, stats?, rows: [[…],…]}` |
| `run` | `["delete", from, where, order, limit]` | `{del: {table: [ids]}, n}` |
| `run` | `["update", from, [["col", value],…]]` | `{ids, n, pm}` |
| `run` | `["from", from, limit]` | `["table",…]` |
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
- **Streaming aggregation**: `GROUP BY` aggregates rows while scanning instead of materializing them.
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

## Extensions

`INNER JOIN` / `JOIN … ON`, `LEFT OUTER JOIN`, `NOT LIKE`, `NOT IN`, `IS [NOT] NULL`, `NOT`, `!=`,
single-quoted strings, case-insensitive keywords.

## Behaviour differences

- The data passed to `set()` is copied. Changing those arrays later has no effect, and `update` does not
  modify the original objects. Use `export()` to read the data back.
- Only the columns declared in `column` are read. Missing keys become `null`.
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
  module. `npm test` checks that every constant has its label. With `stats: false` no call is made.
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

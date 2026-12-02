# NJWsql query reference

A query is an object: `$JDB.query({ command, select, from, where, groupBy, having, order, limit, format, data })`.
All the clause values are strings (`limit` can also be a number). Keywords are case-insensitive.

## `select`

| Form | Example |
|---|---|
| all the columns | `'*'`, `'book.*'` |
| column | `'title'`, `'book.title'` (needed when the name is in two tables, else `JS-004063`) |
| alias | `'title AS t'` (`AS` required; the alias cannot be the name of an existing column, `JS-004065`) |
| count | `'COUNT(*) AS n'`, `'COUNT(book.IDbook) AS n'` |
| sum | `'SUM(price) AS total'` (numeric columns) |
| min / max | `'MIN(price) AS low'`, `'MAX(added) AS last'` (numbers and dates, not text, `JS-004070`) |
| concat | `'CONCAT(name, " ", surname) AS full'` (not nested; `NULL` becomes `''`) |
| random | `'RAND() AS r'` with `order: 'r'` to shuffle (no arguments) |

Every function needs `AS alias`. Aggregates (`COUNT`, `SUM`, `MIN`, `MAX`) without `groupBy` return one row.
The keys of the result rows are the names as written: `'book.title'`, or the alias.

## `from`

| Form | Example |
|---|---|
| one table | `'book'` |
| cross join filtered by `where` | `from: 'loan, book', where: 'loan.bookID = book.IDbook'` |
| inner join | `'loan JOIN book ON loan.bookID = book.IDbook'` (`INNER JOIN` too; without `ON` = cross join) |
| left join | `'author LEFT JOIN book ON book.autID = author.IDaut'` (`ON` required) |
| several | `'loan JOIN book ON loan.bookID = book.IDbook JOIN member ON loan.memID = member.IDmem'` |

Up to 61 tables. A table cannot appear twice (`JS-004055`), there are no table aliases, no `RIGHT JOIN`.
Joins and `=` conditions use hash indexes: joins on large tables are fast.
`insert` and `delete` work on one table; `update` can work on several (see below).

## `where` and `having`

| Operator | Example |
|---|---|
| comparison | `year = 2015`, `year <> 2015`, `year != 2015`, `price > 10`, `price <= 9.5` |
| two columns | `pages > year` |
| text | `country = "Italy"` or `country = 'Italy'` (always in quotes) |
| dates | `added >= "2026-01-01"`, `returned = ""` (no date) |
| like | `title LIKE "%night%"`, `title NOT LIKE "The%"` (case-insensitive; `%` wildcard, `_` is literal, `\\%` = `%`) |
| in | `IDbook IN (1, 2, 3)`, `country IN ("Italy", "Spain")`, `NOT IN (…)` (text in quotes, `JS-004153`) |
| value in a list column | `5 IN genIDs` where `genIDs` is `'1,5,9'` (like MySQL `FIND_IN_SET`) |
| null | `email IS NULL`, `email IS NOT NULL` |
| logic | `AND`, `OR`, `NOT`, brackets: `(year < 2000 OR year > 2020) AND NOT price > 30` |

- `where` can use the aliases of the select columns (an extension to SQL), not the aliases of aggregates
  (`JS-004084`): those go in `having`.
- `having` has the same syntax and is applied to the groups: `having: 'n > 1 AND total < 100'`.
- `NULL`: any comparison with `NULL` is false, also when negated. `n <> 9 OR n IS NULL` to include them.
- Comparisons follow JavaScript: `"5" = 5` is true; `=` on text is case-sensitive.
- Strings: `\"`, `\'`, `\\`, `""`, `''`, `\n`, `\r`, `\t` as in MySQL. In a JS string write the backslash as `\\`:
  `where: 'title = "The \\"Lighthouse\\""'`.
- Values coming from users must be escaped (quotes and backslashes) before going into the string.

## `groupBy`

`groupBy: 'author.surname'`, `groupBy: 'country, year'`. Columns or aliases of columns (`cat AS c` with
`groupBy: 'c'`), not aliases of aggregates (`JS-004096`).

## `order`

`order: 'year DESC, title'`, `order: 'books DESC'` (alias). Direction `ASC` (default) or `DESC` only
(`JS-004095`). A column not in the select can be used. Stable sort; `NULL` first with `ASC`. Without `order` the
rows are in insertion order.

## `limit`

`limit: 10`, `limit: '10'`, `limit: '20, 10'` (skip 20, return 10). Count: positive integer (`JS-004101`);
offset: integer `>= 0` (`JS-004102`). No default limit. `selectrow` always returns one row (or `false`).

## `format`

`format: { column: { func: 'Name', ...options } }` calls `njwsqlService.prototype.formatColName( row, format )`
for each row; `format.alias` is the column name, the other options are free. The column must be in the result
(`JS-004060`), the function must exist (`JS-004110`). Built-in: `Date`, `DateTime` (applied automatically to date
columns with `formatDate.from`; a query format replaces them and receives the stored `Y-m-d` value).

Use it for what the query cannot compute, e.g. an expression:

```js
njwsqlService.prototype.formatColTotal = function( row, format ){
	return row.price * row.qty;
};
$JDB.query({ command: 'select', select: 'price, qty, price AS total', from: 'item', format: { total: { func: 'Total' } } });
```

The formatted value cannot be used in `where`, `order`, `groupBy` or aggregates.

## `insert`

```js
$JDB.query({ command: 'insert', from: 'book', data: { title: 'New', year: 2026 } });          // { inserted: [16] }
$JDB.query({ command: 'insert', from: 'book', data: [{ title: 'A' }, { title: 'B' }] });       // { inserted: [17, 18] }
$JDB.query({ command: 'insert', from: 'book', data: { IDbook: 100, title: 'C' } });           // explicit key if free
```

A primary key `0`, empty or missing is automatic. An existing key throws `JS-004035`. Missing columns are `NULL`
(as in `set()`): find them with `IS NULL`, not with `= ""`.
All the rows are checked first: an error writes nothing.

## `update`

```js
$JDB.query({ command: 'update', from: 'book', data: { IDbook: 3, price: 17.5 } });                    // one row by key
$JDB.query({ command: 'update', from: 'loan', where: 'returned = ""', data: { fine: 5 } });            // rows found
$JDB.query({ command: 'update', from: 'book', where: 'year < 2000', order: 'price', limit: 5, data: { price: 1 } });
$JDB.query({ command: 'update', from: 'loan, book', where: 'loan.bookID = book.IDbook AND loan.returned = ""',
	data: { loan: { fine: 5 }, book: { price: 10 } } });                                             // several tables
```

Returns `{ updated: { table: [ids] } }`. The primary key cannot be changed. Key in `data` = shortcut for `where`:
not with `where` (`JS-004033`), not `0` (`JS-004032`), not with several tables (`JS-004034`). Without key and
without `where`, every row is updated. Several tables: `data` grouped by table (`JS-004037`), no `order` / `limit`
(`JS-004036`). The table needs a `primary` column (`JS-004031`).

## `delete`

```js
$JDB.query({ command: 'delete', from: 'loan', where: 'returned = ""', order: 'IDloan DESC', limit: 10 });
$JDB.query({ command: 'delete', from: 'loan' });     // all the rows (TRUNCATE)
```

Returns `{ deleted: { loan: [ids] } }`. One table.

## Statistics and debug

```js
$JDB.set({ stats: true, debug: true });                  // measures logged in the console
$JDB.set({ stats: true, debug: (log) => console.log(log) });
const m = $JDB.debugStats(false);                        // { func, info, time, data: [phases], result, error }
$JDB.debugTable(['book'], false);                        // [{ title, data }]: columns, types, rows
```

`result` (select only): `possible`, `processed`, `found`, `returned` rows. With `stats: false` there is no cost.

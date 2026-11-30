# MySQL compatibility

NJWsql runs SQL-like queries on JSON data in memory. A query is an object, with the SQL clauses as its keys:
`{ command, select, from, where, groupBy, order, limit, format }` (see the
[README](../README.md#querying-queryq)). It is not a full MySQL server: this page lists what MySQL offers and
what NJWsql does with it. The results of the supported features have been compared with MariaDB 10.11 on the
test data of the repository; this comparison needs a database server, so it is run during development and is not
part of the tests of the build (`npm test`).

| Status | Meaning |
|---|---|
| ✅ | Supported, as in MySQL |
| ✳️ | Supported, with some differences (see the notes) |
| 🗓 | Not supported yet, planned |
| ❌ | Not planned: out of the scope of an in-memory engine, or there is another way |

## Commands

| MySQL | Status | NJWsql |
|---|---|---|
| `SELECT` | ✅ | `command: 'select'`. `selectrow` returns the first row only, or `false` |
| `INSERT`, also of several rows | ✅ | `command: 'insert'`, `data` an object or an array of objects. All or nothing: an error writes no row |
| `UPDATE … SET … WHERE … ORDER BY … LIMIT` | ✅ | `command: 'update'`, `data` the values to write. A primary key in `data` is a shortcut for `where` |
| `UPDATE a JOIN b … SET a.x = …, b.y = …` (several tables) | ✳️ | `data` grouped by table: `{ a: { x: … }, b: { y: … } }` |
| `INSERT … ON DUPLICATE KEY UPDATE`, `REPLACE` | 🗓 | |
| `DELETE … WHERE … ORDER BY … LIMIT` | ✅ | `command: 'delete'`, one table. Returns the deleted IDs |
| `DELETE` on several tables | ❌ | one `delete` for each table |
| `TRUNCATE TABLE` | ✅ | `delete` without `where` |
| `CREATE TABLE` | ✳️ | `set({ db: { table: { column, data } } })`. A table with the same name is replaced, with its data; the other tables do not change |
| `ALTER TABLE` | ✳️ | `export()` the table, change `column` (new columns are `null`) and load it again with `set()` |
| `DROP TABLE` | ✳️ | `reset()` drops all the tables; there is no way to drop one table only |
| `CREATE INDEX` | ✳️ | automatic: hash indexes are built when needed, for `=` filters and joins |
| `SHOW TABLES`, `DESCRIBE` | ✳️ | `export()`, `debugTable()` |
| Transactions (`BEGIN`, `COMMIT`, `ROLLBACK`) | ❌ | |
| Prepared statements, parameters (`?`) | 🗓 | today the values are written in the query strings: escape quotes and backslashes in values that come from users |
| Views, stored procedures, functions, triggers, events | ❌ | |
| Users, `GRANT`, `REVOKE` | ❌ | |

## SELECT

| MySQL | Status | NJWsql |
|---|---|---|
| `col`, `table.col`, `*`, `table.*` | ✅ | |
| `col AS alias` | ✳️ | `AS` is required (`title t` is not accepted). An alias cannot have the name of an existing column |
| `DISTINCT` | 🗓 | today: `groupBy` on the same columns |
| Literals in the select (`1 AS one`, `"x" AS s`) | 🗓 | today: `CONCAT("x") AS s` (the result is always text) |
| Expressions in the select (`price * qty AS total`) | ✳️ | on the result only, with a custom format: see [the note](#functions-on-the-result-custom-formats) |
| `FROM a, b` + `WHERE` | ✅ | up to 61 tables, as in MySQL |
| `[INNER] JOIN … ON` | ✅ | without `ON` it is a cross join, as in MySQL |
| `LEFT [OUTER] JOIN … ON` | ✅ | `ON` is required (`JS-004056`) |
| `RIGHT [OUTER] JOIN` | ❌ | swap the tables and use `LEFT JOIN` |
| `CROSS JOIN` | 🗓 | today: `FROM a, b` |
| `JOIN … USING (col)`, `NATURAL JOIN` | ❌ | `ON a.col = b.col` |
| Table aliases (`book b`, `book AS b`) | 🗓 | needed for self-joins: today a table cannot appear twice in `from` |
| `WHERE` | ✅ | see Operators. Unlike MySQL, an alias of the select can be used in `where`, except the aliases of the aggregates (use `having`) |
| `GROUP BY` | ✅ | columns and aliases (not the aliases of the aggregates, `JS-004096`). Aggregates without `groupBy` return one row |
| `GROUP BY … WITH ROLLUP` | ❌ | |
| `HAVING` | ✅ | `having`. `where` cannot use the aliases of the aggregates (error `JS-004084`) |
| `ORDER BY col [ASC\|DESC]` | ✅ | columns, aliases, columns not in the select. Stable sort, `NULL` first with `ASC` |
| `ORDER BY 2` (position), `ORDER BY` an expression | ❌ | use the column or an alias |
| `LIMIT n`, `LIMIT offset, n` | ✅ | |
| `LIMIT n OFFSET m` | 🗓 | today: `limit: 'm, n'` |
| `UNION` | ❌ | two queries, joined in JavaScript |
| Subqueries (`IN (SELECT …)`, `FROM (SELECT …)`, `EXISTS`) | ❌ | `IN (SELECT …)` throws `JS-004153` |
| `WITH` (common table expressions) | ❌ | |
| Window functions (`OVER`, `ROW_NUMBER`, …) | ❌ | |

## Operators

| MySQL | Status | NJWsql |
|---|---|---|
| `=`, `<>`, `!=`, `<`, `<=`, `>`, `>=` | ✳️ | text and numbers are compared with the JavaScript rules (`"5" = 5` is true, `"50% off" > 9` is false); text is case-sensitive, MySQL usually is not |
| Comparison between two columns (`pages > year`) | ✅ | |
| `AND`, `OR`, `NOT`, brackets | ✅ | |
| `XOR` | ❌ | |
| `IS NULL`, `IS NOT NULL` | ✅ | `NULL` in comparisons as in SQL: never true, also when negated |
| `<=>` (NULL-safe equal) | 🗓 | |
| `IN (…)`, `NOT IN (…)` | ✅ | strings in quotes: a word without quotes throws `JS-004153` |
| `value IN column` | ✅ | NJWsql only: the column contains a comma-separated list (like `FIND_IN_SET`) |
| `BETWEEN … AND …` | 🗓 | today: `col >= a AND col <= b` |
| `LIKE`, `NOT LIKE` | ✳️ | `%` is the wildcard and `\%` a literal `%`. `_` is not a wildcard. Always case-insensitive, accents are distinct |
| `LIKE … ESCAPE` | ❌ | the escape is `\` |
| `REGEXP`, `RLIKE` | 🗓 | |
| `+`, `-`, `*`, `/`, `%`, `DIV` | 🗓 | in the select and in `where` |
| `CASE WHEN … THEN … END` | 🗓 | |
| `IS TRUE`, `IS FALSE`, `TRUE`, `FALSE` | ❌ | `= 1`, `= 0` |

Strings, as in MySQL: `"…"` or `'…'`, with `\"`, `\'`, `\\`, `""`, `''`, `\n`, `\r`, `\t`.

## Aggregate functions

| MySQL | Status | NJWsql |
|---|---|---|
| `COUNT(col)`, `COUNT(*)`, `COUNT(1)` | ✅ | an alias is required, as for every function: `COUNT(*) AS n` |
| `COUNT(DISTINCT col)` | 🗓 | |
| `SUM` | ✅ | numbers |
| `MIN`, `MAX` | ✳️ | numbers and dates; text is not accepted |
| `AVG` | 🗓 | |
| `GROUP_CONCAT` | 🗓 | |
| `STD`, `VARIANCE`, `BIT_AND`, `JSON_ARRAYAGG`, … | ❌ | |
| An aggregate of an expression (`SUM(price * qty)`) | 🗓 | with the arithmetic operators |

## String functions

| MySQL | Status | NJWsql |
|---|---|---|
| `CONCAT` | ✳️ | `NULL` is an empty string (as `CONCAT_WS`, in MySQL the result is `NULL`); not nested; in `where` only through its alias |
| `CONCAT_WS` | 🗓 | |
| `UPPER`, `LOWER` | 🗓 | |
| `TRIM`, `LTRIM`, `RTRIM` | 🗓 | |
| `LENGTH`, `CHAR_LENGTH` | 🗓 | |
| `SUBSTRING`, `LEFT`, `RIGHT` | 🗓 | |
| `REPLACE` | 🗓 | |
| `LOCATE`, `INSTR` | 🗓 | |
| `LPAD`, `RPAD`, `REPEAT`, `REVERSE` | ❌ | on the result, with a custom format: see [the note](#functions-on-the-result-custom-formats) |
| `FIND_IN_SET` | ✅ | `value IN column` |
| `FORMAT` (numbers) | ❌ | on the result, with a custom format: see [the note](#functions-on-the-result-custom-formats) |

## Numeric functions

| MySQL | Status | NJWsql |
|---|---|---|
| `RAND()` | ✳️ | in the select only (e.g. `ORDER BY` its alias) |
| `ROUND`, `FLOOR`, `CEIL`, `ABS`, `MOD` | 🗓 | |
| `POW`, `SQRT`, `LOG`, `SIN`, … | ❌ | on the result, with a custom format: see [the note](#functions-on-the-result-custom-formats) |

## Date functions

| MySQL | Status | NJWsql |
|---|---|---|
| `DATE_FORMAT` | ✳️ | output only: `formatDate` in `set()`, or `format` in a query |
| `NOW()`, `CURDATE()` | 🗓 | |
| `YEAR`, `MONTH`, `DAY` | 🗓 | today: `LIKE "2026-11%"` |
| `DATEDIFF`, `DATE_ADD`, `DATE_SUB`, `INTERVAL` | 🗓 | |
| `TIMESTAMPDIFF`, `WEEK`, `DAYOFWEEK`, time zones | ❌ | on the result, with a custom format: see [the note](#functions-on-the-result-custom-formats) |

## Control flow and conversion

| MySQL | Status | NJWsql |
|---|---|---|
| `IFNULL`, `COALESCE` | 🗓 | |
| `IF`, `NULLIF` | 🗓 | |
| `CAST`, `CONVERT` | ❌ | the column type decides |

## JSON

| MySQL | Status | NJWsql |
|---|---|---|
| `JSON` column | ✳️ | type `json`: stored and returned, but it cannot be used in `where` |
| `JSON_EXTRACT`, `->`, `->>` | ❌ | on the result, with a custom format (`row.meta.key`): see [the note](#functions-on-the-result-custom-formats) |

## Column types

| MySQL | Status | NJWsql |
|---|---|---|
| `INT`, `BIGINT`, `TINYINT`, … | ✳️ | `int`: a JavaScript number, exact up to 2^53 |
| `INT AUTO_INCREMENT PRIMARY KEY` | ✅ | `primary`: one for each table |
| `DOUBLE`, `FLOAT` | ✅ | `number` |
| `DECIMAL` | ✳️ | `number`: floating point, not fixed decimals |
| `VARCHAR`, `CHAR`, `TEXT` | ✅ | `string`, without a length limit |
| `DATE`, `DATETIME`, `TIMESTAMP` | ✅ | `date`, `dateTime`: `Y-m-d` and `Y-m-d H:i:s`, formatted on output |
| `TIME`, `YEAR` | ❌ | `string`, `int` |
| `BOOLEAN` | ✳️ | `int` with `0` and `1` |
| `ENUM`, `SET` | ❌ | `string`, `value IN column` |
| `BLOB`, `BINARY` | ❌ | |
| `JSON` | ✳️ | `json` (see JSON) |
| Composite primary keys, `UNIQUE`, `FOREIGN KEY` | ❌ | |
| `NOT NULL`, `DEFAULT` | 🗓 | |

## Other differences

- Row order without `ORDER BY`: the order of insertion (in MySQL it is not defined).
- Text comparisons are case-sensitive and accents are distinct, as with a binary collation (`utf8mb4_bin`);
  MySQL tables usually use a case-insensitive collation (`utf8mb4_general_ci`), which also ignores accents and
  trailing spaces in comparisons and `GROUP BY`.
- Dates are formatted on output (`formatDate`); in `where` they are compared as `Y-m-d` text.
- Every function in the select needs an alias.

## Functions on the result: custom formats

Many functions marked 🗓 (on strings, numbers and dates: `UPPER`, `TRIM`, `SUBSTRING`, `ROUND`, `YEAR`, …) can
already be applied to the result with a custom format: a function `formatCol<Name>( row, format )` added to
`njwsqlService.prototype` receives the whole row and returns the new value of a column (see the
[README](../README.md#formatting-the-result-format)). The 🗓 status means support inside the query, where the
value can be used in `where`, `order`, `groupBy` and aggregates.

For example, an expression such as `price * qty AS total`:

```js
njwsqlService.prototype.formatColTotal = function( row, format ){
	return row.price * row.qty;
};
$JDB.query({ command: 'select', select: 'price, qty, price AS total', from: 'item', format: { total: { func: 'Total' } } });
```

The column of the result must exist (here the alias `price AS total`), and its value cannot be used in `where`,
`order`, `groupBy` or aggregates (see the arithmetic operators).

# NJWsql and MySQL: what to use instead

Summary for porting SQL to NJWsql. Full table: `docs/mysql-compatibility.md` in the repository.

## How SQL maps to a query object

| MySQL | NJWsql |
|---|---|
| `SELECT a, b FROM t WHERE … GROUP BY … HAVING … ORDER BY … LIMIT 20, 10` | `{ command: 'select', select: 'a, b', from: 't', where: '…', groupBy: '…', having: '…', order: '…', limit: '20, 10' }` |
| `SELECT … LIMIT 1` (one row) | `command: 'selectrow'` → `{ row }` or `row: false` |
| `INSERT INTO t (a, b) VALUES (1, 2), (3, 4)` | `{ command: 'insert', from: 't', data: [{ a: 1, b: 2 }, { a: 3, b: 4 }] }` |
| `UPDATE t SET a = 1 WHERE id = 3` | `{ command: 'update', from: 't', data: { id: 3, a: 1 } }` or `data: { a: 1 }, where: 'id = 3'` |
| `UPDATE a JOIN b ON … SET a.x = 1, b.y = 2` | `{ command: 'update', from: 'a, b', where: '…', data: { a: { x: 1 }, b: { y: 2 } } }` |
| `DELETE FROM t WHERE … LIMIT n` | `{ command: 'delete', from: 't', where: '…', limit: n }` |
| `TRUNCATE t` | `{ command: 'delete', from: 't' }` |
| `CREATE TABLE` + data | `set({ db: { t: { column: {...}, data: [...] } } })` (replaces a table with the same name) |
| `ALTER TABLE` | `export({ from: 't' }, false)`, change `column`, `set()` again |
| `DROP TABLE` | `reset()` drops all the tables; no single-table drop |
| `SHOW TABLES`, `DESCRIBE` | `export()`, `debugTable()` |
| `CREATE INDEX` | automatic (hash indexes for `=` and joins) |

## Supported with differences

| Feature | Difference |
|---|---|
| `col AS alias` | `AS` required; every function needs an alias; an alias cannot be a column name |
| `=`, `<`, `>` on text | case-sensitive and accent-sensitive (like `utf8mb4_bin`); JavaScript rules for text vs numbers (`"5" = 5`) |
| `LIKE` | case-insensitive; only `%` is a wildcard, `_` is literal; escape is `\` (no `ESCAPE`) |
| `WHERE` on a select alias | allowed (MySQL does not allow it), except aggregate aliases → `having` |
| `LEFT JOIN` | `ON` required |
| `MIN`, `MAX` | numbers and dates only |
| `CONCAT` | `NULL` is `''` (like `CONCAT_WS`); not nested; in `where` only through its alias |
| `RAND()` | in the select only, no seed argument |
| `DECIMAL` | `number` (floating point) |
| `BOOLEAN` | `int` with 0 / 1 |
| `JSON` column | `json`: stored and returned, not usable in `where` |
| Row order without `ORDER BY` | insertion order |
| `DATE_FORMAT` | output only: `formatDate` in `set()`, or `format` |

## Not supported yet (planned) and the workaround today

| MySQL | Today |
|---|---|
| `DISTINCT` | `groupBy` on the same columns |
| `COUNT(DISTINCT col)` | `groupBy col`, then count the rows in JavaScript |
| `AVG(x)` | `SUM(x) AS s, COUNT(x) AS n`, then `s / n` in JavaScript or a `format` |
| `BETWEEN a AND b` | `x >= a AND x <= b` |
| `LIMIT n OFFSET m` | `limit: 'm, n'` |
| `CROSS JOIN` | `from: 'a, b'` |
| Table aliases, self-joins | not possible: a table appears once in `from` |
| Arithmetic `+ - * /` | a custom `format` on the result, or JavaScript |
| `CASE`, `IF`, `IFNULL`, `COALESCE`, `NULLIF` | a custom `format`, or JavaScript |
| `UPPER`, `LOWER`, `TRIM`, `LENGTH`, `SUBSTRING`, `REPLACE`, `LOCATE` | a custom `format` (on the result only) |
| `YEAR`, `MONTH`, `DAY` | `added LIKE "2026-11%"`, or `added >= "2026-11-01" AND added < "2026-12-01"` |
| `NOW()`, `CURDATE()`, `DATEDIFF`, `DATE_ADD` | compute the date in JavaScript and write it in the query |
| `ROUND`, `FLOOR`, `CEIL`, `ABS`, `MOD` | a custom `format` |
| `GROUP_CONCAT` | group in JavaScript |
| `REGEXP` | `LIKE`, or filter in JavaScript |
| `<=>` | `(a = b OR (a IS NULL AND b IS NULL))` |
| `INSERT … ON DUPLICATE KEY UPDATE`, `REPLACE` | `selectrow` by key, then `insert` or `update` |
| Parameters `?` | write the values in the string, escaping quotes and backslashes |
| `NOT NULL`, `DEFAULT` | check in JavaScript before `insert` |

## Not planned

`RIGHT JOIN` (swap the tables, `LEFT JOIN`), `JOIN … USING` / `NATURAL JOIN` (`ON`), subqueries and `EXISTS`
(two queries), `UNION` (two queries, join the arrays), `WITH`, window functions, `ORDER BY 2` (use the name),
`GROUP BY … WITH ROLLUP`, `XOR`, `IS TRUE` (`= 1`), `CAST` (the column type decides), `JSON_EXTRACT` (custom
`format`), transactions, views, procedures, triggers, users, composite keys, `UNIQUE`, `FOREIGN KEY`,
`DELETE` on several tables (one `delete` per table), types `TIME`, `YEAR` (`string`, `int`), `ENUM` / `SET`
(`string`, `value IN column`), `BLOB`.

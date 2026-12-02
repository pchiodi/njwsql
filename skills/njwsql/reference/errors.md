# NJWsql error codes

The message is `CODE function: text`. `function` is `njwsqlService.<name>` (JavaScript wrapper) or `wasm.<name>`
(WebAssembly engine). A query that throws changes nothing, except `JS-004022`.

## Tables: `set()`, `export()`, `debugTable()`

| Code | Message | Cause and fix |
|---|---|---|
| JS-004000 | Unknown type "…" for column "….…"! | wrong column type, e.g. `'text'`. Use `primary`, `int`, `number`, `string`, `date`, `dateTime`, `json` |
| JS-004001 | Table name "…" is not valid! | `export()` / `debugTable()` with a table that does not exist |
| JS-004002 | Duplicate primary key "…" in the data of table "…"! | two rows with the same key in the `data` of `set()`; no table is changed |

## Query object

| Code | Message | Cause and fix |
|---|---|---|
| JS-004009 | Query type "…" is not valid: the only type allowed is "object"! | `query()` with an SQL string, `null`, nothing, a number or an array: pass one query object |
| JS-004010 | Query key "…" is not a valid parameter! | unknown key, e.g. `sort` instead of `order` |
| JS-004011 | Type "…" of key "…" is not valid (valid types: "…")! | wrong value type, e.g. `limit: [10]`, `where: 5` |
| JS-004012 | Unknown command "…" (available commands: "…")! | `command` must be `select`, `selectrow`, `insert`, `update`, `delete` |
| JS-004013 | Missing parameter "…" required by command "…"! | e.g. `select` without `select` or `from`, `update` without `data` |

## Storage

| Code | Message | Cause and fix |
|---|---|---|
| JS-004020 | Storage option "…" is not valid! | `storage` must be `false` or `{ type: 'web', mode: 'local' \| 'session' }` or `{ type: 'handle', get, set, remove }` (all three functions). `storage: true` is not valid |
| JS-004021 | Storage "…" is not available in this environment! | `type: 'web'` in Node or with storage blocked by the browser: in Node use `type: 'handle'` |
| JS-004022 | Storage "…" is full: the changes are only in memory! | the browser quota (~5 MB) is full: the query was applied in memory but not saved. Save less data or use `type: 'handle'` (e.g. IndexedDB) |

## `from`

| Code | Message | Cause and fix |
|---|---|---|
| JS-004050 | FROM clause not found! | `from` empty |
| JS-004051 | Too many tables selected: … (limit …)! | more than 61 tables; `insert` and `delete` take one table |
| JS-004053 | Table "…" not found! | typo in the table name, or the table was not loaded with `set()` |
| JS-004055 | Table "…" appears twice in FROM! | no self-joins and no table aliases |
| JS-004056 | LEFT JOIN of table "…" needs an ON condition! | add `ON a.col = b.col` |

## `select`, aliases, functions

| Code | Message | Cause and fix |
|---|---|---|
| JS-004060 | No valid data found for column "…"! | `format` names a column that is not in the result |
| JS-004061 | Column "…" not found in any table! | typo; a text value without quotes in `where` (`name = Rossi` → `name = "Rossi"`); a column alias without `AS`; `*` in a function other than `COUNT` |
| JS-004063 | Column "…" needs the table name: the name is ambiguous between "…". | the column is in two tables: write `table.col` |
| JS-004064 | Column "…" has a wrong table name "…"! Valid names: "…". | `table.col` with a table that is not in `from` |
| JS-004065 | Duplicate select alias "…"! | the same alias twice, or an alias equal to a column name (`SUM(price) AS price` → `AS total`) |
| JS-004070 | Error in select function "…": … | function without `AS alias`; `SUM` on a non-numeric column; `MIN` / `MAX` on text; `RAND(5)` |

## `where` and `having`

| Code | Message | Cause and fix |
|---|---|---|
| JS-004080 | WHERE clause "…" is too short! | `where` that is not a condition, e.g. `'a'` |
| JS-004083 | Invalid query operand "…"! | two conditions without `AND` / `OR` |
| JS-004084 | Aggregate "…" cannot be used in WHERE: use HAVING! | move the condition on `COUNT` / `SUM` / `MIN` / `MAX` aliases to `having` |
| JS-004085 | HAVING clause "…" is too short! | `having` that is not a condition |
| JS-004088 | No condition found (missing operator)! | a condition without a value: `year=`, `year > 2000 AND` |
| JS-004089 | Malformed value "…"! | not a number, a quoted string or a column: `year IS 5`, `year>>2000` |
| JS-004150 | LIKE parsing error: the value after LIKE must be a string in quotes. | `title LIKE "%night%"` |
| JS-004152 | IN parsing error: the value after IN must be a list of values in round brackets. | `IN (5)`, commas between values, list not empty |
| JS-004153 | IN parsing error: value "…" must be a string in quotes or a number! | quote the text values; subqueries `IN (SELECT …)` are not supported |
| JS-004191 | Unbalanced brackets! | a bracket not closed or not opened |

## `groupBy`, `order`, `limit`, `format`

| Code | Message | Cause and fix |
|---|---|---|
| JS-004095 | Invalid order value "…"! | direction must be `ASC` or `DESC` |
| JS-004096 | Aggregate "…" cannot be used in GROUP BY! | group by the columns, not by the alias of `COUNT` / `SUM` / … |
| JS-004100 | Limit "…" can have at most two arguments separated by a comma! | `limit: 'count'` or `'offset, count'` |
| JS-004101 | Limit count "…" must be a positive integer! | digits only, `> 0` |
| JS-004102 | Limit offset "…" must be a positive integer or 0! | digits only, `>= 0` |
| JS-004110 | Invalid format function "…"! | `format: { col: { func: 'Name' } }` needs `njwsqlService.prototype.formatColName` |

## `insert`, `update`, `delete` and values

| Code | Message | Cause and fix |
|---|---|---|
| JS-004030 | Column "…" not found in table "…"! | checked inside the engine; through `query()` an unknown column gives JS-004061 first |
| JS-004031 | The primary key of table "…" is required to run the query! | the table has no `primary` column |
| JS-004032 | Primary key "…" is 0 or empty: use the insert command to add a row! | `update` with key `0`: use `insert` |
| JS-004033 | Primary key "…" in data cannot be used together with WHERE! | use either the key in `data` or `where` |
| JS-004034 | Primary key "…" in data cannot be used with more than one table: use WHERE! | several tables: filter with `where` |
| JS-004035 | Duplicate primary key "…" in table "…"! | `insert` with an existing key, or the same key twice: omit the key to get an automatic one |
| JS-004036 | ORDER and LIMIT cannot be used to update more than one table! | remove `order` / `limit` |
| JS-004037 | Update of more than one table: data must be grouped by table ({ table: { column: value } })! | `data: { loan: { fine: 0 } }` |
| JS-004122 | Value "…" is not an integer in column "….…"! | `int` / `primary` column with text or decimals |
| JS-004160 | Value "…" is not a string in column "….…"! | object or boolean in a `string` column |
| JS-004162 | Value "…" is not a number in column "….…"! | text in a `number` column |
| JS-004163 | Value "…" is not a date in column "….…"! | date that does not exist or in another format; in `set()` only `Y-m-d` [`H:i:s`] |
| JS-004164 | Value "…" is not a valid json object in column "….…"! | array or text in a `json` column: plain objects only |

## Internal

| Code | Message | Cause and fix |
|---|---|---|
| JS-004180 | Internal WASM error: … (file …, line:…, col:…) | a bug of the engine: report it with the query that caused it |

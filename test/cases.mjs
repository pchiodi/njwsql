// Copyright (c) 2026 Paolo Chiodi
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
// If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

// njwsqlService test cases on the fixed data of test/data.mjs, run in this order:
//  - EARLY: fixed bugs of the original JavaScript version, checked on the initial data (expected result)
//  - SAME:  queries and changes in sequence (result saved in test/expected.json; [name, query, map?]
//           where map transforms the result before the comparison, e.g. for RAND)
//  - FIXED: other fixed bugs, checked after the changes of SAME (expected result)
// Used by test/run.mjs and by the comparison with the original JavaScript version.
import { testDbConfig } from './data.mjs';

const DATA = testDbConfig().db;
const rows = (t) => DATA[t].data;
const ids = (list) => list.map(IDedge => ({ IDedge }));
const edgeIds = (f) => ids(rows('edge').filter(f).map(r => r.IDedge));
const edge = (where) => ({ command: 'select', select: 'IDedge', from: 'edge', where, order: 'IDedge' });
// ~ stands for a backslash: the cases are easier to read than with '\\\\'
const bs = (s) => s.replace(/~/g, String.fromCharCode(92));

/////////////////////////////////////////////////////////////////////////////////////////////
// Fixed bugs checked on the initial data (before the changes of SAME)
export const EARLY = [
	['WHERE on a function alias (TypeError in the original)', { command: 'select', select: 'IDaut, CONCAT(name, " ", surname) AS full', from: 'author', where: 'full LIKE "%li%"' },
		[{ IDaut: 1, full: 'Livia Marconetti' }, { IDaut: 11, full: 'Nadia Ferrolli' }]],
	['table.column with a wrong table name (TypeError in the original)', { command: 'select', select: 'foo.title', from: 'book' },
		{ error: 'JS-004064 wasm.resolveCol: Column "foo.title" has a wrong table name "foo"! Valid names: "book".' }],
	['LIMIT applied to a one-row result too', { command: 'select', select: 'IDbook', from: 'book', where: 'IDbook = 1', limit: '1, 1' },
		[]],
	['% in the middle of a LIKE pattern', { command: 'select', select: 'title', from: 'book', where: 'title LIKE "the%lanterns"' },
		[{ title: 'The Bridge of Seven Lanterns' }]],
	['LEFT JOIN not in last position completes the row', { command: 'select', select: 'surname, title, IDloan', from: 'author LEFT JOIN book ON autID = IDaut LEFT JOIN loan ON bookID = IDbook', where: 'IDaut = 12' },
		[{ surname: 'Ortwin', title: null, IDloan: null }]],
	['empty dateTime stays empty (today\'s date in the original with date.js)', { command: 'select', select: 'IDloan, returned', from: 'loan', where: 'IDloan > 11 AND IDloan < 14', order: 'IDloan' },
		[{ IDloan: 12, returned: '' }, { IDloan: 13, returned: '' }]],
];

/////////////////////////////////////////////////////////////////////////////////////////////
export const SAME = [
	['simple select', { command: 'select', select: 'title, year, price', from: 'book', where: 'year>2009', order: 'year DESC' }],
	['select *', { command: 'select', select: '*', from: 'genre' }],
	['table.* + multiple order', { command: 'select', select: 'book.*', from: 'book', where: 'price > 15', order: 'price DESC, title' }],
	['alias AS + limit', { command: 'select', select: 'title AS t, year', from: 'book', order: 'year', limit: 5 }],
	['limit offset,count', { command: 'select', select: 'IDbook', from: 'book', order: 'IDbook', limit: '2,3' }],
	['CONCAT', { command: 'select', select: 'CONCAT(name, " ", surname) AS full, country', from: 'author', order: 'surname' }],
	['COUNT + group by', { command: 'select', select: 'autID, COUNT(IDbook) AS n', from: 'book', groupBy: 'autID', order: 'n DESC, autID' }],
	['SUM + group by', { command: 'select', select: 'autID, SUM(pages) AS tot', from: 'book', groupBy: 'autID', order: 'autID' }],
	['MAX + group by', { command: 'select', select: 'autID, MAX(price) AS mx', from: 'book', groupBy: 'autID', order: 'mx DESC' }],
	['group by with where', { command: 'select', select: 'country, COUNT(IDaut) AS n', from: 'author', where: 'surname <> ""', groupBy: 'country', order: 'country' }],
	['LEFT JOIN', { command: 'select', select: 'surname, title', from: 'author LEFT JOIN book ON book.autID = author.IDaut', order: 'surname, title' }],
	['3-table LEFT JOIN', { command: 'select', select: 'IDloan, title, member.surname', from: 'loan LEFT JOIN book ON IDbook = bookID LEFT JOIN member ON IDmem = memID', order: 'IDloan' }],
	['cross join + where', { command: 'select', select: 'author.name, member.name', from: 'author, member', where: 'author.IDaut = member.IDmem', order: 'author.name' }],
	['AND / OR / brackets', { command: 'select', select: 'title, year, pages', from: 'book', where: '(year < 2000 OR year > 2020) AND pages > 100', order: 'year' }],
	['string equality', { command: 'select', select: 'surname', from: 'author', where: 'country = "Italy"', order: 'surname' }],
	['not equal <>', { command: 'select', select: 'surname, country', from: 'author', where: 'country <> "Italy"', order: 'surname' }],
	['string IN column list', { command: 'select', select: 'title', from: 'book', where: '"9" IN genIDs', order: 'title' }],
	['LIKE prefix', { command: 'select', select: 'title', from: 'book', where: 'title LIKE "a%"', order: 'title' }],
	['selectrow', { command: 'selectrow', select: 'name, surname', from: 'author', where: 'IDaut = 3' }],
	['empty selectrow', { command: 'selectrow', select: 'name', from: 'author', where: 'IDaut = 99' }],
	['date column', { command: 'select', select: 'name, birthDate', from: 'author', order: 'birthDate', limit: 4 }],
	['dateTime column (formatDate)', { command: 'select', select: 'IDmem, registered', from: 'member', where: 'newsletter = 1', order: 'IDmem' }],
	['RAND in order (row count only)', { command: 'select', select: 'IDgen, RAND() AS r', from: 'genre', order: 'r' }, (r) => r.map(x => typeof x.r).join()],
	/////////////////////////////// errors
	['error: missing table', { command: 'select', select: 'a', from: 'nope' }],
	['error: missing column', { command: 'select', select: 'foo', from: 'book' }],
	['error: ambiguous column', { command: 'select', select: 'name', from: 'author, member' }],
	['error: where too short', { command: 'select', select: 'title', from: 'book', where: 'x' }],
	['error: unknown command', { command: 'drop', select: 'a', from: 'book' }],
	['error: missing parameter', { command: 'select', from: 'book' }],
	['error: invalid key', { command: 'select', select: 'title', from: 'book', foo: 1 }],
	['error: key type', { command: 'select', select: 'title', from: 'book', where: 5 }],
	['error: alias required', { command: 'select', select: 'COUNT(IDbook)', from: 'book' }],
	['error: SUM on a string', { command: 'select', select: 'SUM(title) AS s', from: 'book' }],
	['error: LIKE without a string', { command: 'select', select: 'title', from: 'book', where: 'title LIKE year' }],
	['error: brackets', { command: 'select', select: 'title', from: 'book', where: '(year > 2000' }],
	['error: too many tables in insert', { command: 'insert', from: 'book, author', data: { title: 'x' } }],
	/////////////////////////////// changes (run in sequence)
	['update', { command: 'update', from: 'book', data: { IDbook: 2, price: 17.5, title: 'A Winter in Pradolino (2nd ed.)' } }],
	['check update', { command: 'select', select: 'IDbook, title, price', from: 'book', where: 'IDbook = 2' }],
	['update date (normalized)', { command: 'update', from: 'member', data: { IDmem: 3, birthDate: '18/06/2009' } }],
	['check update date', { command: 'select', select: 'IDmem, birthDate', from: 'member', where: 'IDmem = 3' }],
	['insert', { command: 'insert', from: 'book', data: { autID: 12, genIDs: '9', title: 'Northern Routes', year: 2024, pages: 300, price: 19.9 } }],
	['check insert', { command: 'select', select: '*', from: 'book', where: 'IDbook > 14', order: 'IDbook' }],
	['error: update with an invalid integer', { command: 'update', from: 'book', data: { IDbook: 3, pages: 'tante' } }],
	['delete with where', { command: 'delete', from: 'loan', where: 'returned = ""' }],
	['delete with order and limit', { command: 'delete', from: 'loan', order: 'IDloan DESC', limit: 2 }],
	['check delete', { command: 'select', select: 'IDloan', from: 'loan', order: 'IDloan' }],
];

/////////////////////////////////////////////////////////////////////////////////////////////
// Known bugs of the original JavaScript version, fixed in the WASM version: the expected result is checked
// books after the changes of SAME (update of title 2 and insert of book 16)
const books = () => rows('book').map(b => (b.IDbook === 2 ? { ...b, title: b.title + ' (2nd ed.)' } : b))
	.concat([{ IDbook: 16, autID: 12, genIDs: '9', title: 'Northern Routes', year: 2024, pages: 300, price: 19.9 }]);
const sortedTitles = (f) => books().filter(f).map(b => b.title).sort();
const byAut = (f) => {
	const m = new Map();
	for (const b of books()) { if (!m.has(b.autID)) m.set(b.autID, []); m.get(b.autID).push(b); }
	return [...m.keys()].sort((a, b) => a - b).map(k => f(k, m.get(k)));
};
export const FIXED = [
	['COUNT(*) counts all the rows (JS-004061 in the original)', { command: 'select', select: 'COUNT(*) AS n', from: 'book', where: 'year > 2010' },
		[{ n: books().filter(b => b.year > 2010).length }]],
	['aggregates without group by and no matching row: one row, COUNT 0 (no rows in the original)',
		{ command: 'select', select: 'COUNT(*) AS n, COUNT(IDbook) AS c, SUM(pages) AS p, MIN(year) AS mn, MAX(price) AS mx', from: 'book', where: 'year > 3000' },
		[{ n: 0, c: 0, p: null, mn: null, mx: null }]],
	['aggregates with group by and no matching row: no rows', { command: 'select', select: 'year, COUNT(*) AS n', from: 'book', where: 'year > 3000', groupBy: 'year' }, []],
	['selectrow COUNT(*) with no matching row', { command: 'selectrow', select: 'COUNT(*) AS n', from: 'book', where: 'year > 3000' }, { n: 0 }],
	['MIN / MAX of a date column, formatted like the column (JS-004070 in the original)',
		{ command: 'select', select: 'MIN(birthDate) AS oldest, MAX(birthDate) AS youngest', from: 'author' },
		[{ oldest: '30/01/1946', youngest: '03/05/1995' }]],
	['MIN / MAX of a dateTime column with group by, empty values skipped',
		{ command: 'select', select: 'memID, MIN(returned) AS first, MAX(returned) AS last', from: 'loan', where: 'memID = 1', groupBy: 'memID' },
		[{ memID: 1, first: '28/05/2026 17:30', last: '28/05/2026 17:30' }]],
	['MIN of a date with no matching row is null', { command: 'select', select: 'MIN(birthDate) AS b', from: 'author', where: 'IDaut > 999' }, [{ b: null }]],
	['COUNT(*) with group by, like COUNT(primary key)', { command: 'select', select: 'autID, COUNT(*) AS n', from: 'book', groupBy: 'autID', order: 'autID' },
		byAut((k, l) => ({ autID: k, n: l.length }))],
	['COUNT(*) in a LEFT JOIN also counts the rows without a match', { command: 'select', select: 'COUNT(*) AS n, COUNT(book.IDbook) AS b', from: 'author LEFT JOIN book ON book.autID = author.IDaut' },
		[{ n: rows('author').reduce((s, a) => s + Math.max(1, books().filter(b => b.autID === a.IDaut).length), 0), b: books().filter(b => rows('author').some(a => a.IDaut === b.autID)).length }]],
	['several aggregates in the same select (wrong row from the second one on in the original)',
		{ command: 'select', select: 'autID, SUM(pages) AS tot, MAX(price) AS mx, MIN(year) AS mn', from: 'book', groupBy: 'autID', order: 'autID' },
		byAut((k, l) => ({ autID: k, tot: l.reduce((s, b) => s + b.pages, 0), mx: Math.max(...l.map(b => b.price)), mn: Math.min(...l.map(b => b.year)) }))],
	['several aggregates without group by', { command: 'select', select: 'COUNT(IDbook) AS n, SUM(pages) AS p', from: 'book' },
		[{ n: books().length, p: books().reduce((s, b) => s + b.pages, 0) }]],
	['WHERE column used in a function stays hidden (shown in the output by the original)',
		{ command: 'select', select: 'country, COUNT(IDaut) AS n', from: 'author', where: 'IDaut < 12', groupBy: 'country', order: 'country' },
		Object.entries(rows('author').filter(a => a.IDaut < 12).reduce((m, a) => ((m[a.country] = (m[a.country] || 0) + 1), m), {}))
			.sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([country, n]) => ({ country, n }))],
	['>= recognized (the original matches "=" first)', { command: 'select', select: 'IDbook', from: 'book', where: 'IDbook>=13', order: 'IDbook' },
		[{ IDbook: 13 }, { IDbook: 14 }, { IDbook: 15 }, { IDbook: 16 }]],
	['<= recognized', { command: 'select', select: 'IDbook', from: 'book', where: 'IDbook <= 2', order: 'IDbook' },
		[{ IDbook: 1 }, { IDbook: 2 }]],
	['IN with numbers (strict string/number comparison in the original)', { command: 'select', select: 'name', from: 'genre', where: 'IDgen IN (1, 3, 5)', order: 'IDgen' },
		[{ name: 'Novel' }, { name: 'Science fiction' }, { name: 'Historical' }]],
	['number IN column list', { command: 'select', select: 'title', from: 'book', where: '9 IN genIDs', order: 'title' },
		sortedTitles(b => b.genIDs.split(',').includes('9')).map(title => ({ title }))],
	['repeated LIKE (the "g" regex flag skips rows in the original)', { command: 'select', select: 'title', from: 'book', where: 'title LIKE "%a%" AND IDbook < 16', order: 'title' },
		sortedTitles(b => /a/i.test(b.title) && b.IDbook < 16).map(title => ({ title }))],
	['decimal number in where (18.50 not recognized by the original)', { command: 'select', select: 'IDbook', from: 'book', where: 'price = 18.50' },
		[{ IDbook: 1 }]],
	['LEFT JOIN + WHERE keeps the rows without a match', { command: 'select', select: 'surname', from: 'author LEFT JOIN book ON book.autID = author.IDaut', where: 'IDbook IS NULL' },
		[]], // after the insert Ortwin has a book too
	['COUNT(1) counts the rows', { command: 'select', select: 'COUNT(1) AS n', from: 'genre' },
		[{ n: 10 }]],
	['insert keeps 0 values', { command: 'insert', from: 'genre', data: { name: 'Zero', desc: '', css: 'opt-blue' } },
		[11]],
	['MAX with 0 values', { command: 'select', select: 'MAX(fine) AS mx, MIN(fine) AS mn', from: 'loan', where: 'fine < 1' },
		[{ mx: 0, mn: 0 }]],
	['column containing a function name (COUNTRY)', { command: 'select', select: 'country', from: 'author', where: 'IDaut = 1' },
		[{ country: 'Italy' }]],
	/////////////////////////////// ORDER BY with NULL: NULL is the smallest value, as in MySQL (an inconsistent position before)
	['ORDER BY a number with NULL: NULL first with ASC', { command: 'select', select: 'IDedge', from: 'edge', order: 'num, IDedge' },
		ids([4, 6, 3, 7, 5, 9, 15, 10, 16, 14, 11, 12, 13, 2, 1, 8, 17, 18])],
	['ORDER BY a number with NULL: NULL last with DESC', { command: 'select', select: 'IDedge', from: 'edge', order: 'num DESC, IDedge' },
		ids([18, 17, 8, 1, 2, 13, 12, 11, 14, 16, 10, 9, 15, 5, 7, 3, 6, 4])],
	['ORDER BY with NULL and LIMIT (top-K selection)', { command: 'select', select: 'IDedge', from: 'edge', order: 'n, IDedge', limit: 3 },
		ids([4, 2, 3])],
	['ORDER BY a text with NULL: NULL before the empty string', { command: 'select', select: 'IDedge', from: 'edge', where: 'IDedge IN (1, 4, 5)', order: 'txt, IDedge' },
		ids([5, 4, 1])],
	/////////////////////////////// Quotes and backslash in strings, as in MySQL (~ = backslash, see bs()). Before \ was a plain character
	['escaped double quotes inside "..." (JS-004083 before)', edge(bs('txt = "a AND b = ~"c~" OR (d)"')), ids([15])],
	['doubled double quotes inside "..."', edge('txt = "Say ""hi"""'), ids([7])],
	['escaped quote inside \'...\'', edge(bs('txt = \'O~\'Brien\'')), ids([6])],
	['doubled quote inside \'...\'', edge('txt = \'O\'\'Brien\''), ids([6])],
	['bracket inside single quotes (JS-004191 before)', edge('txt = \'(d\' OR txt = \'a AND b = "c" OR (d)\''), ids([15])],
	['double backslash is a backslash', edge(bs('txt = "back~~slash C:~~temp"')), ids([17])],
	['single backslash before a character is removed', edge(bs('txt = "~O\'Brien"')), ids([6])],
	['\\n \\r \\t in a string', edge(bs('txt = "first line~r~nsecond ~"line~"~n~tthird AND last"')), ids([14])],
	['LIKE: \\% is a literal %', edge(bs('txt LIKE "%~%%"')), ids([8])],
	['LIKE: \\% at the end is not a wildcard', edge(bs('txt LIKE "50~%"')), []],
	['LIKE: _ is not a wildcard', edge('txt LIKE "%_%"'), ids([9])],
	['LIKE: \\_ is a _', edge(bs('txt LIKE "%~_%"')), ids([9])],
	['LIKE: double backslash is a literal backslash', edge(bs('txt LIKE "back~~%"')), ids([17])],
	['IN list with escaped quotes', edge(bs('txt IN ("Say ~"hi~"", \'O~\'Brien\')')), ids([6, 7])],
	['value IN column: the data is split on commas only, quotes are plain characters', edge('\'b" y\' IN txt'), ids([18])],
	/////////////////////////////// NULL in comparisons, as in SQL: never true, also when negated (row 4: n and num NULL, row 5: txt NULL)
	['NULL with <> (included before)', edge('n <> 9'), edgeIds(r => r.n !== null && r.n !== 9)],
	['NULL with NOT (=)', edge('NOT (n = 9)'), edgeIds(r => r.n !== null && r.n !== 9)],
	['NULL with NOT IN', edge('n NOT IN (9)'), edgeIds(r => r.n !== null && r.n !== 9)],
	['NULL with > (taken as 0 before)', edge('n > -5'), edgeIds(r => r.n !== null)],
	['NULL with <=', edge('num <= 0'), ids([3, 6])],
	['NULL with LIKE "%" (taken as "" before)', edge('txt LIKE "%"'), edgeIds(r => r.txt !== undefined)],
	['NULL with NOT LIKE', edge('txt NOT LIKE "x%"'), edgeIds(r => r.txt !== undefined && r.IDedge !== 18)],
	['NOT of OR: De Morgan', edge('NOT (n > 5 OR num < 1)'), ids([2, 8, 9, 10])],
	['IS NULL and NOT (IS NULL)', edge('n IS NULL OR NOT (txt IS NULL) AND txt = ""'), ids([4])],
	['NOT (IS NULL)', edge('NOT (n IS NULL)'), edgeIds(r => r.n !== null)],
	/////////////////////////////// aliases of the columns of the select in where and having (before only the aliases of the functions)
	['WHERE on the alias of a column', { command: 'select', select: 'IDgen AS g, name', from: 'genre', where: 'g < 3', order: 'g' },
		[{ g: 1, name: 'Novel' }, { g: 2, name: 'Crime' }]],
	['HAVING on the alias of a column', { command: 'select', select: 'autID AS a, COUNT(*) AS n', from: 'book', groupBy: 'autID', having: 'a < 3', order: 'a' },
		byAut((k, l) => ({ a: k, n: l.length })).filter(r => r.a < 3)],
	/////////////////////////////// HAVING: filter on the groups, before ORDER and LIMIT
	['HAVING on an aggregate alias', { command: 'select', select: 'autID, COUNT(*) AS n', from: 'book', groupBy: 'autID', having: 'n > 1', order: 'autID' },
		byAut((k, l) => ({ autID: k, n: l.length })).filter(r => r.n > 1)],
	['HAVING with a grouped column and WHERE', { command: 'select', select: 'autID, COUNT(*) AS n', from: 'book', where: 'year > 2000', groupBy: 'autID', having: 'n >= 1 AND autID < 5', order: 'autID' },
		byAut((k, l) => ({ autID: k, n: l.filter(b => b.year > 2000).length })).filter(r => r.n >= 1 && r.autID < 5)],
	['HAVING then ORDER and LIMIT', { command: 'select', select: 'autID, SUM(pages) AS tot', from: 'book', groupBy: 'autID', having: 'tot > 500', order: 'tot DESC, autID', limit: 2 },
		byAut((k, l) => ({ autID: k, tot: l.reduce((s, b) => s + b.pages, 0) })).filter(r => r.tot > 500).sort((a, b) => b.tot - a.tot || a.autID - b.autID).slice(0, 2)],
	['HAVING without groupBy: on the one row of the aggregates', { command: 'select', select: 'COUNT(*) AS n', from: 'book', having: 'n > 100' }, []],
	['HAVING without aggregates: on the aliases of the select', { command: 'select', select: 'IDgen, CONCAT(name, "!") AS x', from: 'genre', having: 'x LIKE "C%"', order: 'IDgen' },
		[{ IDgen: 2, x: 'Crime!' }, { IDgen: 10, x: 'Comics!' }]],
	['CONCAT with single quotes (JS-004061 before) and escaped quotes', { command: 'select', select: bs('CONCAT(txt, \'-\', n, " ~", ") AS c'), from: 'edge', where: 'IDedge = 1' },
		[{ c: '10-10 ", ' }]],
];

/////////////////////////////////////////////////////////////////////////////////////////////
// Every error code: [name, case, code]. The case is a query, or a function that receives a new
// database already loaded with the test data. Each case runs on its own database.
// JS-004030 and JS-004180 cannot be caused through the public API (the wrapper checks the columns
// first and always sends valid JSON): they are caused by calling the module directly.
export const ERRORS = [
	['unknown column type', (db) => db.set({ db: { t: { column: { id: { type: 'primary' }, x: { type: 'foo' } }, data: [] } } }), 'JS-004000'],
	['duplicate primary key in the data of set()', (db) => db.set({ db: { t: { column: { id: { type: 'primary' }, x: { type: 'string' } }, data: [{ id: 1, x: 'a' }, { id: 1, x: 'b' }] } } }), 'JS-004002'],
	['set() with a text in an int column', (db) => db.set({ db: { t: { column: { id: { type: 'primary' }, x: { type: 'int' } }, data: [{ id: 1, x: 'abc' }] } } }), 'JS-004122'],
	['set() with a decimal in an int column', (db) => db.set({ db: { t: { column: { id: { type: 'primary' }, x: { type: 'int' } }, data: [{ id: 1, x: 1.5 }] } } }), 'JS-004122'],
	['set() with a text in a number column', (db) => db.set({ db: { t: { column: { id: { type: 'primary' }, x: { type: 'number' } }, data: [{ id: 1, x: 'cheap' }] } } }), 'JS-004162'],
	['set() with an object in a string column', (db) => db.set({ db: { t: { column: { id: { type: 'primary' }, x: { type: 'string' } }, data: [{ id: 1, x: { a: 1 } }] } } }), 'JS-004160'],
	['set() with a date that does not exist', (db) => db.set({ db: { t: { column: { id: { type: 'primary' }, x: { type: 'date' } }, data: [{ id: 1, x: '2026-02-30' }] } } }), 'JS-004163'],
	['set() with a date in another format', (db) => db.set({ db: { t: { column: { id: { type: 'primary' }, x: { type: 'date' } }, data: [{ id: 1, x: '30/01/2026' }] } } }), 'JS-004163'],
	['set() with an array in a json column', (db) => db.set({ db: { t: { column: { id: { type: 'primary' }, x: { type: 'json' } }, data: [{ id: 1, x: [1, 2] }] } } }), 'JS-004164'],
	['export of a missing table', (db) => db.export({ from: 'nope' }), 'JS-004001'],
	['debugTable of a missing table', (db) => { db.set({ debug: () => {} }); db.debugTable(['nope']); }, 'JS-004001'],
	['query() with an SQL string', (db) => db.query('SELECT * FROM book'), 'JS-004009'],
	['query() with null', (db) => db.query(null), 'JS-004009'],
	['query() without arguments', (db) => db.query(), 'JS-004009'],
	['query() with an array', (db) => db.query([{ command: 'select', select: '*', from: 'book' }]), 'JS-004009'],
	['storage: true (an object with type is required)', (db) => db.set({ storage: true }), 'JS-004020'],
	['storage without type', (db) => db.set({ storage: {} }), 'JS-004020'],
	['storage with an unknown type', (db) => db.set({ storage: { type: 'file' } }), 'JS-004020'],
	['storage web with an unknown mode', (db) => db.set({ storage: { type: 'web', mode: 'disk' } }), 'JS-004020'],
	['storage handle without remove', (db) => db.set({ storage: { type: 'handle', get: () => null, set: () => {} } }), 'JS-004020'],
	// the test environment has localStorage but not sessionStorage
	['storage web not available', (db) => db.set({ storage: { type: 'web', mode: 'session' } }), 'JS-004021'],
	['storage web full', (db) => {
		const g = db.constructor.constructor('return this')();		// global object of the database realm
		g.localStorage = { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} };
		db.set({ storage: { type: 'web', mode: 'local' } });
		db.query({ command: 'update', from: 'book', data: { IDbook: 1, price: 10 } });
	}, 'JS-004022'],
	['update of a missing column (module)', (db) => db.wasmCall('run', ['update', 'book', 61, null, null, null, [['book', [['nope', 1]]]]]), 'JS-004030'],
	['delete on a table without a primary key', (db) => { db.set({ db: { t: { column: { x: { type: 'int' } }, data: [] } } }); db.query({ command: 'delete', from: 't' }); }, 'JS-004031'],
	['update with a primary key of 0', { command: 'update', from: 'book', data: { IDbook: 0, title: 'x' } }, 'JS-004032'],
	['update with a primary key and WHERE', { command: 'update', from: 'book', data: { IDbook: 3, title: 'x' }, where: 'IDbook = 4' }, 'JS-004033'],
	['update of two tables with a primary key in data', { command: 'update', from: 'loan, book', where: 'loan.bookID = book.IDbook', data: { book: { IDbook: 3, price: 1 } } }, 'JS-004034'],
	['insert of an existing primary key', { command: 'insert', from: 'genre', data: { IDgen: 3, name: 'x' } }, 'JS-004035'],
	['insert of the same primary key twice', { command: 'insert', from: 'genre', data: [{ IDgen: 50, name: 'x' }, { IDgen: 50, name: 'y' }] }, 'JS-004035'],
	['update of two tables with ORDER', { command: 'update', from: 'loan, book', where: 'loan.bookID = book.IDbook', order: 'IDloan', data: { book: { price: 1 } } }, 'JS-004036'],
	['update of two tables with data not grouped by table', { command: 'update', from: 'loan, book', where: 'loan.bookID = book.IDbook', data: { fine: 1 } }, 'JS-004037'],
	['update of two tables with a table not in FROM', { command: 'update', from: 'loan, book', where: 'loan.bookID = book.IDbook', data: { genre: { name: 'x' } } }, 'JS-004053'],
	['empty FROM', { command: 'select', select: 'title', from: ' ' }, 'JS-004050'],
	['LEFT JOIN without ON', { command: 'select', select: 'title', from: 'book LEFT JOIN author' }, 'JS-004056'],
	['RAND with an argument', { command: 'select', select: 'RAND(5) AS r', from: 'genre' }, 'JS-004070'],
	['IN with two values without a comma', { command: 'select', select: 'name', from: 'genre', where: 'IDgen IN (1 2)' }, 'JS-004152'],
	['IN with an empty list', { command: 'select', select: 'name', from: 'genre', where: 'IDgen IN ()' }, 'JS-004152'],
	['limit with a sign', { command: 'select', select: 'title', from: 'book', limit: '+5' }, 'JS-004101'],
	['table twice in FROM', { command: 'select', select: 'title', from: 'book, book' }, 'JS-004055'],
	['format of a missing column', { command: 'select', select: 'title', from: 'book', format: { nope: { func: 'Date' } } }, 'JS-004060'],
	['duplicate function alias', { command: 'select', select: 'COUNT(IDbook) AS n, SUM(pages) AS n', from: 'book' }, 'JS-004065'],
	['duplicate column alias', { command: 'select', select: 'title AS t, year AS t', from: 'book' }, 'JS-004065'],
	['column alias used again by a function', { command: 'select', select: 'title AS t, COUNT(IDbook) AS t', from: 'book' }, 'JS-004065'],
	['invalid ORDER direction', { command: 'select', select: 'title', from: 'book', order: 'year UP' }, 'JS-004095'],
	['aggregate alias in GROUP BY', { command: 'select', select: 'autID, COUNT(*) AS n', from: 'book', groupBy: 'n' }, 'JS-004096'],
	['ORDER with words after DESC', { command: 'select', select: 'title', from: 'book', order: 'year DESC foo' }, 'JS-004095'],
	['ORDER with words after ASC', { command: 'select', select: 'title', from: 'book', order: 'year ASC foo' }, 'JS-004095'],
	['missing AND / OR between conditions', { command: 'select', select: 'title', from: 'book', where: 'year > 2000 year < 2010' }, 'JS-004083'],
	['condition without a value', { command: 'select', select: 'title', from: 'book', where: 'year > 2000 AND' }, 'JS-004088'],
	['malformed value', { command: 'select', select: 'title', from: 'book', where: 'year IS 5' }, 'JS-004089'],
	['limit with more than two values', { command: 'select', select: 'title', from: 'book', limit: '1, 2, 3' }, 'JS-004100'],
	['non-numeric limit (JS-004100 in the original)', { command: 'select', select: 'title', from: 'book', limit: 'abc' }, 'JS-004101'],
	['limit with decimals', { command: 'select', select: 'title', from: 'book', limit: '1.5' }, 'JS-004101'],
	['negative limit', { command: 'select', select: 'title', from: 'book', limit: '-2' }, 'JS-004101'],
	['limit 0', { command: 'select', select: 'title', from: 'book', limit: '0' }, 'JS-004101'],
	['limit with a count of 0', { command: 'select', select: 'title', from: 'book', limit: '2, 0' }, 'JS-004101'],
	['negative limit offset', { command: 'select', select: 'title', from: 'book', limit: '-1, 2' }, 'JS-004102'],
	['aggregate alias in WHERE', { command: 'select', select: 'autID, COUNT(*) AS n', from: 'book', groupBy: 'autID', where: 'n > 1' }, 'JS-004084'],
	['HAVING too short', { command: 'select', select: 'title', from: 'book', having: 'x' }, 'JS-004085'],
	['IN with a value without quotes', { command: 'select', select: 'name', from: 'genre', where: 'name IN (Crime, "Poetry")' }, 'JS-004153'],
	['IN with a subquery', { command: 'select', select: 'name', from: 'genre', where: 'IDgen IN (SELECT IDgen FROM genre)' }, 'JS-004153'],
	['invalid format function',{ command: 'select', select: 'title', from: 'book', format: { title: { func: 'Nope' } } }, 'JS-004110'],
	['IN without a list', { command: 'select', select: 'title', from: 'book', where: 'IDbook IN 5' }, 'JS-004152'],
	['update with a value that is not a string', { command: 'update', from: 'book', data: { IDbook: 1, title: { toString: () => 'a', valueOf: () => 'b' } } }, 'JS-004160'],
	['update with an invalid number', { command: 'update', from: 'book', data: { IDbook: 1, price: 'cheap' } }, 'JS-004162'],
	['update with an invalid date', { command: 'update', from: 'member', data: { IDmem: 1, birthDate: '31/02/2001' } }, 'JS-004163'],
	['update with an invalid json value', (db) => {
		db.set({ db: { note: { column: { id: { type: 'primary' }, meta: { type: 'json' } }, data: [] } } });
		db.query({ command: 'insert', from: 'note', data: { meta: 'text' } });
	}, 'JS-004164'],
	['internal module error', (db) => db.wasmCall('run', ['nope']), 'JS-004180'],
];

/////////////////////////////////////////////////////////////////////////////////////////////
// insert and update: [name, steps, expected]. The steps run in order on a new database loaded with the
// test data; expected has the result of every step ({ error: code } for an error).
const sel = (select, from, where, order) => ({ command: 'select', select, from, where, order });
export const WRITE = [
	['insert of one row', [
		{ command: 'insert', from: 'genre', data: { name: 'Horror', desc: '', css: '' } },
		sel('IDgen, name', 'genre', 'IDgen > 10', 'IDgen'),
	], [[11], [{ IDgen: 11, name: 'Horror' }]]],
	['insert of several rows, with a free explicit key', [
		{ command: 'insert', from: 'genre', data: [{ name: 'A' }, { IDgen: 20, name: 'B' }, { name: 'C' }] },
		sel('IDgen, name, css', 'genre', 'IDgen > 10', 'IDgen'),
	], [[11, 20, 21], [{ IDgen: 11, name: 'A', css: null }, { IDgen: 20, name: 'B', css: null }, { IDgen: 21, name: 'C', css: null }]]],
	['insert: the columns not given are NULL, as in set() (every type)', [
		{ command: 'insert', from: 'loan', data: { bookID: 1 } },
		sel('IDloan', 'loan', 'memID IS NULL AND dateFrom IS NULL AND returned IS NULL AND fine IS NULL'),
		sel('COUNT(*) AS n', 'loan', 'IDloan = 17 AND (fine < 1 OR memID < 1 OR returned = "")'),
		{ command: 'insert', from: 'member', data: { name: 'X' } },
		sel('IDmem', 'member', 'surname IS NULL AND email IS NULL AND birthDate IS NULL AND registered IS NULL AND newsletter IS NULL'),
	], [[17], [{ IDloan: 17 }], [{ n: 0 }], [13], [{ IDmem: 13 }]]],
	['insert: an existing key writes no row (all or nothing)', [
		{ command: 'insert', from: 'genre', data: [{ name: 'A' }, { IDgen: 3, name: 'B' }] },
		sel('COUNT(*) AS n', 'genre'),
	], [{ error: 'JS-004035' }, [{ n: 10 }]]],
	['update of one row by its primary key', [
		{ command: 'update', from: 'book', data: { IDbook: 3, price: 17.5 } },
		sel('IDbook, price', 'book', 'IDbook = 3'),
	], [{ book: [3] }, [{ IDbook: 3, price: 17.5 }]]],
	['update of a primary key that does not exist', [
		{ command: 'update', from: 'book', data: { IDbook: 999, price: 1 } },
	], [{ book: [] }]],
	['update with WHERE', [
		{ command: 'update', from: 'loan', where: 'returned = ""', data: { fine: 9 } },
		sel('IDloan', 'loan', 'fine = 9', 'IDloan'),
	], [{ loan: [12, 13, 14, 15, 16] }, [{ IDloan: 12 }, { IDloan: 13 }, { IDloan: 14 }, { IDloan: 15 }, { IDloan: 16 }]]],
	['update with WHERE, ORDER and LIMIT', [
		{ command: 'update', from: 'loan', where: 'returned = ""', order: 'IDloan DESC', limit: 2, data: { fine: 8 } },
		sel('IDloan', 'loan', 'fine = 8', 'IDloan'),
	], [{ loan: [16, 15] }, [{ IDloan: 15 }, { IDloan: 16 }]]],
	['update without WHERE: all the rows', [
		{ command: 'update', from: 'genre', data: { css: 'x' } },
		sel('COUNT(*) AS n', 'genre', 'css = "x"'),
	], [{ genre: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] }, [{ n: 10 }]]],
	['update of two tables with a LEFT JOIN', [
		{ command: 'update', from: 'loan LEFT JOIN book ON book.IDbook = loan.bookID', where: 'loan.IDloan <= 3', data: { loan: { fine: 1 }, book: { pages: 1 } } },
		sel('IDloan, fine, IDbook, pages', 'loan, book', 'loan.bookID = book.IDbook AND IDloan <= 3', 'IDloan'),
	], [{ loan: [1, 2, 3], book: [1, 3, 10] }, [{ IDloan: 1, fine: 1, IDbook: 1, pages: 1 }, { IDloan: 2, fine: 1, IDbook: 3, pages: 1 }, { IDloan: 3, fine: 1, IDbook: 10, pages: 1 }]]],
	['update of a row found twice by the join: written once', [
		{ command: 'update', from: 'loan, book', where: 'loan.bookID = book.IDbook AND book.IDbook = 3', data: { book: { pages: 2 } } },
		sel('IDbook, pages', 'book', 'IDbook = 3'),
	], [{ book: [3] }, [{ IDbook: 3, pages: 2 }]]],
	['update of a LEFT JOIN: the NULL side is not written', [
		{ command: 'update', from: 'author LEFT JOIN book ON book.autID = author.IDaut', where: 'author.IDaut = 12', data: { author: { country: 'Canada' }, book: { price: 3 } } },
		sel('IDaut, country', 'author', 'IDaut = 12'),
	], [{ author: [12], book: [] }, [{ IDaut: 12, country: 'Canada' }]]],
];

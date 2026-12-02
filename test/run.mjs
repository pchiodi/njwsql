// Copyright (c) 2026 Paolo Chiodi
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
// If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

// njwsqlService tests (dist/njwsql.js):
//  - cases of test/cases.mjs: EARLY and FIXED with an explicit expected result, SAME compared with
//    test/expected.json (results checked against the original JavaScript version)
//  - export, debug phases (constants of src/assembly/debug.ts <-> _cfg.lang.performance), statistics
//  - package formats: import / require of 'njwsql' (dist/njwsql.mjs, dist/njwsql.cjs)
// Usage: npm test                      (node test/run.mjs [--verbose])
//        node test/run.mjs --update    regenerates test/expected.json from the current results
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ROOT, createDb, testDbConfig, normalize, queryData } from './env.mjs';
import { EARLY, SAME, FIXED, ERRORS, WRITE } from './cases.mjs';

const verbose = process.argv.includes('--verbose');
const update = process.argv.includes('--update');
const EXPECTED = path.join(ROOT, 'test/expected.json');

let pass = 0, fail = 0;
const ok = (name) => { pass++; if (verbose) console.log('  ok   ' + name); };
const ko = (name, info) => { fail++; console.log('\nFAIL ' + name); for (const k in info) console.log('  ' + (k + ':').padEnd(10) + JSON.stringify(info[k])); };
const check = (name, fn) => { try { fn(); ok(name); } catch (e) { ko(name, { error: e.message }); } };

/////////////////////////////////////////////////////////////////////////////////////////////
// Queries: same sequence used by the comparison with the original JavaScript version
const db = createDb();
db.set(testDbConfig());
const run = (q) => {
	try { return normalize(queryData(db.query(structuredClone(q)))); }
	catch (e) { return { error: e.message }; }
};
const fixed = ([name, q, expected]) => {
	const got = run(q);
	try { assert.deepEqual(got, normalize(expected)); ok('[fix] ' + name); }
	catch { ko('[fix] ' + name, { query: q, expected, actual: got }); }
};

EARLY.forEach(fixed);

const expected = update ? {} : JSON.parse(fs.readFileSync(EXPECTED, 'utf8'));
for (const [name, q, map] of SAME) {
	let got = run(q);
	if (map && !got.error) got = normalize(map(got));
	/////////////////////////////// for errors only the code is compared
	if (got && got.error) got = { error: got.error.split(' ')[0] };
	if (update) { expected[name] = got; continue; }
	try { assert.deepEqual(got, expected[name]); ok(name); }
	catch { ko(name, { query: q, expected: expected[name], actual: got }); }
}

FIXED.forEach(fixed);

/////////////////////////////////////////////////////////////////////////////////////////////
// insert and update: every case of WRITE on a new database, step by step
const errorCode = (e) => String(e && e.message).split(' ')[0];
for (const [name, steps, want] of WRITE) {
	const d = createDb();
	d.set(testDbConfig());
	const got = steps.map(q => {
		try { return normalize(queryData(d.query(structuredClone(q)))); }
		catch (e) { return { error: errorCode(e) }; }
	});
	try { assert.deepEqual(got, normalize(want)); ok('[write] ' + name); }
	catch { ko('[write] ' + name, { steps, expected: want, actual: got }); }
}

/////////////////////////////////////////////////////////////////////////////////////////////
// Error codes: every case of ERRORS on a new database
for (const [name, c, code] of ERRORS) {
	const d = createDb();
	d.set(testDbConfig());
	let got = 'no error';
	try { typeof c === 'function' ? c(d) : d.query(c); }
	catch (e) { got = errorCode(e); }
	if (got === code) ok('[error] ' + name);
	else ko('[error] ' + name, { case: typeof c === 'function' ? String(c) : c, expected: code, actual: got });
}

// Every code thrown by the code (src/njwsql.js and src/assembly/) is caused by at least one test
check('every error code is tested', () => {
	const src = fs.readFileSync(path.join(ROOT, 'src/njwsql.js'), 'utf8');
	const asm = fs.readdirSync(path.join(ROOT, 'src/assembly')).filter(f => f.endsWith('.ts'))
		.map(f => fs.readFileSync(path.join(ROOT, 'src/assembly', f), 'utf8')).join('\n');
	const thrown = new Set([
		...[...src.matchAll(/throwError\(\s*'[^']*',\s*'(JS-\d{6})'/g)].map(m => m[1]),
		...[...asm.matchAll(/fail\(\s*[^,]+,\s*["'](JS-\d{6})["']/g)].map(m => m[1]),
	]);
	const tested = new Set([
		...ERRORS.map(e => e[2]),
		...JSON.stringify([expected, EARLY, FIXED, WRITE]).match(/JS-\d{6}/g),
	]);
	const missing = [...thrown].filter(c => !tested.has(c)).sort();
	assert.deepEqual(missing, [], 'codes without a test: ' + missing.join(', '));
	/////////////////////////////// every thrown code has its text in _cfg.lang.error
	const texts = normalize(createDb()._cfg.lang.error);
	const noText = [...thrown].filter(c => !texts[c]).sort();
	assert.deepEqual(noText, [], 'codes without a text in _cfg.lang.error: ' + noText.join(', '));
});

// The AI skill (skills/njwsql/) is aligned with the error codes: every code it cites exists, and every code of
// _cfg.lang.error is in reference/errors.md with the same message
check('the AI skill cites only existing error codes and lists all of them', () => {
	const dir = path.join(ROOT, 'skills/njwsql');
	const files = ['SKILL.md', ...fs.readdirSync(path.join(dir, 'reference')).map(f => 'reference/' + f)];
	const texts = normalize(createDb()._cfg.lang.error);
	const cited = new Set(files.flatMap(f => fs.readFileSync(path.join(dir, f), 'utf8').match(/JS-\d{6}/g) || []));
	const unknown = [...cited].filter(c => !texts[c]).sort();
	assert.deepEqual(unknown, [], 'codes in the skill that do not exist: ' + unknown.join(', '));
	/////////////////////////////// reference/errors.md: one row per code, message as in _cfg.lang.error ("#n#" = "…")
	const rows = new Map([...fs.readFileSync(path.join(dir, 'reference/errors.md'), 'utf8')
		.matchAll(/^\| (JS-\d{6}) \| (.*?) \|/gm)].map(m => [m[1], m[2]]));
	const missing = Object.keys(texts).filter(c => !rows.has(c)).sort();
	assert.deepEqual(missing, [], 'codes missing in skills/njwsql/reference/errors.md: ' + missing.join(', '));
	const changed = Object.keys(texts).filter(c => rows.has(c) && rows.get(c) !== texts[c].replace(/#\d+#/g, '…')).sort();
	assert.deepEqual(changed, [], 'messages different in skills/njwsql/reference/errors.md: ' + changed.join(', '));
});

// The function named in an error message exists: njwsqlService.<name> in src/njwsql.js, wasm.<name> in src/assembly/
check('every error names a function that exists', () => {
	const src = fs.readFileSync(path.join(ROOT, 'src/njwsql.js'), 'utf8');
	const asm = fs.readdirSync(path.join(ROOT, 'src/assembly')).filter(f => f.endsWith('.ts'))
		.map(f => fs.readFileSync(path.join(ROOT, 'src/assembly', f), 'utf8')).join('\n');
	const jsFuncs = new Set([...src.matchAll(/^njwsqlService\.prototype\.(\w+) = function/gm)].map(m => m[1]));
	const asFuncs = new Set([
		...[...asm.matchAll(/\bfunction\s+(\w+)\s*\(/g)].map(m => m[1]),
		...[...asm.matchAll(/^\t(?:private\s+|static\s+)?(\w+)\s*\([^)]*\)\s*:\s*[\w<>|\s]+\{/gm)].map(m => m[1]),
		'abort',		// the abort import of AssemblyScript
	]);
	const missing = [];
	for (const m of src.matchAll(/throwError\(\s*'([\w.]+)'/g)) {
		const name = m[1];
		const ok = name.startsWith('wasm.') ? asFuncs.has(name.slice(5)) : jsFuncs.has(name);
		if (!ok) missing.push('njwsql.js: ' + name);
	}
	for (const m of asm.matchAll(/\bfail\(\s*'(\w+)'/g)) {
		if (!asFuncs.has(m[1])) missing.push('assembly: ' + m[1]);
	}
	assert.deepEqual([...new Set(missing)], [], 'functions that do not exist: ' + missing.join(', '));
});

check('selectrow does not change the query object', () => {
	const q = { command: 'selectrow', select: 'title', from: 'book', where: 'IDbook = 1' };
	db.query(q);
	assert.deepEqual(Object.keys(q), ['command', 'select', 'from', 'where']);
});

check('the columns of the result follow the order of the select', () => {
	const keys = (q) => Object.keys(queryData(db.query(q))[0]);
	assert.deepEqual(keys({ command: 'select', select: 'book.title, author.surname', from: 'author, book', where: 'book.autID = author.IDaut' }), ['book.title', 'author.surname']);
	assert.deepEqual(keys({ command: 'select', select: 'COUNT(*) AS n, autID', from: 'book', groupBy: 'autID' }), ['n', 'autID']);
	assert.deepEqual(keys({ command: 'select', select: 'CONCAT(name, " ", surname) AS full, name', from: 'author' }), ['full', 'name']);
	assert.deepEqual(keys({ command: 'select', select: 'year AS y, title', from: 'book', order: 'price DESC' }), ['y', 'title']);
});

check('the same column twice in the select is allowed', () => {
	const rows = normalize(queryData(db.query({ command: 'select', select: 'IDbook, title, IDbook', from: 'book', where: 'IDbook = 1' })));
	assert.deepEqual(Object.keys(rows[0]), ['IDbook', 'title']);
});

/////////////////////////////////////////////////////////////////////////////////////////////
// Query formats: formatCol<Name>( row, format ) added to the prototype, one pass per row
check('query format: custom function with the whole row and its own options', () => {
	const d = createDb();
	d.set(testDbConfig());
	const proto = Object.getPrototypeOf(d);
	proto.formatColTestLabel = function (row, format) { return format.prefix + row[format.alias] + ' ' + row.surname; };
	proto.formatColTestYear = function (row, format) { return String(row[format.alias]).slice(0, 4); };
	try {
		const q = { command: 'select', select: 'name, surname, birthDate, registered', from: 'member', where: 'IDmem = 1' };
		// native formats
		assert.deepEqual(normalize(queryData(d.query(q))), [{ name: 'Giulia', surname: 'Ravizza', birthDate: '12/04/1988', registered: '15/01/2023 10:24' }]);
		// a custom format replaces the native one of a date column and receives the raw Y-m-d value
		const rows = normalize(queryData(d.query({ ...q, format: { name: { func: 'TestLabel', prefix: '> ' }, registered: { func: 'TestYear' } } })));
		assert.deepEqual(rows, [{ name: '> Giulia Ravizza', surname: 'Ravizza', birthDate: '12/04/1988', registered: '2023' }]);
		// a native format on another column of the same type
		const day = normalize(queryData(d.query({ ...q, select: 'registered, registered AS day', format: { day: { func: 'Date' } } })));
		assert.deepEqual(day, [{ registered: '15/01/2023 10:24', day: '15/01/2023' }]);
	} finally {
		delete proto.formatColTestLabel;
		delete proto.formatColTestYear;
	}
});
check('query format: a hidden column is not in the result', () => {
	assert.equal(errorCode((() => { try { db.query({ command: 'select', select: 'title', from: 'book', order: 'year', format: { year: { func: 'Date' } } }); } catch (e) { return e; } })()), 'JS-004060');
});

/////////////////////////////////////////////////////////////////////////////////////////////
// set() converts the values to the type of the column, with the rules of insert
check('set(): values converted to the type of the column', () => {
	const d = createDb();
	d.set({ formatDate: { from: { date: 'Y-m-d', dateTime: 'Y-m-d H:i:s' } }, db: { t: {
		column: { id: { type: 'primary' }, s: { type: 'string' }, i: { type: 'int' }, n: { type: 'number' }, d: { type: 'date' }, dt: { type: 'dateTime' }, j: { type: 'json' } },
		data: [
			{ id: '1', s: 5, i: '7', n: '2,5', d: '2026-1-5', dt: '2026-11-28T10:30', j: { a: 1 } },
			{ id: 2, s: 'x', i: '', n: '', d: '', dt: '2026-11-28', j: '' },
		],
	} } });
	assert.deepEqual(normalize(d.export({ from: 't' }, false)).t.data, [
		{ id: 1, s: '5', i: 7, n: 2.5, d: '2026-01-05', dt: '2026-11-28 10:30:00', j: { a: 1 } },
		{ id: 2, s: 'x', i: null, n: null, d: '', dt: '2026-11-28 00:00:00', j: '' },
	]);
});
check('set(): a text column with numbers is ordered as text', () => {
	const d = createDb();
	d.set({ db: { t: { column: { id: { type: 'primary' }, v: { type: 'string' } }, data: [{ id: 1, v: 'b' }, { id: 2, v: 5 }, { id: 3, v: 'a' }, { id: 4, v: 3 }, { id: 5, v: 'c' }] } } });
	assert.deepEqual(normalize(queryData(d.query({ command: 'select', select: 'v', from: 't', order: 'v' }))).map(r => r.v), ['3', '5', 'a', 'b', 'c']);
});
check('an empty value in a numeric column is NULL: skipped by the aggregates', () => {
	const d = createDb();
	d.set({ db: { t: { column: { id: { type: 'primary' }, n: { type: 'int' } }, data: [{ id: 1, n: 5 }, { id: 2, n: 8 }, { id: 3, n: '' }] } } });
	d.query({ command: 'insert', from: 't', data: { n: '' } });
	d.query({ command: 'update', from: 't', data: { id: 2, n: '' } });
	assert.deepEqual(normalize(queryData(d.query({ command: 'select', select: 'MIN(n) AS mn, MAX(n) AS mx, SUM(n) AS s, COUNT(n) AS c', from: 't' }))),
		[{ mn: 5, mx: 5, s: 5, c: 1 }]);
});

check('export', () => {
	const exp = db.export({ from: 'genre' }, false);
	assert.equal(exp.genre.data.length, 11);
	assert.deepEqual(normalize(exp.genre.data[10]), { IDgen: 11, name: 'Zero', desc: '', css: 'opt-blue' });
});

/////////////////////////////////////////////////////////////////////////////////////////////
// Debug phases: every P_... constant of src/assembly/debug.ts has its 'p' + value entry
check('debug phases aligned with src/assembly/debug.ts', () => {
	const src = fs.readFileSync(path.join(ROOT, 'src/assembly/debug.ts'), 'utf8');
	const consts = [...src.matchAll(/export const (P_\w+)\s*=\s*(\d+);/g)].map(m => [m[1], Number(m[2])]);
	assert.ok(consts.length > 0, 'no P_ constant found');
	const phases = normalize(createDb()._cfg.lang.performance);
	for (const [key, n] of consts) {
		assert.ok(phases['p' + n], `missing entry 'p${n}' for ${key}`);
		assert.equal(phases['p' + n].key, key, `entry 'p${n}' has key "${phases['p' + n].key}" instead of "${key}"`);
	}
	assert.equal(Object.keys(phases).length, consts.length, 'entries in _cfg.lang.performance without a matching constant');
});

/////////////////////////////////////////////////////////////////////////////////////////////
// Statistics: one measure for every public call (set, reset, query, export)
const selectQuery = { command: 'select', select: 'title', from: 'book', where: 'year > 2010', order: 'year', limit: 3 };
check('stats: one measure per call, passed to the debug function', () => {
	const logs = [];
	const d = createDb();
	d.set({ ...testDbConfig(), debug: (e) => logs.push(normalize(e)), stats: true });
	d.query(selectQuery);
	d.query({ command: 'insert', from: 'genre', data: { name: 'New', desc: '', css: '' } });
	d.export({ from: 'genre' });
	assert.deepEqual(logs.map(e => e.type + ' ' + e.func), ['stats set', 'stats select', 'stats insert', 'stats export']);
	const sel = logs[1];
	assert.deepEqual(sel.info, selectQuery);
	assert.ok(typeof sel.time === 'number' && sel.time >= 0);
	assert.deepEqual(sel.data.map(s => s.func), ['wasm input', 'query from', 'query select', 'query order', 'query where', 'query limit', 'rows request', 'result order', 'result limit', 'wasm output', 'result format']);
	assert.ok(sel.data.every(s => typeof s.time === 'number' && s.time >= 0));
	// books, processed, with year > 2010, returned (limit 3)
	assert.deepEqual([sel.result.possible, sel.result.processed, sel.result.found, sel.result.returned], [15, 15, 10, 3]);
	assert.equal(sel.error, false);
	assert.equal(logs[2].result, false);
	assert.equal(normalize(d.debugStats(false)).func, 'export');
});
check('stats: only the phases of the clauses in the query', () => {
	const d = createDb();
	d.set({ ...testDbConfig(), stats: true });
	const phases = (q) => { d.query(q); return normalize(d.debugStats(false)).data.map(s => s.func); };
	assert.deepEqual(phases({ command: 'select', select: 'title', from: 'book' }),
		['wasm input', 'query from', 'query select', 'rows request', 'wasm output', 'result format']);
	assert.deepEqual(phases({ command: 'select', select: 'autID, COUNT(*) AS n', from: 'book', groupBy: 'autID', having: 'n > 1' }),
		['wasm input', 'query from', 'query select', 'query group by', 'query having', 'rows request', 'result having', 'wasm output', 'result format']);
});
check('stats with debug off: nothing is logged, debugStats() returns the last measure', () => {
	const logs = [];
	const d = createDb();
	d.set({ ...testDbConfig(), debug: (e) => logs.push(e), stats: true });
	d.set({ debug: false });
	d.query(selectQuery);
	assert.equal(logs.length, 1);	// only the first set()
	assert.equal(d.debugStats(false).func, 'select');
	assert.equal(d.debugStats(false).result.returned, 3);
});
check('stats off: no measures', () => {
	const logs = [];
	const d = createDb();
	d.set({ ...testDbConfig(), debug: (e) => logs.push(e) });
	d.query(selectQuery);
	assert.equal(logs.length, 0);
	assert.equal(d.debugStats(false), false);
});
check('debugStats and debugTable: log only when asked', () => {
	const logs = [];
	const d = createDb();
	d.set({ ...testDbConfig(), debug: (e) => logs.push(e), stats: true });
	logs.length = 0;
	assert.equal(d.debugStats(false).func, 'set');
	assert.equal(d.debugTable(['genre', 'book'], false).length, 2);
	assert.equal(logs.length, 0);
	d.debugStats();
	d.debugTable(['genre']);
	assert.deepEqual(logs.map(e => e.type), ['stats', 'table']);
	assert.equal(d.debugTable().length, Object.keys(d.DB).length);	// no names: all the tables
});
check('stats: an inner call is part of the outer measure', () => {
	const store = {};
	const localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
	const logs = [];
	const d = createDb({ localStorage });
	d.set({ ...testDbConfig(), storage: { type: 'web', mode: 'local' }, stats: true, debug: (e) => logs.push(e) });
	logs.length = 0;
	d.query({ command: 'update', from: 'book', data: { IDbook: 1, price: 10 } });	// saves with export()
	assert.equal(logs.length, 1);
	assert.equal(logs[0].func, 'update -> export');
	assert.equal(logs[0].data.at(-1).func, 'storage update');
	d.reset({ db: {} });
	assert.equal(logs.length, 2);
	assert.equal(logs[1].func, 'reset -> set');
	assert.equal(d.debugStats(false).run, false);
});
check('storage web: local and session save, reload and reset', () => {
	for (const mode of ['local', 'session']) {
		const store = {};
		const webStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } };
		const globals = { [mode + 'Storage']: webStorage };
		const storage = { type: 'web', mode };
		const d = createDb(globals);
		d.set({ ...testDbConfig(), name: 'web', storage });
		assert.deepEqual(Object.keys(store), [], mode + ': set() does not save');
		d.query({ command: 'update', from: 'book', data: { IDbook: 1, price: 10 } });
		assert.equal(JSON.parse(store['njwsqlService-web']).db.book.data[0].price, 10, mode + ': saved after update');
		const d2 = createDb(globals);
		d2.set({ ...testDbConfig(), name: 'web', storage });	// the saved copy wins over db
		assert.equal(queryData(d2.query({ command: 'selectrow', select: 'price', from: 'book', where: 'IDbook = 1' })).price, 10, mode + ': reloaded');
		d2.reset({ ...testDbConfig(), name: 'web', storage });
		assert.deepEqual(Object.keys(store), [], mode + ': reset removes the saved copy');
	}
});
check('storage handle: get, set and remove receive the storage key', () => {
	const store = {};
	const calls = [];
	const storage = {
		type: 'handle',
		get: (k) => { calls.push('get ' + k); return store[k]; },
		set: (k, v) => { calls.push('set ' + k); store[k] = structuredClone(v); },
		remove: (k) => { calls.push('remove ' + k); delete store[k]; },
	};
	const d = createDb();
	d.set({ ...testDbConfig(), name: 'h', storage });
	d.query({ command: 'insert', from: 'genre', data: { name: 'Saga' } });
	d.query({ command: 'delete', from: 'genre', where: 'name = "Saga"' });
	assert.deepEqual(calls, ['get njwsqlService-h', 'set njwsqlService-h', 'set njwsqlService-h']);
	assert.ok(store['njwsqlService-h'].db.book);
	const d2 = createDb();
	d2.set({ name: 'h', storage });		// no db: the tables come from the handle
	assert.equal(Object.keys(d2.DB).length, Object.keys(testDbConfig().db).length);
	d2.reset({ name: 'h', storage, db: {} });
	assert.equal(calls.at(-1), 'remove njwsqlService-h');
	assert.equal(store['njwsqlService-h'], undefined);
});
check('stats: an error closes the measure', () => {
	const d = createDb();
	d.set({ ...testDbConfig(), stats: true });
	assert.throws(() => d.query({ command: 'select', select: 'nope', from: 'book' }));
	assert.equal(d.debugStats(false).error.code, 'JS-004061');
	assert.equal(d.debugStats(false).run, false);
	assert.throws(() => d.reset({ db: { t: { column: { a: { type: 'nope' } }, data: [] } } }));	// error in the inner set()
	assert.equal(d.debugStats(false).error.code, 'JS-004000');
	assert.equal(d.debugStats(false).run, false);
	d.set(testDbConfig());
	assert.equal(d.debugStats(false).func, 'set');
	assert.equal(d.debugStats(false).error, false);
});
check('reset does not change the object it receives', () => {
	const d = createDb();
	d.set(testDbConfig());
	const v = { db: {} };
	d.reset(v);
	assert.deepEqual(v, { db: {} });
	d.reset();
	assert.deepEqual(Object.keys(d.DB), []);
});

/////////////////////////////////////////////////////////////////////////////////////////////
// Package formats: the package resolves itself by name through the "exports" map of package.json
const pkgQuery = (C) => {
	const d = new C();
	d.set(testDbConfig());
	return normalize(d.query({ command: 'select', select: 'IDbook', from: 'book', where: 'year > 2020', order: 'IDbook' }).rows);
};
const pkgExpected = [{ IDbook: 13 }, { IDbook: 14 }, { IDbook: 15 }];
try {
	const esm = await import('njwsql');
	check('package: import default', () => assert.deepEqual(pkgQuery(esm.default), pkgExpected));
	check('package: import { njwsqlService }', () => assert.equal(esm.njwsqlService, esm.default));
	check('package: import does not create globals', () => assert.equal(typeof globalThis.njwsqlService, 'undefined'));
} catch (e) { ko('package: import', { error: e.message }); }
check('package: require', () => {
	const cjs = createRequire(import.meta.url)('njwsql');
	assert.deepEqual(pkgQuery(cjs), pkgExpected);
	assert.equal(cjs.default, cjs);
	assert.equal(cjs.njwsqlService, cjs);
});

/////////////////////////////////////////////////////////////////////////////////////////////
if (update) {
	fs.writeFileSync(EXPECTED, JSON.stringify(expected, null, '\t') + '\n');
	console.log(`test/expected.json updated (${Object.keys(expected).length} results)`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

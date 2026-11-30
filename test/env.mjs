// Copyright (c) 2026 Paolo Chiodi
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
// If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Minimal browser environment (vm) to run dist/njwsql.js, the classic script of njwsqlService, in Node.
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIST = path.join(ROOT, 'dist/njwsql.js');

/**
 * Loads one or more classic scripts into a new context and returns it.
 * @param {Array} files scripts to run in order (default: dist/njwsql.js)
 * @param {Object} globals additional global variables
 */
export function createEnv(files = [DIST], globals = {}) {
	if (files.includes(DIST) && !fs.existsSync(DIST)) {
		throw new Error('dist/njwsql.js not found: run "npm run build" first');
	}
	const store = new Map();
	const ctx = {
		console, performance,
		setTimeout: (f, t) => { const h = setTimeout(f, t); h.unref?.(); return h; },
		clearTimeout,
		TextEncoder, TextDecoder, atob, btoa,
		document: { readyState: 'complete', addEventListener() {} },
		localStorage: {
			getItem: (k) => (store.has(k) ? store.get(k) : null),
			setItem: (k, v) => store.set(k, String(v)),
			removeItem: (k) => store.delete(k),
		},
		navigator: { userAgent: 'node' },
		...globals,
	};
	ctx.window = ctx;
	vm.createContext(ctx);
	for (const f of files) vm.runInContext(fs.readFileSync(f, 'utf8'), ctx, { filename: f });
	return ctx;
}

/** New njwsqlService instance (dist/njwsql.js) */
export function createDb(globals = {}) {
	return vm.runInContext('new njwsqlService()', createEnv([DIST], globals));
}

export { testDbConfig } from './data.mjs';

/** Normalizes a result (also from another realm) into comparable JSON */
export function normalize(v) {
	return JSON.parse(JSON.stringify(v, (k, x) => (Object.prototype.toString.call(x) === '[object Set]' ? Array.from(x) : x)) ?? 'null');
}

/** The data of a query() result: { command, rows | row | inserted | updated | deleted } -> rows / row / ids / {table: ids} */
export function queryData(result) {
	const key = { select: 'rows', selectrow: 'row', insert: 'inserted', update: 'updated', delete: 'deleted' }[result && result.command];
	if (!key) throw new Error('unexpected query() result: ' + JSON.stringify(result));
	return result[key];
}

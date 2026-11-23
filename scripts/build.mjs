// Copyright (c) 2026 Paolo Chiodi
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
// If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

// njwsql build:
//  1. compiles the AssemblyScript engine (src/assembly/) into dist/njwsql.wasm
//  2. embeds the module (base64) into the wrapper src/njwsql.js and writes the same code in three formats:
//     - dist/njwsql.js / dist/njwsql.min.js  classic script: defines the global njwsqlService
//                                           (<script> tag, CDN)
//     - dist/njwsql.mjs                      ES module:  import njwsqlService from 'njwsql'
//     - dist/njwsql.cjs                      CommonJS:   const njwsqlService = require('njwsql')
//     (synchronous loading: njwsqlService can be used as soon as the script / module has run)
// Usage: node scripts/build.mjs [--debug]   (--debug: unoptimized wasm + dist/njwsql.wat)
import asc from 'assemblyscript/asc';
import { transform } from 'esbuild';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = path.join(ROOT, 'src/assembly/index.ts');
const WRAPPER = path.join(ROOT, 'src/njwsql.js');
const DIST = path.join(ROOT, 'dist');
const debug = process.argv.includes('--debug');
// license notice kept in the minified file (which has no comments)
const BANNER = '/*! njwsql | Copyright (c) 2026 Paolo Chiodi | MPL-2.0 https://mozilla.org/MPL/2.0/ */';

const start = Date.now();
await fs.mkdir(DIST, { recursive: true });

/////////////////////////////// 1. WASM
const wasmFile = path.join(DIST, 'njwsql.wasm');
const { error, stderr } = await asc.main([
	ENTRY,
	'--outFile', wasmFile,
	'--runtime', 'minimal',		// manual GC (__collect from the wrapper), no shadow stack
	'--exportRuntime',
	...(debug ? ['--debug', '--textFile', path.join(DIST, 'njwsql.wat')] : ['-O3', '--noAssert']),
], {});
if (error) {
	console.error(stderr.toString());
	console.error(error.message);
	process.exit(1);
}
const wasm = await fs.readFile(wasmFile);

/////////////////////////////// 2. wrapper with the embedded module
const marker = "/*__WASM_BASE64__*/''";
const wrapper = await fs.readFile(WRAPPER, 'utf8');
if (!wrapper.includes(marker)) {
	console.error('Placeholder ' + marker + ' not found in ' + WRAPPER);
	process.exit(1);
}
const js = wrapper.replace(marker, "'" + wasm.toString('base64') + "'");

/////////////////////////////// 3. formats
const files = {
	'njwsql.js': js,
	'njwsql.min.js': (await transform(js, { loader: 'js', minify: true, target: 'es2018', legalComments: 'none', banner: BANNER })).code,
	'njwsql.mjs': js + '\nexport { njwsqlService };\nexport default njwsqlService;\n',
	'njwsql.cjs': js + '\nmodule.exports = njwsqlService;\nmodule.exports.njwsqlService = njwsqlService;\nmodule.exports.default = njwsqlService;\n',
};

const kb = (n) => (n / 1024).toFixed(1) + ' KB';
console.log(`  dist/njwsql.wasm      ${kb(wasm.length)}`);
for (const [name, code] of Object.entries(files)) {
	await fs.writeFile(path.join(DIST, name), code);
	console.log(`  dist/${name.padEnd(15)} ${kb(Buffer.byteLength(code))}`);
}
console.log(`Build completed in ${Date.now() - start} ms`);

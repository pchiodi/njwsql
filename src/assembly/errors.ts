/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - Errors.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * AssemblyScript has no try/catch: the error is serialized into the output buffer
 * ([func, code, [arguments]]) and passed to JS through the "jsqlThrow" import, which throws
 * the JS exception (with the message text) and stops the execution of the module.
 * The "minimal" runtime has no shadow stack, so the module state stays consistent.
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { out } from "./io";

@external("env", "jsqlThrow") declare function jsqlThrow(len: i32): void;

export function fail(func: string, code: string, args: Array<string> = []): void {
	out.reset();
	out.byte(91);
	out.str(func);
	out.byte(44);
	out.str(code);
	out.byte(44);
	out.byte(91);
	for (let i = 0; i < args.length; i++) {
		if (i > 0) out.byte(44);
		out.str(args[i]);
	}
	out.byte(93);
	out.byte(93);
	jsqlThrow(out.len);
	unreachable();
}

export function fail1(func: string, code: string, a: string): void {
	fail(func, code, [a]);
}

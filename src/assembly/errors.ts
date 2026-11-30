/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - Errors.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * AssemblyScript has no try/catch: the error is serialized into the output buffer
 * (["wasm.<function>", code, [arguments]]) and passed to JS through the "jsqlThrow" import, which throws
 * the JS exception (with the message text) and stops the execution of the module.
 * The "minimal" runtime has no shadow stack, so the module state stays consistent.
 */
/////////////////////////////////////////////////////////////////////////////////////////////
import { out } from './io';
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Import of the wrapper: throws the JS exception with the error written in the output buffer.
 * @param len length of the error in the output buffer
*/
@external('env', 'jsqlThrow')
declare function jsqlThrow( len:i32 ):void;
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Stops the module with an error: the text is in src/njwsql.js, _cfg.lang.error[code].
 * @param func name of the function where the error is found (written as "wasm.<func>")
 * @param code error code, "JS-0040xx"
 * @param args values for the #0#, #1#, ... of the text
*/
export function fail( func:string, code:string, args:Array<string>=[] ):void{
	/////////////////////////////// ["wasm.<func>", code, [args]]
	out.reset();
	out.byte(91);
	out.str('wasm.' + func);
	out.byte(44);
	out.str(code);
	out.byte(44);
	out.byte(91);
	for( let i=0, ti=args.length; i<ti; i++ ){
		if( i>0 ){
			out.byte(44);
		}
		out.str(args[i]);
	}
	out.byte(93);
	out.byte(93);
	///////////////////////////////
	jsqlThrow( out.len );
	unreachable();
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////

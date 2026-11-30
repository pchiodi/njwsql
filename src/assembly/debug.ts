/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql WASM - Phase markers for debug.
 *
 * Copyright (c) 2026 Paolo Chiodi
 * This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * With debug on (setDebug, called by the wrapper in set) the module calls the "performance"
 * import at the end of every query phase, passing the value of the P_... constant:
 * the wrapper measures the elapsed time and records it with the label of the phase.
 * Without debug no call is made.
 * The labels are in src/njwsql.js -> _cfg.lang.performance, with key 'p' + value of the constant:
 * when adding or changing a phase, update that table too (npm test checks it).
 */
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Import of the wrapper: records the end of a phase.
 * @param id value of a P_... constant
*/
@external('env', 'performance')
declare function debugPhaseJs( id:i32 ):void;
/////////////////////////////////////////////////////////////////////////////////////////////
/** Phases of the queries */
export const P_QUERY_FROM =		0;
export const P_QUERY_SELECT =	1;
export const P_QUERY_ORDER =	2;
export const P_QUERY_WHERE =	3;
export const P_QUERY_LIMIT =	4;
export const P_QUERY_GROUP =	5;
export const P_ROWS_REQUEST =	6;
export const P_RESULT_ORDER =	7;
export const P_RESULT_LIMIT =	8;
export const P_RESULT_UPDATE =	9;
export const P_RESULT_INSERT =	10;
export const P_RESULT_DELETE =	11;
export const P_QUERY_HAVING =	12;
export const P_RESULT_HAVING =	13;
/////////////////////////////////////////////////////////////////////////////////////////////
/** Debug on (phase markers and row statistics) */
let debugOn = false;
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Turns the debug on or off.
 * @param on
*/
export function debugSet( on:bool ):void{
	///////////////////////////////
	debugOn = on;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * True if the debug is on.
 * @return
*/
export function debugIsOn():bool{
	///////////////////////////////
	return debugOn;
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * Records the end of a phase, only with the debug on.
 * @param id value of a P_... constant
*/
export function debugPhase( id:i32 ):void{
	///////////////////////////////
	if( debugOn ){
		debugPhaseJs( id );
	}
	///////////////////////////////
}
/////////////////////////////////////////////////////////////////////////////////////////////

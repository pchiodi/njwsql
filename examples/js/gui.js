/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql gui
 */
/////////////////////////////////////////////////////////////////////////////////////////////


/////////////////////////////////////////////////////////////////////////////////////////////
const examplesRoot = new URL( '../', document.currentScript.src );   // .../examples/
/////////////////////////////////////////////////////////////////////////////////////////////

/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui = function( v={} ){
	///////////////////////////////
	this._cfg = {
				// Relative URLs: the site also works under /njwsql/examples/ on GitHub Pages
				'menu': [
							{'label':'Home', 				'url': ''},
							{'label':'Getting started', 	'url': 'views/getting-started.html'},
							{'label':'Select & filters', 	'url': 'views/select-and-filters.html'},
							{'label':'Joins', 				'url': 'views/joins.html'},
							{'label':'Grouping & functions', 'url': 'views/grouping.html'},
							{'label':'Changing data', 		'url': 'views/changing-data.html'},
							{'label':'Dates & formats', 	'url': 'views/dates.html'},
							{'label':'Debug & performance', 'url': 'views/debug.html'},
							{'label':'Errors', 				'url': 'views/errors.html'},
							{'label':'Playground', 			'url': 'views/playground.html'}
				]
	}
	///////////////////////////////
	this._dom = {
				'menu': document.querySelector('.content-menu .menu'),
				'info': document.querySelector('.content-info .menu'),
				'content': document.querySelector('.container'),
				'title': document.querySelector('.content-body h1'),

				'query': false,

				'playground': false,

				'stats': false,
	}
	///////////////////////////////
	this.menuInit();
	this.statsInit();
	this.codeInit();
	///////////////////////////////
	this._JDB = false;
	this._examples = false;
	///////////////////////////////
	if( v['examples'] ){
		///////////////////////////////
		this._JDB = new njwsqlService();
		this._JDB.set( {
						...examplesData,
						'debug': ( v ) => this.evStats( v ),
						'stats': true
				} );
		this._JDB.debugTable();
		///////////////////////////////
		this._examples = v.examples;
		///////////////////////////////
		this.queryInit();
		this.playgroundInit();
		///////////////////////////////
	}
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.menuInit = function(){
	///////////////////////////////
	const current = this.menuPathName( window.location.pathname );
	let items = [];
	///////////////////////////////
	for( let i=0, ti=this._cfg.menu.length; i<ti; i++ ){
		///////////////////////////////
		const item = this._cfg.menu[i];
		let css = '';
		///////////////////////////////
		if( current==this.menuPathName(item.url) ){
			///////////////////////////////
			css = ' active';
			/////////////////////////////// The page title is the menu label, unless the page has its own
			if( this._dom.title && !this._dom.title.textContent.trim() ){
				this._dom.title.textContent = item.label;
			}
		}
		///////////////////////////////
		items.push( '<li>' +
						'<a class="' + css + '" href="' + examplesRoot + item.url + '">' + item.label + '</a>' +
					'</li>' );
		///////////////////////////////
	}
	///////////////////////////////
	this._dom.menu.innerHTML = items.join('');

	///////////////////////////////
	document.querySelectorAll('.mobile-burger, .content-menu .btn-close')
			.forEach( (dom ) => {
				dom.addEventListener('click', () => {
												///////////////////////////////
												this.evMenuToggle();

				});
			});

	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.evMenuToggle = function(){
	///////////////////////////////
	document.body.classList.toggle('mobile-menu');
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.menuPathName = function( url ){
	///////////////////////////////
	const name = String(url).split(/[?#]/)[0].split('/').pop().replace(/\.html$/, '');
	///////////////////////////////
	return (name === '' || name === '.') ? 'index' : name;
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////


/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.queryInit = function(){
	///////////////////////////////
	const query = document.querySelector('.content-body .query');
	if( !query ){
		return;
	}
	///////////////////////////////
	this._dom.query = query;
	this._dom.qTodo = document.querySelector('.content-body .query-todo'),
	this._dom.qInfo = document.querySelector('.content-body .query-info'),
	this._dom.qJs = document.querySelector('.content-body .query-js code'),
	this._dom.qResult = document.querySelector('.content-body .query-result'),
	///////////////////////////////
	this._dom.qTodo.innerHTML = '<div class="hint">' +
									'Try it on the example database: choose a query from the list on the right.' + 
									'You will see the query object, the rows found, the time it took and how many rows the engine examined.' +
								'</div>';

	///////////////////////////////
	let items = [];
	///////////////////////////////
	for( let i=0, ti=this._examples.length; i<ti; i++ ){
		///////////////////////////////
		const item = this._examples[i];
		///////////////////////////////
		items.push( '<li>' +
						'<a href="#content-query" nt-ind="' + i + '">' +
							'<div>' + item.label + '</div>' +
							'<small>' + item.note + '</small>' +
						'</a>' +
					'</li>'
				);
	}
	///////////////////////////////
	this._dom.info.innerHTML = items.join('');
	///////////////////////////////
	const links = this._dom.info.querySelectorAll("a");
	links.forEach( (link, index) => {
		link.addEventListener('click', () => {
											///////////////////////////////
											this.evQuery( index );
											this.evQueryToggle();
										});
	});

	///////////////////////////////
	document.querySelector('.content-info .btn-info')
			.addEventListener('click', () => {
										///////////////////////////////
										this.evQueryToggle();
			});
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.evQueryToggle = function(){
	///////////////////////////////
	document.querySelector('.content-info').classList.toggle('show');
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.evQuery = function( ind ){
	///////////////////////////////
	const example = this._examples[ind];
	///////////////////////////////
	if( example['type']=='playground' ){
		///////////////////////////////
		this.evPlaygroundSet( example.query );
		///////////////////////////////
		return false;
	}
	///////////////////////////////
	this.statsStart();
	///////////////////////////////
	let result = false;
	let exampleJs = '';
	let exampleType = 'Query';
	///////////////////////////////
	try{
		///////////////////////////////
		if( example['type']=='query' || !example['type'] ){
			///////////////////////////////
			exampleJs = '{\n\tquery: ' + this.formatJs( example.query, '\t' ) + '\n}';
			///////////////////////////////
			result = this._JDB.query( example.query );
			///////////////////////////////
		} else if( example['type']=='func' ){
			///////////////////////////////
			exampleJs = this.formatIndent( example.func.toString(), true );
			exampleType = 'Function';		
			///////////////////////////////
			result = example.func( this._JDB );
		}
		///////////////////////////////
	} catch( e ){
		///////////////////////////////
		result = {'command': 'error', 'message': e.message};
	}
	///////////////////////////////
	let table = false;
	let infoHtml = '';
	let resultHtml = '';
	///////////////////////////////
	if( result['command']=='select' ){
		///////////////////////////////
		table = result.rows;
		infoHtml = 'Command SELECT';

	} else if( result['command']=='selectrow' ){
		///////////////////////////////
		if( result.row===false ){
			table = [];
		} else {
			table = [result.row];
		}
		infoHtml = 'Command SELECT ROW';

	} else if( result['command']=='insert' ){
		///////////////////////////////
		table = result.inserted.map( id => { return {'ID': id}; } );
		infoHtml = 'Command INSERT';

	} else if( result['command']=='update' ){
		///////////////////////////////
		table = [];
		for( let t in result.updated ){
			table = [...table, ...result.updated[t].map( id => { return {'ID': id, 'table': t}; } )];
		}
		infoHtml = 'Command UPDATE';

	} else if( result['command']=='delete' ){
		///////////////////////////////
		table = [];
		for( let t in result.deleted ){
			table = [...result.deleted[t].map( id => { return {'ID': id, 'table': t}; } ), ...table];
		}
		infoHtml = 'Command DELETE';

	} else if( result['command']=='error' ){
		///////////////////////////////
		infoHtml = 'Error';
		resultHtml = '<div class="h4">Error</div>' +
					'<div class="query-error">' + result.message + '</div>';

	} else {
		///////////////////////////////
		resultHtml = '<div class="h5">Exported data-set</div>' +
					 '<pre>' + 
					 	'<code class="language-javascript">' + 
					 		this.formatJs(result) + 
						'</code>' + 
					'</pre>';

	}
	///////////////////////////////
	if( table ){
		if( table.length==0 ){
			///////////////////////////////
			resultHtml = '<div class="h4">Results</div>' +
						 '<div class="query-empty">No rows</div>';

		} else {
			///////////////////////////////
			const cols = Object.keys(table[0]);
			///////////////////////////////
			resultHtml = '<div class="h4">Results</div>' +
						'<table class="table">' +
							'<thead>' +
								'<tr>' +
									cols.map( c => '<th>' + c + '</th>' ).join('') +
								'</tr>' +
							'</thead>' +
							'<tbody>' +
								table.map( r => '<tr>' + cols.map( c => '<td>' + this.formatHtml(r[c]) + '</td>' ).join('') + '</tr>' ).join('') +
							'</tbody>' +
						'</table>';
			///////////////////////////////
		}
	}

	///////////////////////////////
	infoHtml = '<h3 class="h3">' + exampleType + ' example: ' + String(example.label) + '</h3>' + 
				infoHtml;
	///////////////////////////////
	this._dom.query.classList.add('done');
	this._dom.qInfo.innerHTML = infoHtml;
	this._dom.qJs.textContent = exampleJs;
	this._dom.qResult.innerHTML = resultHtml;

	///////////////////////////////
	this.highlight( this._dom.qJs );
	this.highlight( this._dom.qResult.querySelector('code') );

	///////////////////////////////
	document.querySelectorAll('.content-info a.active')
			.forEach( (dom) => {
						///////////////////////////////
						dom.classList.remove('active');
			})
	///////////////////////////////
	const exampleSel = document.querySelector('.content-info a[nt-ind="' + ind + '"]');
	if( exampleSel ){
		exampleSel.classList.add('active');
	}
	///////////////////////////////
	this.statsEnd();
	///////////////////////////////
	return false;
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////



/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.statsInit = function( v ){
	///////////////////////////////
	const stats = document.querySelector('.query .query-stats');
	if( !stats ){
		return;
	}
	///////////////////////////////
	this._dom.stats = stats;
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.statsStart = function(){
	///////////////////////////////
	if( this._dom.stats===false ) return;
	///////////////////////////////
	this._dom.stats.innerHTML = '';
	///////////////////////////////
	this._stats = {
					'counter': 0,
					'time': 0,
					'html': '',
	};
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.evStats = function( v ){
	///////////////////////////////
	if( v.type=='table' ){
		///////////////////////////////
		console.log( v.title );
		console.table( v.data );
		return;
	}
	///////////////////////////////
	if( this._dom.stats===false || v.type!='stats' || v.func=='set' ) return;
	///////////////////////////////
	let title = 'Command ' + v.func;
	if( v.result ){
		///////////////////////////////
		title += ' (' + 
				 	'possible ' + this.formatN(v.result.possible) + ', ' +
				 	'processed ' + this.formatN(v.result.processed) + ', ' +
					'found ' + this.formatN(v.result.found) + ', ' +
				 	'returned ' + this.formatN(v.result.returned) + 
				')';
	}
	///////////////////////////////
	let html = '<p>' + title + '</p>' + 
				'<table class="table">' + 
					'<thead>' +
						'<tr><th>Time</th><th>Process</th></tr>' +
					'</thead>' + 
					'<tbody>' +
						v.data.map( s => '<tr><td>' + this.formatTimeMs(s.time) + 'ms</td><td>' + s.func + '</td></tr>').join('') +
					'</tbody>' + 
					'<tfoot>' + 
						'<tr><th>' + this.formatTimeMs(v.time) + 'ms</th><th>Total time</th></tr>' + 
					'</tfoot>' + 
				'</table>';
	///////////////////////////////
	this._stats.counter++;
	this._stats.time += v.time;
	this._stats.html += html;
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.statsEnd = function(){
	///////////////////////////////
	if( this._dom.stats===false ) return;
	///////////////////////////////
	const html = '<p></p>' + 
					'<div class="h4">Stats</div>' + 
					this._stats.html;
	///////////////////////////////
	this._dom.stats.innerHTML = html;
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////


/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.playgroundInit = function(){
	///////////////////////////////
	const playground = document.querySelector('textarea.playground-input');
	if( !playground ){
		return;
	}
	///////////////////////////////
	this._dom.playground = playground;
	this._dom.pRun = document.querySelector('button.btn-run');
	this._dom.pReset = document.querySelector('button.btn-reset');
	///////////////////////////////
	this._dom.pRun.addEventListener('click', () => {
												///////////////////////////////
												this.evPlaygroundRun();
			});
	///////////////////////////////
	this._dom.playground.addEventListener('keydown', (e) => {
														///////////////////////////////
														if( e.key==='Enter' && (e.ctrlKey || e.metaKey) ){ 
															e.preventDefault(); 
															this.evPlaygroundRun(); 
														}
	});
	///////////////////////////////
	this._dom.pReset.addEventListener('click', () => {
												///////////////////////////////
												this.evPlaygroundReset();
			});
	///////////////////////////////
	this._playgroundPreset = String(this._dom.playground.value);
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.evPlaygroundSet = function( query ){
	///////////////////////////////
	this._dom.playground.value = this.formatJs( query );
	///////////////////////////////
	this._dom.query.classList.remove('done');
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.evPlaygroundRun = function(){
	///////////////////////////////
	const ind = 100;
	const playStr = String(this._dom.playground.value);
	///////////////////////////////
	try{
		///////////////////////////////
		const query = new Function( 'return (' + playStr + '\n);' )();
		///////////////////////////////
		this._examples[ind] = {
								'label': 'Playground',
								'note': '',
								'query': query
		};
		///////////////////////////////
		this.evQuery( ind );
		///////////////////////////////
	} catch( e ){
		///////////////////////////////
		console.error( playStr, e.message );
		alert( e.message + '\n\n"' + playStr + '"' );

	}
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.evPlaygroundReset = function(){
	///////////////////////////////
	window.location.reload();
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////



/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.codeInit = function(){
	///////////////////////////////
	const codes = document.querySelectorAll('textarea.code');
	///////////////////////////////
	if( window.hljs && typeof CopyButtonPlugin !== 'undefined' ){
		///////////////////////////////
		hljs.addPlugin( new CopyButtonPlugin({ 'autohide': false }) );
		hljs.addPlugin({
						'after:highlightElement': ( {el} ) => {
							const btn = el.parentElement.querySelector('.hljs-copy-button');
							if( btn ){ 
								btn.type = 'button';
								btn.title = 'Copy the code';
							}
						}
					});
		///////////////////////////////
	}
	///////////////////////////////
	codes.forEach( (dom) => {
		///////////////////////////////
		const pre = document.createElement('pre');
		const code = document.createElement('code');
		///////////////////////////////
		code.className = 'language-' + (dom.dataset.lang || 'javascript');
		code.textContent = this.formatIndent(dom.value);
		pre.appendChild(code);
		dom.replaceWith(pre);
		///////////////////////////////
		this.highlight(code);
	});
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.highlight = function( dom ){
	/////////////////////////////// Without the CDN (offline) the code stays plain text
	if( window.hljs && dom ){
		///////////////////////////////
		delete dom.dataset.highlighted;
		hljs.highlightElement(dom);
		///////////////////////////////
		if( hljs.lineNumbersBlock ){
			hljs.lineNumbersBlock(dom, {'singleLine': true});
		}

	}
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////


/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.formatHtml = function( v ){
	///////////////////////////////
	if( v===null ) return '<i>null</i>';
	if( v===undefined ) return '';
	if( typeof v==='object' ){
		if( v instanceof Set ) return '[' + [...v].join(', ') + ']';
		return JSON.stringify(v);
	} 
	///////////////////////////////
	return v;
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.formatIndent = function( value, skipFirst=false ){
	/////////////////////////////// Removes the first and last empty lines and the common indentation
	const lines = value.replace(/^\s*\n|\n\s*$/g, '').split('\n');
	const check = skipFirst ? lines.slice(1) : lines;
	const indent = Math.min( ...check.filter( l => l.trim() ).map( l => l.match(/^\s*/)[0].length ) );
	///////////////////////////////
	return lines.map( (l, i) => (skipFirst && i==0) ? l : l.slice(indent) ).join('\n');
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.formatN = function( n ){
	///////////////////////////////
	return n.toLocaleString('en-EN', { useGrouping: 'always' });
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.formatTimeMs = function( n ){
	///////////////////////////////
	return n.toFixed(3);
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.formatJs = function( v, indent='' ){
	///////////////////////////////
	const next = indent + '\t';
	///////////////////////////////
	if( typeof v==='string' ){
		return "'" + v.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
	}
	///////////////////////////////
	if( Array.isArray(v) ){
		return '[' + v.map( (x) => this.formatJs(x, indent) ).join(', ') + ']';
	}
	///////////////////////////////
	if( v && typeof v==='object' ){
		const keys = Object.keys(v);
		if( keys.length==0 ) return '{}';
		return '{\n' +
				keys.map( (k) => {
					/////////////////////////////// Keys without quotes when they are valid names
					const key = /^[A-Za-z_$][\w$]*$/.test(k) ? k : "'" + k + "'";
					return next + key + ': ' + this.formatJs(v[k], next);
				}).join(',\n') +
				'\n' + indent + '}';
	}
	///////////////////////////////
	return String(v);
};
/////////////////////////////////////////////////////////////////////////////////////////////
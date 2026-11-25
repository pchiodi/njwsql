/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql gui
 */
/////////////////////////////////////////////////////////////////////////////////////////////


/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui = function( v={} ){
	///////////////////////////////
	this._cfg = {
				// Relative URLs: the site also works under /njwsql/examples/ on GitHub Pages
				'menu': [
							{'label':'Home', 				'url': './'},
							{'label':'Getting started', 	'url': 'getting-started.html'},
							{'label':'Select & filters', 	'url': 'select-and-filters.html'},
							{'label':'Joins', 				'url': 'joins.html'},
							{'label':'Grouping & functions', 'url': 'grouping.html'},
							{'label':'Changing data', 		'url': 'changing-data.html'},
							{'label':'Dates & formats', 	'url': 'dates.html'},
							{'label':'Debug & performance', 'url': 'debug.html'},
							{'label':'Errors', 				'url': 'errors.html'},
							{'label':'Playground', 			'url': 'playground.html'}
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
		this._JDB.logTable();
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
						'<a class="' + css + '" href="' + item.url + '">' + item.label + '</a>' +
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
	this._dom.qSql = document.querySelector('.content-body .query-sql code'),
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
	let result = '';
	let info = '';
	let exampleDone = '';
	///////////////////////////////
	try {
		///////////////////////////////
		if( example['type']=='playground' ){
			///////////////////////////////
			this.evPlaygroundSet( example.query );
			///////////////////////////////
			return false;
		}

		///////////////////////////////
		this.statsEmpty();
		
		///////////////////////////////
		let queryResult = [];
		///////////////////////////////
		if( example['type']=='query' || !example['type'] ){
			///////////////////////////////
			exampleDone = 'query(' + JSON.stringify(example.query, null, 2) + ')';
			///////////////////////////////
			queryResult = this._JDB.query( example.query );
			///////////////////////////////
			if( example.query.command=='update' ){
				queryResult = [{[example.query.from]: queryResult[0]}]
			}
			///////////////////////////////
		} else if( example['type']=='func' ){
			///////////////////////////////
			exampleDone = this.formatIndent( example.func.toString(), true );			
			///////////////////////////////
			queryResult = example.func( this._JDB );
		}
		///////////////////////////////
		if( queryResult && !Array.isArray(queryResult) ){
			queryResult = [queryResult];
		}
		///////////////////////////////
		if( Array.isArray(queryResult) ){

			if( queryResult.length === 0 ){
				///////////////////////////////
				info = '<span class="query-empty">No rows</span>';

			} else {
				///////////////////////////////
				const cols = Object.keys(queryResult[0]);
				///////////////////////////////
				result = '<div class="h4">Results</div>' +
						 '<table class="table">' +
							'<thead>' +
								'<tr>' +
									cols.map( c => '<th>' + c + '</th>' ).join('') +
								'</tr>' +
							'</thead>' +
							'<tbody>' +
								queryResult.map( r => '<tr>' + cols.map( c => '<td>' + this.formatHtml(r[c]) + '</td>' ).join('') + '</tr>' ).join('') +
							'</tbody>' +
						 '</table>';
				///////////////////////////////
				const stats = this._JDB.statsGet();
				const perf = this._JDB.debugPerformanceGet();
				info = queryResult.length + ' rows in ' + (perf.time < 10 ? perf.time.toFixed(2) : perf.time.toFixed(0)) + ' ms' + '<br>' +
						'Possible: ' + this.formatN(stats.possible) + '; processed: ' + this.formatN(stats.processed);


				///////////////////////////////
			}

		} else {
			///////////////////////////////
			info = '<span class="query-empty">No rows</span>';

		}
		///////////////////////////////
	} catch( e ){
		///////////////////////////////
		info = '<span class="query-error">Error: ' + e.message + '</span>';

	}
	///////////////////////////////
	info = '<h3 class="h3">Query example: ' + String(example.label) + '</h3>' + info;
	///////////////////////////////
	this._dom.query.classList.add('done');
	this._dom.qInfo.innerHTML = info;
	this._dom.qSql.textContent = exampleDone;
	this._dom.qResult.innerHTML = result;

	///////////////////////////////
	this.highlight( this._dom.qSql );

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
examplesGui.prototype.evStats = function( v ){
	///////////////////////////////

	
	console.error( 'evStats', v );


	if( v.type=='performance' && v.function!='set' && this._dom.stats ){
		///////////////////////////////
		let html = String(this._dom.stats.innerHTML);
		///////////////////////////////
		if( html=='' ){
			///////////////////////////////
			html = '<p></p>' + '<div class="h4">Performance table</div>';

		}
		///////////////////////////////
		html += '<table class="table">' + 
					'<thead>' +
						'<tr><th>Time</th><th>Process</th></tr>' +
					'</thead>' + 
					'<tbody>' +
						v.step.map( s => '<tr><td>' + this.formatTimeMs(s.time) + 'ms</td><td>' + s.func + '</td></tr>').join('') +
					'</tbody>' + 
					'<tfoot>' + 
						'<tr><th>' + this.formatTimeMs(v.end - v.start) + 'ms</th><th>Total time</th></tr>' + 
					'</tfoot>' + 
				'</table>';

		//console.error( 'evStats', v, html );

		///////////////////////////////
		this._dom.stats.innerHTML = html;

		///////////////////////////////
	}
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.statsEmpty = function(){
	///////////////////////////////
	if( this._dom.stats ){
		///////////////////////////////
		this._dom.stats.innerHTML = '';

	}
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
	this._dom.playground.value = JSON.stringify( query, null, 2 );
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
	if( window.hljs ){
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
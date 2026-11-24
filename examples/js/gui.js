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

				'query': document.querySelector('.content-body .query'),
				'qInfo': document.querySelector('.content-body .query-info'),
				'qSql': document.querySelector('.content-body .query-sql code'),
				'qResult': document.querySelector('.content-body .query-result'),
	}
	///////////////////////////////
	this.buildMenu();
	this.buildCode();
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
		this.buildExamples();
		this.buildPlayground();
		///////////////////////////////
	}
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.buildMenu = function(){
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
examplesGui.prototype.buildExamples = function(){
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
											this.evExample( index );
											this.evInfoToggle();
										});
	});

	///////////////////////////////
	document.querySelector('.content-info .btn-info')
			.addEventListener('click', () => {
										///////////////////////////////
										this.evInfoToggle();
			});
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.evInfoToggle = function(){
	///////////////////////////////
	document.querySelector('.content-info').classList.toggle('show');
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.evExample = function( ind ){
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
			exampleDone = example.func.toString().replace(/^\t{1,9}/gm, '');			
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
				result = '<table class="table">' +
							'<tr>' +
								cols.map( c => '<th>' + c + '</th>' ).join('') +
							'</tr>' +
							queryResult.map( r => '<tr>' + cols.map( c => '<td>' + this.formatHtml(r[c]) + '</td>' ).join('') + '</tr>' ).join('') +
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
	info = '<h3 class="h3">' + example.label + '</h3>' + info;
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
examplesGui.prototype.evStats = function( v ){

	console.error( v )

};
/////////////////////////////////////////////////////////////////////////////////////////////


/////////////////////////////////////////////////////////////////////////////////////////////
examplesGui.prototype.buildPlayground = function(){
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
		this.evExample( ind );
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
examplesGui.prototype.buildCode = function(){
	///////////////////////////////
	const codes = document.querySelectorAll('textarea.code');
	///////////////////////////////
	codes.forEach( (dom) => {
		/////////////////////////////// Removes the first and last empty lines and the common indentation
		const lines = dom.value.replace(/^\s*\n|\n\s*$/g, '').split('\n');
		const indent = Math.min( ...lines.filter( l => l.trim() ).map( l => l.match(/^\s*/)[0].length ) );
		///////////////////////////////
		const pre = document.createElement('pre');
		const code = document.createElement('code');
		code.className = 'language-' + (dom.dataset.lang || 'javascript');
		code.textContent = lines.map( l => l.slice(indent) ).join('\n');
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
examplesGui.prototype.formatN = function( n ){
	///////////////////////////////
	return n.toLocaleString('en-EN', { useGrouping: 'always' });
	///////////////////////////////
};
/////////////////////////////////////////////////////////////////////////////////////////////
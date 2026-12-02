// Copyright (c) 2026 Paolo Chiodi
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
// If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

// Generates examples/js/data.js: configuration + data of the "library" demo database,
// to pass to $JDB.set( examplesData ). All the data is made up.
//
//  - the first rows of every table are written by hand (stable IDs, used by the example queries)
//  - the others are generated with a fixed-seed PRNG: regenerating ALWAYS gives the same data,
//    so different engines can be compared on the same records.
//
// Usage: node scripts/gen-demo-data.mjs [books] [authors] [members] [loans]
import fs from 'node:fs';

const [BOOKS = 1000, AUTHORS = 80, MEMBERS = 400, LOANS = 3000] = process.argv.slice(2).map(Number);
const TODAY = new Date('2026-11-20T00:00:00Z');	// reference date for open/overdue loans
const OUT = 'examples/js/data.js';

/////////////////////////////////////////////////////////////////////////////////////////////
// deterministic PRNG (mulberry32)
let seed = 20261120;
const rand = () => {
	seed |= 0; seed = seed + 0x6D2B79F5 | 0;
	let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
	t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
	return ((t ^ t >>> 14) >>> 0) / 4294967296;
};
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const pick = arr => arr[Math.floor(rand() * arr.length)];
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
const ymdhis = d => ymd(d) + ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':00';
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
const randDate = (from, to) => new Date(Date.parse(from) + rand() * (Date.parse(to) - Date.parse(from)));
const withTime = (d, hFrom = 9, hTo = 19) => { const x = new Date(d); x.setUTCHours(int(hFrom, hTo), int(0, 59), 0, 0); return x; };

/////////////////////////////////////////////////////////////////////////////////////////////
// Rows written by hand
const genre = [
	{'IDgen':1,  'name':'Novel',		'desc':'Contemporary fiction',				'css':'opt-blue'},
	{'IDgen':2,  'name':'Crime',		'desc':'Investigations, mysteries and detectives',		'css':'opt-red'},
	{'IDgen':3,  'name':'Science fiction',	'desc':'Possible futures and distant worlds',		'css':'opt-acqua'},
	{'IDgen':4,  'name':'Fantasy',		'desc':'Magic, creatures and imaginary kingdoms',	'css':'opt-green'},
	{'IDgen':5,  'name':'Historical',	'desc':'Stories set in the past',		'css':'opt-orange'},
	{'IDgen':6,  'name':'Non-fiction',	'desc':'Essays and popular science',		'css':'opt-yellow'},
	{'IDgen':7,  'name':'Poetry',		'desc':'',										'css':'opt-blue'},
	{'IDgen':8,  'name':'Young readers',	'desc':'Books for ages 8-14',					'css':'opt-green'},
	{'IDgen':9,  'name':'Adventure',	'desc':'Journeys, explorations and quests',		'css':'opt-orange'},
	{'IDgen':10, 'name':'Comics',		'desc':'Graphic novels and illustrated books',		'css':'opt-red'},
];
const author = [
	{'IDaut':1,  'name':'Livia',	'surname':'Marconetti',	'birthDate':'1958-03-14', 'country':'Italy'},
	{'IDaut':2,  'name':'Tobias',	'surname':'Hallgren',	'birthDate':'1971-11-02', 'country':'Sweden'},
	{'IDaut':3,  'name':'Amara',	'surname':'Okonkwe',	'birthDate':'1984-06-21', 'country':'Nigeria'},
	{'IDaut':4,  'name':'Ettore',	'surname':'Bramante',	'birthDate':'1946-01-30', 'country':'Italy'},
	{'IDaut':5,  'name':'Claire',	'surname':'Fontanel',	'birthDate':'1979-09-08', 'country':'France'},
	{'IDaut':6,  'name':'Hiroshi',	'surname':'Tanabe',		'birthDate':'1965-04-17', 'country':'Japan'},
	{'IDaut':7,  'name':'Margot',	'surname':'Ellery',		'birthDate':'1990-12-05', 'country':'United Kingdom'},
	{'IDaut':8,  'name':'Duccio',	'surname':'Valsecchi',	'birthDate':'1953-07-22', 'country':'Italy'},
	{'IDaut':9,  'name':'Inés',		'surname':'Calvarro',	'birthDate':'1982-02-11', 'country':'Spain'},
	{'IDaut':10, 'name':'Pavel',	'surname':'Hrubý',		'birthDate':'1975-10-29', 'country':'Czech Republic'},
	{'IDaut':11, 'name':'Nadia',	'surname':'Ferrolli',	'birthDate':'1995-05-03', 'country':'Italy'},
	{'IDaut':12, 'name':'Samuel',	'surname':'Ortwin',		'birthDate':'1968-08-19', 'country':'United States'},	// no books
];
const book = [
	{'IDbook':1,  'autID':1,  'genIDs':'1,5',  'title':'The Rooms of Corvara Street',		'year':2004, 'pages':412, 'price':18.50},
	{'IDbook':2,  'autID':1,  'genIDs':'1',    'title':'A Winter in Pradolino',			'year':2011, 'pages':298, 'price':16},
	{'IDbook':3,  'autID':2,  'genIDs':'2',    'title':'The Lighthouse of Skärnö',			'year':2009, 'pages':356, 'price':17.90},
	{'IDbook':4,  'autID':2,  'genIDs':'2,9',  'title':'The Second Tide',					'year':2015, 'pages':384, 'price':19},
	{'IDbook':5,  'autID':3,  'genIDs':'3',    'title':'Orbits of Sand',					'year':2018, 'pages':520, 'price':22},
	{'IDbook':6,  'autID':4,  'genIDs':'5',    'title':'Chronicles of the Shady Valley',	'year':1987, 'pages':640, 'price':24.50},
	{'IDbook':7,  'autID':5,  'genIDs':'1,7',  'title':'Letters from Saint-Aubrac',		'year':2013, 'pages':210, 'price':14},
	{'IDbook':8,  'autID':6,  'genIDs':'4,9',  'title':'The Bridge of Seven Lanterns',		'year':2001, 'pages':448, 'price':20},
	{'IDbook':9,  'autID':6,  'genIDs':'6',    'title':'A Short History of Night Trains',	'year':2019, 'pages':276, 'price':21.90},
	{'IDbook':10, 'autID':7,  'genIDs':'8,4',  'title':'Pip and the Upside-Down Map',		'year':2020, 'pages':184, 'price':12.50},
	{'IDbook':11, 'autID':8,  'genIDs':'6',    'title':'Bread and the City',				'year':1999, 'pages':312, 'price':15},
	{'IDbook':12, 'autID':9,  'genIDs':'2',    'title':'Three Cups of Cold Coffee',		'year':2016, 'pages':290, 'price':16.90},
	{'IDbook':13, 'autID':10, 'genIDs':'10,3', 'title':'Neighbourhood Robot',				'year':2021, 'pages':128, 'price':13.90},
	{'IDbook':14, 'autID':11, 'genIDs':'7',    'title':'Rain Notebook',					'year':2023, 'pages':96,  'price':11},
	{'IDbook':15, 'autID':3,  'genIDs':'3,9',  'title':'The Desert That Sang',				'year':2022, 'pages':468, 'price':21},	// never lent
];
const member = [
	{'IDmem':1,  'name':'Giulia',	'surname':'Ravizza',		'email':'giulia.ravizza@example.com',		'birthDate':'1988-04-12', 'registered':'2023-01-15 10:24:00', 'newsletter':1},
	{'IDmem':2,  'name':'Marco',	'surname':'Tellini',		'email':'marco.tellini@example.com',		'birthDate':'1975-09-30', 'registered':'2023-02-03 17:05:00', 'newsletter':0},
	{'IDmem':3,  'name':'Sofia',	'surname':'Brambati',		'email':'sofia.brambati@example.com',		'birthDate':'2009-06-18', 'registered':'2023-03-21 15:40:00', 'newsletter':1},
	{'IDmem':4,  'name':'Andrea',	'surname':'Colombera',		'email':'andrea.colombera@example.com',		'birthDate':'1961-12-01', 'registered':'2023-05-09 09:12:00', 'newsletter':0},
	{'IDmem':5,  'name':'Elena',	'surname':'Pastorini',		'email':'elena.pastorini@example.com',		'birthDate':'1993-02-27', 'registered':'2023-09-14 18:30:00', 'newsletter':1},
	{'IDmem':6,  'name':'Luca',		'surname':'Fumagaletti',	'email':'luca.fumagaletti@example.com',		'birthDate':'2001-07-07', 'registered':'2024-01-08 11:00:00', 'newsletter':1},
	{'IDmem':7,  'name':'Chiara',	'surname':'Montesel',		'email':'chiara.montesel@example.com',		'birthDate':'1984-11-23', 'registered':'2024-03-02 16:45:00', 'newsletter':0},
	{'IDmem':8,  'name':'Davide',	'surname':'Orsenigo',		'email':'davide.orsenigo@example.com',		'birthDate':'1957-03-15', 'registered':'2024-06-19 10:10:00', 'newsletter':1},
	{'IDmem':9,  'name':'Marta',	'surname':'Zanchetti',		'email':'marta.zanchetti@example.com',		'birthDate':'2012-10-09', 'registered':'2024-09-10 14:20:00', 'newsletter':0},
	{'IDmem':10, 'name':'Paolo',	'surname':'Vigoni',			'email':'paolo.vigoni@example.com',			'birthDate':'1979-05-25', 'registered':'2025-02-11 12:35:00', 'newsletter':1},
	{'IDmem':11, 'name':'Irene',	'surname':'Castellacci',	'email':'',									'birthDate':'1990-08-14', 'registered':'2025-06-30 19:05:00', 'newsletter':0},	// no email
	{'IDmem':12, 'name':'Tommaso',	'surname':'Rigamonti',		'email':'tommaso.rigamonti@example.com',	'birthDate':'1969-01-04', 'registered':'2026-10-02 09:50:00', 'newsletter':1},	// no loans
];
const loan = [
	{'IDloan':1,  'bookID':1,  'memID':1,  'dateFrom':'2026-05-04', 'dateTo':'2026-06-03', 'returned':'2026-05-28 17:30:00', 'fine':0},
	{'IDloan':2,  'bookID':3,  'memID':2,  'dateFrom':'2026-05-10', 'dateTo':'2026-06-09', 'returned':'2026-06-15 10:05:00', 'fine':3},
	{'IDloan':3,  'bookID':10, 'memID':3,  'dateFrom':'2026-05-22', 'dateTo':'2026-06-21', 'returned':'2026-06-18 16:40:00', 'fine':0},
	{'IDloan':4,  'bookID':6,  'memID':4,  'dateFrom':'2026-06-01', 'dateTo':'2026-07-01', 'returned':'2026-07-11 09:20:00', 'fine':5},
	{'IDloan':5,  'bookID':5,  'memID':5,  'dateFrom':'2026-06-12', 'dateTo':'2026-07-12', 'returned':'2026-07-10 18:00:00', 'fine':0},
	{'IDloan':6,  'bookID':8,  'memID':6,  'dateFrom':'2026-07-03', 'dateTo':'2026-08-02', 'returned':'2026-08-01 11:15:00', 'fine':0},
	{'IDloan':7,  'bookID':3,  'memID':7,  'dateFrom':'2026-07-20', 'dateTo':'2026-08-19', 'returned':'2026-08-24 15:50:00', 'fine':2.50},
	{'IDloan':8,  'bookID':11, 'memID':8,  'dateFrom':'2026-08-05', 'dateTo':'2026-09-04', 'returned':'2026-09-02 10:30:00', 'fine':0},
	{'IDloan':9,  'bookID':13, 'memID':9,  'dateFrom':'2026-09-01', 'dateTo':'2026-10-01', 'returned':'2026-09-29 17:10:00', 'fine':0},
	{'IDloan':10, 'bookID':4,  'memID':1,  'dateFrom':'2026-09-15', 'dateTo':'2026-10-15', 'returned':'2026-10-27 12:00:00', 'fine':6},
	{'IDloan':11, 'bookID':12, 'memID':10, 'dateFrom':'2026-10-02', 'dateTo':'2026-11-01', 'returned':'2026-10-30 18:45:00', 'fine':0},
	{'IDloan':12, 'bookID':7,  'memID':5,  'dateFrom':'2026-10-10', 'dateTo':'2026-11-09', 'returned':'', 'fine':0},	// overdue
	{'IDloan':13, 'bookID':2,  'memID':11, 'dateFrom':'2026-10-20', 'dateTo':'2026-11-19', 'returned':'', 'fine':0},	// overdue
	{'IDloan':14, 'bookID':9,  'memID':2,  'dateFrom':'2026-11-03', 'dateTo':'2026-12-03', 'returned':'', 'fine':0},	// open
	{'IDloan':15, 'bookID':14, 'memID':6,  'dateFrom':'2026-11-10', 'dateTo':'2026-12-10', 'returned':'', 'fine':0},	// open
	{'IDloan':16, 'bookID':1,  'memID':8,  'dateFrom':'2026-11-14', 'dateTo':'2026-12-14', 'returned':'', 'fine':0},	// open
];

/////////////////////////////////////////////////////////////////////////////////////////////
// Vocabularies for the generated records
const firstNames = ['Alessio','Beatrice','Carlo','Debora','Edoardo','Federica','Gabriele','Ilaria','Jacopo','Lorena','Matteo','Noemi','Oscar','Patrizia','Riccardo','Serena','Ugo','Valeria','Walter','Zoe',
	'Agnese','Bruno','Cecilia','Dario','Emma','Filippo','Greta','Igor','Lara','Mirko','Nora','Ottavio','Petra','Rocco','Silvia','Tiziano','Vera','Yuri','Arianna','Elio'];
const surnames = ['Albertoni','Bellosi','Cantagalli','Dellera','Ermini','Fassinetti','Garbagnati','Lanzoni','Morandelli','Nervetti','Orlandini','Pirovanelli','Quadrelli','Roncaglia','Sabbatini','Tagliaferri',
	'Uccellini','Varisco','Zampieri','Arnoldi','Biraghi','Corbellini','Donadoni','Ferrandi','Gatteschi','Invernizzi','Lombardini','Maraschi','Nobili','Pellegatta','Rastelli','Santambrogio','Terzaghi','Vimercati'];
const authorFirst = ['Aurelio','Brigitte','Cyril','Dagny','Emil','Fiona','Gustav','Hanna','Ivo','Jana','Kofi','Lucia','Mats','Nina','Olaf','Paloma','Quentin','Rania','Sven','Tamsin','Ugo','Viola','Yannick','Zelda'];
const authorLast = ['Arvidsson','Bellandi','Castellane','Dvořák','Engström','Ferraù','Galvany','Holtzmann','Iriarte','Jokinen','Kowalczyk','Lindqvist','Moreau','Novák','Okafor','Petrescu','Quiroga','Rasmussen',
	'Silvestri','Takahara','Urquhart','Vasconcelos','Wennberg','Yilmaz','Zanardelli'];
const countries = ['Italy','Italy','Italy','France','Spain','Sweden','Norway','Germany','United Kingdom','Ireland','Portugal','Poland','Czech Republic','Japan','Nigeria','Argentina','Chile','United States','Canada','Finland'];
const titleStart = ['The Secret','The House','The Silence','The Night','The Garden','The Memory','The Journey','The Voice','The Return','The Season','The Keeper','The Map','The Song','The Letter','The Bridge','The Tower','The Path','The Route','The Notebook','The Workshop'];
const titleEnd = ['of Glass','of the Tides','of the Mapmaker','of the Seven Winds','of Valfonda','by the Lake','among the Dunes','of the Dark Lighthouse','at Midnight','of the Fireflies','beyond the Border','of Paper','of the Old Harbour',
	'without a Name','of the Low Clouds','of Slow Village','of the Blue Train','of Snow','of the Bees','on the Fourth Floor'];

/////////////////////////////////////////////////////////////////////////////////////////////
// Generated authors
for (let id = author.length + 1; id <= AUTHORS; id++) {
	author.push({'IDaut': id, 'name': pick(authorFirst), 'surname': pick(authorLast), 'birthDate': ymd(randDate('1935-01-01', '2000-12-31')), 'country': pick(countries)});
}
const authorIDs = author.filter(a => a.IDaut !== 12).map(a => a.IDaut);	// author 12 stays without books

// Generated books
for (let id = book.length + 1; id <= BOOKS; id++) {
	const gens = new Set([int(1, genre.length)]);
	if (rand() < 0.35) gens.add(int(1, genre.length));
	book.push({
		'IDbook': id,
		'autID': pick(authorIDs),
		'genIDs': [...gens].join(','),
		'title': pick(titleStart) + ' ' + pick(titleEnd),
		'year': int(1950, 2026),
		'pages': int(80, 900),
		'price': Math.round((8 + rand() * 27) * 10) / 10,	// 8.00 - 35.00 with one decimal
	});
}

// Generated members
for (let id = member.length + 1; id <= MEMBERS; id++) {
	const name = pick(firstNames), surname = pick(surnames);
	member.push({
		'IDmem': id,
		'name': name,
		'surname': surname,
		'email': rand() < 0.05 ? '' : (name + '.' + surname + id).toLowerCase() + '@example.com',
		'birthDate': ymd(randDate('1940-01-01', '2016-12-31')),
		'registered': ymdhis(withTime(randDate('2018-01-01', '2026-11-19'))),
		'newsletter': rand() < 0.55 ? 1 : 0,
	});
}

// Generated loans: 30 days long, late fee 0.50 per day
const loanBookIDs = book.filter(b => b.IDbook !== 15).map(b => b.IDbook);		// book 15 is never lent
const loanMemIDs = member.filter(m => m.IDmem !== 12).map(m => m.IDmem);		// member 12 has no loans
for (let id = loan.length + 1; id <= LOANS; id++) {
	const from = randDate('2019-01-01', ymd(addDays(TODAY, -1)));
	const to = addDays(from, 30);
	let returned = '', fine = 0;
	// loans of the last 60 days can still be open, the others are returned
	const recent = (TODAY - from) < 60 * 86400000;
	if (!recent || rand() < 0.4) {
		const delay = rand() < 0.75 ? -int(0, 25) : int(1, 40);	// 75% on time, 25% late
		const ret = withTime(addDays(to, delay));
		if (ret < TODAY) {
			returned = ymdhis(ret);
			fine = delay > 0 ? delay * 0.5 : 0;
		}
	}
	loan.push({'IDloan': id, 'bookID': pick(loanBookIDs), 'memID': pick(loanMemIDs), 'dateFrom': ymd(from), 'dateTo': ymd(to), 'returned': returned, 'fine': fine});
}

/////////////////////////////////////////////////////////////////////////////////////////////
// Write the file
const table = (rows, column) => '{\n\t\t\t\'column\': ' + JSON.stringify(column) + ',\n\t\t\t\'data\': [\n' +
	rows.map(r => '\t\t\t\t' + JSON.stringify(r) + ',').join('\n') + '\n\t\t\t]\n\t\t}';

const out = `/////////////////////////////////////////////////////////////////////////////////////////////
/**
 * njwsql demo database: a neighbourhood library (all data is made up)
 *
 * GENERATED by scripts/gen-demo-data.mjs: do not edit by hand, regenerate it with
 *     node scripts/gen-demo-data.mjs ${BOOKS} ${AUTHORS} ${MEMBERS} ${LOANS}
 *
 * Usage:  $JDB.set( examplesData );
 *
 *   genre  (${String(genre.length).padStart(5)})  <-- book.genIDs (list "1,5")
 *   author (${String(author.length).padStart(5)})  <-- book.autID
 *   book   (${String(book.length).padStart(5)})  <-- loan.bookID
 *   member (${String(member.length).padStart(5)})  <-- loan.memID
 *   loan   (${String(loan.length).padStart(5)})      dateTo = due date, returned = '' if not returned yet, fine = late fee
 */
/////////////////////////////////////////////////////////////////////////////////////////////
const examplesData = {

	'name': 'demo-library',
	//'reset': true,
	//'storage': {'type': 'web', 'mode': 'local'},

	'formatDate': {
		'from': {
			'dateTime': 'd/m/Y H:i'
		}
	},

	'db': {
		'genre': ${table(genre, {'IDgen':{'type':'primary'}, 'name':{'type':'string'}, 'desc':{'type':'string'}, 'css':{'type':'string'}})},
		'author': ${table(author, {'IDaut':{'type':'primary'}, 'name':{'type':'string'}, 'surname':{'type':'string'}, 'birthDate':{'type':'date'}, 'country':{'type':'string'}})},
		'book': ${table(book, {'IDbook':{'type':'primary'}, 'autID':{'type':'int'}, 'genIDs':{'type':'string'}, 'title':{'type':'string'}, 'year':{'type':'int'}, 'pages':{'type':'int'}, 'price':{'type':'number'}})},
		'member': ${table(member, {'IDmem':{'type':'primary'}, 'name':{'type':'string'}, 'surname':{'type':'string'}, 'email':{'type':'string'}, 'birthDate':{'type':'date'}, 'registered':{'type':'dateTime'}, 'newsletter':{'type':'int'}})},
		'loan': ${table(loan, {'IDloan':{'type':'primary'}, 'bookID':{'type':'int'}, 'memID':{'type':'int'}, 'dateFrom':{'type':'date'}, 'dateTo':{'type':'date'}, 'returned':{'type':'dateTime'}, 'fine':{'type':'number'}})},
	}
};
`;
fs.writeFileSync(OUT, out);
console.log(`${OUT}: ${genre.length} genres, ${author.length} authors, ${book.length} books, ${member.length} members, ${loan.length} loans (${(out.length / 1024).toFixed(0)} KB)`);

// Copyright (c) 2026 Paolo Chiodi
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0.
// If a copy of the MPL was not distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.

// A backslash (written this way to keep the data readable)
const BS = String.fromCharCode(92);

// Fixed test data (a small library).
// Returns a new object every time: the original JavaScript version modifies the data it receives.
export function testDbConfig() {
	return {
		'name': 'test-library',
		'formatDate': {
			'from': {
				'dateTime': 'd/m/Y H:i'
			}
		},
		'db': {
			// Genres
			'genre': {
				'column': {
					'IDgen': {'type':'primary'},
					'name': {'type':'string'},
					'desc': {'type':'string'},
					'css': {'type':'string'},
				},
				'data': [
					{'IDgen':1,  'name':'Novel',		'desc':'Contemporary fiction',				'css':'opt-blue'},
					{'IDgen':2,  'name':'Crime',		'desc':'Investigations, mysteries and detectives',		'css':'opt-red'},
					{'IDgen':3,  'name':'Science fiction',	'desc':'Possible futures and distant worlds',		'css':'opt-acqua'},
					{'IDgen':4,  'name':'Fantasy',		'desc':'Magic, creatures and imaginary kingdoms',	'css':'opt-green'},
					{'IDgen':5,  'name':'Historical',		'desc':'Stories set in the past',		'css':'opt-orange'},
					{'IDgen':6,  'name':'Non-fiction',		'desc':'Essays and popular science',		'css':'opt-yellow'},
					{'IDgen':7,  'name':'Poetry',		'desc':'',										'css':'opt-blue'},
					{'IDgen':8,  'name':'Young readers',		'desc':'Books for ages 8-14',					'css':'opt-green'},
					{'IDgen':9,  'name':'Adventure',	'desc':'Journeys, explorations and quests',		'css':'opt-orange'},
					{'IDgen':10, 'name':'Comics',		'desc':'Graphic novels and illustrated books',		'css':'opt-red'},
				]
			},
			// Authors
			'author': {
				'column': {
					'IDaut': {'type':'primary'},
					'name': {'type':'string'},
					'surname': {'type':'string'},
					'birthDate': {'type':'date'},
					'country': {'type':'string'},
				},
				'data': [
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
					// Author without books
					{'IDaut':12, 'name':'Samuel',	'surname':'Ortwin',		'birthDate':'1968-08-19', 'country':'United States'},
				]
			},
			// Books
			'book': {
				'column': {
					'IDbook': {'type':'primary'},
					'autID': {'type':'int'},
					'genIDs': {'type':'string'},
					'title': {'type':'string'},
					'year': {'type':'int'},
					'pages': {'type':'int'},
					'price': {'type':'number'},
				},
				'data': [
					{'IDbook':1,  'autID':1,  'genIDs':'1,5',	'title':'The Rooms of Corvara Street',			'year':2004, 'pages':412, 'price':18.50},
					{'IDbook':2,  'autID':1,  'genIDs':'1',		'title':'A Winter in Pradolino',			'year':2011, 'pages':298, 'price':16},
					{'IDbook':3,  'autID':2,  'genIDs':'2',		'title':'The Lighthouse of Skärnö',				'year':2009, 'pages':356, 'price':17.90},
					{'IDbook':4,  'autID':2,  'genIDs':'2,9',	'title':'The Second Tide',					'year':2015, 'pages':384, 'price':19},
					{'IDbook':5,  'autID':3,  'genIDs':'3',		'title':'Orbits of Sand',					'year':2018, 'pages':520, 'price':22},
					{'IDbook':6,  'autID':4,  'genIDs':'5',		'title':'Chronicles of the Shady Valley',		'year':1987, 'pages':640, 'price':24.50},
					{'IDbook':7,  'autID':5,  'genIDs':'1,7',	'title':'Letters from Saint-Aubrac',			'year':2013, 'pages':210, 'price':14},
					{'IDbook':8,  'autID':6,  'genIDs':'4,9',	'title':'The Bridge of Seven Lanterns',	'year':2001, 'pages':448, 'price':20},
					{'IDbook':9,  'autID':6,  'genIDs':'6',		'title':'A Short History of Night Trains',	'year':2019, 'pages':276, 'price':21.90},
					{'IDbook':10, 'autID':7,  'genIDs':'8,4',	'title':'Pip and the Upside-Down Map',			'year':2020, 'pages':184, 'price':12.50},
					{'IDbook':11, 'autID':8,  'genIDs':'6',		'title':'Bread and the City',				'year':1999, 'pages':312, 'price':15},
					{'IDbook':12, 'autID':9,  'genIDs':'2',		'title':'Three Cups of Cold Coffee',		'year':2016, 'pages':290, 'price':16.90},
					{'IDbook':13, 'autID':10, 'genIDs':'10,3',	'title':'Neighbourhood Robot',				'year':2021, 'pages':128, 'price':13.90},
					{'IDbook':14, 'autID':11, 'genIDs':'7',		'title':'Rain Notebook',				'year':2023, 'pages':96,  'price':11},
					// Book never lent
					{'IDbook':15, 'autID':3,  'genIDs':'3,9',	'title':'The Desert That Sang',			'year':2022, 'pages':468, 'price':21},
				]
			},
			// Library members
			'member': {
				'column': {
					'IDmem': {'type':'primary'},
					'name': {'type':'string'},
					'surname': {'type':'string'},
					'email': {'type':'string'},
					'birthDate': {'type':'date'},
					'registered': {'type':'dateTime'},
					'newsletter': {'type':'int'},
				},
				'data': [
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
					// Member without email
					{'IDmem':11, 'name':'Irene',	'surname':'Castellacci',	'email':'',									'birthDate':'1990-08-14', 'registered':'2025-06-30 19:05:00', 'newsletter':0},
					// Member without loans
					{'IDmem':12, 'name':'Tommaso',	'surname':'Rigamonti',		'email':'tommaso.rigamonti@example.com',	'birthDate':'1969-01-04', 'registered':'2026-10-02 09:50:00', 'newsletter':1},
				]
			},
			// Loans: dateTo = due date (30 days), returned = actual return ('' if still out)
			// fine = late fee (0.50 per day)
			'loan': {
				'column': {
					'IDloan': {'type':'primary'},
					'bookID': {'type':'int'},
					'memID': {'type':'int'},
					'dateFrom': {'type':'date'},
					'dateTo': {'type':'date'},
					'returned': {'type':'dateTime'},
					'fine': {'type':'number'},
				},
				'data': [
					// Returned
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
					// Not returned, overdue
					{'IDloan':12, 'bookID':7,  'memID':5,  'dateFrom':'2026-10-10', 'dateTo':'2026-11-09', 'returned':'', 'fine':0},
					{'IDloan':13, 'bookID':2,  'memID':11, 'dateFrom':'2026-10-20', 'dateTo':'2026-11-19', 'returned':'', 'fine':0},
					// Not returned, open
					{'IDloan':14, 'bookID':9,  'memID':2,  'dateFrom':'2026-11-03', 'dateTo':'2026-12-03', 'returned':'', 'fine':0},
					{'IDloan':15, 'bookID':14, 'memID':6,  'dateFrom':'2026-11-10', 'dateTo':'2026-12-10', 'returned':'', 'fine':0},
					{'IDloan':16, 'bookID':1,  'memID':8,  'dateFrom':'2026-11-14', 'dateTo':'2026-12-14', 'returned':'', 'fine':0},
				]
			},
			// Edge cases: numbers in text, quotes, special characters, multiline text, NULL and empty values
			// (a missing key is NULL). Not used by the queries on the other tables.
			'edge': {
				'column': {
					'IDedge': {'type':'primary'},
					'txt': {'type':'string'},
					'num': {'type':'number'},
					'n': {'type':'int'},
					'd': {'type':'date'},
				},
				'data': [
					{'IDedge':1,  'txt':'10',				'num':10,		'n':10,		'd':'2026-01-31'},
					{'IDedge':2,  'txt':'9',				'num':9.5,		'n':-3,		'd':'2025-12-01'},
					{'IDedge':3,  'txt':'010',				'num':0,		'n':0,		'd':''},
					{'IDedge':4,  'txt':'',					'num':null,		'n':null,	'd':''},
					{'IDedge':5,  							'num':0.1 + 0.2,	'n':2147483647},
					{'IDedge':6,  'txt':'O\'Brien',			'num':-0.5,		'n':1},
					{'IDedge':7,  'txt':'Say "hi"',			'num':0.0000001,	'n':2},
					{'IDedge':8,  'txt':'50% off',			'num':50,		'n':3},
					{'IDedge':9,  'txt':'under_score',		'num':1,		'n':4},
					{'IDedge':10, 'txt':'Città àèìòù',		'num':2,		'n':5},
					{'IDedge':11, 'txt':'UPPER',			'num':6,		'n':9},
					{'IDedge':12, 'txt':'upper',			'num':7,		'n':9},
					{'IDedge':13, 'txt':'line\nbreak',		'num':9,		'n':12},
					{'IDedge':14, 'txt':'first line\r\nsecond "line"\n\tthird AND last',	'num':4,	'n':18},
					{'IDedge':15, 'txt':'a AND b = "c" OR (d)',	'num':1,		'n':15},
					{'IDedge':16, 'txt':'emoji 😀 ok',		'num':3,		'n':6},
					{'IDedge':17, 'txt':'back' + BS + 'slash C:' + BS + 'temp',	'num':100,	'n':19},
					{'IDedge':18, 'txt':'x "a,b" y',		'num':101,		'n':20},
				]
			},
		}
	};
}

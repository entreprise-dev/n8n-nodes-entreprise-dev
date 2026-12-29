const assert = require('node:assert/strict');
const { test } = require('node:test');
const { inspect } = require('node:util');
const { Tournament } = require('@n8n/tournament');
const { Expression, NodeApiError, NodeOperationError } = require('n8n-workflow');

const { EntrepriseDevApi } = require('../dist/credentials/EntrepriseDevApi.credentials.js');
const { EntrepriseDev } = require('../dist/nodes/EntrepriseDev/EntrepriseDev.node.js');
const manifest = require('../package.json');

const NODE = { id: '1', name: 'Entreprise.dev', type: 'entrepriseDev', typeVersion: 1, position: [0, 0], parameters: {} };
const ORIGIN = 'https://api.entreprise.dev';
const API_KEY = 'sk-live-123';
const ok = (body, headers = {}) => ({ statusCode: 200, headers, body });
const failure = (statusCode, code, message, headers = {}) => ({
	statusCode,
	headers,
	body: { error: { code, message, request_id: 'req-1' } },
});

const TRUSTED = [ORIGIN, `${ORIGIN}/`, ` ${ORIGIN} `, 'https://staging.eu.entreprise.dev'];
const UNTRUSTED = [
	'',
	'not a url',
	'http://api.entreprise.dev',
	'https://evil.example',
	'https://entreprise.dev.evil.example',
	'https://evilentreprise.dev',
	'https://api.entreprise.dev@evil.example',
	'https://user:pass@api.entreprise.dev',
	'https://evil.example/.entreprise.dev',
	'https://evil.example#.entreprise.dev',
	'https://evil.example\\.entreprise.dev',
	'https://api.entreprise.dev?x=1',
	'https://api.entreprise.dev#x',
	'https://api.entreprise.dev//',
	'https://127.0.0.1',
];

async function run(items, { reply = ok({ data: {} }), continueOnFail = false, baseUrl = ORIGIN } = {}) {
	const calls = [];
	const context = {
		getInputData: () => items.map(() => ({ json: {} })),
		getNode: () => NODE,
		getNodeParameter: (name, index, fallback) => items[index][name] ?? fallback,
		getCredentials: async () => ({ apiKey: API_KEY, baseUrl }),
		continueOnFail: () => continueOnFail,
		helpers: {
			async httpRequestWithAuthentication(credential, options) {
				assert.equal(credential, 'entrepriseDevApi');
				calls.push(options);
				if (reply instanceof Error) throw reply;
				return typeof reply === 'function' ? reply(options) : reply;
			},
			prepareBinaryData: async (buffer, fileName, mimeType) => ({
				data: buffer.toString('base64'),
				fileName,
				mimeType,
			}),
		},
	};
	const [output] = await new EntrepriseDev().execute.call(context);
	return { output, calls };
}

test('credential sends a Bearer key and is tested on account usage', () => {
	const credential = new EntrepriseDevApi();
	assert.equal(credential.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
	const { baseURL, url, method } = credential.test.request;
	assert.deepEqual([method, url], ['GET', '/v1/account/usage']);
	Expression.registerLegacyEvaluator(Tournament);
	const resolve = (value) =>
		new Expression('UTC').resolveSimpleParameterValue(baseURL, { $credentials: { baseUrl: value } });
	for (const value of TRUSTED) assert.equal(resolve(value), value.trim());
	for (const value of UNTRUSTED) assert.equal(resolve(value), 'https://untrusted-base-url.invalid', value);
	const [apiKey, baseUrl] = credential.properties;
	assert.ok(apiKey.required && apiKey.typeOptions.password);
	assert.equal(baseUrl.default, ORIGIN);
});

test('package has no runtime dependency and every operation is implemented', async () => {
	assert.equal(manifest.dependencies, undefined);
	const { description } = new EntrepriseDev();
	assert.equal(description.usableAsTool, true);
	const { OPERATIONS } = require('../dist/nodes/EntrepriseDev/operations.js');
	const offered = description.properties
		.filter(({ name }) => name === 'operation')
		.flatMap(({ options }) => options.map(({ value }) => value));
	assert.deepEqual(offered.sort(), Object.keys(OPERATIONS).sort());
});

const siren = ' 780 129\u00a0987 ';
const ROUTES = [
	[{ operation: 'get', siren }, 'GET', '/companies/780129987', {}],
	[{ operation: 'get', siren, live: true }, 'GET', '/companies/780129987', { live: true }],
	[{ operation: 'getAccounts', siren }, 'GET', '/companies/780129987/accounts', undefined],
	[
		{
			operation: 'getBodacc',
			siren,
			bodaccOptions: { limit: 10, famille: 'vente', cursor: '', date_min: '2026-01-02T00:00:00.000+01:00' },
		},
		'GET',
		'/companies/780129987/bodacc',
		{ limit: 10, famille: 'vente', date_min: '2026-01-02' },
	],
	[{ operation: 'getUsage' }, 'GET', '/account/usage', undefined],
	[
		{
			operation: 'search',
			q: ' renault ',
			per_page: 50,
			page: 2,
			filters: { naf: '62.01Z, 56', naf25: '62.10Y', departments: '75 2A', status: 'A', legal_entities_only: false },
		},
		'GET',
		'/search',
		{
			q: 'renault',
			naf: '62.01Z,56',
			naf25: '62.10Y',
			departments: '75,2A',
			status: 'A',
			legal_entities_only: false,
			per_page: 50,
			page: 2,
		},
	],
	[{ operation: 'search' }, 'GET', '/search', { per_page: 20, page: 1 }],
	[
		{ operation: 'screen', kind: 'entity', entitySiren: siren },
		'POST',
		'/sanctions/screen',
		undefined,
		{ items: [{ kind: 'entity', siren: '780129987' }] },
	],
	[
		{ operation: 'screen', kind: 'person', lastName: 'Durand', firstName: 'Rose', birthMonth: '1971-04' },
		'POST',
		'/sanctions/screen',
		undefined,
		{ items: [{ kind: 'person', nom: 'Durand', prenom: 'Rose', birth_month: '1971-04' }] },
	],
];

for (const [parameters, method, path, qs, body] of ROUTES) {
	test(`${JSON.stringify(parameters)} calls ${method} ${path}`, async () => {
		const reply = { data: { a: 1 }, meta: {} };
		const { output, calls } = await run([parameters], { reply: ok(reply), baseUrl: `${ORIGIN}/` });
		assert.equal(calls.length, 1);
		assert.equal(calls[0].method, method);
		assert.equal(calls[0].url, `${ORIGIN}/v1${path}`);
		assert.deepEqual(calls[0].qs, qs);
		assert.deepEqual(calls[0].body, body);
		assert.equal(calls[0].disableFollowRedirect, true);
		assert.deepEqual(output, [{ json: reply, pairedItem: { item: 0 } }]);
	});
}

const REJECTED = [
	[{ operation: 'get', siren: '12345' }, /exactly 9 digits/],
	[{ operation: 'get', siren: '78012998704037' }, /exactly 9 digits/],
	[{ operation: 'get', siren: '780129987/../x' }, /exactly 9 digits/],
	[{ operation: 'get', siren: '780129988' }, /check digit/],
	[{ operation: 'verify', identifier: 'DE123456789' }, /Identifier must be/],
	[{ operation: 'screen', kind: 'entity' }, /SIREN or name/],
	[{ operation: 'screen', kind: 'person', lastName: 'Durand' }, /first name/],
	[{ operation: 'screen', kind: 'person', lastName: 'A', firstName: 'B', birthMonth: '1971-13' }, /YYYY-MM/],
	[{ operation: 'getBodacc', siren, bodaccOptions: { date_max: '31/12/2026' } }, /YYYY-MM-DD/],
];

for (const [parameters, message] of REJECTED) {
	test(`${JSON.stringify(parameters)} is rejected before any call`, async () => {
		const reply = () => assert.fail('no call expected');
		await assert.rejects(run([parameters], { reply }), (error) => {
			assert.ok(error instanceof NodeOperationError);
			assert.match(error.message, message);
			return true;
		});
	});
}

test('only https *.entreprise.dev base URLs receive the key', async () => {
	for (const baseUrl of TRUSTED) {
		const { calls } = await run([{ operation: 'getUsage' }], { baseUrl });
		assert.equal(calls[0].url, `${baseUrl.trim().replace(/\/$/, '')}/v1/account/usage`);
	}
	const reply = () => assert.fail('no call expected');
	for (const baseUrl of UNTRUSTED) {
		for (const item of [{ operation: 'getUsage' }, { operation: 'verify', identifier: '780129987' }]) {
			await assert.rejects(run([item], { reply, baseUrl }), (error) => {
				assert.ok(error instanceof NodeOperationError, baseUrl);
				assert.match(error.message, /^Base URL must be/);
				return true;
			});
		}
	}
});

test('a 200 response that is not a PDF is rejected', async () => {
	for (const reply of [
		ok(Buffer.from('<html></html>'), { 'content-type': 'text/html' }),
		ok(Buffer.from('{"data":{}}'), { 'content-type': 'application/json' }),
		ok(Buffer.from('%PDF-1.7'), { 'content-type': 'text/html' }),
		ok(Buffer.from('%PDF-1.7'), { 'content-type': 'application/octet-stream' }),
		ok(Buffer.from('%PDF-1.7'), { 'content-type': 'application/pdf-invalid' }),
		ok(Buffer.from('%PDF-1.7')),
		ok(Buffer.from('<html></html>'), { 'content-type': 'application/pdf' }),
		ok(Buffer.from('<html></html>')),
		ok(Buffer.alloc(0)),
	]) {
		await assert.rejects(run([{ operation: 'downloadPdf', siren }], { reply }), (error) => {
			assert.ok(error instanceof NodeApiError);
			assert.equal(error.message, 'Response is not a PDF file');
			return true;
		});
	}
});

test('errors never expose the API key', async () => {
	const leak = `rejected Authorization: Bearer ${API_KEY}, key ${API_KEY}, Bearer other-token`;
	const network = Object.assign(new Error(leak), {
		code: 'ERR_BAD_REQUEST',
		config: { headers: { Authorization: `Bearer ${API_KEY}` } },
	});
	const bytes = failure(401, 'unauthorized', leak);
	bytes.body = Buffer.from(JSON.stringify(bytes.body));
	const items = [{ operation: 'getUsage' }];
	for (const reply of [network, failure(401, 'unauthorized', leak), bytes]) {
		const safe = (value) => {
			assert.doesNotMatch(inspect(value, { depth: null, showHidden: true }), /sk-live-123|other-token/);
			return true;
		};
		await assert.rejects(run(items, { reply }), safe);
		const { output } = await run(items, { reply, continueOnFail: true });
		assert.match(output[0].json.error, /rejected Authorization/);
		safe(output);
	}
});

test('PDF bytes go to the chosen binary field', async () => {
	const pdf = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0xff, 0x00]);
	const { output, calls } = await run([{ operation: 'downloadPdf', siren, binaryPropertyName: 'fiche' }], {
		reply: ok(pdf, { 'content-type': 'application/pdf' }),
	});
	assert.equal(calls[0].url, `${ORIGIN}/v1/companies/780129987/fiche.pdf`);
	assert.equal(calls[0].encoding, 'arraybuffer');
	assert.deepEqual(output[0].json, { siren: '780129987' });
	assert.deepEqual(output[0].binary.fiche, {
		data: pdf.toString('base64'),
		fileName: 'fiche-780129987.pdf',
		mimeType: 'application/pdf',
	});
});

test('PDF errors are decoded from their raw bytes', async () => {
	const { statusCode, headers, body } = failure(404, 'not_found', 'company not found');
	const reply = { statusCode, headers, body: Buffer.from(JSON.stringify(body)) };
	await assert.rejects(run([{ operation: 'downloadPdf', siren }], { reply }), /company not found/);
});

test('verify accepts a SIREN, a SIRET and a VAT number', async () => {
	const data = { etat_administratif: 'A', numero_tva_intracommunautaire: 'FR66780129987' };
	for (const [identifier, type, path] of [
		['780129987', 'siren', '/companies/780129987'],
		['780 129 987 04037', 'siret', '/establishments/78012998704037'],
		['35600000000048', 'siret', '/establishments/35600000000048'],
		['fr 66 780 129 987', 'vat', '/companies/780129987'],
	]) {
		const { output, calls } = await run([{ operation: 'verify', identifier }], { reply: ok({ data }) });
		assert.equal(calls[0].url, `${ORIGIN}/v1${path}`);
		const { json } = output[0];
		assert.deepEqual([json.type, json.checksum_valid, json.found, json.active], [type, true, true, true]);
	}
});

test('verify reports a wrong key without a call, and an unknown company as not found', async () => {
	const wrong = await run([{ operation: 'verify', identifier: 'FR67780129987' }]);
	assert.equal(wrong.calls.length, 0);
	assert.deepEqual([wrong.output[0].json.checksum_valid, wrong.output[0].json.found], [false, false]);
	const items = [{ operation: 'verify', identifier: 'FR66780129987' }];
	const unknown = await run(items, { reply: failure(404, 'not_found', 'company not found') });
	assert.equal(unknown.output[0].json.found, false);
	assert.equal(unknown.output[0].json.computed_vat_number, 'FR66780129987');
	await assert.rejects(run(items, { reply: failure(503, 'unavailable', 'try later') }), /try later/);
});

test('API errors keep the message, status, code, request ID and retry delay', async () => {
	const reply = failure(429, 'quota_exceeded', 'monthly quota reached', { 'retry-after': '7' });
	await assert.rejects(run([{ operation: 'getUsage' }], { reply }), (error) => {
		assert.ok(error instanceof NodeApiError);
		assert.equal(error.httpCode, '429');
		assert.equal(error.message, 'monthly quota reached (quota_exceeded, HTTP 429)');
		assert.equal(error.description, 'Request ID: req-1. Retry after: 7 s');
		return true;
	});
	const redirect = { statusCode: 302, headers: {}, body: '' };
	await assert.rejects(run([{ operation: 'getUsage' }], { reply: redirect }), /HTTP 302/);
	await assert.rejects(run([{ operation: 'getUsage' }], { reply: ok('<html>') }), /not valid JSON/);
	await assert.rejects(run([{ operation: 'getUsage' }], { reply: new Error('ECONNREFUSED') }), NodeApiError);
});

test('continueOnFail keeps the other items and their pairing', async () => {
	const items = [
		{ operation: 'get', siren: 'bad' },
		{ operation: 'get', siren: '552100554' },
		{ operation: 'get', siren },
	];
	const reply = ({ url }) =>
		url.endsWith('552100554') ? failure(404, 'not_found', 'company not found') : ok({ data: { siren: '780129987' } });
	const { output } = await run(items, { reply, continueOnFail: true });
	assert.deepEqual(output.map(({ pairedItem }) => pairedItem.item), [0, 1, 2]);
	assert.match(output[0].json.error, /9 digits/);
	assert.deepEqual(output[1].json, { error: 'company not found (not_found, HTTP 404)' });
	assert.ok(output[1].error instanceof NodeApiError);
	assert.equal(output[2].json.data.siren, '780129987');
});

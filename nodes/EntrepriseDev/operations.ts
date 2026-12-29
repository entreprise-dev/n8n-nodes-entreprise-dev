import {
	type IDataObject,
	type IExecuteFunctions,
	type INodeExecutionData,
	type JsonObject,
	NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';

import { parseIdentifier, parseSiren, vatNumber } from './identifiers';
import { requestJson, requestPdf } from './transport';

type Operation = (context: IExecuteFunctions, itemIndex: number) => Promise<INodeExecutionData>;

const LIST_FILTERS = ['naf', 'naf25', 'departments'];

const text = (context: IExecuteFunctions, name: string, itemIndex: number) =>
	String(context.getNodeParameter(name, itemIndex, '') ?? '').trim();

const withoutEmpty = (values: IDataObject): IDataObject =>
	Object.fromEntries(
		Object.entries(values).filter(([, value]) => value !== '' && value !== undefined && value !== null),
	);

const companyPath = (context: IExecuteFunctions, itemIndex: number, section = '') => {
	const siren = parseSiren(context.getNode(), context.getNodeParameter('siren', itemIndex), itemIndex);
	return `/companies/${siren}${section}`;
};

function searchQuery(context: IExecuteFunctions, itemIndex: number): IDataObject {
	const filters = { ...(context.getNodeParameter('filters', itemIndex, {}) as IDataObject) };
	for (const name of LIST_FILTERS) {
		filters[name] = String(filters[name] ?? '').split(/[,;\s]+/).filter(Boolean).join(',');
	}
	return withoutEmpty({
		q: text(context, 'q', itemIndex),
		...filters,
		per_page: context.getNodeParameter('per_page', itemIndex, 20) as number,
		page: context.getNodeParameter('page', itemIndex, 1) as number,
	});
}

function bodaccQuery(context: IExecuteFunctions, itemIndex: number): IDataObject {
	const query = withoutEmpty(context.getNodeParameter('bodaccOptions', itemIndex, {}) as IDataObject);
	for (const name of ['date_min', 'date_max']) {
		if (query[name] === undefined) continue;
		const date = /^\d{4}-\d{2}-\d{2}/.exec(String(query[name]))?.[0];
		if (!date) {
			throw new NodeOperationError(context.getNode(), `${name} must be a YYYY-MM-DD date`, { itemIndex });
		}
		query[name] = date;
	}
	return query;
}

function screenedItem(context: IExecuteFunctions, itemIndex: number): IDataObject {
	const kind = context.getNodeParameter('kind', itemIndex) as string;
	const fail = (message: string) => new NodeOperationError(context.getNode(), message, { itemIndex });
	if (kind === 'entity') {
		const siren = text(context, 'entitySiren', itemIndex);
		const name = text(context, 'entityName', itemIndex);
		if (!siren && !name) throw fail('A company SIREN or name is required');
		return withoutEmpty({
			kind,
			siren: siren && parseSiren(context.getNode(), siren, itemIndex),
			name,
		});
	}
	const nom = text(context, 'lastName', itemIndex);
	const prenom = text(context, 'firstName', itemIndex);
	const birth_month = text(context, 'birthMonth', itemIndex);
	if (!nom || !prenom) throw fail('Last name and first name are required');
	if (birth_month && !/^\d{4}-(0[1-9]|1[0-2])$/.test(birth_month)) {
		throw fail('Birth month must be YYYY-MM');
	}
	return withoutEmpty({ kind, nom, prenom, birth_month });
}

const verify: Operation = async (context, itemIndex) => {
	const input = context.getNodeParameter('identifier', itemIndex) as string;
	const { type, siren, siret, isChecksumValid } = parseIdentifier(context.getNode(), input, itemIndex);
	const result: IDataObject = {
		input,
		type,
		siren,
		siret,
		checksum_valid: isChecksumValid,
		found: false,
		active: null,
		computed_vat_number: isChecksumValid ? vatNumber(siren) : null,
		published_vat_number: null,
		data: null,
	};
	if (!isChecksumValid) return { json: result };
	const path = siret ? `/establishments/${siret}` : `/companies/${siren}`;
	try {
		const data = (await requestJson(context, itemIndex, { path })).data as IDataObject;
		const state = data.etat_administratif;
		return {
			json: {
				...result,
				found: true,
				active: state ? state === 'A' : null,
				published_vat_number: data.numero_tva_intracommunautaire ?? null,
				data,
			},
		};
	} catch (error) {
		if (error instanceof NodeApiError && error.httpCode === '404') return { json: result };
		if (error instanceof NodeOperationError) throw new NodeOperationError(context.getNode(), error);
		throw new NodeApiError(context.getNode(), error as JsonObject, { itemIndex });
	}
};

export const OPERATIONS: Record<string, Operation> = {
	get: async (context, itemIndex) => {
		const live = context.getNodeParameter('live', itemIndex, false) as boolean;
		const path = companyPath(context, itemIndex);
		return { json: await requestJson(context, itemIndex, { path, qs: live ? { live } : {} }) };
	},
	search: async (context, itemIndex) => {
		const qs = searchQuery(context, itemIndex);
		return { json: await requestJson(context, itemIndex, { path: '/search', qs }) };
	},
	getAccounts: async (context, itemIndex) => {
		const path = companyPath(context, itemIndex, '/accounts');
		return { json: await requestJson(context, itemIndex, { path }) };
	},
	getBodacc: async (context, itemIndex) => {
		const path = companyPath(context, itemIndex, '/bodacc');
		const qs = bodaccQuery(context, itemIndex);
		return { json: await requestJson(context, itemIndex, { path, qs }) };
	},
	downloadPdf: async (context, itemIndex) => {
		const path = companyPath(context, itemIndex, '/fiche.pdf');
		const property = context.getNodeParameter('binaryPropertyName', itemIndex, 'data') as string;
		const siren = path.split('/')[2];
		const pdf = await requestPdf(context, itemIndex, path);
		const file = await context.helpers.prepareBinaryData(pdf, `fiche-${siren}.pdf`, 'application/pdf');
		return { json: { siren }, binary: { [property]: file } };
	},
	screen: async (context, itemIndex) => {
		const body = { items: [screenedItem(context, itemIndex)] };
		return {
			json: await requestJson(context, itemIndex, { path: '/sanctions/screen', method: 'POST', body }),
		};
	},
	verify,
	getUsage: async (context, itemIndex) => ({
		json: await requestJson(context, itemIndex, { path: '/account/usage' }),
	}),
};

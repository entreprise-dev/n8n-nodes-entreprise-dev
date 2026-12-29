import {
	type IDataObject,
	type IExecuteFunctions,
	type IHttpRequestOptions,
	type IN8nHttpFullResponse,
	type JsonObject,
	NodeApiError,
	NodeOperationError,
} from 'n8n-workflow';

import { TRUSTED_BASE_URL } from './baseUrl';

export const CREDENTIAL = 'entrepriseDevApi';

export type ApiRequest = {
	path: string;
	method?: 'GET' | 'POST';
	qs?: IDataObject;
	body?: IDataObject;
};

type Redact = (text: string) => string;

const redactor =
	(apiKey: string): Redact =>
	(text) =>
		(apiKey ? text.replaceAll(apiKey, '[redacted]') : text).replace(
			/Bearer\s+[^\s"'\\]+/gi,
			'Bearer [redacted]',
		);

function parseError(body: unknown, redact: Redact): IDataObject {
	try {
		const isText = Buffer.isBuffer(body) || body instanceof ArrayBuffer || typeof body === 'string';
		const text = isText ? Buffer.from(body as string).toString() : JSON.stringify(body);
		return JSON.parse(redact(text))?.error ?? {};
	} catch {
		return {};
	}
}

function apiError(
	context: IExecuteFunctions,
	response: IN8nHttpFullResponse,
	itemIndex: number,
	redact: Redact,
) {
	const { statusCode, headers } = response;
	const error = parseError(response.body, redact);
	const status = `HTTP ${statusCode}`;
	const details = [
		error.request_id && `Request ID: ${error.request_id}`,
		headers['retry-after'] && `Retry after: ${headers['retry-after']} s`,
	];
	return new NodeApiError(context.getNode(), error as never, {
		// With On Error > Continue, n8n keeps nothing but the message.
		message: error.message
			? `${error.message} (${error.code}, ${status})`
			: `Entreprise.dev answered ${status}`,
		description: details.filter(Boolean).join('. '),
		httpCode: String(statusCode),
		itemIndex,
	});
}

// The original error carries the request, with its Authorization header: keep only its text.
function requestError(context: IExecuteFunctions, cause: unknown, itemIndex: number, redact: Redact) {
	const { message, code } = cause as { message?: string; code?: string };
	const safe: JsonObject = { message: redact(String(message ?? 'Request failed')) };
	if (code) safe.code = code;
	return new NodeApiError(context.getNode(), safe, { itemIndex });
}

async function send(
	context: IExecuteFunctions,
	itemIndex: number,
	{ path, method = 'GET', qs, body }: ApiRequest,
	format: Partial<IHttpRequestOptions>,
): Promise<IN8nHttpFullResponse> {
	const credentials = await context.getCredentials<{ apiKey: string; baseUrl: string }>(
		CREDENTIAL,
		itemIndex,
	);
	const baseUrl = String(credentials.baseUrl ?? '').trim();
	if (!TRUSTED_BASE_URL.test(baseUrl)) {
		throw new NodeOperationError(
			context.getNode(),
			'Base URL must be https://api.entreprise.dev or another https://*.entreprise.dev origin',
			{ itemIndex },
		);
	}
	const redact = redactor(credentials.apiKey);
	const options: IHttpRequestOptions = {
		method,
		url: `${baseUrl.replace(/\/+$/, '')}/v1${path}`,
		qs,
		body,
		timeout: 60_000,
		// Following a redirect could forward the API key to another origin.
		disableFollowRedirect: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
		...format,
	};
	let response: IN8nHttpFullResponse;
	try {
		response = await context.helpers.httpRequestWithAuthentication.call(context, CREDENTIAL, options);
	} catch (cause) {
		throw requestError(context, cause, itemIndex, redact);
	}
	if (response.statusCode < 200 || response.statusCode > 299) {
		throw apiError(context, response, itemIndex, redact);
	}
	return response;
}

export async function requestJson(
	context: IExecuteFunctions,
	itemIndex: number,
	request: ApiRequest,
): Promise<IDataObject> {
	const { body } = await send(context, itemIndex, request, { json: true });
	if (typeof body !== 'object' || body === null) {
		throw new NodeApiError(context.getNode(), {}, { message: 'Response is not valid JSON', itemIndex });
	}
	return body as IDataObject;
}

export async function requestPdf(context: IExecuteFunctions, itemIndex: number, path: string) {
	const response = await send(
		context,
		itemIndex,
		{ path },
		{ encoding: 'arraybuffer', headers: { Accept: 'application/pdf' } },
	);
	const pdf = Buffer.from(response.body as unknown as ArrayBuffer);
	const contentType = String(response.headers['content-type'] ?? '');
	const isPdf = /^application\/pdf(?:\s*;|$)/i.test(contentType.trim());
	if (!isPdf || !pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
		throw new NodeApiError(context.getNode(), {}, { message: 'Response is not a PDF file', itemIndex });
	}
	return pdf;
}

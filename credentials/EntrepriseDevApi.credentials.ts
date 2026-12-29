import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

import { TRUSTED_BASE_URL } from '../nodes/EntrepriseDev/baseUrl';

export class EntrepriseDevApi implements ICredentialType {
	name = 'entrepriseDevApi';

	displayName = 'Entreprise.dev API';

	icon: Icon = 'file:../nodes/EntrepriseDev/entrepriseDev.svg';

	documentationUrl = 'https://entreprise.dev/integrations/n8n';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://api.entreprise.dev',
			description: 'API origin, without the /v1 segment. Only https://*.entreprise.dev is accepted, to protect the API key.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			// An untrusted origin becomes a host that never resolves, so the key is not sent.
			baseURL: `={{ ${TRUSTED_BASE_URL}.test($credentials.baseUrl.trim()) ? $credentials.baseUrl.trim() : 'https://untrusted-base-url.invalid' }}`,
			url: '/v1/account/usage',
			method: 'GET',
		},
	};
}

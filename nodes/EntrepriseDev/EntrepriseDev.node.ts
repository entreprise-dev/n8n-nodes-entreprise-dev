import {
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeType,
	type INodeTypeDescription,
	type JsonObject,
	NodeApiError,
	NodeConnectionTypes,
	NodeOperationError,
} from 'n8n-workflow';

import { properties } from './descriptions';
import { OPERATIONS } from './operations';
import { CREDENTIAL } from './transport';

export class EntrepriseDev implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Entreprise.dev',
		name: 'entrepriseDev',
		icon: 'file:entrepriseDev.svg',
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Look up, search and verify French companies',
		defaults: { name: 'Entreprise.dev' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: CREDENTIAL, required: true }],
		properties,
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const results: INodeExecutionData[] = [];
		for (let itemIndex = 0; itemIndex < this.getInputData().length; itemIndex++) {
			const pairedItem = { item: itemIndex };
			try {
				const operation = this.getNodeParameter('operation', itemIndex) as string;
				results.push({ ...(await OPERATIONS[operation](this, itemIndex)), pairedItem });
			} catch (cause) {
				const isNodeError = cause instanceof NodeApiError || cause instanceof NodeOperationError;
				const error = isNodeError
					? cause
					: new NodeApiError(this.getNode(), cause as JsonObject, { itemIndex });
				if (!this.continueOnFail()) throw error;
				results.push({ json: { error: error.message }, error, pairedItem });
			}
		}
		return [results];
	}
}

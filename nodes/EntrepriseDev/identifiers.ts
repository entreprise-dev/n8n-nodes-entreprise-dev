import { type INode, NodeOperationError } from 'n8n-workflow';

export type Identifier = {
	type: 'siren' | 'siret' | 'vat';
	siren: string;
	siret: string | null;
	isChecksumValid: boolean;
};

const LA_POSTE_SIREN = '356000000';

const compact = (value: unknown) => String(value ?? '').replace(/[\s.-]/g, '').toUpperCase();

function isLuhnValid(digits: string): boolean {
	const sum = [...digits].reverse().reduce((total, digit, index) => {
		const weighted = Number(digit) * (index % 2 === 0 ? 1 : 2);
		return total + (weighted > 9 ? weighted - 9 : weighted);
	}, 0);
	return sum % 10 === 0;
}

function isSiretValid(siret: string): boolean {
	if (isLuhnValid(siret)) return true;
	// La Poste establishments do not follow Luhn: their digits add up to a multiple of 5.
	const digitSum = [...siret].reduce((total, digit) => total + Number(digit), 0);
	return siret.startsWith(LA_POSTE_SIREN) && digitSum % 5 === 0;
}

export function vatNumber(siren: string): string {
	const key = (12 + 3 * (Number(siren) % 97)) % 97;
	return `FR${String(key).padStart(2, '0')}${siren}`;
}

export function parseSiren(node: INode, value: unknown, itemIndex: number): string {
	const siren = compact(value);
	if (!/^\d{9}$/.test(siren)) {
		throw new NodeOperationError(node, 'SIREN must be exactly 9 digits', { itemIndex });
	}
	if (!isLuhnValid(siren)) {
		throw new NodeOperationError(node, `SIREN ${siren} has an invalid check digit`, { itemIndex });
	}
	return siren;
}

export function parseIdentifier(node: INode, value: unknown, itemIndex: number): Identifier {
	const text = compact(value);
	if (/^\d{9}$/.test(text)) {
		return { type: 'siren', siren: text, siret: null, isChecksumValid: isLuhnValid(text) };
	}
	if (/^\d{14}$/.test(text)) {
		const siren = text.slice(0, 9);
		return { type: 'siret', siren, siret: text, isChecksumValid: isSiretValid(text) };
	}
	if (/^FR\d{11}$/.test(text)) {
		const siren = text.slice(4);
		const isChecksumValid = isLuhnValid(siren) && vatNumber(siren) === text;
		return { type: 'vat', siren, siret: null, isChecksumValid };
	}
	throw new NodeOperationError(
		node,
		'Identifier must be a SIREN (9 digits), a SIRET (14 digits) or a French VAT number (FR and 11 digits)',
		{ itemIndex },
	);
}

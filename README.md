# n8n-nodes-entreprise-dev

Official [n8n](https://n8n.io) community node for [Entreprise.dev](https://entreprise.dev): French company data from INSEE SIRENE, INPI RNE and BODACC, with filed accounts and compliance checks. It has no runtime dependencies and also works as a tool for n8n AI agents.

Full guide: <https://entreprise.dev/integrations/n8n>

> **En français.** Ce nœud officiel donne accès aux données des entreprises françaises dans n8n : fiche par SIREN, recherche, comptes annuels, annonces BODACC, fiche PDF, gel des avoirs et contrôle des numéros SIREN, SIRET et TVA. Installez `n8n-nodes-entreprise-dev` depuis **Paramètres > Nœuds communautaires**, puis ajoutez votre clé API Entreprise.dev.

## Installation

**n8n interface**: open **Settings > Community Nodes**, select **Install**, enter `n8n-nodes-entreprise-dev` and confirm.

**npm**, on a self-hosted instance:

```bash
mkdir -p ~/.n8n/nodes
cd ~/.n8n/nodes
npm install n8n-nodes-entreprise-dev
```

Restart n8n afterwards.

## Credentials

Create an API key on [entreprise.dev](https://entreprise.dev), then add an **Entreprise.dev API** credential in n8n.

| Field | Value |
| --- | --- |
| API Key | Your key, sent as `Authorization: Bearer <key>` |
| Base URL | `https://api.entreprise.dev` by default, without `/v1`. Only `https://*.entreprise.dev` origins are accepted, so that the key never leaves Entreprise.dev |

The credential test calls `GET /v1/account/usage`.

## Operations

| Resource | Operation | Endpoint |
| --- | --- | --- |
| Company | Get by SIREN | `GET /v1/companies/{siren}` |
| Company | Search | `GET /v1/search` |
| Company | Get Financial Accounts | `GET /v1/companies/{siren}/accounts` |
| Company | Get BODACC Notices | `GET /v1/companies/{siren}/bodacc` |
| Company | Download Synthesis PDF | `GET /v1/companies/{siren}/fiche.pdf` |
| Compliance | Screen Asset Freezes (Sanctions) | `POST /v1/sanctions/screen` |
| Compliance | Verify VAT / Identifiers | `GET /v1/companies/{siren}` or `GET /v1/establishments/{siret}` |
| Account | Get Usage | `GET /v1/account/usage` |

- **Output**: one item per input item, with the API response unchanged (`data` and `meta`; search results are flat, with `total` and `cards`). Use **Split Out** on `data` or `cards` to get one item per row.
- **PDF**: the file goes into the binary field of your choice, `data` by default.
- **Asset freezes**: your key needs the `sanctions:screen` permission, granted by Entreprise.dev on request. A hit is a possible match to verify, never a verdict.
- **Verify**: the check digits are tested first, so a mistyped number uses no credit. `computed_vat_number` is derived from the SIREN and does not prove VAT registration. `published_vat_number` comes from the company profile and is `null` for a SIRET.

## Errors

SIREN numbers are cleaned (spaces, dots, hyphens) and checked before any call. API errors read `company not found (not_found, HTTP 404)`, with the request ID and the delay to wait after a `429` in the error details. With **On Error > Continue**, a failed item returns this message in `error`, and the other items go on.

## Development

```bash
npm install
npm run build
npm test      # runs against dist/, build first
npm run lint
```

To release, push a `v*` tag matching the version in `package.json`. GitHub Actions publishes to npm with provenance, through [trusted publishing](https://docs.npmjs.com/trusted-publishers) or an `NPM_TOKEN` secret.

## License

[MIT](LICENSE)

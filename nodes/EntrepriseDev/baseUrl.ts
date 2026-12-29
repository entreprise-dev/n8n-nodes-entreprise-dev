// The API key goes to this origin: anything but an https *.entreprise.dev host could steal it.
export const TRUSTED_BASE_URL = /^https:[/][/](?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?[.])+entreprise[.]dev[/]?$/i;

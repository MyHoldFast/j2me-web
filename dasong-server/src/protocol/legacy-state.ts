export type LegacyRequest =
  | {kind: 'logon'; username: string; password: string; next: '<getua>0'}
  | {kind: 'bootstrap'; command: string; value?: string}
  | {kind: 'unknown'; raw: string};

export type LegacyResponse =
  | {kind: 'response-tag'; tag: string; value?: string}
  | {kind: 'unknown'; raw: string};

/**
 * Static state-machine facts recovered from O000OOO.O0OO0(String) and the
 * response dispatch methods. This parser never authenticates or generates a
 * response; it only labels observed client vocabulary.
 */
export function classifyLegacyRequest(raw: string): LegacyRequest {
  if (raw.startsWith('<logon')) {
    const separator = raw.indexOf('\x1e', 6);
    if (separator < 0) return {kind: 'unknown', raw};
    return {kind: 'logon', username: raw.slice(6, separator), password: raw.slice(separator + 1), next: '<getua>0'};
  }
  if (raw === 'sendData1' || raw === 'sendData2') return {kind: 'bootstrap', command: raw};
  if (raw.startsWith('<getua>')) return {kind: 'bootstrap', command: 'getua', value: raw.slice(7)};
  return {kind: 'unknown', raw};
}

export function classifyLegacyResponse(raw: string): LegacyResponse {
  if (raw.startsWith('<r>')) {
    const body = raw.slice(3);
    const separator = body.indexOf(':');
    return separator < 0
      ? {kind: 'response-tag', tag: body}
      : {kind: 'response-tag', tag: body.slice(0, separator), value: body.slice(separator + 1)};
  }
  if (raw.startsWith('<name>')) return {kind: 'response-tag', tag: 'name', value: raw.slice(6)};
  return {kind: 'unknown', raw};
}

export function encodeLegacyClientUa(value: string): string {
  const bytes = Buffer.from(value, 'utf8');
  const transformed = Buffer.alloc(bytes.length);
  for (let index = 0; index < bytes.length; index += 1) transformed[index] = ((bytes[index] ^ 0xff) + index) & 0xff;
  return transformed.toString('hex').toUpperCase();
}

export function decodeLegacyClientUa(hex: string): string {
  if (!/^(?:[0-9a-f]{2})*$/i.test(hex)) throw new Error('invalid CLIENTUA hex');
  const bytes = Buffer.from(hex, 'hex');
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = ((bytes[index] - index) ^ 0xff) & 0xff;
  return bytes.toString('utf8');
}

export function legacyEndpointSuffix(page: string): '_1' | '_2' | '_3' | '_4' {
  const lower = page.toLowerCase();
  if (lower.includes('wp/register')) return '_1';
  if (lower.includes('wp/home')) return '_2';
  if (lower.includes('wp/login')) return '_3';
  return '_4';
}

export type LegacyBootstrapFields = {
  username?: string;
  password?: string;
  slot?: number;
  clientVersion: string;
  serverVersion: string;
  clientMarker: string;
  lastId?: string;
  storedLastId?: string;
  storedLastUser?: string;
  maps?: string;
};

/** Exact queue lines assembled by O0OO0OO.O0O0O0O(). */
export function buildLegacyBootstrapQueue(fields: LegacyBootstrapFields): string[] {
  const hasCredentials = fields.username != null && fields.password != null;
  const first = hasCredentials
    ? `${fields.username}\x1f${fields.password}\x1eds`
    : `new ${fields.slot ?? 0}`;
  const sameResume = Boolean(fields.lastId && fields.lastId === fields.storedLastId && fields.username === fields.storedLastUser);
  const resume = fields.lastId ? `|${fields.lastId}` : '';
  const second = `${fields.clientVersion}.${fields.serverVersion}\x1d${fields.clientMarker}\x1d${sameResume ? '0' : '1'}${resume}`;
  return [first, second, `#maps ${fields.maps ?? '60'}`, '#chs'];
}

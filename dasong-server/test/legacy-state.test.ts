import {describe, expect, it} from 'vitest';
import {buildLegacyBootstrapQueue, classifyLegacyRequest, classifyLegacyResponse, decodeLegacyClientUa, encodeLegacyClientUa, legacyEndpointSuffix} from '../src/protocol/legacy-state.js';

describe('confirmed legacy login state transitions', () => {
  it('parses logon credentials separated by 0x1e', () => {
    expect(classifyLegacyRequest('<logonalice\x1esecret')).toEqual({
      kind: 'logon', username: 'alice', password: 'secret', next: '<getua>0',
    });
  });

  it('classifies confirmed bootstrap commands without inventing payload semantics', () => {
    expect(classifyLegacyRequest('<getua>0')).toEqual({kind: 'bootstrap', command: 'getua', value: '0'});
    expect(classifyLegacyRequest('sendData1')).toEqual({kind: 'bootstrap', command: 'sendData1'});
  });
});

describe('confirmed response tags', () => {
  it('classifies the server tags used by the client parser', () => {
    expect(classifyLegacyResponse('<r>finish_getua')).toEqual({kind: 'response-tag', tag: 'finish_getua'});
    expect(classifyLegacyResponse('<r>charset:UTF-8')).toEqual({kind: 'response-tag', tag: 'charset', value: 'UTF-8'});
    expect(classifyLegacyResponse('<name>宋江')).toEqual({kind: 'response-tag', tag: 'name', value: '宋江'});
  });
});

describe('confirmed WAP/UA helpers', () => {
  it('round-trips the CLIENTUA transform', () => {
    expect(encodeLegacyClientUa('J2ME_NoBrand')).toBe('B5CEB4BDA4B696C495A79BA6');
    expect(decodeLegacyClientUa(encodeLegacyClientUa('J2ME_NoBrand'))).toBe('J2ME_NoBrand');
  });

  it('selects the endpoint suffix from the page family', () => {
    expect(legacyEndpointSuffix('/wp/register')).toBe('_1');
    expect(legacyEndpointSuffix('/wp/home')).toBe('_2');
    expect(legacyEndpointSuffix('/wp/login')).toBe('_3');
    expect(legacyEndpointSuffix('/other')).toBe('_4');
  });
});

describe('confirmed bootstrap request', () => {
  it('builds the credentialed first packet queue exactly', () => {
    expect(buildLegacyBootstrapQueue({username: 'alice', password: 'secret', clientVersion: '1.11.0', serverVersion: 'N73', clientMarker: 'UA', maps: '60'})).toEqual([
      'alice\x1fsecret\x1eds', '1.11.0.N73\x1dUA\x1d1', '#maps 60', '#chs',
    ]);
  });

  it('builds the new-slot packet and resume flag', () => {
    expect(buildLegacyBootstrapQueue({slot: 2, clientVersion: '1.11.0', serverVersion: 'N73', clientMarker: 'UA', lastId: '42', storedLastId: '42', storedLastUser: 'alice'})).toEqual([
      'new 2', '1.11.0.N73\x1dUA\x1d1|42', '#maps 60', '#chs',
    ]);
  });
});

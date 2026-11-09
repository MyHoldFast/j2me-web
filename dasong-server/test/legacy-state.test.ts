import {describe, expect, it} from 'vitest';
import {classifyLegacyRequest, classifyLegacyResponse, decodeLegacyClientUa, encodeLegacyClientUa, legacyEndpointSuffix} from '../src/protocol/legacy-state.js';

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

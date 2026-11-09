import {describe, expect, it} from 'vitest';
import {classifyLegacyRequest, classifyLegacyResponse} from '../src/protocol/legacy-state.js';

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

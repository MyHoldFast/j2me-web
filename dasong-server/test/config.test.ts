import {describe,it,expect} from 'vitest'; import {config} from '../src/config.js';
describe('config',()=>{it('defaults to loopback',()=>{const c=config({});expect(c.host).toBe('127.0.0.1');expect(c.port).toBe(8091);expect(c.database).toContain('.data');});it('rejects non-loopback unless explicit',()=>{expect(()=>config({DASONG_HOST:'0.0.0.0'})).toThrow();});});

import path from 'node:path';
export type Config={host:string;port:number;database:string;version:string};
export function config(env=process.env):Config { const host=env.DASONG_HOST||'127.0.0.1'; if(host!=='127.0.0.1' && env.DASONG_ALLOW_NON_LOOPBACK!=='1') throw new Error('non-loopback binding requires DASONG_ALLOW_NON_LOOPBACK=1'); return {host,port:Number(env.DASONG_PORT||8091),database:env.DASONG_DATABASE||path.resolve('.data/dasong.sqlite'),version:'0.1.0'}; }

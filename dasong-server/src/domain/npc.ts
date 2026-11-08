import {NPCS} from './world.js'; import {AppError} from '../protocol/errors.js';
export function talk(c:any,id:string){const n=NPCS.find(x=>x.id===id);if(!n)throw new AppError('NOT_FOUND','unknown NPC',404);if(Math.abs(n.x-c.x)+Math.abs(n.y-c.y)>1)throw new AppError('CONFLICT','too far from NPC',409);return {npcId:n.id,name:n.name,ended:true,text:n.text};}

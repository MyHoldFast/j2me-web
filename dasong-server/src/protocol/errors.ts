export class AppError extends Error { constructor(public code:string,message:string,public status=400){super(message)} }
export const errorReply=(requestId:string,e:unknown)=>{const x=e instanceof AppError?e:new AppError('INTERNAL','internal server error',500);return {status:x.status,body:{requestId,ok:false,error:{code:x.code,message:x.message}}};};

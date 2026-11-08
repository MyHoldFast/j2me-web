export type Command={command:string;payload:Record<string,unknown>}; export type Reply={requestId:string;ok:true;data:unknown}|{requestId:string;ok:false;error:{code:string;message:string}};

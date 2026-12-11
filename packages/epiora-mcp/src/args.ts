export interface ServerOptions { allow: string[]; allowRows: boolean }
export function parseArgs(argv: string[]): ServerOptions {
  const allow:string[]=[]; let allowRows=false;
  for(let i=0;i<argv.length;i++){
    if(argv[i]==='--allow'){ const v=argv[++i]; if(!v) throw new Error('--allow needs a directory'); allow.push(v); }
    else if(argv[i]?.startsWith('--allow=')) allow.push(argv[i]!.slice(8));
    else if(argv[i]==='--allow-rows') allowRows=true;
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return {allow,allowRows};
}

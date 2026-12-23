#!/usr/bin/env node
import { parseArgs } from './args.ts';
import { startServer } from './server.ts';

await startServer(parseArgs(process.argv.slice(2)));

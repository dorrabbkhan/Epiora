import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import dns from 'node:dns';

const block = () => { throw new Error('network disabled for epiora-mcp test'); };
globalThis.fetch = block;
net.connect = block;
net.Socket.prototype.connect = block;
http.request = block;
https.request = block;
dns.lookup = block;

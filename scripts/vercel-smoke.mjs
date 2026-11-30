// Smoke test for the deployed function shape: import the bundle exactly as the
// Vercel function does and drive it over HTTP.
import http from 'node:http';
import app from '../api/_server.mjs';

const server = http.createServer(app);
server.listen(4011, '127.0.0.1', async () => {
  const checks = [
    '/api/health',
    '/api/bootstrap?actorId=ACT-KEMOLY',
    '/api/network/readiness',
  ];
  let failed = 0;
  for (const path of checks) {
    const res = await fetch(`http://127.0.0.1:4011${path}`);
    const body = await res.text();
    if (res.status !== 200) failed++;
    console.log(`${res.status} ${path} ${body.slice(0, 90).replace(/\s+/g, ' ')}`);
  }
  server.close();
  process.exit(failed ? 1 : 0);
});

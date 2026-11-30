// Vercel catch-all function: every /api/* request is handled by the Express
// kernel bundle. The original URL is preserved, so Express routes unchanged.
import app from './_server.mjs';

export default app;

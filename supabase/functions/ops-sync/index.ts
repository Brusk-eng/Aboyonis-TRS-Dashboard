// Supabase Edge Function: POST /functions/v1/ops-sync — batch push/pull for ops.html (see ops/README.md › Cloud sync).
import { handleSync } from '../_shared/handler.js';
import { pgAdapter } from '../_shared/pg-adapter.js';

const db = pgAdapter();
Deno.serve((req: Request) => handleSync(db, req));

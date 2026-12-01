// Supabase Edge Function: POST /functions/v1/ops-admin — me / bootstrap / members / invite / remove.
import { handleAdmin } from '../_shared/handler.js';
import { pgAdapter } from '../_shared/pg-adapter.js';

const db = pgAdapter();
Deno.serve((req: Request) => handleAdmin(db, req));

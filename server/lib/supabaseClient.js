import { createClient } from '@supabase/supabase-js';
import { companyScopedTables, getCompanyId } from './companyContext.js';

const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.warn('Supabase env vars are missing. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in Vercel.');
}

const scopedFetch = async (input, init = {}) => {
  const companyId = getCompanyId();
  if (!companyId) return fetch(input, init);

  const url = new URL(input instanceof Request ? input.url : input);
  const request = new Request(input, init);
  const headers = new Headers(request.headers);
  headers.set('x-company-id', companyId);

  const restMatch = url.pathname.match(/\/rest\/v1\/([^/]+)$/);
  const table = restMatch?.[1];
  if (table && companyScopedTables.has(table)) {
    url.searchParams.set('company_id', `eq.${companyId}`);

    if (['POST', 'PATCH', 'PUT'].includes(request.method)) {
      const body = await request.clone().text();
      if (body) {
        const payload = JSON.parse(body);
        const scopedPayload = (row) => {
          if (row.company_id && String(row.company_id) !== companyId) {
            throw new Error('Cannot write data for another company');
          }
          return { ...row, company_id: companyId };
        };
        const nextPayload = Array.isArray(payload)
          ? payload.map(scopedPayload)
          : scopedPayload(payload);
        return fetch(
          new Request(url, {
            method: request.method,
            headers,
            body: JSON.stringify(nextPayload),
            redirect: request.redirect,
            signal: request.signal,
          }),
        );
      }
    }
  }

  return fetch(
    new Request(url, {
      method: request.method,
      headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
      redirect: request.redirect,
      signal: request.signal,
      duplex: 'half',
    }),
  );
};

export const supabase = createClient(supabaseUrl || 'https://placeholder.supabase.co', supabaseKey || 'placeholder-key', {
  global: { fetch: scopedFetch },
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});

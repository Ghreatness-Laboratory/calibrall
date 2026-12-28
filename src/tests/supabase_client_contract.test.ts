import assert from 'node:assert/strict';

// Run with no Supabase env: client must report misconfigured in production, never crash on import.
delete process.env.SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
(process.env as any).NODE_ENV = 'production';

async function main() {
  const mod = await import('../lib/supabase/client');
  const info = mod.persistenceBackendInfo();
  assert.equal(info.backend, 'misconfigured');
  assert.equal(info.isConfigured, false);
  assert.equal(mod.isServiceRoleConfigured, false);
  assert.equal(mod.supabaseKeySource, 'missing');
  assert.throws(() => mod.assertPersistenceConfigured(), /SUPABASE_SERVICE_ROLE_KEY/);
  assert.throws(() => mod.assertServiceRoleConfigured(), /SUPABASE_SERVICE_ROLE_KEY/);
  assert.equal(mod.getLocalDatabase(), null);
  const res: any = await (mod.supabase as any).from('x').select('*');
  assert.deepEqual(res.data, []);
  console.log('supabase_client_contract: ok');
}
main();

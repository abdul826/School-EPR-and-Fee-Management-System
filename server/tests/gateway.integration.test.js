import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { createTestContext } from './helpers/testContext.js';
import { setupSchool } from './helpers/school.js';
import { startFakeRazorpay } from './helpers/fakeRazorpay.js';
import { decryptSecrets } from '../src/lib/secretBox.js';
import { loadGateway, startOAuth } from '../src/modules/integrations/gateway.service.js';

let fake;
let ctx;
let app;
let A;
let B;

const KEYS = { keyId: 'rzp_test_AbCdEf123456', keySecret: 'secret-for-tests-1', webhookSecret: 'webhook-secret-1', accountId: 'acc_SchoolA0001' };
const connect = (client = A.superAdmin, body = KEYS) => client.put('/api/v1/integrations/razorpay', body);

beforeAll(async () => {
  fake = await startFakeRazorpay();
  fake.addKeys(KEYS.keyId, KEYS.keySecret);
  fake.addKeys('rzp_test_SchoolB7654', 'secret-for-tests-2');
  ctx = await createTestContext({
    RAZORPAY_API_BASE: fake.url,
    RAZORPAY_AUTH_BASE: fake.url,
    RAZORPAY_OAUTH_CLIENT_ID: 'oauth-client',
    RAZORPAY_OAUTH_CLIENT_SECRET: 'oauth-client-secret',
    RAZORPAY_OAUTH_REDIRECT_URI: 'http://localhost/api/v1/integrations/razorpay/callback',
    RAZORPAY_WEBHOOK_SECRET: 'partner-webhook-secret',
  });
  app = createApp(ctx);
  A = await setupSchool(ctx, app, 'school-a');
  B = await setupSchool(ctx, app, 'school-b', { teacherPhone: '9800000998' });
});

afterAll(async () => {
  await ctx?.cleanup();
  await fake?.close();
});

describe('connecting Razorpay test keys', () => {
  it('is for the School Super Admin only', async () => {
    expect((await A.admin.get('/api/v1/integrations/razorpay')).status).toBe(403);
    expect((await connect(A.admin)).status).toBe(403);
    expect((await connect(A.teacher)).status).toBe(403);
    expect((await A.superAdmin.get('/api/v1/integrations/razorpay')).body.data).toMatchObject({ connected: false, onlinePaymentsEnabled: false, oauthAvailable: true });
  });

  it('checks the keys: format, live keys refused, and keys Razorpay does not accept', async () => {
    expect((await connect(A.superAdmin, { ...KEYS, keyId: 'nonsense' })).status).toBe(400);
    expect((await connect(A.superAdmin, { ...KEYS, accountId: 'school-a' })).status).toBe(400);
    const live = await connect(A.superAdmin, { ...KEYS, keyId: 'rzp_live_AbCdEf123456' });
    expect(live.status).toBe(400);
    expect(live.body.error.code).toBe('LIVE_MODE_BLOCKED');
    const wrong = await connect(A.superAdmin, { ...KEYS, keySecret: 'not-the-secret-1' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.details[0].path).toBe('keySecret');
    expect((await A.superAdmin.get('/api/v1/integrations/razorpay')).body.data.connected).toBe(false);
  });

  it('stores the secrets encrypted, never returns them, and ties them to the school', async () => {
    const res = await connect();
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ connected: true, strategy: 'DEV_TEST_KEYS', mode: 'test', accountId: KEYS.accountId, keyId: KEYS.keyId });
    expect(JSON.stringify(res.body)).not.toContain(KEYS.keySecret);
    expect(JSON.stringify(res.body)).not.toContain(KEYS.webhookSecret);

    const link = await ctx.platformModels.PaymentGatewayLink.findOne({ tenantId: A.tenant.id }).lean();
    expect(JSON.stringify(link)).not.toContain(KEYS.keySecret);
    const key = ctx.config.integrations.encryptionKey;
    expect(decryptSecrets(key, link.encryptedSecrets, A.tenant.id)).toEqual({ keySecret: KEYS.keySecret, webhookSecret: KEYS.webhookSecret });
    // The blob is bound to the school it belongs to, and to the key.
    expect(decryptSecrets(key, link.encryptedSecrets, B.tenant.id)).toBeNull();
    expect(decryptSecrets('another-key-another-key-another-key-1', link.encryptedSecrets, A.tenant.id)).toBeNull();

    const gw = await loadGateway(ctx, A.tenant);
    expect(gw).toMatchObject({ credentials: { keyId: KEYS.keyId, keySecret: KEYS.keySecret }, webhookSecret: KEYS.webhookSecret, accountId: KEYS.accountId });
    expect(await A.tenant.models.AuditLog.countDocuments({ action: 'GATEWAY_CONNECTED' })).toBe(1);
  });

  it('does not treat the account id as exclusive (it cannot be proven from test keys), and keeps each school on its own keys', async () => {
    await expect(loadGateway(ctx, B.tenant)).rejects.toMatchObject({ code: 'GATEWAY_NOT_CONNECTED' });
    const res = await connect(B.superAdmin, { ...KEYS, keyId: 'rzp_test_SchoolB7654', keySecret: 'secret-for-tests-2', webhookSecret: 'webhook-secret-B' });
    expect(res.status).toBe(200);
    expect((await loadGateway(ctx, B.tenant)).credentials.keyId).toBe('rzp_test_SchoolB7654');
    expect((await loadGateway(ctx, A.tenant)).credentials.keyId).toBe(KEYS.keyId);
    expect((await B.superAdmin.delete('/api/v1/integrations/razorpay')).status).toBe(200);
  });

  it('turns online payments on only while connected, and disconnecting turns them off and wipes the secrets', async () => {
    expect((await B.superAdmin.put('/api/v1/integrations/razorpay/online', { enabled: true })).status).toBe(409);
    expect((await A.superAdmin.put('/api/v1/integrations/razorpay/online', { enabled: 'yes' })).status).toBe(400);
    expect((await A.superAdmin.put('/api/v1/integrations/razorpay/online', { enabled: true })).body.data.onlinePaymentsEnabled).toBe(true);

    const off = await A.superAdmin.delete('/api/v1/integrations/razorpay');
    expect(off.status).toBe(200);
    expect(off.body.data).toMatchObject({ connected: false, onlinePaymentsEnabled: false });
    const link = await ctx.platformModels.PaymentGatewayLink.findOne({ tenantId: A.tenant.id }).lean();
    expect(link).toMatchObject({ status: 'DISCONNECTED' });
    expect(link.encryptedSecrets).toBeUndefined();
    expect((await A.superAdmin.delete('/api/v1/integrations/razorpay')).status).toBe(404);
    // Reconnecting works and the account is free again for anyone who owns it.
    expect((await connect()).status).toBe(200);
  });
});

describe('Razorpay OAuth connection', () => {
  const callback = (query) => request(app).get(`/api/v1/integrations/razorpay/callback?${new URLSearchParams(query)}`).set('Host', 'localhost');
  const stateOf = async (client) => new URL((await client.get('/api/v1/integrations/razorpay/connect')).body.data.url).searchParams.get('state');

  it('needs the platform OAuth client; without it the owner is told to use test keys', () => {
    const bare = { ...ctx, config: { ...ctx.config, integrations: { ...ctx.config.integrations, razorpay: { ...ctx.config.integrations.razorpay, oauth: {} } } } };
    expect(() => startOAuth(bare, B.tenant, { userId: 'x' }, 'http://b')).toThrowError(/OAuth is not set up/);
  });

  it('sends the owner to Razorpay, and stores the tokens that come back for the school in the signed state', async () => {
    fake.state.oauthAccountId = 'acc_OauthSchoolB1';
    const start = await B.superAdmin.get('/api/v1/integrations/razorpay/connect');
    expect(start.status).toBe(200);
    const url = new URL(start.body.data.url);
    expect(url.origin).toBe(fake.url);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ client_id: 'oauth-client', response_type: 'code', redirect_uri: 'http://localhost/api/v1/integrations/razorpay/callback' });

    const back = await callback({ code: 'auth-code-1', state: url.searchParams.get('state') });
    expect(back.status).toBe(302);
    expect(back.headers.location).toBe('http://school-b.localhost/console/settings?tab=gateway&connected=1');
    expect(fake.requestsTo('/token').at(-1).body).toMatchObject({ grant_type: 'authorization_code', code: 'auth-code-1', mode: 'test' });

    const status = (await B.superAdmin.get('/api/v1/integrations/razorpay')).body.data;
    expect(status).toMatchObject({ connected: true, strategy: 'OAUTH', accountId: 'acc_OauthSchoolB1', keyId: 'rzp_test_oauthpub1' });
    const gw = await loadGateway(ctx, B.tenant);
    expect(gw.credentials.accessToken).toMatch(/^tok_/);
    expect(gw.webhookSecret).toBe('partner-webhook-secret');
    // The stored token really works against Razorpay.
    await expect(ctx.razorpay.ping(gw.credentials)).resolves.toBeTruthy();
  });

  it('renews an access token that is about to expire', async () => {
    await ctx.platformModels.PaymentGatewayLink.updateOne({ tenantId: B.tenant.id }, { $set: { tokenExpiresAt: new Date(Date.now() + 5_000) } });
    const before = (await loadGateway(ctx, B.tenant)).credentials.accessToken;
    expect(fake.requestsTo('/token').at(-1).body.grant_type).toBe('refresh_token');
    await ctx.platformModels.PaymentGatewayLink.updateOne({ tenantId: B.tenant.id }, { $set: { tokenExpiresAt: new Date(Date.now() + 3_600_000) } });
    expect((await loadGateway(ctx, B.tenant)).credentials.accessToken).toBe(before);
  });

  it('refuses a forged, tampered or expired state, and live tokens', async () => {
    const good = await stateOf(A.superAdmin);
    expect((await callback({ code: 'c', state: 'garbage' })).status).toBe(400);
    expect((await callback({ code: 'c', state: `${good.split('.')[0]}.AAAA` })).status).toBe(400);
    const [payload, sig] = good.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url')), tid: B.tenant.id })).toString('base64url');
    expect((await callback({ code: 'c', state: `${forged}.${sig}` })).status).toBe(400);
    const expired = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url')), exp: Date.now() - 1000 })).toString('base64url');
    expect((await callback({ code: 'c', state: `${expired}.${sig}` })).status).toBe(400);

    fake.state.oauthLive = true;
    fake.state.oauthAccountId = 'acc_OauthLiveA01';
    await A.superAdmin.delete('/api/v1/integrations/razorpay');
    const live = await callback({ code: 'c', state: await stateOf(A.superAdmin) });
    fake.state.oauthLive = false;
    expect(live.status).toBe(302);
    expect(live.headers.location).toContain('error=LIVE_MODE_BLOCKED');
    expect((await A.superAdmin.get('/api/v1/integrations/razorpay')).body.data.connected).toBe(false);
  });
});

import crypto from 'node:crypto';
import { z } from 'zod';
import { AppError, Errors } from '../../lib/errors.js';
import { auditTenant } from '../../lib/audit.js';
import { parseWith } from '../../lib/validate.js';
import { safeEqual } from '../../lib/tokens.js';
import { decryptSecrets, encryptSecrets } from '../../lib/secretBox.js';
import { platformKey } from '../../lib/redis.js';
import { GatewayError } from '../../integrations/razorpay/client.js';

const STATE_TTL_MS = 10 * 60 * 1000;
const LIVE_BLOCKED = 'Live Razorpay is not allowed on this platform yet. Use your Razorpay test keys (they start with rzp_test_).';

const connectSchema = z.object({
  keyId: z.string().trim().regex(/^rzp_(test|live)_[A-Za-z0-9]{6,40}$/, 'Enter the Razorpay Key Id (it starts with rzp_test_)'),
  keySecret: z.string().trim().min(8, 'Enter the Key Secret').max(100),
  webhookSecret: z.string().trim().min(8, 'Webhook secret must be at least 8 characters').max(100),
  accountId: z.string().trim().regex(/^acc_[A-Za-z0-9]{6,40}$/, 'Enter the Razorpay Account Id (it starts with acc_)'),
});

const enabledSchema = z.object({ enabled: z.boolean({ error: 'Choose on or off' }) });

export const oauthConfigured = (config) => Boolean(config.integrations.razorpay.oauth.clientId && config.integrations.razorpay.oauth.clientSecret && config.integrations.razorpay.oauth.redirectUri);

const linkOf = (ctx, tenant) => ctx.platformModels.PaymentGatewayLink.findOne({ tenantId: tenant.id, provider: 'RAZORPAY', status: 'ACTIVE' }).lean();

/** What the settings screen may show: never a secret. */
export async function getGatewayStatus(ctx, tenant) {
  const [link, settings] = await Promise.all([
    linkOf(ctx, tenant),
    tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }, { paymentsOnline: 1 }).lean(),
  ]);
  return {
    connected: Boolean(link),
    strategy: link?.strategy ?? null,
    mode: link?.mode ?? 'test',
    accountId: link?.accountId ?? null,
    keyId: link?.keyId ?? null,
    connectedAt: link?.connectedAt ?? null,
    onlinePaymentsEnabled: Boolean(link && settings?.paymentsOnline?.enabled),
    oauthAvailable: oauthConfigured(ctx.config),
    webhookPath: '/api/v1/webhooks/razorpay',
    webhookEvents: ['payment.captured', 'payment.failed', 'order.paid', 'refund.processed'],
  };
}

/**
 * The account id is only a routing hint: with pasted test keys it cannot be proven to belong to the school, so it is not
 * exclusive. A webhook is attributed to the school whose own webhook secret signed it, which nobody else can fake.
 */
async function saveLink(ctx, tenant, actor, data) {
  return ctx.platformModels.PaymentGatewayLink.findOneAndUpdate(
    { tenantId: tenant.id, provider: 'RAZORPAY' },
    { $set: { ...data, mode: 'test', status: 'ACTIVE', connectedBy: actor?.userId, connectedAt: new Date() } },
    { upsert: true, returnDocument: 'after' }
  ).lean();
}

/** Dev / test strategy: the school owner pastes their Razorpay TEST keys (live keys are refused). */
export async function connectWithTestKeys(ctx, tenant, actor, input, meta) {
  const data = parseWith(connectSchema, input);
  if (data.keyId.startsWith('rzp_live_') && !ctx.config.integrations.razorpay.allowLive) throw new AppError(400, 'LIVE_MODE_BLOCKED', LIVE_BLOCKED);
  try {
    await ctx.razorpay.ping({ keyId: data.keyId, keySecret: data.keySecret });
  } catch (err) {
    if (err instanceof GatewayError && [400, 401, 403].includes(err.gatewayStatus)) throw Errors.validation([{ path: 'keySecret', message: 'Razorpay did not accept these keys. Check the Key Id and Key Secret.' }]);
    throw err;
  }
  const link = await saveLink(ctx, tenant, actor, {
    strategy: 'DEV_TEST_KEYS',
    accountId: data.accountId,
    keyId: data.keyId,
    encryptedSecrets: encryptSecrets(ctx.config.integrations.encryptionKey, { keySecret: data.keySecret, webhookSecret: data.webhookSecret }, tenant.id),
    tokenExpiresAt: null,
  });
  await auditTenant(tenant, meta, { action: 'GATEWAY_CONNECTED', actorId: actor.userId, actorRole: actor.role, entityType: 'PaymentGatewayLink', entityId: link._id, metadata: { strategy: 'DEV_TEST_KEYS', accountId: data.accountId } });
  return getGatewayStatus(ctx, tenant);
}

export async function disconnectGateway(ctx, tenant, actor, meta) {
  const link = await linkOf(ctx, tenant);
  if (!link) throw Errors.notFound('No payment gateway is connected');
  await ctx.platformModels.PaymentGatewayLink.updateOne({ _id: link._id }, { $set: { status: 'DISCONNECTED' }, $unset: { encryptedSecrets: 1, accountId: 1, keyId: 1, tokenExpiresAt: 1 } });
  await tenant.models.SchoolSettings.updateOne({ singletonKey: 'settings' }, { $set: { 'paymentsOnline.enabled': false } });
  await auditTenant(tenant, meta, { action: 'GATEWAY_DISCONNECTED', actorId: actor.userId, actorRole: actor.role, entityType: 'PaymentGatewayLink', entityId: link._id, metadata: { accountId: link.accountId } });
  return getGatewayStatus(ctx, tenant);
}

/** Parents can pay online only while a gateway is connected and the school has switched it on. */
export async function setOnlinePayments(ctx, tenant, actor, input, meta) {
  const { enabled } = parseWith(enabledSchema, input);
  if (enabled && !(await linkOf(ctx, tenant))) throw Errors.conflict('Connect Razorpay first, then turn on online payments');
  await tenant.models.SchoolSettings.updateOne({ singletonKey: 'settings' }, { $set: { 'paymentsOnline.enabled': enabled } });
  await auditTenant(tenant, meta, { action: 'ONLINE_PAYMENTS_TOGGLED', actorId: actor.userId, actorRole: actor.role, entityType: 'SchoolSettings', metadata: { enabled } });
  return getGatewayStatus(ctx, tenant);
}

// ---------- OAuth (Technology Partner) ----------

const sign = (ctx, payload) => crypto.createHmac('sha256', ctx.config.auth.schoolSecret).update(`razorpay-oauth:${payload}`).digest('base64url');

export function startOAuth(ctx, tenant, actor, origin) {
  if (!oauthConfigured(ctx.config)) throw new AppError(409, 'OAUTH_NOT_CONFIGURED', 'Razorpay OAuth is not set up on this platform yet. Connect with your Razorpay test keys instead.');
  const { clientId, redirectUri } = ctx.config.integrations.razorpay.oauth;
  const payload = Buffer.from(JSON.stringify({ tid: tenant.id, uid: actor.userId, origin, exp: Date.now() + STATE_TTL_MS })).toString('base64url');
  const url = new URL(`${ctx.config.integrations.razorpay.authBase}/authorize`);
  url.search = new URLSearchParams({ client_id: clientId, response_type: 'code', redirect_uri: redirectUri, scope: 'read_write', state: `${payload}.${sign(ctx, payload)}` }).toString();
  return { url: url.toString() };
}

function readState(ctx, state) {
  const [payload, signature] = String(state ?? '').split('.');
  if (!payload || !signature || !safeEqual(signature, sign(ctx, payload))) return null;
  try {
    const value = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return value.exp > Date.now() ? value : null;
  } catch {
    return null;
  }
}

export const oauthStateOrigin = (ctx, state) => readState(ctx, state)?.origin ?? null;

/** The redirect URI is the same for every school, so the school comes from the signed `state`, never from the request. */
export async function finishOAuth(ctx, { code, state }) {
  const st = readState(ctx, state);
  if (!st || !code) throw new AppError(400, 'OAUTH_STATE_INVALID', 'This Razorpay connection request has expired. Please start again.');
  const school = await ctx.directory.findById(st.tid);
  if (!school || school.status !== 'ACTIVE') throw Errors.tenantNotFound();
  const tenant = ctx.connections.getContext(school);
  const { clientId, clientSecret, redirectUri } = ctx.config.integrations.razorpay.oauth;
  const tokens = await ctx.razorpay.exchangeAuthCode({ clientId, clientSecret, redirectUri, code });
  const live = String(tokens.public_token ?? '').startsWith('rzp_live_') || tokens.mode === 'live';
  if (live && !ctx.config.integrations.razorpay.allowLive) throw new AppError(400, 'LIVE_MODE_BLOCKED', LIVE_BLOCKED);
  if (!tokens.access_token || !/^acc_[A-Za-z0-9]{6,40}$/.test(tokens.razorpay_account_id ?? '')) throw new AppError(502, 'GATEWAY_ERROR', 'Razorpay did not return the account details');
  const link = await saveLink(ctx, tenant, { userId: st.uid }, {
    strategy: 'OAUTH',
    accountId: tokens.razorpay_account_id,
    keyId: tokens.public_token,
    encryptedSecrets: encryptSecrets(ctx.config.integrations.encryptionKey, { accessToken: tokens.access_token, refreshToken: tokens.refresh_token }, tenant.id),
    tokenExpiresAt: tokens.expires_in ? new Date(Date.now() + tokens.expires_in * 1000) : null,
  });
  await auditTenant(tenant, {}, { action: 'GATEWAY_CONNECTED', actorId: st.uid, entityType: 'PaymentGatewayLink', entityId: link._id, metadata: { strategy: 'OAUTH', accountId: tokens.razorpay_account_id } });
  return { origin: st.origin };
}

// ---------- using the link ----------

/** Credentials of a school's gateway for one API call; OAuth tokens are renewed shortly before they expire. */
export async function loadGateway(ctx, tenant, attempt = 0) {
  let link = await linkOf(ctx, tenant);
  if (!link) throw new AppError(409, 'GATEWAY_NOT_CONNECTED', 'Online payments are not set up for this school');
  const secretKey = ctx.config.integrations.encryptionKey;
  let secrets = decryptSecrets(secretKey, link.encryptedSecrets, tenant.id);
  if (!secrets) throw new AppError(500, 'GATEWAY_SECRETS_UNREADABLE', 'The payment gateway connection must be set up again');

  if (link.strategy === 'OAUTH' && link.tokenExpiresAt && link.tokenExpiresAt.getTime() < Date.now() + 60_000) {
    // One caller renews the token; the others wait for it (a rotated refresh token can only be used once).
    const lock = platformKey(ctx.config.redis.keyPrefix, 'gateway-refresh', String(link._id));
    if (!(await ctx.redis.set(lock, '1', 'EX', 30, 'NX'))) {
      if (attempt >= 8) throw new AppError(503, 'GATEWAY_BUSY', 'The payment gateway connection is being renewed. Please try again in a moment.');
      await new Promise((resolve) => setTimeout(resolve, 500));
      return loadGateway(ctx, tenant, attempt + 1);
    }
    try {
      const { clientId, clientSecret } = ctx.config.integrations.razorpay.oauth;
      const fresh = await ctx.razorpay.refreshToken({ clientId, clientSecret, refreshToken: secrets.refreshToken });
      secrets = { accessToken: fresh.access_token, refreshToken: fresh.refresh_token ?? secrets.refreshToken };
      link = await ctx.platformModels.PaymentGatewayLink.findOneAndUpdate(
        { _id: link._id },
        { $set: { encryptedSecrets: encryptSecrets(secretKey, secrets, tenant.id), tokenExpiresAt: fresh.expires_in ? new Date(Date.now() + fresh.expires_in * 1000) : null } },
        { returnDocument: 'after' }
      ).lean();
    } finally {
      await ctx.redis.del(lock);
    }
  }

  const credentials = link.strategy === 'OAUTH' ? { accessToken: secrets.accessToken } : { keyId: link.keyId, keySecret: secrets.keySecret };
  return {
    link,
    credentials,
    keyId: link.keyId,
    accountId: link.accountId,
    // Checkout signatures are made with the key secret (test keys); OAuth payments are confirmed by asking Razorpay.
    keySecret: secrets.keySecret ?? null,
    webhookSecret: link.strategy === 'OAUTH' ? ctx.config.integrations.razorpay.webhookSecret : secrets.webhookSecret,
  };
}

export const findLinksByAccount = async (ctx, accountId) =>
  /^acc_[A-Za-z0-9]{6,40}$/.test(String(accountId ?? '')) ? ctx.platformModels.PaymentGatewayLink.find({ provider: 'RAZORPAY', accountId, status: 'ACTIVE' }).lean() : [];

/** A link's webhook secret, read without calling Razorpay or renewing tokens: nothing is done for a caller who is not proven yet. */
export function webhookSecretFor(ctx, link) {
  if (link.strategy === 'OAUTH') return ctx.config.integrations.razorpay.webhookSecret ?? null;
  return decryptSecrets(ctx.config.integrations.encryptionKey, link.encryptedSecrets, link.tenantId)?.webhookSecret ?? null;
}

export async function onlinePaymentsEnabled(ctx, tenant) {
  const [link, settings] = await Promise.all([linkOf(ctx, tenant), tenant.models.SchoolSettings.findOne({ singletonKey: 'settings' }, { paymentsOnline: 1 }).lean()]);
  return Boolean(link && settings?.paymentsOnline?.enabled);
}

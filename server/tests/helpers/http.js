import request from 'supertest';
import { hashPassword } from '../../src/lib/password.js';

/**
 * Minimal browser stand-in: sends a fixed Host header (school subdomain),
 * keeps its own cookie jar and echoes the CSRF cookie like the SPA does.
 * Cookie paths are not enforced; every stored cookie is sent.
 */
export class BrowserClient {
  constructor(app, host) {
    this.app = app;
    this.host = host;
    this.jar = new Map();
    this.lastSetCookies = [];
  }

  absorb(res) {
    this.lastSetCookies = res.headers['set-cookie'] ?? [];
    for (const raw of this.lastSetCookies) {
      const [pair] = raw.split(';');
      const index = pair.indexOf('=');
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1);
      if (!value || /expires=Thu, 01 Jan 1970/i.test(raw)) this.jar.delete(name);
      else this.jar.set(name, value);
    }
  }

  setCookie(name, value) {
    this.jar.set(name, value);
  }

  async send(method, path, body, headers = {}) {
    let req = request(this.app)[method](path).set('Host', this.host);
    if (this.jar.size) req = req.set('Cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const csrf = this.jar.get('erp_csrf');
    if (!['get', 'head'].includes(method) && csrf && !('X-CSRF-Token' in headers)) req = req.set('X-CSRF-Token', csrf);
    for (const [key, value] of Object.entries(headers)) req = req.set(key, value);
    const res = await (body === undefined ? req : req.send(body));
    this.absorb(res);
    return res;
  }

  get(path, headers) {
    return this.send('get', path, undefined, headers);
  }

  /** GET that buffers the body (PDF / binary downloads). */
  async getBinary(path) {
    let req = request(this.app).get(path).set('Host', this.host);
    if (this.jar.size) req = req.set('Cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '));
    const res = await req.buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    this.absorb(res);
    return res;
  }

  post(path, body = {}, headers) {
    return this.send('post', path, body, headers);
  }

  patch(path, body = {}, headers) {
    return this.send('patch', path, body, headers);
  }

  put(path, body = {}, headers) {
    return this.send('put', path, body, headers);
  }

  delete(path, body, headers) {
    return this.send('delete', path, body, headers);
  }

  async login(identifier, password, prefix = '/api/v1/auth') {
    await this.get(`${prefix}/csrf`);
    return this.post(`${prefix}/login`, { identifier, password });
  }

  cookieAttributes(name) {
    return this.lastSetCookies.find((c) => c.startsWith(`${name}=`));
  }
}

export async function createSchoolUser(ctx, tenant, { password = 'Teacher12345', mustChangePassword = false, ...fields }) {
  const passwordHash = await hashPassword(password, ctx.config.auth.bcryptCost);
  const user = await tenant.models.User.create({ ...fields, passwordHash, mustChangePassword });
  return user.toObject();
}

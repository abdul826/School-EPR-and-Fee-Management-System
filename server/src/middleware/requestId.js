import { randomUUID } from 'node:crypto';

const INCOMING_ID = /^[A-Za-z0-9-]{8,64}$/;

export function requestId() {
  return (req, res, next) => {
    const incoming = req.get('x-request-id');
    req.id = incoming && INCOMING_ID.test(incoming) ? incoming : randomUUID();
    res.setHeader('X-Request-Id', req.id);
    next();
  };
}

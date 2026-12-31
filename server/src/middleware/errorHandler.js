import { AppError } from '../lib/errors.js';

export function notFoundHandler() {
  return (req, _res, next) => next(new AppError(404, 'NOT_FOUND', `Route not found: ${req.method} ${req.path}`));
}

export function errorHandler({ logger, isProduction }) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, _next) => {
    let status = 500;
    let code = 'INTERNAL_ERROR';
    let message = 'Something went wrong';
    let details;

    if (err instanceof AppError) {
      ({ status, code, message, details } = err);
    } else if (err?.type === 'entity.parse.failed') {
      status = 400;
      code = 'INVALID_JSON';
      message = 'Malformed JSON body';
    } else if (err?.type === 'entity.too.large') {
      status = 413;
      code = 'PAYLOAD_TOO_LARGE';
      message = 'Request body too large';
    } else if (err?.message === 'CORS_ORIGIN_DENIED') {
      status = 403;
      code = 'CORS_ORIGIN_DENIED';
      message = 'Origin not allowed';
    }

    const log = req.log ?? logger;
    if (status >= 500) log.error({ err, requestId: req.id }, 'unhandled error');
    else log.warn({ code, status, requestId: req.id }, message);

    if (status === 429 && details?.retryAfterSeconds) res.set('Retry-After', String(details.retryAfterSeconds));

    res.status(status).json({
      success: false,
      error: {
        code,
        message,
        ...(details !== undefined ? { details } : {}),
        ...(status >= 500 && !isProduction ? { debug: err?.message } : {}),
        requestId: req.id,
      },
    });
  };
}

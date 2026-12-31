export class AppError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const Errors = {
  validation: (details, message = 'Request validation failed') =>
    new AppError(400, 'VALIDATION_ERROR', message, details),
  notFound: (message = 'Resource not found') => new AppError(404, 'NOT_FOUND', message),
  tenantNotFound: () => new AppError(404, 'TENANT_NOT_FOUND', 'School not found'),
  tenantSuspended: () => new AppError(403, 'TENANT_SUSPENDED', 'This school account is suspended'),
  tenantRequired: () => new AppError(400, 'TENANT_REQUIRED', 'School context is required'),
  tenantAmbiguous: () =>
    new AppError(400, 'TENANT_AMBIGUOUS', 'Conflicting school context in request'),
  conflict: (message = 'Conflict', details) => new AppError(409, 'CONFLICT', message, details),
  unauthenticated: (message = 'Authentication required') => new AppError(401, 'UNAUTHENTICATED', message),
  invalidCredentials: () => new AppError(401, 'INVALID_CREDENTIALS', 'Invalid login details'),
  forbidden: (message = 'You do not have permission to perform this action') =>
    new AppError(403, 'FORBIDDEN', message),
  tenantMismatch: () => new AppError(403, 'TENANT_MISMATCH', 'This session belongs to a different school'),
  passwordChangeRequired: () =>
    new AppError(403, 'PASSWORD_CHANGE_REQUIRED', 'You must change your password before continuing'),
  csrf: () => new AppError(403, 'CSRF_INVALID', 'Security token missing or invalid. Please reload the page.'),
  rateLimited: (retryAfterSeconds) =>
    new AppError(429, 'RATE_LIMITED', 'Too many attempts. Please try again later.', { retryAfterSeconds }),
};

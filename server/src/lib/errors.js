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
};

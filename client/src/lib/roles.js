export const ROLE_LABELS = Object.freeze({
  SCHOOL_SUPER_ADMIN: 'Super Admin',
  SCHOOL_ADMIN: 'Admin',
  TEACHER: 'Teacher',
  PARENT: 'Parent',
  STUDENT: 'Student',
  PLATFORM_SUPER_ADMIN: 'Platform Admin',
});

export const STAFF_ROLES = Object.freeze(['SCHOOL_SUPER_ADMIN', 'SCHOOL_ADMIN']);

/** Landing page after login for each school role. */
export function homePathFor(role) {
  if (STAFF_ROLES.includes(role)) return '/console/dashboard';
  if (role === 'TEACHER') return '/teacher';
  if (role === 'PARENT' || role === 'STUDENT') return '/portal';
  return '/login';
}

/** Only same-app paths are allowed as post-login destinations (prevents open redirects). */
export function safeRedirectPath(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) return null;
  if (value.startsWith('/login') || value.startsWith('/change-password')) return null;
  return value;
}

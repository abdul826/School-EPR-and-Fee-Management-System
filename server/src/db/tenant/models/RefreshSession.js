import { registerTenantModel } from '../registry.js';
import { buildRefreshSessionSchema } from '../../../auth/refreshSessions.js';

export const refreshSessionSchema = buildRefreshSessionSchema('userId', 'refresh_sessions');

registerTenantModel('RefreshSession', refreshSessionSchema);

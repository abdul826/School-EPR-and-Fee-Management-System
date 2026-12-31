/**
 * Routes calls on the mocked axios instance (`api.get/post/request`) to handlers
 * keyed by "METHOD /path". A 24-hex id segment can be matched with ":id".
 * Handlers return the response body or throw `apiError(...)`.
 */
export function routeApi(api, handlers) {
  const calls = [];
  const dispatch = async (method, url, data, params) => {
    const verb = String(method).toUpperCase();
    calls.push({ method: verb, url, data, params });
    const handler = handlers[`${verb} ${url}`] ?? handlers[`${verb} ${url.replace(/\/[a-f0-9]{24}(?=\/|$)/g, '/:id')}`];
    if (!handler) throw new Error(`Unmocked API call: ${verb} ${url}`);
    try {
      return { data: await handler({ data, params, url }) };
    } catch (error) {
      // Surface mistakes inside a handler instead of letting them look like network errors.
      if (!error?.response && process.env.DEBUG_API_MOCK) console.error(error);
      throw error;
    }
  };
  api.get.mockImplementation((url, config) => dispatch('get', url, undefined, config?.params));
  api.post.mockImplementation((url, data) => dispatch('post', url, data));
  api.request.mockImplementation(({ url, method = 'get', data, params }) => dispatch(method, url, data, params));
  return calls;
}

export function apiError(status, code, details) {
  return Object.assign(new Error(code), {
    response: { status, data: { success: false, error: { code, message: code, details, requestId: 'req-1' } } },
  });
}

export const ok = (data, meta) => ({ success: true, data, ...(meta ? { meta } : {}) });

export const emptyAdmissions = () => ok([], { page: 1, limit: 20, total: 0, byStatus: { NEW: 0, CONTACTED: 0, APPROVED: 0, REJECTED: 0 } });

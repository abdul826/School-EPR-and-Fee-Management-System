import { erpApi } from '@/api/erpApi';

const unwrap = (response) => response.data;
const withMeta = (response) => ({ items: response.data, meta: response.meta });

/** Platform-console endpoints (served only on platform.<base>). */
export const platformApi = erpApi.enhanceEndpoints({ addTagTypes: ['Schools', 'PlatformAudit'] }).injectEndpoints({
  endpoints: (build) => ({
    platformSchools: build.query({
      query: (params) => ({ url: '/platform/schools', params }),
      transformResponse: withMeta,
      providesTags: ['Schools'],
    }),
    onboardSchool: build.mutation({
      query: (body) => ({ url: '/platform/schools', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Schools', 'PlatformAudit'],
    }),
    setSchoolStatus: build.mutation({
      query: ({ id, status, reason }) => ({ url: `/platform/schools/${id}/status`, method: 'patch', data: { status, reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Schools', 'PlatformAudit'],
    }),
    platformAuditLogs: build.query({
      query: (params) => ({ url: '/platform/audit-logs', params }),
      transformResponse: withMeta,
      providesTags: ['PlatformAudit'],
    }),
  }),
});

export const { usePlatformSchoolsQuery, useOnboardSchoolMutation, useSetSchoolStatusMutation, usePlatformAuditLogsQuery } = platformApi;

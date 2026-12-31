import { createApi } from '@reduxjs/toolkit/query/react';
import { api, toApiError } from '@/api/client';

/** RTK Query over the shared axios client, so CSRF and session refresh apply to every call. */
async function axiosBaseQuery({ url, method = 'get', data, params }) {
  try {
    const response = await api.request({ url, method, data, params });
    return { data: response.data };
  } catch (error) {
    return { error: toApiError(error) };
  }
}

const unwrap = (response) => response.data;

export const erpApi = createApi({
  reducerPath: 'erpApi',
  baseQuery: axiosBaseQuery,
  tagTypes: ['PublicInfo', 'Admissions', 'OfficeLogins', 'Branding'],
  endpoints: (build) => ({
    publicSchoolInfo: build.query({
      query: () => ({ url: '/public/school-info' }),
      transformResponse: unwrap,
      providesTags: ['PublicInfo'],
    }),
    submitAdmission: build.mutation({
      query: (body) => ({ url: '/public/admissions', method: 'post', data: body }),
      transformResponse: unwrap,
    }),

    admissions: build.query({
      query: (params) => ({ url: '/admissions', params }),
      transformResponse: (response) => ({ items: response.data, meta: response.meta }),
      providesTags: ['Admissions'],
    }),
    updateAdmission: build.mutation({
      query: ({ id, ...body }) => ({ url: `/admissions/${id}`, method: 'patch', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Admissions'],
    }),

    officeLogins: build.query({
      query: () => ({ url: '/office-logins' }),
      transformResponse: unwrap,
      providesTags: ['OfficeLogins'],
    }),
    createOfficeLogin: build.mutation({
      query: (body) => ({ url: '/office-logins', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['OfficeLogins'],
    }),
    setOfficeLoginActive: build.mutation({
      query: ({ id, isActive }) => ({ url: `/office-logins/${id}`, method: 'patch', data: { isActive } }),
      transformResponse: unwrap,
      invalidatesTags: ['OfficeLogins'],
    }),
    resetOfficeLoginPassword: build.mutation({
      query: ({ id }) => ({ url: `/office-logins/${id}/reset-password`, method: 'post', data: {} }),
      transformResponse: unwrap,
      invalidatesTags: ['OfficeLogins'],
    }),

    brandingSettings: build.query({
      query: () => ({ url: '/settings/branding' }),
      transformResponse: unwrap,
      providesTags: ['Branding'],
    }),
    updateBrandingSettings: build.mutation({
      query: (body) => ({ url: '/settings/branding', method: 'put', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Branding', 'PublicInfo'],
    }),
  }),
});

export const {
  usePublicSchoolInfoQuery,
  useSubmitAdmissionMutation,
  useAdmissionsQuery,
  useUpdateAdmissionMutation,
  useOfficeLoginsQuery,
  useCreateOfficeLoginMutation,
  useSetOfficeLoginActiveMutation,
  useResetOfficeLoginPasswordMutation,
  useBrandingSettingsQuery,
  useUpdateBrandingSettingsMutation,
} = erpApi;

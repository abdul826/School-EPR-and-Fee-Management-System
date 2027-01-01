import { createApi } from '@reduxjs/toolkit/query/react';
import { api, toApiError } from '@/api/client';

/** RTK Query over the shared axios client, so CSRF and session refresh apply to every call. */
async function axiosBaseQuery({ url, method = 'get', data, params, headers }) {
  try {
    const response = await api.request({ url, method, data, params, headers });
    return { data: response.data };
  } catch (error) {
    return { error: toApiError(error) };
  }
}

const unwrap = (response) => response.data;

export const erpApi = createApi({
  reducerPath: 'erpApi',
  baseQuery: axiosBaseQuery,
  tagTypes: ['PublicInfo', 'Admissions', 'OfficeLogins', 'Branding', 'AcademicYears', 'Classes', 'Subjects', 'AcademicSettings', 'Staff', 'Transport', 'Students', 'Promotions', 'Certificates', 'RecycleBin', 'FeeSetup', 'Invoices', 'Payments', 'PaymentSettings', 'Gateway', 'Portal'],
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

    academicYears: build.query({
      query: () => ({ url: '/academic-years' }),
      transformResponse: unwrap,
      providesTags: ['AcademicYears'],
    }),
    createAcademicYear: build.mutation({
      query: (body) => ({ url: '/academic-years', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['AcademicYears'],
    }),
    makeAcademicYearCurrent: build.mutation({
      query: (id) => ({ url: `/academic-years/${id}/make-current`, method: 'post', data: {} }),
      transformResponse: unwrap,
      invalidatesTags: ['AcademicYears'],
    }),
    classes: build.query({
      query: ({ includeInactive = false } = {}) => ({ url: '/classes', params: includeInactive ? { includeInactive: 'true' } : undefined }),
      transformResponse: unwrap,
      providesTags: ['Classes'],
    }),
    createClasses: build.mutation({
      query: (body) => ({ url: '/classes', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Classes'],
    }),
    updateClass: build.mutation({
      query: ({ id, ...body }) => ({ url: `/classes/${id}`, method: 'patch', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Classes'],
    }),
    reorderClasses: build.mutation({
      query: (classIds) => ({ url: '/classes/order', method: 'put', data: { classIds } }),
      transformResponse: unwrap,
      invalidatesTags: ['Classes'],
    }),
    createSection: build.mutation({
      query: ({ classId, name }) => ({ url: `/classes/${classId}/sections`, method: 'post', data: { name } }),
      transformResponse: unwrap,
      invalidatesTags: ['Classes'],
    }),
    updateSection: build.mutation({
      query: ({ id, ...body }) => ({ url: `/sections/${id}`, method: 'patch', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Classes'],
    }),
    subjects: build.query({
      query: () => ({ url: '/subjects', params: { includeInactive: 'true' } }),
      transformResponse: unwrap,
      providesTags: ['Subjects'],
    }),
    createSubject: build.mutation({
      query: (body) => ({ url: '/subjects', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Subjects'],
    }),
    updateSubject: build.mutation({
      query: ({ id, ...body }) => ({ url: `/subjects/${id}`, method: 'patch', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Subjects'],
    }),
    academicSettings: build.query({
      query: () => ({ url: '/settings/academic' }),
      transformResponse: unwrap,
      providesTags: ['AcademicSettings'],
    }),
    updateAcademicSettings: build.mutation({
      query: (body) => ({ url: '/settings/academic', method: 'put', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['AcademicSettings'],
    }),

    staff: build.query({
      query: (params) => ({ url: '/staff', params }),
      transformResponse: unwrap,
      providesTags: ['Staff'],
    }),
    createStaff: build.mutation({
      query: (body) => ({ url: '/staff', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Staff'],
    }),
    updateStaff: build.mutation({
      query: ({ id, ...body }) => ({ url: `/staff/${id}`, method: 'patch', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Staff'],
    }),
    grantTeacherAccess: build.mutation({
      query: ({ id, ...body }) => ({ url: `/staff/${id}/access`, method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Staff'],
    }),
    revokeTeacherAccess: build.mutation({
      query: (id) => ({ url: `/staff/${id}/access`, method: 'delete' }),
      transformResponse: unwrap,
      invalidatesTags: ['Staff'],
    }),

    transportList: build.query({
      query: ({ kind, includeInactive = false }) => ({ url: `/transport/${kind}`, params: includeInactive ? { includeInactive: 'true' } : undefined }),
      transformResponse: unwrap,
      providesTags: (_r, _e, { kind }) => [{ type: 'Transport', id: kind }],
    }),
    createTransport: build.mutation({
      query: ({ kind, ...body }) => ({ url: `/transport/${kind}`, method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: (_r, _e, { kind }) => [{ type: 'Transport', id: kind }],
    }),
    updateTransport: build.mutation({
      query: ({ kind, id, ...body }) => ({ url: `/transport/${kind}/${id}`, method: 'patch', data: body }),
      transformResponse: unwrap,
      invalidatesTags: (_r, _e, { kind }) => [{ type: 'Transport', id: kind }],
    }),

    students: build.query({
      query: (params) => ({ url: '/students', params }),
      transformResponse: (response) => ({ items: response.data, meta: response.meta }),
      providesTags: ['Students'],
    }),
    student: build.query({
      query: (id) => ({ url: `/students/${id}` }),
      transformResponse: unwrap,
      providesTags: ['Students'],
    }),
    createStudent: build.mutation({
      query: (body) => ({ url: '/students', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Students'],
    }),
    updateStudent: build.mutation({
      query: ({ id, ...body }) => ({ url: `/students/${id}`, method: 'patch', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Students'],
    }),
    updateEnrollment: build.mutation({
      query: ({ id, ...body }) => ({ url: `/students/${id}/enrollment`, method: 'patch', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Students'],
    }),
    assignRollNumbers: build.mutation({
      query: (body) => ({ url: '/students/roll-numbers', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Students'],
    }),
    convertApplication: build.mutation({
      query: ({ id, ...body }) => ({ url: `/admissions/${id}/convert`, method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Students', 'Admissions'],
    }),
    importStudents: build.mutation({
      query: (body) => ({ url: '/students/import', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: (result) => (result?.imported ? ['Students'] : []),
    }),
    bulkAddStudents: build.mutation({
      query: (body) => ({ url: '/students/bulk', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: (result) => (result?.imported ? ['Students'] : []),
    }),
    grantClassAccess: build.mutation({
      query: (body) => ({ url: '/access/students/bulk', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Students'],
    }),
    studentAccess: build.mutation({
      query: ({ id, action }) =>
        action === 'revoke'
          ? { url: `/access/students/${id}`, method: 'delete' }
          : { url: action === 'reset' ? `/access/students/${id}/reset-password` : `/access/students/${id}`, method: 'post', data: {} },
      transformResponse: unwrap,
      invalidatesTags: ['Students'],
    }),
    promotionPreview: build.query({
      query: (params) => ({ url: '/promotions/preview', params }),
      transformResponse: unwrap,
      providesTags: ['Students'],
    }),
    promotions: build.query({
      query: () => ({ url: '/promotions' }),
      transformResponse: unwrap,
      providesTags: ['Promotions'],
    }),
    runPromotion: build.mutation({
      query: (body) => ({ url: '/promotions', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Students', 'Promotions'],
    }),
    undoPromotion: build.mutation({
      query: ({ id, reason }) => ({ url: `/promotions/${id}/undo`, method: 'post', data: { reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Students', 'Promotions'],
    }),
    studentAction: build.mutation({
      query: ({ id, action, ...body }) => ({ url: `/students/${id}/${action}`, method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Students', 'Certificates'],
    }),
    certificates: build.query({
      query: (studentId) => ({ url: `/students/${studentId}/certificates` }),
      transformResponse: unwrap,
      providesTags: ['Certificates'],
    }),
    certificate: build.query({
      query: (id) => ({ url: `/certificates/${id}` }),
      transformResponse: unwrap,
      providesTags: ['Certificates'],
    }),
    cancelCertificate: build.mutation({
      query: ({ id, reason }) => ({ url: `/certificates/${id}/cancel`, method: 'post', data: { reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Certificates', 'Students'],
    }),
    deleteStudent: build.mutation({
      query: ({ id, reason }) => ({ url: `/students/${id}`, method: 'delete', data: { reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Students', 'RecycleBin'],
    }),
    recycleBin: build.query({
      query: () => ({ url: '/recycle-bin/students' }),
      transformResponse: unwrap,
      providesTags: ['RecycleBin'],
    }),
    restoreStudent: build.mutation({
      query: ({ id, admissionNo }) => ({ url: `/recycle-bin/students/${id}/restore`, method: 'post', data: admissionNo ? { admissionNo } : {} }),
      transformResponse: unwrap,
      invalidatesTags: ['Students', 'RecycleBin'],
    }),
    reportStudent: build.mutation({
      query: ({ id, reason }) => ({ url: `/students/${id}/report`, method: 'post', data: { reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Students'],
    }),
    resolveReport: build.mutation({
      query: ({ id, note }) => ({ url: `/students/${id}/report/resolve`, method: 'post', data: { note } }),
      transformResponse: unwrap,
      invalidatesTags: ['Students'],
    }),
    feeHeads: build.query({
      query: (params) => ({ url: '/fees/heads', params }),
      transformResponse: unwrap,
      providesTags: ['FeeSetup'],
    }),
    createFeeHead: build.mutation({
      query: (body) => ({ url: '/fees/heads', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['FeeSetup'],
    }),
    updateFeeHead: build.mutation({
      query: ({ id, ...body }) => ({ url: `/fees/heads/${id}`, method: 'patch', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['FeeSetup'],
    }),
    feeStructures: build.query({
      query: (params) => ({ url: '/fees/structures', params }),
      transformResponse: unwrap,
      providesTags: ['FeeSetup'],
    }),
    saveStructure: build.mutation({
      query: (body) => ({ url: '/fees/structures', method: 'put', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['FeeSetup'],
    }),
    bulkStructures: build.mutation({
      query: (body) => ({ url: '/fees/structures/bulk', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['FeeSetup'],
    }),
    deleteStructure: build.mutation({
      query: (id) => ({ url: `/fees/structures/${id}`, method: 'delete' }),
      transformResponse: unwrap,
      invalidatesTags: ['FeeSetup'],
    }),
    transportFeeUpdate: build.mutation({
      query: (body) => ({ url: '/fees/transport/bulk-update', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: (result, error, arg) => (arg.dryRun === false ? ['Students', 'Transport'] : []),
    }),
    feePolicies: build.query({
      query: () => ({ url: '/fees/policies' }),
      transformResponse: unwrap,
      providesTags: ['FeeSetup'],
    }),
    updateFeePolicies: build.mutation({
      query: (body) => ({ url: '/fees/policies', method: 'put', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['FeeSetup', 'Invoices'],
    }),
    generateFees: build.mutation({
      query: (body) => ({ url: '/fees/generate', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: (result, error, arg) => (arg.dryRun === false ? ['Invoices'] : []),
    }),
    feeBatches: build.query({
      query: () => ({ url: '/fees/batches' }),
      transformResponse: unwrap,
      providesTags: ['Invoices'],
    }),
    undoGeneration: build.mutation({
      query: ({ id, reason }) => ({ url: `/fees/generate/${id}/undo`, method: 'post', data: { reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Invoices'],
    }),
    regenerateStudent: build.mutation({
      query: (body) => ({ url: '/fees/generate/student', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: (result, error, arg) => (arg.dryRun === false ? ['Invoices'] : []),
    }),
    studentLedger: build.query({
      query: ({ studentId, ...params }) => ({ url: `/fees/students/${studentId}/ledger`, params }),
      transformResponse: unwrap,
      providesTags: ['Invoices'],
    }),
    addExtraCharge: build.mutation({
      query: (body) => ({ url: '/fees/extra-charges', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Invoices'],
    }),
    addConcession: build.mutation({
      query: ({ invoiceId, ...body }) => ({ url: `/fees/invoices/${invoiceId}/concessions`, method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Invoices'],
    }),
    revokeConcession: build.mutation({
      query: ({ id, reason }) => ({ url: `/fees/concessions/${id}/revoke`, method: 'post', data: { reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Invoices'],
    }),
    cancelInvoice: build.mutation({
      query: ({ id, reason }) => ({ url: `/fees/invoices/${id}/cancel`, method: 'post', data: { reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Invoices'],
    }),
    collectPayment: build.mutation({
      query: ({ idempotencyKey, ...body }) => ({ url: '/payments/collect', method: 'post', data: body, headers: { 'Idempotency-Key': idempotencyKey } }),
      transformResponse: unwrap,
      invalidatesTags: ['Invoices', 'Payments'],
    }),
    studentPayments: build.query({
      query: (studentId) => ({ url: `/payments/student/${studentId}` }),
      transformResponse: unwrap,
      providesTags: ['Payments'],
    }),
    voidPayment: build.mutation({
      query: ({ id, reason }) => ({ url: `/payments/${id}/void`, method: 'post', data: { reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Invoices', 'Payments'],
    }),
    clearCheque: build.mutation({
      query: ({ id, ...body }) => ({ url: `/payments/${id}/cheque/clear`, method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Invoices', 'Payments'],
    }),
    bounceCheque: build.mutation({
      query: ({ id, reason }) => ({ url: `/payments/${id}/cheque/bounce`, method: 'post', data: { reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Payments'],
    }),
    receipt: build.query({
      query: (id) => ({ url: `/receipts/${id}` }),
      transformResponse: unwrap,
      providesTags: ['Payments'],
    }),
    upiQr: build.query({
      query: (params) => ({ url: '/payments/upi-qr', params }),
      transformResponse: unwrap,
    }),
    paymentSettings: build.query({
      query: () => ({ url: '/payments/settings' }),
      transformResponse: unwrap,
      providesTags: ['PaymentSettings'],
    }),
    updatePaymentSettings: build.mutation({
      query: (body) => ({ url: '/payments/settings', method: 'put', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['PaymentSettings'],
    }),
    verifyReceipt: build.query({
      query: (token) => ({ url: `/public/receipts/verify/${token}` }),
      transformResponse: unwrap,
    }),
    gatewayStatus: build.query({
      query: () => ({ url: '/integrations/razorpay' }),
      transformResponse: unwrap,
      providesTags: ['Gateway'],
    }),
    connectGateway: build.mutation({
      query: (body) => ({ url: '/integrations/razorpay', method: 'put', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Gateway'],
    }),
    disconnectGateway: build.mutation({
      query: () => ({ url: '/integrations/razorpay', method: 'delete' }),
      transformResponse: unwrap,
      invalidatesTags: ['Gateway'],
    }),
    setOnlinePayments: build.mutation({
      query: (enabled) => ({ url: '/integrations/razorpay/online', method: 'put', data: { enabled } }),
      transformResponse: unwrap,
      invalidatesTags: ['Gateway', 'Portal'],
    }),
    gatewayOauthUrl: build.query({
      query: () => ({ url: '/integrations/razorpay/connect' }),
      transformResponse: unwrap,
    }),
    reconcileGateway: build.mutation({
      query: () => ({ url: '/integrations/razorpay/reconcile', method: 'post', data: {} }),
      transformResponse: unwrap,
      invalidatesTags: ['Payments', 'Invoices', 'Portal'],
    }),
    refundPayment: build.mutation({
      query: ({ id, reason }) => ({ url: `/payments/${id}/refund`, method: 'post', data: { reason } }),
      transformResponse: unwrap,
      invalidatesTags: ['Invoices', 'Payments'],
    }),
    onlinePaymentsReport: build.query({
      query: (params) => ({ url: '/reports/online-payments', params }),
      transformResponse: (response) => ({ ...response.data, meta: response.meta }),
      providesTags: ['Payments'],
    }),
    portalOnline: build.query({
      query: () => ({ url: '/portal/online' }),
      transformResponse: unwrap,
      providesTags: ['Gateway'],
    }),
    portalChildren: build.query({
      query: () => ({ url: '/portal/children' }),
      transformResponse: unwrap,
      providesTags: ['Portal'],
    }),
    portalChildFees: build.query({
      query: (id) => ({ url: `/portal/children/${id}/fees` }),
      transformResponse: unwrap,
      providesTags: ['Portal'],
    }),
    portalChildPayments: build.query({
      query: (id) => ({ url: `/portal/children/${id}/payments` }),
      transformResponse: unwrap,
      providesTags: ['Portal'],
    }),
    createOnlineOrder: build.mutation({
      query: (body) => ({ url: '/payments/online/orders', method: 'post', data: body }),
      transformResponse: unwrap,
    }),
    verifyOnlinePayment: build.mutation({
      query: (body) => ({ url: '/payments/online/verify', method: 'post', data: body }),
      transformResponse: unwrap,
      invalidatesTags: ['Portal'],
    }),
    onlineIntent: build.query({
      query: (id) => ({ url: `/payments/online/intents/${id}` }),
      transformResponse: unwrap,
    }),
    paymentsReport: build.query({
      query: (params) => ({ url: '/reports/payments', params }),
      transformResponse: (response) => ({ items: response.data, meta: response.meta }),
      providesTags: ['Payments'],
    }),
    defaultersReport: build.query({
      query: (params) => ({ url: '/reports/defaulters', params }),
      transformResponse: unwrap,
      providesTags: ['Payments', 'Invoices'],
    }),
    itemsSoldReport: build.query({
      query: (params) => ({ url: '/reports/items-sold', params }),
      transformResponse: unwrap,
      providesTags: ['Invoices'],
    }),
    concessionsReport: build.query({
      query: (params) => ({ url: '/reports/concessions', params }),
      transformResponse: (response) => ({ items: response.data, meta: response.meta }),
      providesTags: ['Invoices'],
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
  useAcademicYearsQuery,
  useCreateAcademicYearMutation,
  useMakeAcademicYearCurrentMutation,
  useClassesQuery,
  useCreateClassesMutation,
  useUpdateClassMutation,
  useReorderClassesMutation,
  useCreateSectionMutation,
  useUpdateSectionMutation,
  useSubjectsQuery,
  useCreateSubjectMutation,
  useUpdateSubjectMutation,
  useAcademicSettingsQuery,
  useUpdateAcademicSettingsMutation,
  useStaffQuery,
  useCreateStaffMutation,
  useUpdateStaffMutation,
  useGrantTeacherAccessMutation,
  useRevokeTeacherAccessMutation,
  useTransportListQuery,
  useCreateTransportMutation,
  useUpdateTransportMutation,
  useStudentsQuery,
  useStudentQuery,
  useCreateStudentMutation,
  useUpdateStudentMutation,
  useUpdateEnrollmentMutation,
  useAssignRollNumbersMutation,
  useConvertApplicationMutation,
  useImportStudentsMutation,
  useBulkAddStudentsMutation,
  useGrantClassAccessMutation,
  useStudentAccessMutation,
  usePromotionPreviewQuery,
  usePromotionsQuery,
  useRunPromotionMutation,
  useUndoPromotionMutation,
  useStudentActionMutation,
  useCertificatesQuery,
  useCertificateQuery,
  useCancelCertificateMutation,
  useDeleteStudentMutation,
  useRecycleBinQuery,
  useRestoreStudentMutation,
  useReportStudentMutation,
  useResolveReportMutation,
  useFeeHeadsQuery,
  useCreateFeeHeadMutation,
  useUpdateFeeHeadMutation,
  useFeeStructuresQuery,
  useSaveStructureMutation,
  useBulkStructuresMutation,
  useDeleteStructureMutation,
  useTransportFeeUpdateMutation,
  useFeePoliciesQuery,
  useUpdateFeePoliciesMutation,
  useGenerateFeesMutation,
  useFeeBatchesQuery,
  useUndoGenerationMutation,
  useRegenerateStudentMutation,
  useStudentLedgerQuery,
  useAddExtraChargeMutation,
  useAddConcessionMutation,
  useRevokeConcessionMutation,
  useCancelInvoiceMutation,
  useCollectPaymentMutation,
  useStudentPaymentsQuery,
  useVoidPaymentMutation,
  useClearChequeMutation,
  useBounceChequeMutation,
  useReceiptQuery,
  useUpiQrQuery,
  usePaymentSettingsQuery,
  useUpdatePaymentSettingsMutation,
  useVerifyReceiptQuery,
  usePaymentsReportQuery,
  useDefaultersReportQuery,
  useItemsSoldReportQuery,
  useConcessionsReportQuery,
  useGatewayStatusQuery,
  useConnectGatewayMutation,
  useDisconnectGatewayMutation,
  useSetOnlinePaymentsMutation,
  useLazyGatewayOauthUrlQuery,
  useReconcileGatewayMutation,
  useRefundPaymentMutation,
  useOnlinePaymentsReportQuery,
  usePortalOnlineQuery,
  usePortalChildrenQuery,
  usePortalChildFeesQuery,
  usePortalChildPaymentsQuery,
  useCreateOnlineOrderMutation,
  useVerifyOnlinePaymentMutation,
  useOnlineIntentQuery,
  useLazyOnlineIntentQuery,
} = erpApi;

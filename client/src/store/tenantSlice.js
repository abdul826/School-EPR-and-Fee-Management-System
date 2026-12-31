import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { api, toApiError } from '@/api/client';

export const fetchTenantContext = createAsyncThunk(
  'tenant/fetchContext',
  async (_arg, { rejectWithValue }) => {
    try {
      const { data } = await api.get('/tenant/context');
      return data.data;
    } catch (error) {
      return rejectWithValue(toApiError(error));
    }
  },
  // Prevents duplicate requests (e.g. React StrictMode double effects) while one is in flight.
  { condition: (_arg, { getState }) => getState().tenant.status !== 'loading' }
);

const initialState = { status: 'idle', slug: null, branding: null, error: null };

const tenantSlice = createSlice({
  name: 'tenant',
  initialState,
  reducers: {
    /** Applies branding saved in Settings without reloading the whole app. */
    brandingUpdated(state, action) {
      state.branding = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchTenantContext.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchTenantContext.fulfilled, (state, action) => {
        state.status = 'succeeded';
        state.slug = action.payload.slug;
        state.branding = action.payload.branding;
      })
      .addCase(fetchTenantContext.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload ?? { code: 'UNEXPECTED_ERROR', message: action.error.message };
      });
  },
});

export const { brandingUpdated } = tenantSlice.actions;
export default tenantSlice.reducer;

export const selectTenant = (state) => state.tenant;
export const selectBranding = (state) => state.tenant.branding;

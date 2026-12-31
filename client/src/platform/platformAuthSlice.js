import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { api, ensureCsrf, readCookie, toApiError } from '@/api/client';
import { erpApi } from '@/api/erpApi';

const PREFIX = '/platform/auth';

export const fetchPlatformSession = createAsyncThunk(
  'platformAuth/fetchSession',
  async (_arg, { rejectWithValue }) => {
    if (!readCookie('erp_csrf')) return null;
    try {
      const { data } = await api.get(`${PREFIX}/me`);
      return data.data.admin;
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.status === 401) return null;
      return rejectWithValue(apiError);
    }
  },
  { condition: (_arg, { getState }) => getState().platformAuth.status !== 'loading' }
);

export const platformLogin = createAsyncThunk('platformAuth/login', async ({ email, password }, { rejectWithValue }) => {
  try {
    await ensureCsrf(PREFIX);
    const { data } = await api.post(`${PREFIX}/login`, { email, password });
    return data.data.admin;
  } catch (error) {
    return rejectWithValue(toApiError(error));
  }
});

export const platformChangePassword = createAsyncThunk('platformAuth/changePassword', async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post(`${PREFIX}/change-password`, payload);
    return data.data.admin;
  } catch (error) {
    return rejectWithValue(toApiError(error));
  }
});

export const platformLogout = createAsyncThunk('platformAuth/logout', async (_arg, { dispatch }) => {
  try {
    await api.post(`${PREFIX}/logout`);
  } catch {
    // The local session is cleared even if the server could not be reached.
  }
  dispatch(erpApi.util.resetApiState());
  return null;
});

const slice = createSlice({
  name: 'platformAuth',
  initialState: { status: 'idle', admin: null, error: null },
  reducers: {
    platformSessionExpired(state) {
      state.status = 'ready';
      state.admin = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchPlatformSession.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchPlatformSession.fulfilled, (state, action) => {
        state.status = 'ready';
        state.admin = action.payload;
      })
      .addCase(fetchPlatformSession.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload ?? { code: 'UNEXPECTED_ERROR', message: action.error.message };
      })
      .addCase(platformLogin.fulfilled, (state, action) => {
        state.status = 'ready';
        state.admin = action.payload;
      })
      .addCase(platformChangePassword.fulfilled, (state, action) => {
        state.admin = action.payload;
      })
      .addCase(platformLogout.fulfilled, (state) => {
        state.status = 'ready';
        state.admin = null;
      });
  },
});

export const { platformSessionExpired } = slice.actions;
export default slice.reducer;
export const selectPlatformAuth = (state) => state.platformAuth;

import { createAsyncThunk, createSlice } from '@reduxjs/toolkit';
import { api, ensureCsrf, readCookie, toApiError } from '@/api/client';
import { erpApi } from '@/api/erpApi';

/**
 * Loads the current session; a 401 (after the automatic refresh attempt) means "signed out".
 * Login always sets the CSRF cookie, so without it there is no session to ask about.
 */
export const fetchSession = createAsyncThunk(
  'auth/fetchSession',
  async (_arg, { rejectWithValue }) => {
    if (!readCookie('erp_csrf')) return null;
    try {
      const { data } = await api.get('/auth/me');
      return data.data.user;
    } catch (error) {
      const apiError = toApiError(error);
      if (apiError.status === 401) return null;
      return rejectWithValue(apiError);
    }
  },
  { condition: (_arg, { getState }) => getState().auth.status !== 'loading' }
);

export const login = createAsyncThunk('auth/login', async ({ identifier, password }, { rejectWithValue }) => {
  try {
    await ensureCsrf('/auth');
    const { data } = await api.post('/auth/login', { identifier, password });
    return data.data.user;
  } catch (error) {
    return rejectWithValue(toApiError(error));
  }
});

export const changePassword = createAsyncThunk('auth/changePassword', async (payload, { rejectWithValue }) => {
  try {
    const { data } = await api.post('/auth/change-password', payload);
    return data.data.user;
  } catch (error) {
    return rejectWithValue(toApiError(error));
  }
});

export const logout = createAsyncThunk('auth/logout', async (_arg, { dispatch }) => {
  try {
    await api.post('/auth/logout');
  } catch {
    // The local session is cleared even if the server could not be reached.
  }
  dispatch(erpApi.util.resetApiState());
  return null;
});

const initialState = { status: 'idle', user: null, error: null };

const authSlice = createSlice({
  name: 'auth',
  initialState,
  reducers: {
    sessionExpired(state) {
      state.status = 'ready';
      state.user = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchSession.pending, (state) => {
        state.status = 'loading';
        state.error = null;
      })
      .addCase(fetchSession.fulfilled, (state, action) => {
        state.status = 'ready';
        state.user = action.payload;
      })
      .addCase(fetchSession.rejected, (state, action) => {
        state.status = 'failed';
        state.error = action.payload ?? { code: 'UNEXPECTED_ERROR', message: action.error.message };
      })
      .addCase(login.fulfilled, (state, action) => {
        state.status = 'ready';
        state.user = action.payload;
      })
      .addCase(changePassword.fulfilled, (state, action) => {
        state.user = action.payload;
      })
      .addCase(logout.fulfilled, (state) => {
        state.status = 'ready';
        state.user = null;
      });
  },
});

export const { sessionExpired } = authSlice.actions;
export default authSlice.reducer;

export const selectAuth = (state) => state.auth;
export const selectUser = (state) => state.auth.user;

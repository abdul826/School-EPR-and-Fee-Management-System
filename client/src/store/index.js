import { configureStore } from '@reduxjs/toolkit';
import tenantReducer from './tenantSlice';
import authReducer from './authSlice';
import platformAuthReducer from '@/platform/platformAuthSlice';
import { erpApi } from '@/api/erpApi';

export function createStore(preloadedState) {
  return configureStore({
    reducer: { tenant: tenantReducer, auth: authReducer, platformAuth: platformAuthReducer, [erpApi.reducerPath]: erpApi.reducer },
    middleware: (getDefault) => getDefault().concat(erpApi.middleware),
    preloadedState,
  });
}
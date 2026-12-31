import { configureStore } from '@reduxjs/toolkit';
import tenantReducer from './tenantSlice';
import authReducer from './authSlice';
import { erpApi } from '@/api/erpApi';

export function createStore(preloadedState) {
  return configureStore({
    reducer: { tenant: tenantReducer, auth: authReducer, [erpApi.reducerPath]: erpApi.reducer },
    middleware: (getDefault) => getDefault().concat(erpApi.middleware),
    preloadedState,
  });
}

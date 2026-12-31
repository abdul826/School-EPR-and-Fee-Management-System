import { configureStore } from '@reduxjs/toolkit';
import tenantReducer from './tenantSlice';
import authReducer from './authSlice';

export function createStore(preloadedState) {
  return configureStore({
    reducer: { tenant: tenantReducer, auth: authReducer },
    preloadedState,
  });
}

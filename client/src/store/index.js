import { configureStore } from '@reduxjs/toolkit';
import tenantReducer from './tenantSlice';

export function createStore(preloadedState) {
  return configureStore({
    reducer: { tenant: tenantReducer },
    preloadedState,
  });
}

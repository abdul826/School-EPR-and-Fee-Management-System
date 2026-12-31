import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Provider } from 'react-redux';
import { BrowserRouter } from 'react-router';
import { createStore } from '@/store';
import { Root } from '@/Root';
import './index.css';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Provider store={createStore()}>
      <BrowserRouter>
        <Root />
      </BrowserRouter>
    </Provider>
  </StrictMode>
);

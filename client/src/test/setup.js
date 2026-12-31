import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach } from 'vitest';
import { cleanup, configure } from '@testing-library/react';

// Lazy-loaded pages are compiled on first use in a test run; allow for that before failing a findBy*.
configure({ asyncUtilTimeout: 3000 });

// A browser that has signed in before holds the readable CSRF cookie; tests start from that state.
beforeEach(() => {
  document.cookie = 'erp_csrf=test-csrf-token-0123456789012345678901; path=/';
});

afterEach(() => {
  cleanup();
});

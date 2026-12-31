import { api, toApiError } from '@/api/client';

/** Downloads an authenticated file (session cookies) and hands it to the browser as a file. */
export async function downloadFile(url, params, fallbackName) {
  try {
    const response = await api.get(url, { params, responseType: 'blob' });
    const disposition = response.headers?.['content-disposition'] ?? '';
    const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName;
    saveBlob(response.data, name);
    return null;
  } catch (error) {
    return toApiError(error);
  }
}

export function saveBlob(blob, filename) {
  const href = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

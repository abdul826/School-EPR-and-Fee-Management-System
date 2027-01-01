let loading = null;

/** Loads Razorpay Checkout on demand (only parents who pay online ever download it). */
export function loadRazorpay() {
  if (typeof window !== 'undefined' && window.Razorpay) return Promise.resolve(window.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => resolve(window.Razorpay);
    script.onerror = () => {
      loading = null;
      reject(new Error('The payment window could not be loaded. Please check your internet connection and try again.'));
    };
    document.head.appendChild(script);
  });
  return loading;
}

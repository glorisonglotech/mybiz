import axios from 'axios';

/**
 * Dedicated Axios client for the platform super-admin area.
 *
 * Completely separate from `lib/api.js`: it reads its own localStorage key
 * (`platform_admin_token`), never touches the tenant `token`, and does not
 * share the tenant 401 redirect logic. A 401 here only clears the platform
 * session — the platform pages handle the redirect themselves.
 */
const platformApi = axios.create({
  baseURL: `${import.meta.env.VITE_API_URL || 'http://localhost:5000'}/api`,
  headers: { 'Content-Type': 'application/json' },
});

platformApi.interceptors.request.use((config) => {
  const token = localStorage.getItem('platform_admin_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

platformApi.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('platform_admin_token');
      localStorage.removeItem('platform_admin_user');
      if (!window.location.pathname.startsWith('/platform-admin/login')) {
        window.location.href = '/platform-admin/login';
      }
    }
    return Promise.reject(error);
  }
);

export default platformApi;

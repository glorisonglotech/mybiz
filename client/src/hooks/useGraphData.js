import { useCallback, useEffect, useState } from 'react';
import api from '@/lib/api';

/**
 * Fetches graph data from a real API endpoint.
 * Returns null data while the first request is in flight and [] when the
 * endpoint answers with no rows.
 */
export const useGraphData = (endpoint, options = {}) => {
  const { params, transform, enabled = true } = options;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(Boolean(endpoint && enabled));
  const [error, setError] = useState(null);

  const paramsKey = params ? JSON.stringify(params) : '';

  const load = useCallback(async () => {
    if (!endpoint || !enabled) {
      setData([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const response = await api.get(endpoint, { params });
      setData(transform ? transform(response.data) : response.data);
      setError(null);
    } catch (requestError) {
      console.error(`Error loading graph data from ${endpoint}:`, requestError);
      setError(requestError);
      setData([]);
    } finally {
      setLoading(false);
    }
  }, [endpoint, paramsKey, enabled]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, loading, error, refresh: load };
};

export default useGraphData;

// Maps persisted API notifications onto the types the dashboard notification
// bell understands. Kept outside the context file so fast refresh keeps working.
const NOTIFICATION_TYPE_MAP = {
  order: 'new_order',
  payment: 'order_update',
  appointment: 'new_service_request',
  message: 'new_message',
};

export const normalizeNotification = (data = {}) => ({
  id: data.id || data._id || Date.now(),
  type: NOTIFICATION_TYPE_MAP[data.type] || data.type || 'general',
  title: data.title || 'Notification',
  message: data.message || '',
  data: data.data || {},
  link: data.link,
  timestamp: new Date(data.createdAt || data.timestamp || Date.now()),
  read: !!data.read,
});

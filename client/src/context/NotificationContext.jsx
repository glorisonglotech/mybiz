import { createContext, useContext, useState, useEffect } from 'react';
import { useSocket } from './SocketContext';
import { useCustomerAuth } from './CustomerAuthContext';
import { toast } from 'sonner';
import { MessageCircle, ShoppingCart, Calendar, Bell } from 'lucide-react';
import api from '@/lib/api';

const NotificationContext = createContext();

// Persisted API notifications use backend types; the storefront bell renders
// message / order / appointment icons.
const toStorefrontNotification = (data = {}) => ({
  id: data.id || data._id || Date.now(),
  type:
    data.type === 'order' || data.type === 'payment'
      ? 'order'
      : data.type === 'appointment'
        ? 'appointment'
        : data.category === 'Messages'
          ? 'message'
          : data.type || 'general',
  title: data.title || 'Notification',
  message: data.message || '',
  preview: data.message || '',
  from: data.from,
  timestamp: new Date(data.createdAt || data.timestamp || Date.now()),
  read: !!data.read,
  data: data.data || {},
});

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within a NotificationProvider');
  }
  return context;
};

export const NotificationProvider = ({ children }) => {
  const { socket, connected } = useSocket();
  const { customer } = useCustomerAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [messageUnreadCount, setMessageUnreadCount] = useState(0);

  useEffect(() => {
    if (!socket || !customer) return undefined;

    // Persisted notifications pushed by the API (new orders, bookings and
    // customer/owner messages all arrive as `notification:new`).
    const handlePersisted = (payload) => {
      if (!payload) return;

      const notification = toStorefrontNotification(payload);
      addNotification(notification);

      if (notification.type === 'message') setMessageUnreadCount(prev => prev + 1);

      toast.info(
        `${notification.title}${notification.message ? `: ${notification.message}` : ''}`,
        { duration: 5000 }
      );
    };

    // Order update notification (only for this customer's own order)
    const handleOrderUpdate = (data) => {
      const order = data?.order || data?.data?.order;
      if (order?.customer?.email && order.customer.email !== customer.email) return;

      const notification = {
        id: Date.now(),
        type: 'order',
        title: 'Order Update',
        message: `Order #${order?.orderId || order?.orderNumber || data?.orderNumber || 'N/A'} - ${order?.status || data?.status || 'Updated'}`,
        timestamp: new Date(),
        read: false,
        data: data
      };

      addNotification(notification);
      toast.success(notification.message, { duration: 5000 });
    };

    // Appointment updates are broadcast by the API; only surface this customer's
    const handleAppointmentUpdate = (data) => {
      const appointment = data?.appointment || data?.data?.appointment;
      if (!appointment) return;
      if (appointment.customerEmail && appointment.customerEmail !== customer.email) return;

      const notification = {
        id: Date.now(),
        type: 'appointment',
        title: 'Appointment Update',
        message: `Your appointment - ${appointment.status || 'Updated'}`,
        timestamp: new Date(),
        read: false,
        data: data
      };

      addNotification(notification);
      toast.info(notification.message, { duration: 5000 });
    };

    // General notification
    const handleNotification = (data) => {
      const notification = {
        id: Date.now(),
        type: data.type || 'general',
        title: data.title || 'Notification',
        message: data.message,
        timestamp: new Date(),
        read: false,
        data: data
      };

      addNotification(notification);
      toast.info(notification.message || notification.title, { duration: 5000 });
    };

    socket.on('notification:new', handlePersisted);
    socket.on('order_updated', handleOrderUpdate);
    socket.on('appointment_updated', handleAppointmentUpdate);
    socket.on('notification', handleNotification);

    return () => {
      socket.off('notification:new', handlePersisted);
      socket.off('order_updated', handleOrderUpdate);
      socket.off('appointment_updated', handleAppointmentUpdate);
      socket.off('notification', handleNotification);
    };
  }, [socket, customer]);

  // Seed the bell with notifications saved before this page loaded.
  useEffect(() => {
    if (!customer) return undefined;

    const token = localStorage.getItem('customerToken');
    if (!token) return undefined;

    let cancelled = false;

    api
      .get('/notifications', {
        params: { limit: 20 },
        headers: { Authorization: `Bearer ${token}` },
      })
      .then((response) => {
        if (cancelled) return;
        const items = Array.isArray(response.data) ? response.data : [];
        setNotifications(items.map(toStorefrontNotification));
        setUnreadCount(items.filter((n) => !n.read).length);
      })
      .catch(() => {
        // Live events still work without the backfill.
      });

    return () => {
      cancelled = true;
    };
  }, [customer]);

  const addNotification = (notification) => {
    setNotifications(prev => [notification, ...prev].slice(0, 50)); // Keep last 50
    setUnreadCount(prev => prev + 1);
  };

  const markAsRead = (notificationId) => {
    setNotifications(prev => 
      prev.map(n => n.id === notificationId ? { ...n, read: true } : n)
    );
    setUnreadCount(prev => Math.max(0, prev - 1));
  };

  const markAllAsRead = () => {
    setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    setUnreadCount(0);
  };

  const clearNotification = (notificationId) => {
    setNotifications(prev => prev.filter(n => n.id !== notificationId));
    const notification = notifications.find(n => n.id === notificationId);
    if (notification && !notification.read) {
      setUnreadCount(prev => Math.max(0, prev - 1));
    }
  };

  const clearAllNotifications = () => {
    setNotifications([]);
    setUnreadCount(0);
  };

  const resetMessageUnreadCount = () => {
    setMessageUnreadCount(0);
  };

  const value = {
    notifications,
    unreadCount,
    messageUnreadCount,
    addNotification,
    markAsRead,
    markAllAsRead,
    clearNotification,
    clearAllNotifications,
    resetMessageUnreadCount,
    connected
  };

  return (
    <NotificationContext.Provider value={value}>
      {children}
    </NotificationContext.Provider>
  );
};

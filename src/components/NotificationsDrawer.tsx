import React from 'react';
import { Bell, FileText, Package, X } from 'lucide-react';
import {
  formatTimestamp,
  type Order,
  type PrescriptionRequest,
} from '../types';

interface NotificationsDrawerProps {
  open: boolean;
  onClose: () => void;
  orders: Order[];
  rxRequests: PrescriptionRequest[];
  signedIn: boolean;
  onOpenSignIn: () => void;
  onOpenOrders: () => void;
}

export const NotificationsDrawer: React.FC<NotificationsDrawerProps> = ({
  open,
  onClose,
  orders,
  rxRequests,
  signedIn,
  onOpenSignIn,
  onOpenOrders,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-start sm:justify-end bg-slate-900/40 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Order notifications"
        className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-emerald-100 shadow-2xl max-h-[82vh] flex flex-col overflow-hidden sm:mt-12"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-700" />
            <h2 className="text-base font-bold text-slate-900">Notifications</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close notifications"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {!signedIn ? (
            <div className="rounded-2xl bg-emerald-50/60 border border-emerald-100 p-5 text-center space-y-3">
              <p className="text-xs text-slate-600">
                Sign in to receive live order status and prescription callback updates.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSignIn();
                }}
                className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                Sign In
              </button>
            </div>
          ) : orders.length === 0 && rxRequests.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <Bell className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">No notifications yet</p>
              <p className="text-xs text-slate-500">
                Updates for your orders and uploaded prescriptions will appear here.
              </p>
            </div>
          ) : (
            <>
              {rxRequests.map((req) => (
                <div
                  key={req.id}
                  className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3.5 flex items-start gap-3"
                >
                  <div className="w-8 h-8 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <FileText className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900">
                      Prescription Callback ·{' '}
                      {req.status === 'pending_callback'
                        ? 'Pharmacist review pending'
                        : req.status.replace(/_/g, ' ')}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5">
                      Callback to {req.customerPhone}
                      {req.notes ? ` · ${req.notes}` : ''}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      {formatTimestamp(req.createdAt)}
                    </div>
                  </div>
                </div>
              ))}

              {orders.map((order) => (
                <button
                  key={order.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenOrders();
                  }}
                  className="w-full text-left rounded-xl border border-slate-200 bg-white hover:border-emerald-300 p-3.5 flex items-start gap-3 transition-colors"
                >
                  <div className="w-8 h-8 rounded-lg bg-slate-100 text-emerald-700 flex items-center justify-center shrink-0">
                    <Package className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-900">
                      Order {order.orderNumber} · {String(order.status || 'placed').replace(/_/g, ' ')}
                    </div>
                    <div className="text-[11px] text-slate-600 mt-0.5 line-clamp-1">
                      {order.statusHistory?.[order.statusHistory.length - 1]?.note ||
                        `${order.items.length} item(s)`}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      {formatTimestamp(order.updatedAt || order.createdAt)}
                    </div>
                  </div>
                </button>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

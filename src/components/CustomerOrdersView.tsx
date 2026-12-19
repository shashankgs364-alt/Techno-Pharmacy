import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  MapPin,
  Package,
  RefreshCw,
} from 'lucide-react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { AuthPanel } from './AuthPanel';
import { OrderDeliveryTracker } from './OrderDeliveryTracker';
import { PrescriptionPreviewModal } from './PrescriptionPreviewModal';
import {
  DEFAULT_ROBOT_UNLOCK_PASSWORD,
  formatCurrency,
  formatFullAddress,
  formatTimestamp,
  isOrderDeliveredStatus,
  normalizeOrderStatus,
  type Order,
} from '../types';

interface CustomerOrdersViewProps {
  justPlacedOrderNumber?: string | null;
  onDismissBanner?: () => void;
  onBrowseShop: () => void;
}

function statusDisplayLabel(rawStatus: unknown): string {
  switch (normalizeOrderStatus(rawStatus)) {
    case 'placed':
      return 'Order Placed';
    case 'prescription_verified':
      return 'Prescription Verified';
    case 'rejected':
      return 'Prescription Rejected';
    case 'packed':
      return 'Packed & Ready for Rider';
    case 'out_for_delivery':
      return 'Out for Delivery';
    case 'delivered':
      return 'Delivered (COD Paid)';
    case 'cancelled':
      return 'Cancelled';
  }
}

export const CustomerOrdersView: React.FC<CustomerOrdersViewProps> = ({
  justPlacedOrderNumber,
  onDismissBanner,
  onBrowseShop,
}) => {
  const { user, authReady } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [confirmCancelOrder, setConfirmCancelOrder] = useState<Order | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [previewRxUrl, setPreviewRxUrl] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const uid = user?.uid;

  const hasActiveDeliveries = useMemo(
    () =>
      orders.some((o) => {
        const s = normalizeOrderStatus(o.status);
        return s === 'placed' || s === 'prescription_verified' || s === 'packed' || s === 'out_for_delivery';
      }),
    [orders]
  );

  useEffect(() => {
    if (!hasActiveDeliveries) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [hasActiveDeliveries]);

  useEffect(() => {
    if (!authReady) return;
    if (!uid) {
      setOrders([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setOrdersError(null);
    const path = 'orders';
    const q = query(
      collection(db, path),
      where('customerId', '==', uid),
      limit(50)
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as Order), id: d.id }));
        list.sort((a, b) => {
          const tA = (a.createdAt as { seconds?: number })?.seconds || 0;
          const tB = (b.createdAt as { seconds?: number })?.seconds || 0;
          return tB - tA;
        });
        setOrders(list);
        setOrdersError(null);
        setLoading(false);
      },
      (error) => {
        console.error('Orders listener failed:', error);
        setOrdersError(
          error instanceof Error ? error.message : 'Unable to load your orders.'
        );
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [authReady, uid, reloadTick]);

  const handleCancelOrder = async (order: Order) => {
    if (!uid) return;
    setActionError(null);
    setCancellingId(order.id);
    try {
      await runTransaction(db, async (tx) => {
        const orderRef = doc(db, 'orders', order.id);
        const orderSnap = await tx.get(orderRef);
        if (!orderSnap.exists()) {
          throw new Error('Order could not be found.');
        }
        const liveOrder = orderSnap.data() as Order;
        if (liveOrder.customerId !== uid) {
          throw new Error('Only the customer who placed this order can cancel it.');
        }
        const liveStatus = normalizeOrderStatus(liveOrder.status);
        if (liveStatus !== 'placed' && liveStatus !== 'prescription_verified') {
          throw new Error('Orders can only be cancelled before packing begins.');
        }

        const items = Array.isArray(liveOrder.items) ? liveOrder.items : [];
        const productSnaps = await Promise.all(
          items.map((item) => tx.get(doc(db, 'products', item.productId)))
        );

        const nextHistory = Array.isArray(liveOrder.statusHistory)
          ? [...liveOrder.statusHistory]
          : [];
        if (nextHistory.length < 10) {
          nextHistory.push({
            status: 'cancelled',
            at: new Date().toISOString(),
            byRole: 'customer',
            note: 'Cancelled by customer prior to packing',
          });
        }

        tx.update(orderRef, {
          status: 'cancelled',
          statusHistory: nextHistory,
          updatedAt: serverTimestamp(),
        });

        for (let i = 0; i < items.length; i++) {
          const pSnap = productSnaps[i];
          if (pSnap.exists()) {
            const currentStock = Number(pSnap.data().stock) || 0;
            tx.update(doc(db, 'products', items[i].productId), {
              stock: currentStock + Number(items[i].quantity || 0),
              lastOrderId: order.id,
              updatedAt: serverTimestamp(),
            });
          }
        }
      });
      setConfirmCancelOrder(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Cancellation failed');
    } finally {
      setCancellingId(null);
    }
  };

  if (!user) {
    return (
      <div className="max-w-md mx-auto my-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-6">
          <AuthPanel
            title="Sign in to view your orders"
            subtitle="Track live prescription verification, packing, rider dispatch, and past Cash on Delivery receipts."
          />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Your Orders</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Live tracking updates automatically · Cancel anytime before packing
          </p>
        </div>
      </div>

      {justPlacedOrderNumber && (
        <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
            <div className="text-sm text-emerald-950">
              <div>
                <strong>Order {justPlacedOrderNumber} placed!</strong> Cash on Delivery confirmed.
              </div>
              <div className="text-xs text-emerald-900 mt-0.5">
                Robot Unlock Password: <strong className="font-mono-num tracking-widest">{DEFAULT_ROBOT_UNLOCK_PASSWORD}</strong> — Enter this PIN on the delivery robot keypad to unlock your medicine compartment.
              </div>
            </div>
          </div>
          {onDismissBanner && (
            <button
              type="button"
              onClick={onDismissBanner}
              className="text-xs font-semibold text-emerald-800 hover:underline shrink-0"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {actionError && (
        <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm text-red-800">
          {actionError}
        </div>
      )}

      {ordersError && (
        <div
          role="alert"
          className="rounded-2xl bg-red-50 border border-red-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-sm text-red-900">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">Unable to load orders</div>
              <div className="text-xs text-red-800 mt-0.5">{ordersError}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReloadTick((t) => t + 1)}
            className="min-h-[38px] px-3.5 rounded-xl bg-white border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-100/60 inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-44 rounded-2xl border border-slate-200 bg-slate-50 animate-pulse" />
          ))}
        </div>
      ) : ordersError && orders.length === 0 ? null : orders.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 p-10 text-center">
          <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 text-emerald-600 flex items-center justify-center mx-auto mb-3">
            <Package className="w-6 h-6" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">No orders placed yet</h2>
          <p className="mt-1 text-sm text-slate-600">
            Your live deliveries and completed Cash on Delivery orders will appear here.
          </p>
          <button
            type="button"
            onClick={onBrowseShop}
            className="mt-4 min-h-[48px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
          >
            Browse Storefront
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {orders.map((order, orderIndex) => {
            const normalizedStatus = normalizeOrderStatus(order.status);
            const canCancel =
              normalizedStatus === 'placed' || normalizedStatus === 'prescription_verified';
            const isTerminalNegative =
              normalizedStatus === 'cancelled' || normalizedStatus === 'rejected';
            const isActiveOrder =
              !isTerminalNegative && !isOrderDeliveredStatus(order.status);

            return (
              <article
                key={order.id}
                className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3.5">
                  <div>
                    <div className="flex items-center flex-wrap gap-x-2 text-xs text-slate-500">
                      <span className="font-mono-num font-bold text-slate-900">{order.orderNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimestamp(order.createdAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>Cash on Delivery</span>
                    </div>
                    <div
                      className={`mt-1 text-sm font-bold ${
                        isTerminalNegative
                          ? 'text-red-700'
                          : isOrderDeliveredStatus(order.status)
                            ? 'text-emerald-700'
                            : 'text-slate-900'
                      }`}
                    >
                      {statusDisplayLabel(order.status)}
                    </div>
                  </div>

                  <div className="text-left sm:text-right">
                    <div className="text-lg font-bold text-slate-900 font-mono-num">
                      {formatCurrency(order.totalAmount)}
                    </div>
                    <div className="text-xs text-slate-500">
                      {order.items.reduce((acc, i) => acc + i.quantity, 0)} unit(s)
                    </div>
                  </div>
                </div>

                <OrderDeliveryTracker
                  order={order}
                  nowMs={nowMs}
                  defaultExpanded={orderIndex === 0 && isActiveOrder}
                />

                {/* Items list */}
                <div className="space-y-2 text-sm">
                  {order.items.map((item) => (
                    <div key={item.productId} className="flex items-center justify-between gap-2 text-slate-700">
                      <span className="truncate">
                        {item.quantity}x {item.name}
                        {item.requiresPrescription ? ' (Rx)' : ''}
                      </span>
                      <span className="font-mono-num text-slate-900 shrink-0">
                        {formatCurrency(item.price * item.quantity)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* Footer Actions */}
                <div className="pt-2 flex flex-wrap items-start justify-between gap-3 border-t border-slate-100">
                  <div className="text-xs text-slate-600 space-y-0.5 max-w-md">
                    <div className="flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-slate-800">{order.deliveryAddress.fullName}</strong>
                        {' · '}
                        <span className="font-mono-num">
                          {order.deliveryAddress.phone || order.customerPhone}
                        </span>
                        <br />
                        {formatFullAddress(order.deliveryAddress)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {(order.prescriptionImage || order.prescriptionImageUrl || order.prescriptionUrl) && (
                      <button
                        type="button"
                        onClick={() =>
                          setPreviewRxUrl(
                            order.prescriptionImage ||
                              order.prescriptionImageUrl ||
                              order.prescriptionUrl
                          )
                        }
                        className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                      >
                        <FileText className="w-3.5 h-3.5 text-emerald-600" />
                        View Rx
                      </button>
                    )}

                    {canCancel && (
                      <button
                        type="button"
                        onClick={() => setConfirmCancelOrder(order)}
                        className="min-h-[40px] px-4 rounded-xl border border-red-200 text-xs font-semibold text-red-600 hover:bg-red-50 transition-colors"
                      >
                        Cancel Order
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Cancel confirmation dialog */}
      {confirmCancelOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
          onClick={() => setConfirmCancelOrder(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white border border-slate-200 p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-bold text-slate-900">Cancel order {confirmCancelOrder.orderNumber}?</h3>
            <p className="mt-2 text-sm text-slate-600">
              Your order has not been packed yet. Cancelling will release the reserved stock back to the pharmacy.
            </p>
            <div className="mt-5 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setConfirmCancelOrder(null)}
                className="flex-1 min-h-[44px] rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={cancellingId === confirmCancelOrder.id}
                onClick={() => void handleCancelOrder(confirmCancelOrder)}
                className="flex-1 min-h-[44px] rounded-xl bg-red-600 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
              >
                {cancellingId === confirmCancelOrder.id ? 'Cancelling...' : 'Confirm Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      <PrescriptionPreviewModal url={previewRxUrl} onClose={() => setPreviewRxUrl(null)} />
    </div>
  );
};

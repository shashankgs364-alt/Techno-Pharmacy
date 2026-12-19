import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  ChevronDown,
  Loader2,
  MapPin,
  Menu as MenuIcon,
  Pill,
  Search,
  ShoppingBag,
  User as UserIcon,
  X,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { useAuth } from './context/AuthContext';
import { HomeScreen } from './components/HomeScreen';
import { CustomerCatalog } from './components/CustomerCatalog';
import { CartCheckoutView } from './components/CartCheckoutView';
import { CustomerOrdersView } from './components/CustomerOrdersView';
import { AccountView } from './components/AccountView';
import { AuthModal } from './components/AuthPanel';
import { ProfileSetupScreen } from './components/ProfileSetupScreen';
import { MenuDrawer } from './components/MenuDrawer';
import { NotificationsDrawer } from './components/NotificationsDrawer';
import { TechnoLogo } from './components/TechnoLogo';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import {
  type CartItem,
  type FirestoreCartItem,
  MAX_UNIQUE_ORDER_ITEMS,
  type Order,
  type PrescriptionRequest,
  type Product,
  type ProductCategory,
} from './types';

type CustomerTab = 'shop' | 'cart' | 'orders' | 'account';

const CART_STORAGE_KEY = 'techno_pharmacy_cart_v2';
const VALID_DOC_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const ALLOWED_CART_KEYS = new Set([
  'id',
  'userId',
  'productId',
  'name',
  'category',
  'price',
  'mrp',
  'stock',
  'requiresPrescription',
  'imageUrl',
  'quantity',
  'createdAt',
  'updatedAt',
]);

function buildCartMutablePayload(product: Product, quantity: number) {
  const safePrice = Math.max(0.01, Math.min(100000, Number(product.price) || 0.01));
  const safeMrp =
    typeof product.mrp === 'number' && Number.isFinite(product.mrp)
      ? Math.max(0, Math.min(100000, product.mrp))
      : safePrice;
  const safeStock = Math.max(
    0,
    Math.min(100000, Math.floor(Number(product.stock ?? 0) || 0))
  );
  const safeQuantity = Math.max(1, Math.min(50, Math.floor(Number(quantity) || 1)));
  return {
    name: (product.name || 'Product').trim().slice(0, 200) || 'Product',
    category: String(product.category || 'Medicines').slice(0, 80),
    price: safePrice,
    mrp: safeMrp,
    stock: safeStock,
    requiresPrescription: Boolean(product.requiresPrescription),
    imageUrl: typeof product.imageUrl === 'string' ? product.imageUrl.slice(0, 500) : '',
    quantity: safeQuantity,
  };
}

function hasValidImmutableCartDoc(
  data: Record<string, unknown> | undefined,
  uid: string,
  productId: string
): boolean {
  if (!data) return false;
  if (data.id !== productId || data.userId !== uid || data.productId !== productId) {
    return false;
  }
  if (!data.createdAt) return false;
  return Object.keys(data).every((key) => ALLOWED_CART_KEYS.has(key));
}

export default function App() {
  const {
    user,
    authReady,
    userProfile,
    profileLoading,
    addressesLoading,
    defaultAddress,
    isProfileComplete,
    authError,
    signingIn,
    clearAuthError,
    retryProfileSync,
  } = useAuth();

  const checkingProfile = Boolean(user && (profileLoading || addressesLoading));
  const needsProfileSetup = Boolean(user && !checkingProfile && !isProfileComplete);

  const [customerTab, setCustomerTab] = useState<CustomerTab>('shop');
  const [catalogMode, setCatalogMode] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedBrand, setSelectedBrand] = useState('');
  const [offersOnly, setOffersOnly] = useState(false);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [accountSignInNotice, setAccountSignInNotice] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const [justPlacedOrderNumber, setJustPlacedOrderNumber] = useState<string | null>(null);
  const [cartNotice, setCartNotice] = useState<string | null>(null);
  const [cartError, setCartError] = useState<string | null>(null);
  const [cartSyncTick, setCartSyncTick] = useState(0);

  const [liveOrders, setLiveOrders] = useState<Order[]>([]);
  const [liveRxRequests, setLiveRxRequests] = useState<PrescriptionRequest[]>([]);

  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(CART_STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CartItem[];
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (entry) =>
          entry &&
          entry.product &&
          typeof entry.product.id === 'string' &&
          typeof entry.quantity === 'number' &&
          entry.quantity > 0
      );
    } catch {
      return [];
    }
  });

  const cartItemsRef = useRef<CartItem[]>(cartItems);
  cartItemsRef.current = cartItems;
  const syncedGuestUidRef = useRef<string | null>(null);
  const firestoreCartIdsRef = useRef<Set<string>>(new Set());

  // Persist guest cart in localStorage when signed out
  useEffect(() => {
    if (user?.uid) return;
    try {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartItems));
    } catch {
      // ignore storage quota failures
    }
  }, [cartItems, user?.uid]);

  // Keep customer app strictly on root route
  useEffect(() => {
    const normalizePath = () => {
      if (window.location.pathname !== '/') {
        window.history.replaceState({}, '', '/');
      }
    };
    normalizePath();
    window.addEventListener('popstate', normalizePath);
    return () => window.removeEventListener('popstate', normalizePath);
  }, []);

  // Listen to real notifications (orders + prescription callback requests) for signed-in user
  useEffect(() => {
    if (!authReady || !user?.uid) {
      setLiveOrders([]);
      setLiveRxRequests([]);
      return;
    }

    const uid = user.uid;
    const unsubOrders = onSnapshot(
      query(collection(db, 'orders'), where('customerId', '==', uid), limit(10)),
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as Order), id: d.id }));
        list.sort((a, b) => {
          const tA = (a.updatedAt as { seconds?: number })?.seconds || 0;
          const tB = (b.updatedAt as { seconds?: number })?.seconds || 0;
          return tB - tA;
        });
        setLiveOrders(list);
      },
      () => {
        setLiveOrders([]);
      }
    );

    const unsubRx = onSnapshot(
      query(collection(db, 'prescriptionRequests'), where('userId', '==', uid), limit(10)),
      (snap) => {
        const list = snap.docs.map((d) => ({
          ...(d.data() as PrescriptionRequest),
          id: d.id,
        }));
        list.sort((a, b) => {
          const tA = (a.createdAt as { seconds?: number })?.seconds || 0;
          const tB = (b.createdAt as { seconds?: number })?.seconds || 0;
          return tB - tA;
        });
        setLiveRxRequests(list);
      },
      () => {
        setLiveRxRequests([]);
      }
    );

    return () => {
      unsubOrders();
      unsubRx();
    };
  }, [authReady, user?.uid]);

  // Sync signed-in customer's cart items with Firestore: users/{uid}/cart/{productId}
  useEffect(() => {
    if (!authReady) return;
    if (!user?.uid) {
      syncedGuestUidRef.current = null;
      firestoreCartIdsRef.current = new Set();
      return;
    }

    const uid = user.uid;
    const cartCol = collection(db, 'users', uid, 'cart');

    const unsubCart = onSnapshot(
      query(cartCol, limit(20)),
      (snap) => {
        const remoteIds = new Set<string>();
        const prevMap = new Map(cartItemsRef.current.map((c) => [c.product.id, c.product]));

        const remoteItems: CartItem[] = snap.docs
          .map((d) => {
            const data = d.data() as FirestoreCartItem;
            const pid = data.productId || d.id;
            remoteIds.add(pid);
            const existingProd = prevMap.get(pid);
            const product: Product = {
              ...(existingProd || {}),
              id: pid,
              name: data.name || existingProd?.name || 'Product',
              category: ((data.category || existingProd?.category || 'Medicines') as ProductCategory),
              description: existingProd?.description || '',
              price: Number(data.price) || existingProd?.price || 0,
              mrp: typeof data.mrp === 'number' ? data.mrp : existingProd?.mrp,
              stock:
                typeof data.stock === 'number'
                  ? data.stock
                  : existingProd?.stock ?? 50,
              requiresPrescription: Boolean(data.requiresPrescription),
              imageUrl: typeof data.imageUrl === 'string' ? data.imageUrl : existingProd?.imageUrl || '',
              active: true,
            };
            return {
              product,
              quantity: Math.max(1, Math.min(50, Math.floor(Number(data.quantity) || 1))),
            };
          })
          .slice(0, MAX_UNIQUE_ORDER_ITEMS);

        firestoreCartIdsRef.current = remoteIds;
        setCartItems(remoteItems);
        setCartError(null);

        // Once per sign-in, migrate any guest localStorage items into users/{uid}/cart
        if (syncedGuestUidRef.current !== uid) {
          syncedGuestUidRef.current = uid;
          let guestItems: CartItem[] = [];
          try {
            const raw = localStorage.getItem(CART_STORAGE_KEY);
            if (raw) {
              const parsed = JSON.parse(raw) as CartItem[];
              if (Array.isArray(parsed)) {
                guestItems = parsed.filter(
                  (entry) =>
                    entry?.product?.id &&
                    VALID_DOC_ID_RE.test(entry.product.id) &&
                    typeof entry.quantity === 'number' &&
                    entry.quantity > 0 &&
                    (entry.product.stock ?? 1) > 0
                );
              }
            }
          } catch {
            guestItems = [];
          }

          if (guestItems.length > 0) {
            const availableSlots = Math.max(0, MAX_UNIQUE_ORDER_ITEMS - remoteItems.length);
            const toMerge = guestItems
              .filter((g) => !remoteIds.has(g.product.id))
              .slice(0, availableSlots);

            if (toMerge.length > 0) {
              const batch = writeBatch(db);
              for (const entry of toMerge) {
                const payload = buildCartMutablePayload(entry.product, entry.quantity);
                batch.set(doc(db, 'users', uid, 'cart', entry.product.id), {
                  id: entry.product.id,
                  userId: uid,
                  productId: entry.product.id,
                  ...payload,
                  createdAt: serverTimestamp(),
                  updatedAt: serverTimestamp(),
                });
              }
              void batch
                .commit()
                .then(() => {
                  try {
                    localStorage.removeItem(CART_STORAGE_KEY);
                  } catch {
                    // ignore
                  }
                })
                .catch((err) => {
                  console.error('Guest cart merge failed:', err);
                  setCartError(
                    err instanceof Error
                      ? `Could not sync your cart items: ${err.message}`
                      : 'Could not sync your cart items to your account.'
                  );
                });
            } else {
              try {
                localStorage.removeItem(CART_STORAGE_KEY);
              } catch {
                // ignore
              }
            }
          }
        }
      },
      (err) => {
        console.error('Firestore cart listener error:', err);
        setCartError(
          err instanceof Error
            ? `Unable to load your saved cart: ${err.message}`
            : 'Unable to load your saved cart.'
        );
      }
    );

    return unsubCart;
  }, [authReady, user?.uid, cartSyncTick]);

  // Refresh cart items from Firestore when entering Cart
  useEffect(() => {
    if (!authReady || customerTab !== 'cart') return;
    const ids = cartItemsRef.current.map((i) => i.product.id).slice(0, MAX_UNIQUE_ORDER_ITEMS);
    if (ids.length === 0) return;

    let cancelled = false;
    void (async () => {
      try {
        const snap = await getDocs(
          query(collection(db, 'products'), where(documentId(), 'in', ids), where('active', '==', true))
        );
        if (cancelled) return;
        const freshMap = new Map<string, Product>(
          snap.docs.map((d) => [d.id, { ...(d.data() as Product), id: d.id }])
        );
        setCartItems((prev) =>
          prev
            .map((entry) => {
              const latest = freshMap.get(entry.product.id);
              if (!latest || !latest.active || latest.stock <= 0) return null;
              return {
                product: latest,
                quantity: Math.min(entry.quantity, latest.stock),
              };
            })
            .filter((x): x is CartItem => x !== null)
        );
      } catch {
        // Keep existing cart snapshot if offline
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, customerTab]);

  const navigateTab = useCallback((nextTab: CustomerTab) => {
    if (window.location.pathname !== '/') {
      window.history.pushState({}, '', '/');
    }
    setCustomerTab(nextTab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const resetToHome = useCallback(() => {
    setCustomerTab('shop');
    setCatalogMode(false);
    setSearchQuery('');
    setSelectedCategory('All');
    setSelectedBrand('');
    setOffersOnly(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openFilteredCatalog = useCallback(
    (opts?: { category?: string; brand?: string; offersOnly?: boolean }) => {
      setCustomerTab('shop');
      setCatalogMode(true);
      setSelectedCategory(opts?.category || 'All');
      setSelectedBrand(opts?.brand || '');
      setOffersOnly(Boolean(opts?.offersOnly));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const totalCartUnits = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );

  const activeNotificationCount = useMemo(() => {
    const activeOrders = liveOrders.filter(
      (o) => !['delivered', 'cancelled', 'rejected'].includes(o.status)
    ).length;
    const pendingRx = liveRxRequests.filter((r) => r.status === 'pending_callback').length;
    return activeOrders + pendingRx;
  }, [liveOrders, liveRxRequests]);

  const handleAddToCart = useCallback(
    (product: Product, qty = 1) => {
      setCartNotice(null);
      setCartError(null);

      if (product.stock <= 0) {
        setCartError(`"${product.name}" is currently out of stock.`);
        return;
      }

      const prev = cartItemsRef.current;
      const existing = prev.find((i) => i.product.id === product.id);
      if (!existing && prev.length >= MAX_UNIQUE_ORDER_ITEMS) {
        setCartNotice(`Maximum ${MAX_UNIQUE_ORDER_ITEMS} unique items per order.`);
        return;
      }

      const maxAvail = Math.max(1, Math.min(50, Math.floor(Number(product.stock) || 1)));
      const targetQty = existing
        ? Math.max(1, Math.min(maxAvail, existing.quantity + Math.max(1, Math.floor(qty))))
        : Math.max(1, Math.min(maxAvail, Math.floor(qty)));

      const nextCart = existing
        ? prev.map((i) =>
            i.product.id === product.id ? { product, quantity: targetQty } : i
          )
        : [...prev, { product, quantity: targetQty }];

      setCartItems(nextCart);

      const uid = user?.uid;
      if (!uid) return;

      if (!VALID_DOC_ID_RE.test(product.id)) {
        setCartItems(prev);
        setCartError(`Unable to add "${product.name}": invalid product identifier.`);
        return;
      }

      const cartDocRef = doc(db, 'users', uid, 'cart', product.id);
      const mutableFields = {
        ...buildCartMutablePayload(product, targetQty),
        updatedAt: serverTimestamp(),
      };
      const fullCreateDoc = {
        id: product.id,
        userId: uid,
        productId: product.id,
        ...mutableFields,
        createdAt: serverTimestamp(),
      };

      void (async () => {
        try {
          if (firestoreCartIdsRef.current.has(product.id)) {
            await updateDoc(cartDocRef, mutableFields);
          } else {
            const snap = await getDoc(cartDocRef);
            if (snap.exists()) {
              if (hasValidImmutableCartDoc(snap.data() as Record<string, unknown>, uid, product.id)) {
                await updateDoc(cartDocRef, mutableFields);
              } else {
                await deleteDoc(cartDocRef);
                await setDoc(cartDocRef, fullCreateDoc);
              }
            } else {
              await setDoc(cartDocRef, fullCreateDoc);
            }
          }
          firestoreCartIdsRef.current.add(product.id);
        } catch (err) {
          console.error('Failed to save cart item to Firestore:', err);
          setCartItems(prev);
          setCartError(
            err instanceof Error
              ? `Could not add item to cart: ${err.message}`
              : 'Could not save item to your cart. Please try again.'
          );
        }
      })();
    },
    [user?.uid]
  );

  const handleUpdateCartQty = useCallback(
    (productId: string, qty: number) => {
      setCartError(null);
      const prev = cartItemsRef.current;
      const target = prev.find((i) => i.product.id === productId);
      if (!target) return;

      const maxAvail = Math.max(1, Math.min(50, Math.floor(Number(target.product.stock) || 50)));
      const safeQty = qty <= 0 ? 0 : Math.max(1, Math.min(maxAvail, Math.floor(qty)));

      const nextCart =
        safeQty <= 0
          ? prev.filter((i) => i.product.id !== productId)
          : prev.map((i) =>
              i.product.id === productId ? { ...i, quantity: safeQty } : i
            );

      setCartItems(nextCart);

      const uid = user?.uid;
      if (!uid) return;

      const cartDocRef = doc(db, 'users', uid, 'cart', productId);
      void (async () => {
        try {
          if (safeQty <= 0) {
            await deleteDoc(cartDocRef);
            firestoreCartIdsRef.current.delete(productId);
          } else {
            const mutableFields = {
              ...buildCartMutablePayload(target.product, safeQty),
              updatedAt: serverTimestamp(),
            };
            const snap = await getDoc(cartDocRef);
            if (snap.exists()) {
              if (hasValidImmutableCartDoc(snap.data() as Record<string, unknown>, uid, productId)) {
                await updateDoc(cartDocRef, mutableFields);
              } else {
                await deleteDoc(cartDocRef);
                await setDoc(cartDocRef, {
                  id: productId,
                  userId: uid,
                  productId,
                  ...mutableFields,
                  createdAt: serverTimestamp(),
                });
              }
            } else {
              await setDoc(cartDocRef, {
                id: productId,
                userId: uid,
                productId,
                ...mutableFields,
                createdAt: serverTimestamp(),
              });
            }
            firestoreCartIdsRef.current.add(productId);
          }
        } catch (err) {
          console.error('Failed to update cart quantity in Firestore:', err);
          setCartItems(prev);
          setCartError(
            err instanceof Error
              ? `Could not update cart quantity: ${err.message}`
              : 'Could not update cart quantity. Please try again.'
          );
        }
      })();
    },
    [user?.uid]
  );

  const handleRemoveCartItem = useCallback(
    (productId: string) => {
      setCartError(null);
      const prev = cartItemsRef.current;
      setCartItems(prev.filter((i) => i.product.id !== productId));

      const uid = user?.uid;
      if (!uid) return;

      void deleteDoc(doc(db, 'users', uid, 'cart', productId))
        .then(() => {
          firestoreCartIdsRef.current.delete(productId);
        })
        .catch((err) => {
          console.error('Failed to remove cart item from Firestore:', err);
          setCartItems(prev);
          setCartError(
            err instanceof Error
              ? `Could not remove item from cart: ${err.message}`
              : 'Could not remove item from cart.'
          );
        });
    },
    [user?.uid]
  );

  const handleClearCart = useCallback(() => {
    setCartError(null);
    const prev = cartItemsRef.current;
    setCartItems([]);

    const uid = user?.uid;
    if (!uid) {
      try {
        localStorage.removeItem(CART_STORAGE_KEY);
      } catch {
        // ignore
      }
      return;
    }

    const idsToDelete = Array.from(
      new Set([...firestoreCartIdsRef.current, ...prev.map((i) => i.product.id)])
    );
    if (idsToDelete.length === 0) return;

    const batch = writeBatch(db);
    for (const id of idsToDelete) {
      batch.delete(doc(db, 'users', uid, 'cart', id));
    }
    void batch
      .commit()
      .then(() => {
        firestoreCartIdsRef.current.clear();
      })
      .catch((err) => {
        console.error('Failed to clear Firestore cart:', err);
        setCartError(
          err instanceof Error
            ? `Could not clear saved cart: ${err.message}`
            : 'Could not clear saved cart.'
        );
      });
  }, [user?.uid]);

  const handleOrderPlaced = useCallback((orderNumber: string) => {
    setJustPlacedOrderNumber(orderNumber);
    setCustomerTab('orders');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const deliveryCityLabel = defaultAddress?.city?.trim() || '';
  const deliveryStreetSummary = [
    defaultAddress?.house,
    defaultAddress?.street,
    defaultAddress?.area,
  ]
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean)
    .join(', ');

  const showingCatalog =
    customerTab === 'shop' &&
    (catalogMode ||
      searchQuery.trim().length > 0 ||
      selectedCategory !== 'All' ||
      selectedBrand.trim().length > 0 ||
      offersOnly);

  return (
    <div className="min-h-screen bg-white text-slate-900 flex flex-col">
      {/* Sticky Top Bar (White & Green Techno Pharmacy Header + Delivery Location + Bell + Cart + Search) */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-emerald-100">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-2.5 pb-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2 sm:gap-4">
            {/* Brand + Saved Delivery Location */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <button
                type="button"
                onClick={resetToHome}
                className="shrink-0 focus:outline-none"
                aria-label="Techno Pharmacy Home"
              >
                <TechnoLogo size="sm" showText />
              </button>

              {!needsProfileSetup && (
                <button
                  type="button"
                  onClick={() => (user ? navigateTab('account') : setAuthModalOpen(true))}
                  className="hidden sm:inline-flex items-center gap-1.5 min-w-0 max-w-[260px] rounded-xl bg-emerald-50/70 hover:bg-emerald-50 border border-emerald-100 px-2.5 py-1.5 text-left transition-colors"
                >
                  <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span className="truncate text-xs text-slate-700">
                    {deliveryCityLabel ? (
                      <>
                        <strong className="text-emerald-950">{deliveryCityLabel}</strong>
                        {deliveryStreetSummary ? ` · ${deliveryStreetSummary}` : ''}
                      </>
                    ) : user ? (
                      'Set delivery address'
                    ) : (
                      'Sign in for delivery address'
                    )}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                </button>
              )}
            </div>

            {/* Desktop Nav Links */}
            {!needsProfileSetup && (
              <nav className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-600 shrink-0">
                <button
                  type="button"
                  onClick={resetToHome}
                  className={`py-1 whitespace-nowrap transition-colors ${
                    customerTab === 'shop'
                      ? 'text-emerald-700 font-semibold underline underline-offset-8 decoration-2'
                      : 'hover:text-slate-900'
                  }`}
                >
                  Pharmacy
                </button>
                <button
                  type="button"
                  onClick={() => navigateTab('orders')}
                  className={`py-1 whitespace-nowrap transition-colors ${
                    customerTab === 'orders'
                      ? 'text-emerald-700 font-semibold underline underline-offset-8 decoration-2'
                      : 'hover:text-slate-900'
                  }`}
                >
                  Orders
                </button>
                <button
                  type="button"
                  onClick={() => navigateTab('account')}
                  className={`py-1 whitespace-nowrap transition-colors ${
                    customerTab === 'account'
                      ? 'text-emerald-700 font-semibold underline underline-offset-8 decoration-2'
                      : 'hover:text-slate-900'
                  }`}
                >
                  Account
                </button>
              </nav>
            )}

            {/* Right Actions: PWA Install + Notification Bell + Cart Icon */}
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <PWAInstallButton />

              {!needsProfileSetup && (
                <>
                  <button
                    type="button"
                    onClick={() => setNotificationsOpen(true)}
                    aria-label="Notifications"
                    className="relative min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/50 flex items-center justify-center text-slate-700 transition-colors"
                  >
                    <Bell className="w-4 h-4 text-emerald-700" />
                    {activeNotificationCount > 0 && (
                      <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold font-mono-num flex items-center justify-center">
                        {activeNotificationCount}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => navigateTab('cart')}
                    aria-label={`Shopping cart (${totalCartUnits} items)`}
                    className="relative min-h-[40px] px-2.5 sm:px-3 rounded-xl border border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/50 flex items-center justify-center gap-1.5 text-slate-800 transition-colors"
                  >
                    <ShoppingBag className="w-4 h-4 text-emerald-700" />
                    <span className="hidden sm:inline text-xs font-semibold">Cart</span>
                    {totalCartUnits > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-emerald-600 text-white text-[10px] font-bold font-mono-num flex items-center justify-center">
                        {totalCartUnits}
                      </span>
                    )}
                  </button>
                </>
              )}

              {!user && (
                <button
                  type="button"
                  disabled={signingIn}
                  onClick={() => setAuthModalOpen(true)}
                  className="hidden sm:inline-flex items-center min-h-[40px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                >
                  {signingIn ? 'Signing in...' : 'Sign In'}
                </button>
              )}
            </div>
          </div>

          {/* Mobile compact saved city + address row */}
          {!needsProfileSetup && customerTab === 'shop' && (
            <button
              type="button"
              onClick={() => (user ? navigateTab('account') : setAuthModalOpen(true))}
              className="sm:hidden w-full flex items-center gap-1.5 text-left text-xs text-slate-700 py-0.5"
            >
              <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
              <span className="truncate">
                {deliveryCityLabel ? (
                  <>
                    Deliver to <strong className="text-slate-900">{deliveryCityLabel}</strong>
                    {deliveryStreetSummary ? ` · ${deliveryStreetSummary}` : ''}
                  </>
                ) : user ? (
                  'Tap to set delivery address'
                ) : (
                  'Sign in to set delivery location'
                )}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-emerald-700 shrink-0 ml-auto" />
            </button>
          )}

          {/* Sticky Search Bar on Home / Pharmacy View */}
          {!needsProfileSetup && customerTab === 'shop' && (
            <div className="relative">
              <Search className="w-4 h-4 text-emerald-700 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  if (val.trim()) {
                    setCatalogMode(true);
                  }
                }}
                placeholder="Search medicines & health products"
                aria-label="Search medicines & health products"
                className="w-full min-h-[42px] pl-10 pr-10 rounded-xl bg-slate-50 border border-emerald-200/80 text-sm text-slate-900 placeholder:text-slate-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600 focus:border-emerald-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[34px] min-w-[34px] flex items-center justify-center text-slate-400 hover:text-slate-700"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Main Content Canvas */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-28 md:pb-12">
        {authError && (
          <div className="mb-4 rounded-xl bg-red-50 border border-red-200 p-3.5 flex items-center justify-between gap-3 text-xs font-medium text-red-800">
            <span>{authError}</span>
            <div className="flex items-center gap-3 shrink-0">
              {user && (
                <button
                  type="button"
                  onClick={retryProfileSync}
                  className="font-semibold underline"
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={clearAuthError}
                className="font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {cartError && (
          <div
            role="alert"
            className="mb-4 rounded-xl bg-red-50 border border-red-200 p-3.5 flex items-center justify-between gap-3 text-xs font-medium text-red-800"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{cartError}</span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {user && (
                <button
                  type="button"
                  onClick={() => {
                    setCartError(null);
                    setCartSyncTick((t) => t + 1);
                  }}
                  className="font-semibold underline"
                >
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={() => setCartError(null)}
                className="font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {cartNotice && (
          <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 p-3.5 flex items-center justify-between gap-3 text-xs font-medium text-amber-900">
            <span>{cartNotice}</span>
            <button
              type="button"
              onClick={() => setCartNotice(null)}
              className="font-semibold underline shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {checkingProfile ? (
          <div className="max-w-md mx-auto py-16 text-center space-y-3">
            <Loader2 className="w-7 h-7 animate-spin text-emerald-600 mx-auto" />
            <p className="text-sm font-medium text-slate-600">
              Loading your account and delivery profile...
            </p>
          </div>
        ) : needsProfileSetup ? (
          <ProfileSetupScreen />
        ) : customerTab === 'shop' ? (
          showingCatalog ? (
            <CustomerCatalog
              cart={cartItems}
              onAddToCart={handleAddToCart}
              onUpdateCartQty={handleUpdateCartQty}
              onOpenCart={() => navigateTab('cart')}
              searchQuery={searchQuery}
              onSearchQueryChange={setSearchQuery}
              selectedCategory={selectedCategory}
              onCategoryChange={setSelectedCategory}
              selectedBrand={selectedBrand}
              onBrandChange={setSelectedBrand}
              offersOnly={offersOnly}
              onOffersOnlyChange={setOffersOnly}
              onBackToHome={resetToHome}
            />
          ) : (
            <HomeScreen
              cart={cartItems}
              onAddToCart={handleAddToCart}
              onUpdateCartQty={handleUpdateCartQty}
              onSelectCategory={(cat) => openFilteredCatalog({ category: cat })}
              onSelectBrand={(brand) => openFilteredCatalog({ brand })}
              onViewAllProducts={(offers) => openFilteredCatalog({ offersOnly: offers })}
            />
          )
        ) : customerTab === 'cart' ? (
          <CartCheckoutView
            cart={cartItems}
            onUpdateQty={handleUpdateCartQty}
            onRemoveItem={handleRemoveCartItem}
            onClearCart={handleClearCart}
            onBackToShop={resetToHome}
            onOrderPlaced={handleOrderPlaced}
            onRequireProfileSetup={() => navigateTab('account')}
            onOpenSignIn={() => setAuthModalOpen(true)}
            onRequireSignIn={(message) => {
              setAccountSignInNotice(message);
              navigateTab('account');
            }}
          />
        ) : customerTab === 'orders' ? (
          <CustomerOrdersView
            justPlacedOrderNumber={justPlacedOrderNumber}
            onDismissBanner={() => setJustPlacedOrderNumber(null)}
            onBrowseShop={resetToHome}
          />
        ) : (
          <AccountView signInNotice={user ? null : accountSignInNotice} />
        )}
      </main>

      {/* Fixed Bottom Navigation Bar (Menu, Pharmacy, Account — Doctor & Diagnostics left out until ready) */}
      {!needsProfileSetup && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-emerald-100 pb-safe"
        >
          <div className="grid grid-cols-3 h-14">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className={`flex flex-col items-center justify-center gap-0.5 ${
                menuOpen ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              <MenuIcon className="w-5 h-5" />
              <span className="text-[11px] font-semibold">Menu</span>
            </button>

            <button
              type="button"
              onClick={resetToHome}
              className={`relative flex flex-col items-center justify-center gap-0.5 ${
                customerTab === 'shop' ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              <Pill className="w-5 h-5" />
              <span className="text-[11px] font-bold">Pharmacy</span>
              {customerTab === 'shop' && (
                <span className="w-5 h-0.5 rounded-full bg-emerald-600 mt-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={() => navigateTab('account')}
              className={`flex flex-col items-center justify-center gap-0.5 ${
                customerTab === 'account' ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              <UserIcon className="w-5 h-5" />
              <span className="text-[11px] font-semibold">Account</span>
            </button>
          </div>
        </nav>
      )}

      <MenuDrawer
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        totalCartUnits={totalCartUnits}
        onGoHome={resetToHome}
        onGoCart={() => navigateTab('cart')}
        onGoOrders={() => navigateTab('orders')}
        onGoAccount={() => navigateTab('account')}
        onSelectCategory={(cat) => openFilteredCatalog({ category: cat })}
        onOpenSignIn={() => setAuthModalOpen(true)}
      />

      <NotificationsDrawer
        open={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        orders={liveOrders}
        rxRequests={liveRxRequests}
        signedIn={Boolean(user)}
        onOpenSignIn={() => setAuthModalOpen(true)}
        onOpenOrders={() => navigateTab('orders')}
      />

      <AuthModal open={authModalOpen} onClose={() => setAuthModalOpen(false)} />
      {cartError && (
        <div
          role="alert"
          className="fixed bottom-16 md:bottom-6 left-4 right-4 sm:left-auto sm:right-6 sm:max-w-md z-50 rounded-xl bg-red-600 text-white shadow-lg p-3.5 flex items-start justify-between gap-3 text-xs font-medium"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{cartError}</span>
          </div>
          <button
            type="button"
            onClick={() => setCartError(null)}
            aria-label="Dismiss cart error"
            className="underline font-semibold shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}

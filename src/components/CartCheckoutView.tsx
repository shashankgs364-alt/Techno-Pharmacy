import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  FileUp,
  Loader2,
  MapPin,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { doc, getDoc, runTransaction, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, OperationType } from '../firebase';
import { compressPrescriptionImage } from '../lib/compressPrescriptionImage';
import { type AddressInput, useAuth } from '../context/AuthContext';
import { AddressFormFields, validateAddressInput } from './AddressFormFields';
import { ProductImage } from './ProductPlaceholder';
import {
  type CartItem,
  DEFAULT_ROBOT_UNLOCK_PASSWORD,
  type DeliveryAddress,
  formatCurrency,
  formatFullAddress,
  FREE_DELIVERY_THRESHOLD,
  isAddressComplete,
  MAX_UNIQUE_ORDER_ITEMS,
  STANDARD_DELIVERY_FEE,
} from '../types';

function roundCurrency(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function generateOrderId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ord_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
  }
  return `ord_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function buildOrderNumber(): string {
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `TP-${stamp}-${rand}`;
}

function generateDeliveryOtp(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return String(1000 + (buf[0] % 9000));
  }
  return String(Math.floor(1000 + Math.random() * 9000));
}

interface CartCheckoutViewProps {
  cart: CartItem[];
  onUpdateQty: (productId: string, qty: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearCart: () => void;
  onBackToShop: () => void;
  onOrderPlaced: (orderNumber: string) => void;
  onRequireProfileSetup: () => void;
  onOpenSignIn?: () => void;
  onRequireSignIn?: (message: string) => void;
}

function emptyNewAddress(defaultName: string, defaultPhone: string): AddressInput {
  return {
    label: 'Home',
    fullName: defaultName,
    phone: defaultPhone,
    house: '',
    street: '',
    area: '',
    city: '',
    state: '',
    pincode: '',
    notes: '',
    isDefault: false,
  };
}

export const CartCheckoutView: React.FC<CartCheckoutViewProps> = ({
  cart,
  onUpdateQty,
  onRemoveItem,
  onClearCart,
  onBackToShop,
  onOrderPlaced,
  onRequireProfileSetup,
  onOpenSignIn,
  onRequireSignIn,
}) => {
  const {
    user,
    userProfile,
    profileLoading,
    addresses,
    addressesLoading,
    defaultAddress,
    isProfileComplete,
    signInWithGoogle,
    saveAddress,
  } = useAuth();

  const [selectedAddressId, setSelectedAddressId] = useState<string>('');
  const [addingNewAddress, setAddingNewAddress] = useState(false);
  const [newAddressDraft, setNewAddressDraft] = useState<AddressInput>(() =>
    emptyNewAddress('', '')
  );
  const [makeNewDefault, setMakeNewDefault] = useState(false);
  const [savingNewAddress, setSavingNewAddress] = useState(false);
  const [addressFormError, setAddressFormError] = useState<string | null>(null);

  const [prescriptionImage, setPrescriptionImage] = useState('');
  const [prescriptionName, setPrescriptionName] = useState('');
  const [prescriptionBytes, setPrescriptionBytes] = useState(0);
  const [compressingRx, setCompressingRx] = useState(false);
  const [rxError, setRxError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (addresses.length === 0) {
      setSelectedAddressId('');
      return;
    }
    const currentValid = addresses.some((a) => a.id && a.id === selectedAddressId);
    if (!currentValid) {
      const preferred = defaultAddress?.id || addresses[0]?.id || '';
      setSelectedAddressId(preferred);
    }
  }, [addresses, defaultAddress, selectedAddressId]);

  const selectedAddress: DeliveryAddress | null = useMemo(() => {
    if (addresses.length > 0) {
      return addresses.find((a) => a.id === selectedAddressId) || defaultAddress || addresses[0];
    }
    return defaultAddress;
  }, [addresses, defaultAddress, selectedAddressId]);

  const subtotal = useMemo(
    () =>
      Math.round(
        (cart.reduce((sum, item) => sum + item.product.price * item.quantity, 0) + Number.EPSILON) *
          100
      ) / 100,
    [cart]
  );

  const deliveryFee =
    subtotal >= FREE_DELIVERY_THRESHOLD || subtotal === 0 ? 0 : STANDARD_DELIVERY_FEE;
  const totalAmount = Math.round((subtotal + deliveryFee + Number.EPSILON) * 100) / 100;
  const requiresPrescription = useMemo(
    () => cart.some((item) => item.product.requiresPrescription),
    [cart]
  );

  const handleOpenNewAddress = () => {
    setNewAddressDraft(
      emptyNewAddress(
        userProfile?.displayName || user?.displayName || '',
        userProfile?.phone || ''
      )
    );
    setMakeNewDefault(addresses.length === 0);
    setAddressFormError(null);
    setAddingNewAddress(true);
  };

  const handleSaveNewAddress = async () => {
    setAddressFormError(null);
    const validation = validateAddressInput(newAddressDraft);
    if (!validation.valid) {
      setAddressFormError(validation.error);
      return;
    }

    setSavingNewAddress(true);
    try {
      const saved = await saveAddress(validation.value, makeNewDefault);
      if (saved.id) {
        setSelectedAddressId(saved.id);
      }
      setAddingNewAddress(false);
    } catch (err) {
      setAddressFormError(err instanceof Error ? err.message : 'Unable to save delivery address.');
    } finally {
      setSavingNewAddress(false);
    }
  };

  const handleRxUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setRxError(null);
    setError(null);
    setCompressingRx(true);
    try {
      const compressed = await compressPrescriptionImage(file);
      setPrescriptionImage(compressed.dataUrl);
      setPrescriptionName(file.name);
      setPrescriptionBytes(compressed.bytes);
    } catch (err) {
      setRxError(
        err instanceof Error
          ? err.message
          : 'Unable to process the selected image. Please choose a JPG, PNG, or WebP photo.'
      );
    } finally {
      setCompressingRx(false);
      e.target.value = '';
    }
  };

  const handleRemoveRx = () => {
    setPrescriptionImage('');
    setPrescriptionName('');
    setPrescriptionBytes(0);
    setRxError(null);
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const currentUser = auth.currentUser;
    if (!currentUser || currentUser.isAnonymous || !user) {
      const signInMsg = 'Please sign in first to place an order.';
      setError(signInMsg);
      if (onRequireSignIn) {
        onRequireSignIn(signInMsg);
      } else if (onOpenSignIn) {
        onOpenSignIn();
      }
      return;
    }
    if (profileLoading || addressesLoading) {
      setError('Still loading your profile and addresses. Please wait a moment.');
      return;
    }
    if (!isProfileComplete) {
      setError(
        'Checkout is locked until you save your full name, 10-digit phone number, and delivery address.'
      );
      onRequireProfileSetup();
      return;
    }
    if (cart.length === 0) {
      setError('Your cart is empty.');
      return;
    }
    if (cart.length > MAX_UNIQUE_ORDER_ITEMS) {
      setError(`Orders support up to ${MAX_UNIQUE_ORDER_ITEMS} unique products per checkout.`);
      return;
    }
    if (!selectedAddress || !isAddressComplete(selectedAddress)) {
      setError('Please select or add a complete delivery address before placing your order.');
      return;
    }
    if (compressingRx) {
      setError('Please wait until the prescription image finishes compressing.');
      return;
    }
    if (requiresPrescription && !prescriptionImage) {
      setError('Please upload your prescription photo before placing this order.');
      return;
    }

    const pincode = (selectedAddress.pincode || selectedAddress.postalCode || '').trim();
    const phoneDigits = selectedAddress.phone.replace(/\D/g, '');
    const deliveryPayload: DeliveryAddress = {
      ...(selectedAddress.id && /^[a-zA-Z0-9_-]{1,128}$/.test(selectedAddress.id)
        ? { id: selectedAddress.id }
        : {}),
      ...(selectedAddress.label === 'Home' ||
      selectedAddress.label === 'Work' ||
      selectedAddress.label === 'Other'
        ? { label: selectedAddress.label }
        : {}),
      fullName: selectedAddress.fullName.trim().slice(0, 100),
      phone: phoneDigits,
      house: (selectedAddress.house || '').trim().slice(0, 120),
      street: selectedAddress.street.trim().slice(0, 200),
      area: (selectedAddress.area || '').trim().slice(0, 120),
      city: selectedAddress.city.trim().slice(0, 80),
      state: (selectedAddress.state || '').trim().slice(0, 80),
      pincode,
      postalCode: pincode,
      notes: (selectedAddress.notes || '').trim().slice(0, 200),
      ...(typeof selectedAddress.isDefault === 'boolean'
        ? { isDefault: selectedAddress.isDefault }
        : {}),
    };

    const mergedQty = new Map<string, number>();
    for (const item of cart) {
      const pid = item.product.id.trim();
      const qty = Math.floor(Number(item.quantity));
      if (!/^[a-zA-Z0-9_-]{1,128}$/.test(pid) || !Number.isInteger(qty) || qty < 1 || qty > 50) {
        setError(`Invalid item quantity for "${item.product.name}".`);
        return;
      }
      mergedQty.set(pid, Math.min(50, (mergedQty.get(pid) || 0) + qty));
    }

    if (mergedQty.size === 0 || mergedQty.size > MAX_UNIQUE_ORDER_ITEMS) {
      setError(`Orders support between 1 and ${MAX_UNIQUE_ORDER_ITEMS} unique products.`);
      return;
    }

    const userEmail = (currentUser.email || user.email || '').trim();
    if (userEmail.length < 3) {
      setError('Your signed-in account must have a valid email address to place an order.');
      return;
    }

    setSubmitting(true);
    let currentWritePath = 'orders';
    let currentOperationType = OperationType.CREATE;
    try {
      await currentUser.getIdToken();
      const orderId = generateOrderId();
      const orderNumber = buildOrderNumber();
      const nowIso = new Date().toISOString();
      const customerName =
        [
          userProfile?.displayName,
          deliveryPayload.fullName,
          currentUser.displayName,
          user.displayName,
          userEmail.split('@')[0],
          'Customer',
        ]
          .map((s) => (typeof s === 'string' ? s.trim() : ''))
          .find((s) => s.length >= 1)
          ?.slice(0, 100) || 'Customer';
      const customerPhone = (userProfile?.phone || phoneDigits).replace(/\D/g, '').slice(0, 20);

      const entries = Array.from(mergedQty.entries());
      currentOperationType = OperationType.GET;
      currentWritePath = entries.length === 1 ? `products/${entries[0][0]}` : 'products';
      const productSnaps = await Promise.all(
        entries.map(([pid]) => getDoc(doc(db, 'products', pid)))
      );

      const orderItems: Array<{
        productId: string;
        name: string;
        price: number;
        quantity: number;
        requiresPrescription: boolean;
        imageUrl: string;
      }> = [];
      const stockUpdates: Array<{ productId: string; qty: number }> = [];

      let txSubtotal = 0;
      let txRequiresRx = false;

      for (let i = 0; i < entries.length; i++) {
        const [pid, qty] = entries[i];
        const snap = productSnaps[i];
        if (!snap.exists()) {
          throw new Error(`Product "${pid}" is no longer available in the catalog.`);
        }
        const productData = snap.data() as Record<string, unknown>;
        const rawProductName = String(productData.name || '');
        const productName = rawProductName.trim();
        if (productData.active !== true) {
          throw new Error(`"${productName || pid}" is currently unavailable.`);
        }
        const currentStock = Number(productData.stock);
        const price = roundCurrency(Number(productData.price));
        if (!Number.isInteger(currentStock) || currentStock < qty) {
          throw new Error(
            `Insufficient stock for "${productName || pid}" (available: ${Math.max(0, Number.isFinite(currentStock) ? currentStock : 0)}).`
          );
        }
        if (!(price > 0)) {
          throw new Error(`Invalid price configured for "${productName || pid}".`);
        }

        const rx = Boolean(productData.requiresPrescription);
        if (rx) txRequiresRx = true;

        txSubtotal = roundCurrency(txSubtotal + price * qty);
        orderItems.push({
          productId: pid,
          name: (rawProductName || 'Product').slice(0, 300),
          price,
          quantity: qty,
          requiresPrescription: rx,
          imageUrl:
            typeof productData.imageUrl === 'string'
              ? productData.imageUrl.slice(0, 500)
              : '',
        });
        stockUpdates.push({
          productId: pid,
          qty,
        });
      }

      if (txRequiresRx && !prescriptionImage) {
        throw new Error('Please upload a prescription photo before placing this order.');
      }

      const txDeliveryFee =
        txSubtotal >= FREE_DELIVERY_THRESHOLD ? 0 : STANDARD_DELIVERY_FEE;
      const txTotalAmount = roundCurrency(txSubtotal + txDeliveryFee);
      const hasRxImage = Boolean(prescriptionImage);
      const deliveryOtp = generateDeliveryOtp();
      const orderPayload = {
        id: orderId,
        orderNumber,
        userId: currentUser.uid,
        customerId: currentUser.uid,
        customerName,
        customerEmail: userEmail.slice(0, 150),
        customerPhone,
        deliveryAddress: deliveryPayload,
        items: orderItems,
        subtotal: txSubtotal,
        deliveryFee: txDeliveryFee,
        totalAmount: txTotalAmount,
        paymentMethod: 'COD' as const,
        requiresPrescription: txRequiresRx,
        hasPrescription: hasRxImage,
        prescriptionUrl: '',
        prescriptionImage: hasRxImage ? prescriptionImage : '',
        prescriptionImageUrl: hasRxImage ? prescriptionImage : '',
        prescriptionStatus: txRequiresRx ? 'pending' : 'not_required',
        prescriptionNote: '',
        status: 'placed',
        riderId: '',
        riderName: '',
        riderPhone: '',
        deliveryOtp,
        otpVerified: false,
        robotPassword: DEFAULT_ROBOT_UNLOCK_PASSWORD,
        statusHistory: [
          {
            status: 'placed',
            at: nowIso,
            byRole: 'customer',
            note: txRequiresRx
              ? 'Order placed with Cash on Delivery · Awaiting prescription review'
              : hasRxImage
                ? 'Order placed with Cash on Delivery · Prescription attached'
                : 'Order placed with Cash on Delivery',
          },
        ],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      currentOperationType = OperationType.CREATE;
      currentWritePath = `orders/${orderId}`;
      const activeCollection = 'orders';
      try {
        await setDoc(doc(db, activeCollection, orderId), orderPayload);
      } catch (writeErr) {
        const errCode =
          typeof writeErr === 'object' && writeErr !== null && 'code' in writeErr
            ? String((writeErr as { code?: unknown }).code || 'unknown')
            : 'unknown';
        const errMessage = writeErr instanceof Error ? writeErr.message : String(writeErr || '');
        const activeUid = auth.currentUser?.uid ?? null;
        console.error('Firestore order write failed:', {
          code: errCode,
          message: errMessage,
          collection: activeCollection,
          path: `${activeCollection}/${orderId}`,
          uid: activeUid,
        });
        setError(
          `Order save failed [${activeCollection}] (code: ${errCode}, uid: ${activeUid ?? 'none'}): ${errMessage}`
        );
        return;
      }

      currentOperationType = OperationType.UPDATE;
      for (const su of stockUpdates) {
        currentWritePath = `products/${su.productId}`;
        try {
          await runTransaction(db, async (tx) => {
            const pSnap = await tx.get(doc(db, 'products', su.productId));
            if (!pSnap.exists()) return;
            const liveStock = Number(pSnap.data().stock);
            if (!Number.isInteger(liveStock) || liveStock < su.qty) return;
            tx.update(doc(db, 'products', su.productId), {
              stock: liveStock - su.qty,
              lastOrderId: orderId,
              updatedAt: serverTimestamp(),
            });
          });
        } catch (stockErr) {
          console.warn(`Post-order stock update failed (${currentWritePath}):`, stockErr);
        }
      }

      onClearCart();
      onOrderPlaced(orderNumber);
    } catch (err) {
      const errCode =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || 'unknown')
          : 'unknown';
      const errMsg = err instanceof Error ? err.message : String(err || '');
      const activeUid = auth.currentUser?.uid ?? null;
      console.error('Checkout failed:', {
        code: errCode,
        message: errMsg,
        operationType: currentOperationType,
        path: currentWritePath,
        uid: activeUid,
      });
      setError(
        errCode !== 'unknown'
          ? `Checkout failed [${currentWritePath}] (code: ${errCode}, uid: ${activeUid ?? 'none'}): ${errMsg}`
          : errMsg || 'Unable to place order. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (cart.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-10 text-center max-w-xl mx-auto my-6">
        <div className="w-14 h-14 rounded-2xl bg-white border border-slate-200 text-emerald-600 flex items-center justify-center mx-auto mb-4">
          <ShoppingBag className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold text-slate-900">Your pharmacy cart is empty</h2>
        <p className="mt-2 text-sm text-slate-600">
          Add medicines or healthcare essentials from the catalog to proceed with Cash on Delivery checkout.
        </p>
        <button
          type="button"
          onClick={onBackToShop}
          className="mt-6 min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-6 py-3 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Browse Medicines
        </button>
      </div>
    );
  }

  const profileCheckPending = Boolean(user && (profileLoading || addressesLoading));
  const checkoutBlockedByProfile = Boolean(user && !profileCheckPending && !isProfileComplete);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBackToShop}
          className="min-h-[44px] inline-flex items-center gap-2 text-sm font-semibold text-slate-700 hover:text-emerald-700"
        >
          <ArrowLeft className="w-4 h-4" />
          Continue Shopping
        </button>
        <span className="text-xs font-medium text-slate-500 tabular-nums">
          {cart.length} item{cart.length === 1 ? '' : 's'}
        </span>
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-4 text-sm font-medium text-red-800">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => void handlePlaceOrder(e)}
        className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
      >
        {/* Left: Cart Items + Rx Upload + Delivery Address Selector */}
        <div className="lg:col-span-7 space-y-6">
          {/* Cart Items */}
          <section className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
            <div className="px-5 py-4">
              <h2 className="text-base font-bold text-slate-900">Order Items</h2>
            </div>
            {cart.map(({ product, quantity }) => (
              <div key={product.id} className="p-4 sm:p-5 flex gap-4">
                <div className="w-20 shrink-0">
                  <ProductImage
                    src={product.imageUrl}
                    alt={product.name}
                    category={product.category}
                    aspectClass="aspect-square"
                    className="rounded-xl"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900">{product.name}</h3>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {formatCurrency(product.price)} each
                        {product.requiresPrescription && ' · Rx Required'}
                      </div>
                    </div>
                    <div className="text-sm font-bold text-slate-900 font-mono-num">
                      {formatCurrency(product.price * quantity)}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-between">
                    <div className="flex items-center border border-slate-200 rounded-xl overflow-hidden bg-slate-50">
                      <button
                        type="button"
                        onClick={() => onUpdateQty(product.id, quantity - 1)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-700 hover:bg-slate-100"
                        aria-label={`Decrease quantity for ${product.name}`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="px-3 text-sm font-bold font-mono-num">{quantity}</span>
                      <button
                        type="button"
                        disabled={quantity >= product.stock}
                        onClick={() => onUpdateQty(product.id, quantity + 1)}
                        className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                        aria-label={`Increase quantity for ${product.name}`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveItem(product.id)}
                      className="min-h-[40px] px-3 rounded-lg text-xs font-medium text-red-600 hover:bg-red-50 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remove
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </section>

          {/* Prescription Upload (optional for OTC items, required for Rx items) */}
          <section
            className={`rounded-2xl border p-5 space-y-3.5 ${
              requiresPrescription
                ? 'border-amber-200 bg-amber-50/50'
                : 'border-slate-200 bg-white'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {requiresPrescription ? 'Prescription Required' : 'Prescription Upload'}
                </h2>
                <p className="text-xs text-slate-600 mt-1">
                  {requiresPrescription
                    ? 'One or more items require a doctor’s prescription. Upload a clear photo for pharmacist verification.'
                    : 'Optional: Attach a prescription photo from camera or gallery if you want our pharmacist to review it.'}
                </p>
              </div>
              <span
                className={`text-xs font-semibold shrink-0 ${
                  requiresPrescription ? 'text-amber-700' : 'text-slate-500'
                }`}
              >
                {requiresPrescription ? 'Required' : 'Optional'}
              </span>
            </div>

            {rxError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-800 flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{rxError}</span>
              </div>
            )}

            {compressingRx ? (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4 flex items-center gap-3 text-xs font-semibold text-emerald-900">
                <Loader2 className="w-5 h-5 animate-spin text-emerald-600 shrink-0" />
                <span>Compressing prescription image for fast upload...</span>
              </div>
            ) : prescriptionImage ? (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                  <img
                    src={prescriptionImage}
                    alt="Uploaded prescription preview"
                    className="w-full max-h-64 object-contain bg-white"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {prescriptionName || 'Prescription ready'}
                    </span>
                    {prescriptionBytes > 0 && (
                      <span className="text-slate-500 font-mono-num shrink-0">
                        · {Math.max(1, Math.round(prescriptionBytes / 1024))} KB
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <label className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors">
                      <FileUp className="w-3.5 h-3.5 text-emerald-700" />
                      <span>Change</span>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        disabled={compressingRx || submitting}
                        onChange={(e) => void handleRxUpload(e)}
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={handleRemoveRx}
                      disabled={compressingRx || submitting}
                      className="min-h-[44px] px-4 rounded-xl border border-red-200 bg-white hover:bg-red-50 text-xs font-semibold text-red-600 inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <label className="min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-white border border-emerald-300 px-5 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-50 cursor-pointer transition-colors">
                  <FileUp className="w-4 h-4 text-emerald-700" />
                  <span>Upload Prescription</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={compressingRx || submitting}
                    onChange={(e) => void handleRxUpload(e)}
                    className="sr-only"
                  />
                </label>
                <span className="text-xs text-slate-500">
                  Camera or gallery (JPG, PNG, WebP)
                </span>
              </div>
            )}
          </section>

          {/* Delivery Address Selection */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-600" />
                <h2 className="text-base font-bold text-slate-900">Delivery Address</h2>
              </div>

              {user && isProfileComplete && !addingNewAddress && (
                <button
                  type="button"
                  onClick={handleOpenNewAddress}
                  className="min-h-[38px] px-3 rounded-xl border border-emerald-200 bg-emerald-50/50 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add New Address
                </button>
              )}
            </div>

            {!user ? (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 text-sm text-slate-600">
                Sign in with your email and password or Google account to choose a saved delivery address for Cash on Delivery.
              </div>
            ) : profileCheckPending ? (
              <div className="flex items-center gap-2 text-sm text-slate-500 py-4">
                <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                <span>Loading your profile and saved addresses...</span>
              </div>
            ) : checkoutBlockedByProfile ? (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-sm font-bold text-amber-950">
                      Complete your profile before checkout
                    </h3>
                    <p className="text-xs text-amber-900 mt-1">
                      Checkout requires your full name, a 10-digit mobile number, and a full delivery address.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRequireProfileSetup}
                  className="min-h-[44px] px-4 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  Complete Profile Setup
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="rounded-xl bg-emerald-50/60 border border-emerald-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
                  <div>
                    <span className="font-semibold">Account Contact:</span>{' '}
                    <span>{userProfile?.displayName}</span> ·{' '}
                    <span className="font-mono-num font-semibold">
                      {userProfile?.phone}
                    </span>
                  </div>
                </div>

                {addingNewAddress && (
                  <div className="rounded-2xl border border-emerald-200 bg-emerald-50/30 p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-sm font-bold text-slate-900">New Delivery Address</h3>
                      <button
                        type="button"
                        onClick={() => setAddingNewAddress(false)}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-white"
                        aria-label="Close new address form"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    {addressFormError && (
                      <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3 text-xs font-medium text-red-800">
                        {addressFormError}
                      </div>
                    )}

                    <AddressFormFields value={newAddressDraft} onChange={setNewAddressDraft} />

                    <label className="flex items-center gap-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={makeNewDefault}
                        onChange={(e) => setMakeNewDefault(e.target.checked)}
                        className="w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                      />
                      Save as my default delivery address
                    </label>

                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setAddingNewAddress(false)}
                        className="min-h-[44px] px-4 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingNewAddress}
                        onClick={() => void handleSaveNewAddress()}
                        className="min-h-[44px] px-5 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 inline-flex items-center gap-1.5"
                      >
                        {savingNewAddress && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        Save &amp; Use Address
                      </button>
                    </div>
                  </div>
                )}

                {addresses.length > 0 ? (
                  <div className="space-y-2.5">
                    {addresses.map((addr) => {
                      const id = addr.id || '';
                      const isSelected = selectedAddress?.id === id;
                      return (
                        <label
                          key={id}
                          className={`block rounded-xl border p-4 cursor-pointer transition-colors ${
                            isSelected
                              ? 'border-emerald-600 bg-emerald-50/40 ring-1 ring-emerald-600'
                              : 'border-slate-200 bg-white hover:border-slate-300'
                          }`}
                        >
                          <div className="flex items-start gap-3">
                            <input
                              type="radio"
                              name="deliveryAddressChoice"
                              checked={isSelected}
                              onChange={() => setSelectedAddressId(id)}
                              className="mt-1 w-4 h-4 text-emerald-600 border-slate-300 focus:ring-emerald-600"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center flex-wrap gap-2">
                                <span className="text-xs font-bold text-slate-900">
                                  {addr.label || 'Address'}
                                </span>
                                {addr.isDefault && (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                    <Star className="w-3 h-3 fill-emerald-600 text-emerald-600" />
                                    Default
                                  </span>
                                )}
                              </div>
                              <div className="mt-1 text-sm font-semibold text-slate-900">
                                {addr.fullName} · <span className="font-mono-num">{addr.phone}</span>
                              </div>
                              <p className="mt-0.5 text-xs text-slate-600 leading-relaxed">
                                {formatFullAddress(addr)}
                              </p>
                              {addr.notes && (
                                <p className="mt-0.5 text-xs text-slate-500">Note: {addr.notes}</p>
                              )}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                ) : selectedAddress ? (
                  <div className="rounded-xl border border-emerald-600 bg-emerald-50/40 p-4">
                    <div className="text-sm font-semibold text-slate-900">
                      {selectedAddress.fullName} ·{' '}
                      <span className="font-mono-num">{selectedAddress.phone}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {formatFullAddress(selectedAddress)}
                    </p>
                  </div>
                ) : null}
              </div>
            )}
          </section>
        </div>

        {/* Right: COD Checkout Summary */}
        <aside className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 space-y-5 lg:sticky lg:top-20">
          <h2 className="text-base font-bold text-slate-900">Checkout Summary</h2>

          <div className="space-y-2.5 text-sm border-b border-slate-100 pb-4">
            <div className="flex items-center justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {formatCurrency(subtotal)}
              </span>
            </div>
            <div className="flex items-center justify-between text-slate-600">
              <span>Delivery Fee</span>
              <span className="font-mono-num font-semibold text-slate-900">
                {deliveryFee === 0 ? 'Free' : formatCurrency(deliveryFee)}
              </span>
            </div>
            {deliveryFee > 0 && (
              <p className="text-xs text-emerald-700">
                Add {formatCurrency(FREE_DELIVERY_THRESHOLD - subtotal)} more for free delivery.
              </p>
            )}
          </div>

          <div className="flex items-center justify-between">
            <span className="text-base font-bold text-slate-900">Total Payable</span>
            <span className="text-2xl font-bold text-slate-900 font-mono-num">
              {formatCurrency(totalAmount)}
            </span>
          </div>

          {user && isProfileComplete && selectedAddress && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs space-y-1">
              <div className="font-semibold text-slate-800">
                Delivering to {selectedAddress.label || 'Address'} · {selectedAddress.fullName}
              </div>
              <div className="text-slate-600">{formatFullAddress(selectedAddress)}</div>
              <div className="text-slate-500 font-mono-num">Phone: {selectedAddress.phone}</div>
            </div>
          )}

          {/* Cash on Delivery Only */}
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4 flex items-start gap-3">
            <Banknote className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-semibold text-emerald-900">Cash on Delivery Only</div>
              <p className="text-xs text-emerald-800 mt-0.5">
                Pay {formatCurrency(totalAmount)} in cash directly to your Techno Pharmacy rider when your order arrives.
              </p>
            </div>
          </div>

          {error && (
            <div role="alert" className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs font-medium text-red-800 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!user || !auth.currentUser ? (
            <div className="space-y-3">
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs font-medium text-amber-900">
                Sign in with your account first to place this order and track your delivery OTP.
              </div>
              <button
                type="button"
                onClick={() => (onOpenSignIn ? onOpenSignIn() : void signInWithGoogle())}
                className="w-full min-h-[52px] rounded-xl bg-emerald-600 px-5 text-base font-semibold text-white hover:bg-emerald-700 transition-colors"
              >
                Sign In to Checkout
              </button>
            </div>
          ) : checkoutBlockedByProfile ? (
            <button
              type="button"
              onClick={onRequireProfileSetup}
              className="w-full min-h-[52px] rounded-xl bg-amber-600 px-5 text-base font-semibold text-white hover:bg-amber-700 transition-colors"
            >
              Complete Profile to Unlock Checkout
            </button>
          ) : (
            <button
              type="submit"
              disabled={
                submitting ||
                compressingRx ||
                profileCheckPending ||
                !selectedAddress ||
                !isAddressComplete(selectedAddress)
              }
              className="w-full min-h-[52px] rounded-xl bg-emerald-600 px-5 text-base font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors"
            >
              {compressingRx
                ? 'Compressing Prescription...'
                : submitting
                  ? 'Confirming Order...'
                  : `Place Order · ${formatCurrency(totalAmount)}`}
            </button>
          )}
        </aside>
      </form>
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { FileText, Minus, Plus, ShieldCheck, X } from 'lucide-react';
import { ProductImage } from './ProductPlaceholder';
import { formatCurrency, getDiscountPercent, type Product } from '../types';

interface ProductDetailModalProps {
  product: Product | null;
  onClose: () => void;
  onAddToCart: (product: Product, qty: number) => void;
}

export const ProductDetailModal: React.FC<ProductDetailModalProps> = ({
  product,
  onClose,
  onAddToCart,
}) => {
  const [qty, setQty] = useState(1);

  useEffect(() => {
    setQty(1);
  }, [product?.id]);

  if (!product) return null;

  const discountPct = getDiscountPercent(product.price, product.mrp);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-2xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs border-b border-slate-100 px-5 py-3.5 flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <span className="text-emerald-700">{product.category}</span>
            {product.sku && (
              <span className="font-mono-num text-slate-500">· SKU {product.sku}</span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
            aria-label="Close product details"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 sm:p-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
          <div className="relative">
            <ProductImage
              src={product.imageUrl}
              alt={product.name}
              category={product.category}
              className="rounded-2xl w-full"
            />
            {discountPct > 0 && (
              <span className="absolute top-3 left-3 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-bold text-white shadow-xs">
                Save {discountPct}%
              </span>
            )}
          </div>

          <div className="flex flex-col">
            <h2 className="text-xl font-bold text-slate-900">{product.name}</h2>
            {(product.composition || product.genericName) && (
              <p className="mt-1 text-sm text-slate-600">
                Composition: {product.composition || product.genericName}
              </p>
            )}

            <div className="mt-3 flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500">
              {(product.brand || product.manufacturer) && (
                <span>Brand: {product.brand || product.manufacturer}</span>
              )}
              {product.dosage && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{product.dosage}</span>
                </>
              )}
            </div>

            <div className="mt-4 flex items-baseline justify-between border-y border-slate-100 py-3">
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-bold text-slate-900 font-mono-num">
                  {formatCurrency(product.price)}
                </span>
                {typeof product.mrp === 'number' && product.mrp > product.price && (
                  <span className="text-sm text-slate-400 line-through font-mono-num">
                    MRP {formatCurrency(product.mrp)}
                  </span>
                )}
              </div>
              <span
                className={`text-xs font-semibold tabular-nums ${
                  product.stock <= 0 ? 'text-red-600' : 'text-emerald-700'
                }`}
              >
                {product.stock <= 0 ? 'Out of stock' : `${product.stock} units available`}
              </span>
            </div>

            {product.requiresPrescription ? (
              <div className="mt-3 flex items-start gap-2.5 rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                <FileText className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>
                  <strong>Prescription required.</strong> You will upload your valid prescription at checkout for pharmacist verification before packing.
                </span>
              </div>
            ) : (
              <div className="mt-3 flex items-start gap-2.5 rounded-xl bg-emerald-50 border border-emerald-100 p-3 text-xs text-emerald-900">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <span>
                  Over-the-counter item · Eligible for immediate Cash on Delivery dispatch.
                </span>
              </div>
            )}

            <p className="mt-4 text-sm text-slate-600 leading-relaxed whitespace-pre-line">
              {product.description || 'Standard pharmacy product.'}
            </p>

            <div className="mt-6 pt-4 flex items-center gap-3">
              <div className="flex items-center border border-slate-200 rounded-xl bg-slate-50">
                <button
                  type="button"
                  disabled={qty <= 1}
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  className="min-h-[48px] min-w-[44px] flex items-center justify-center text-slate-700 disabled:opacity-40"
                  aria-label="Decrease quantity"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="px-3 text-sm font-bold font-mono-num">{qty}</span>
                <button
                  type="button"
                  disabled={qty >= product.stock}
                  onClick={() => setQty((q) => Math.min(product.stock, q + 1))}
                  className="min-h-[48px] min-w-[44px] flex items-center justify-center text-slate-700 disabled:opacity-40"
                  aria-label="Increase quantity"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                disabled={product.stock <= 0}
                onClick={() => {
                  onAddToCart(product, qty);
                  onClose();
                }}
                className="flex-1 min-h-[48px] rounded-xl bg-emerald-600 px-5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 transition-colors"
              >
                {product.stock <= 0 ? 'Out of Stock' : 'Add to Cart'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

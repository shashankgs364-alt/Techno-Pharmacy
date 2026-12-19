import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Minus,
  PackageOpen,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import {
  collection,
  type DocumentData,
  documentId,
  getCountFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  type QueryConstraint,
  type QueryDocumentSnapshot,
  startAfter,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { ProductImage } from './ProductPlaceholder';
import { ProductDetailModal } from './ProductDetailModal';
import {
  type CartItem,
  CATALOG_PAGE_SIZE,
  formatCurrency,
  getDiscountPercent,
  getMatchingFirestoreCategories,
  HOME_CATEGORIES,
  type Product,
} from '../types';

interface CustomerCatalogProps {
  cart: CartItem[];
  onAddToCart: (product: Product, qty?: number) => void;
  onUpdateCartQty: (productId: string, qty: number) => void;
  onOpenCart: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (next: string) => void;
  selectedCategory?: string;
  onCategoryChange?: (cat: string) => void;
  selectedBrand?: string;
  onBrandChange?: (brand: string) => void;
  offersOnly?: boolean;
  onOffersOnlyChange?: (offersOnly: boolean) => void;
  onBackToHome?: () => void;
}

function extractSearchToken(rawQuery: string): string {
  const trimmed = rawQuery.trim().toLowerCase();
  if (trimmed.length < 2) return '';
  if (/^[a-z0-9\-_]+$/.test(trimmed) && trimmed.includes('-')) {
    return trimmed.slice(0, 40);
  }
  const parts = trimmed
    .split(/[\s,+/()]+/)
    .map((w) => w.replace(/[^a-z0-9]/g, ''))
    .filter((w) => w.length >= 2);
  if (parts.length === 0) return '';
  parts.sort((a, b) => b.length - a.length);
  return parts[0].slice(0, 40);
}

export const CustomerCatalog: React.FC<CustomerCatalogProps> = ({
  cart,
  onAddToCart,
  onUpdateCartQty,
  onOpenCart,
  searchQuery,
  onSearchQueryChange,
  selectedCategory: controlledCategory,
  onCategoryChange,
  selectedBrand: controlledBrand,
  onBrandChange,
  offersOnly: controlledOffersOnly,
  onOffersOnlyChange,
  onBackToHome,
}) => {
  const { authReady } = useAuth();
  const [internalSearch, setInternalSearch] = useState('');
  const [internalCategory, setInternalCategory] = useState<string>('All');
  const [internalBrand, setInternalBrand] = useState<string>('');
  const [internalOffersOnly, setInternalOffersOnly] = useState(false);
  const [rxFilter, setRxFilter] = useState<'all' | 'otc' | 'rx'>('all');

  const activeSearch = searchQuery !== undefined ? searchQuery : internalSearch;
  const setSearchValue = onSearchQueryChange || setInternalSearch;
  const selectedCategory =
    controlledCategory !== undefined ? controlledCategory : internalCategory;
  const setSelectedCategoryValue = onCategoryChange || setInternalCategory;
  const selectedBrand = controlledBrand !== undefined ? controlledBrand : internalBrand;
  const setSelectedBrandValue = onBrandChange || setInternalBrand;
  const offersOnly =
    controlledOffersOnly !== undefined ? controlledOffersOnly : internalOffersOnly;
  const setOffersOnlyValue = onOffersOnlyChange || setInternalOffersOnly;

  const [debouncedSearch, setDebouncedSearch] = useState(activeSearch);
  const [pageProducts, setPageProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [disableOrderByFallback, setDisableOrderByFallback] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const cursorStackRef = React.useRef<QueryDocumentSnapshot<DocumentData>[]>([]);
  const lastVisibleDocRef = React.useRef<QueryDocumentSnapshot<DocumentData> | null>(null);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      cursorStackRef.current = [];
      lastVisibleDocRef.current = null;
      setPageIndex(0);
      setDisableOrderByFallback(false);
      setDebouncedSearch(activeSearch);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [activeSearch]);

  useEffect(() => {
    cursorStackRef.current = [];
    lastVisibleDocRef.current = null;
    setPageIndex(0);
    setDisableOrderByFallback(false);
  }, [selectedCategory, selectedBrand, rxFilter, offersOnly]);

  const handleCategoryChange = useCallback(
    (cat: string) => {
      setSelectedCategoryValue(cat);
    },
    [setSelectedCategoryValue]
  );

  const handleRxFilterChange = useCallback((nextRx: 'all' | 'otc' | 'rx') => {
    setRxFilter(nextRx);
  }, []);

  const buildFilterConstraints = useCallback(
    (overrideToken?: string): QueryConstraint[] => {
      const constraints: QueryConstraint[] = [where('active', '==', true)];

      if (selectedCategory !== 'All') {
        const mappedCats = getMatchingFirestoreCategories(selectedCategory);
        if (mappedCats.length === 1) {
          constraints.push(where('category', '==', mappedCats[0]));
        } else if (mappedCats.length > 1) {
          constraints.push(where('category', 'in', mappedCats.slice(0, 10)));
        }
      }

      if (rxFilter === 'otc') {
        constraints.push(where('requiresPrescription', '==', false));
      } else if (rxFilter === 'rx') {
        constraints.push(where('requiresPrescription', '==', true));
      }

      const rawKeyword = debouncedSearch.trim() || selectedBrand.trim();
      const token =
        overrideToken !== undefined ? overrideToken : extractSearchToken(rawKeyword);
      if (token.length >= 2) {
        constraints.push(where('searchTokens', 'array-contains', token));
      }
      return constraints;
    },
    [selectedCategory, rxFilter, debouncedSearch, selectedBrand]
  );

  const refreshTotalCount = useCallback(async () => {
    try {
      const countQuery = query(collection(db, 'products'), ...buildFilterConstraints());
      const snap = await getCountFromServer(countQuery);
      setTotalCount(snap.data().count);
    } catch {
      setTotalCount(null);
    }
  }, [buildFilterConstraints]);

  useEffect(() => {
    if (!authReady) return;
    let active = true;
    setLoading(true);
    setCatalogError(null);

    const rawKeyword = debouncedSearch.trim() || selectedBrand.trim();
    const primaryToken = extractSearchToken(rawKeyword);

    const buildPageQuery = (tokenOverride?: string) => {
      const baseConstraints = buildFilterConstraints(tokenOverride);
      const queryConstraints: QueryConstraint[] = [...baseConstraints];
      if (!disableOrderByFallback) {
        queryConstraints.push(orderBy('name'), orderBy(documentId()));
      }
      const cursor = pageIndex > 0 ? cursorStackRef.current[pageIndex - 1] : undefined;
      if (cursor) {
        queryConstraints.push(startAfter(cursor));
      }
      queryConstraints.push(limit(CATALOG_PAGE_SIZE + 1));
      return query(collection(db, 'products'), ...queryConstraints);
    };

    const unsubscribe = onSnapshot(
      buildPageQuery(),
      async (snap) => {
        if (!active) return;
        let activeSnap = snap;

        if (
          activeSnap.empty &&
          pageIndex === 0 &&
          primaryToken.length > 8 &&
          !primaryToken.includes('-')
        ) {
          try {
            activeSnap = await getDocs(buildPageQuery(primaryToken.slice(0, 8)));
          } catch {
            // Keep empty snap if fallback fails
          }
        }
        if (!active) return;

        const hasMore = activeSnap.docs.length > CATALOG_PAGE_SIZE;
        const pageDocs = hasMore ? activeSnap.docs.slice(0, CATALOG_PAGE_SIZE) : activeSnap.docs;
        let items = pageDocs.map((d) => ({ ...(d.data() as Product), id: d.id }));
        if (disableOrderByFallback) {
          items.sort((a, b) => a.name.localeCompare(b.name));
        }

        if (selectedBrand.trim()) {
          const targetBrandLower = selectedBrand.trim().toLowerCase();
          items = items.filter((p) => {
            const b = (p.brand || p.manufacturer || '').toLowerCase();
            return b.includes(targetBrandLower);
          });
        }

        if (offersOnly) {
          items = items.filter((p) => getDiscountPercent(p.price, p.mrp) > 0);
        }

        setPageProducts(items);
        setHasNextPage(hasMore);
        setCatalogError(null);
        lastVisibleDocRef.current = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
        setLoading(false);
        void refreshTotalCount();
      },
      (err) => {
        if (!active) return;
        const msg = err instanceof Error ? err.message : '';
        if (!disableOrderByFallback && msg.toLowerCase().includes('index')) {
          setDisableOrderByFallback(true);
          return;
        }
        setLoading(false);
        setCatalogError(
          msg || 'Unable to load store catalog from Firestore.'
        );
      }
    );

    return () => {
      active = false;
      unsubscribe();
    };
  }, [
    authReady,
    buildFilterConstraints,
    debouncedSearch,
    selectedBrand,
    offersOnly,
    pageIndex,
    disableOrderByFallback,
    reloadTick,
    refreshTotalCount,
  ]);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      map.set(item.product.id, item.quantity);
    }
    return map;
  }, [cart]);

  const activeProductInList = useMemo(() => {
    if (!selectedProduct) return null;
    return pageProducts.find((p) => p.id === selectedProduct.id) || selectedProduct;
  }, [pageProducts, selectedProduct]);

  const handleNextPage = () => {
    const lastDoc = lastVisibleDocRef.current;
    if (!hasNextPage || !lastDoc || loading) return;
    cursorStackRef.current = [...cursorStackRef.current.slice(0, pageIndex), lastDoc];
    setPageIndex((p) => p + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handlePrevPage = () => {
    if (pageIndex <= 0 || loading) return;
    setPageIndex((p) => Math.max(0, p - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const hasActiveFilters = Boolean(
    activeSearch.trim() ||
      selectedCategory !== 'All' ||
      selectedBrand.trim() ||
      offersOnly ||
      rxFilter !== 'all'
  );
  const startOrdinal = pageProducts.length === 0 ? 0 : pageIndex * CATALOG_PAGE_SIZE + 1;
  const endOrdinal = pageIndex * CATALOG_PAGE_SIZE + pageProducts.length;

  const headingTitle = selectedBrand
    ? `${selectedBrand} Products`
    : offersOnly
      ? 'Top Offers'
      : selectedCategory === 'All'
        ? 'All Pharmacy Products'
        : selectedCategory;

  return (
    <div className="space-y-5">
      {/* Compact Catalog Filter Header */}
      <section className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {onBackToHome ? (
            <button
              type="button"
              onClick={onBackToHome}
              className="min-h-[40px] px-3 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:text-emerald-700 hover:border-emerald-300 inline-flex items-center gap-1.5"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Home
            </button>
          ) : (
            <span className="text-xs font-semibold text-emerald-700">Techno Pharmacy Catalog</span>
          )}

          <div className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'otc', label: 'OTC' },
                { id: 'rx', label: 'Rx' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleRxFilterChange(tab.id)}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                  rxFilter === tab.id
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Inline search fallback if parent doesn't supply controlled search */}
        {searchQuery === undefined && (
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={activeSearch}
              onChange={(e) => setSearchValue(e.target.value)}
              placeholder="Search medicines & health products"
              className="w-full min-h-[44px] pl-10 pr-10 rounded-xl bg-white border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {activeSearch && (
              <button
                type="button"
                onClick={() => setSearchValue('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Active filter tags */}
        {(selectedBrand || offersOnly) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {selectedBrand && (
              <button
                type="button"
                onClick={() => setSelectedBrandValue('')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-200 font-semibold text-emerald-800"
              >
                Brand: {selectedBrand}
                <X className="w-3.5 h-3.5" />
              </button>
            )}
            {offersOnly && (
              <button
                type="button"
                onClick={() => setOffersOnlyValue(false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-emerald-200 font-semibold text-emerald-800"
              >
                Discounted Offers Only
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Horizontal Category Filter Strip */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {['All', ...HOME_CATEGORIES].map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => handleCategoryChange(cat)}
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300 hover:text-emerald-700'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </section>

      {/* Catalog Grid */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="text-lg font-bold text-slate-900">{headingTitle}</h2>
          <span className="text-xs font-medium text-slate-500 tabular-nums">
            {loading
              ? 'Loading 20 items...'
              : pageProducts.length === 0
                ? '0 items'
                : !offersOnly && !selectedBrand && totalCount !== null
                  ? `Showing ${startOrdinal.toLocaleString()}–${endOrdinal.toLocaleString()} of ${totalCount.toLocaleString()} items`
                  : `Page ${pageIndex + 1} · ${pageProducts.length} items`}
          </span>
        </div>

        {catalogError && (
          <div
            role="alert"
            className="mb-4 rounded-xl bg-red-50 border border-red-200 p-4 text-sm font-medium text-red-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <span>{catalogError}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setCatalogError(null);
                setLoading(true);
                setReloadTick((t) => t + 1);
              }}
              className="min-h-[38px] px-3.5 rounded-xl bg-white border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-100/60 inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-slate-200 bg-white overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] bg-slate-100" />
                <div className="p-4 space-y-3">
                  <div className="h-3 w-24 bg-slate-100 rounded" />
                  <div className="h-5 w-3/4 bg-slate-100 rounded" />
                  <div className="h-4 w-1/2 bg-slate-100 rounded" />
                  <div className="h-12 w-full bg-slate-100 rounded-xl" />
                </div>
              </div>
            ))}
          </div>
        ) : catalogError && pageProducts.length === 0 ? null : pageProducts.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-10 text-center">
            <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 text-emerald-600 flex items-center justify-center mx-auto mb-3">
              <PackageOpen className="w-6 h-6" />
            </div>
            <h3 className="text-base font-semibold text-slate-900">
              {hasActiveFilters ? 'No matching medicines found' : 'The catalog is currently empty'}
            </h3>
            <p className="mt-1.5 text-sm text-slate-600 max-w-md mx-auto">
              {hasActiveFilters
                ? 'Try adjusting your search keywords, brand, or category filter.'
                : 'No medicines or health products are currently available. Please check back shortly.'}
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearchValue('');
                  handleCategoryChange('All');
                  setSelectedBrandValue('');
                  setOffersOnlyValue(false);
                  handleRxFilterChange('all');
                }}
                className="mt-4 min-h-[44px] px-5 py-2.5 rounded-xl bg-white border border-slate-300 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Clear Filters
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
              {pageProducts.map((product) => {
                const inCartQty = cartQtyMap.get(product.id) || 0;
                const outOfStock = product.stock <= 0;
                const subtitle = product.composition || product.genericName || '';
                const brandText = product.brand || product.manufacturer || '';
                const discountPct = getDiscountPercent(product.price, product.mrp);

                return (
                  <article
                    key={product.id}
                    className="group rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col transition-all duration-200 hover:border-emerald-300 hover:shadow-sm"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedProduct(product)}
                      className="relative text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600"
                    >
                      <ProductImage
                        src={product.imageUrl}
                        alt={product.name}
                        category={product.category}
                        className="w-full border-0 border-b border-slate-100"
                      />
                      {discountPct > 0 && (
                        <span className="absolute top-3 left-3 rounded-lg bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
                          Save {discountPct}%
                        </span>
                      )}
                    </button>

                    <div className="p-4 sm:p-5 flex-1 flex flex-col">
                      <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500">
                        <span className="font-medium text-emerald-700">{product.category}</span>
                        {product.isSample && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num font-bold text-amber-700">SAMPLE</span>
                          </>
                        )}
                        {product.requiresPrescription && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-amber-700">Rx Required</span>
                          </>
                        )}
                        {brandText && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="truncate max-w-[140px]">{brandText}</span>
                          </>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedProduct(product)}
                        className="mt-1.5 text-left focus:outline-none"
                      >
                        <h3 className="text-base font-semibold text-slate-900 group-hover:text-emerald-700 transition-colors line-clamp-2">
                          {product.name}
                        </h3>
                        {subtitle && (
                          <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{subtitle}</p>
                        )}
                      </button>

                      <div className="mt-auto pt-4 flex items-end justify-between gap-3">
                        <div>
                          <div className="flex items-baseline gap-2">
                            <span className="text-lg font-bold text-slate-900 font-mono-num">
                              {formatCurrency(product.price)}
                            </span>
                            {typeof product.mrp === 'number' && product.mrp > product.price && (
                              <span className="text-xs text-slate-400 line-through font-mono-num">
                                {formatCurrency(product.mrp)}
                              </span>
                            )}
                          </div>
                          <div
                            className={`text-xs font-medium mt-0.5 tabular-nums ${
                              outOfStock
                                ? 'text-red-600'
                                : product.stock <= 5
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                            }`}
                          >
                            {outOfStock ? 'Out of stock' : `${product.stock} in stock`}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => setSelectedProduct(product)}
                          className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-4 py-2 px-1"
                        >
                          Details
                        </button>
                      </div>

                      <div className="mt-3">
                        {inCartQty > 0 ? (
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center border border-emerald-200 bg-emerald-50 rounded-xl overflow-hidden">
                              <button
                                type="button"
                                onClick={() => onUpdateCartQty(product.id, inCartQty - 1)}
                                className="min-h-[48px] min-w-[48px] flex items-center justify-center text-emerald-800 hover:bg-emerald-100 transition-colors"
                                aria-label={`Decrease quantity of ${product.name}`}
                              >
                                <Minus className="w-4 h-4" />
                              </button>
                              <span className="px-3 text-sm font-bold text-emerald-900 font-mono-num">
                                {inCartQty}
                              </span>
                              <button
                                type="button"
                                disabled={inCartQty >= product.stock}
                                onClick={() => onUpdateCartQty(product.id, inCartQty + 1)}
                                className="min-h-[48px] min-w-[48px] flex items-center justify-center text-emerald-800 hover:bg-emerald-100 disabled:opacity-40 transition-colors"
                                aria-label={`Increase quantity of ${product.name}`}
                              >
                                <Plus className="w-4 h-4" />
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={onOpenCart}
                              className="flex-1 min-h-[48px] rounded-xl bg-emerald-600 px-4 text-sm font-semibold text-white hover:bg-emerald-700 transition-colors whitespace-nowrap"
                            >
                              View Cart
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={outOfStock}
                            onClick={() => onAddToCart(product, 1)}
                            className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-700 disabled:bg-slate-100 disabled:text-slate-400 transition-colors"
                          >
                            <ShoppingBag className="w-4 h-4" />
                            {outOfStock ? 'Out of Stock' : 'Add to Cart'}
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* 20-item Cursor Pagination Controls */}
            {(pageIndex > 0 || hasNextPage) && (
              <div className="mt-6 pt-5 border-t border-slate-200 flex items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={pageIndex === 0 || loading}
                  onClick={handlePrevPage}
                  className="min-h-[48px] px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1.5"
                >
                  <ChevronLeft className="w-4 h-4" />
                  Previous 20
                </button>

                <span className="text-xs font-semibold text-slate-600 tabular-nums">
                  Page {pageIndex + 1}
                  {totalCount !== null
                    ? ` of ${Math.max(1, Math.ceil(totalCount / CATALOG_PAGE_SIZE)).toLocaleString()}`
                    : ''}
                </span>

                <button
                  type="button"
                  disabled={!hasNextPage || loading}
                  onClick={handleNextPage}
                  className="min-h-[48px] px-4 rounded-xl border border-slate-200 bg-white text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 inline-flex items-center gap-1.5"
                >
                  Next 20
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <ProductDetailModal
        product={activeProductInList}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={onAddToCart}
      />
    </div>
  );
};

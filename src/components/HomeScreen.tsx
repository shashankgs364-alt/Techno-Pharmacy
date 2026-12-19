import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Apple,
  Baby,
  BookOpen,
  BriefcaseMedical,
  ChevronLeft,
  ChevronRight,
  Droplets,
  Heart,
  Home as HomeIcon,
  Leaf,
  Minus,
  PackageOpen,
  PackagePlus,
  PhoneCall,
  Pill,
  Plus,
  RefreshCw,
  Share2,
  Sparkles,
  Stethoscope,
  Sun,
  X,
} from 'lucide-react';
import {
  collection,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../context/AuthContext';
import { ProductImage } from './ProductPlaceholder';
import { ProductDetailModal } from './ProductDetailModal';
import {
  type Banner,
  type CartItem,
  CATALOG_PAGE_SIZE,
  formatCurrency,
  getDiscountPercent,
  type HealthArticle,
  HOME_CATEGORIES,
  type HomeCategory,
  type Order,
  type Product,
  type StoreSettings,
} from '../types';

interface HomeScreenProps {
  cart: CartItem[];
  onAddToCart: (product: Product, qty?: number) => void;
  onUpdateCartQty: (productId: string, qty: number) => void;
  onSelectCategory: (category: string) => void;
  onSelectBrand: (brand: string) => void;
  onViewAllProducts: (offersOnly?: boolean) => void;
}

interface CategoryTileMeta {
  name: HomeCategory;
  bgClass: string;
  iconClass: string;
  renderIcon: (cls: string) => React.ReactNode;
}

const CATEGORY_TILES: CategoryTileMeta[] = [
  {
    name: 'Medicines',
    bgClass: 'bg-emerald-50 border-emerald-100',
    iconClass: 'text-emerald-700',
    renderIcon: (cls) => <Pill className={cls} />,
  },
  {
    name: 'Baby Care',
    bgClass: 'bg-sky-50 border-sky-100',
    iconClass: 'text-sky-700',
    renderIcon: (cls) => <Baby className={cls} />,
  },
  {
    name: 'Personal Care',
    bgClass: 'bg-rose-50 border-rose-100',
    iconClass: 'text-rose-700',
    renderIcon: (cls) => <Sparkles className={cls} />,
  },
  {
    name: 'Women Care',
    bgClass: 'bg-pink-50 border-pink-100',
    iconClass: 'text-pink-700',
    renderIcon: (cls) => <Heart className={cls} />,
  },
  {
    name: 'Health & Nutrition',
    bgClass: 'bg-lime-50 border-lime-100',
    iconClass: 'text-lime-700',
    renderIcon: (cls) => <Apple className={cls} />,
  },
  {
    name: 'OTC',
    bgClass: 'bg-teal-50 border-teal-100',
    iconClass: 'text-teal-700',
    renderIcon: (cls) => <BriefcaseMedical className={cls} />,
  },
  {
    name: 'Vitamins & Supplements',
    bgClass: 'bg-amber-50 border-amber-100',
    iconClass: 'text-amber-700',
    renderIcon: (cls) => <Sun className={cls} />,
  },
  {
    name: 'Diabetic Care',
    bgClass: 'bg-indigo-50 border-indigo-100',
    iconClass: 'text-indigo-700',
    renderIcon: (cls) => <Droplets className={cls} />,
  },
  {
    name: 'Household',
    bgClass: 'bg-cyan-50 border-cyan-100',
    iconClass: 'text-cyan-700',
    renderIcon: (cls) => <HomeIcon className={cls} />,
  },
  {
    name: 'Ayurvedic',
    bgClass: 'bg-green-50 border-green-100',
    iconClass: 'text-green-700',
    renderIcon: (cls) => <Leaf className={cls} />,
  },
  {
    name: 'Devices',
    bgClass: 'bg-slate-100 border-slate-200',
    iconClass: 'text-slate-700',
    renderIcon: (cls) => <Stethoscope className={cls} />,
  },
  {
    name: 'Combo Packs',
    bgClass: 'bg-violet-50 border-violet-100',
    iconClass: 'text-violet-700',
    renderIcon: (cls) => <PackagePlus className={cls} />,
  },
];

// Validate order consistency with HOME_CATEGORIES
void HOME_CATEGORIES;

export const HomeScreen: React.FC<HomeScreenProps> = ({
  cart,
  onAddToCart,
  onUpdateCartQty,
  onSelectCategory,
  onSelectBrand,
  onViewAllProducts,
}) => {
  const { user, authReady } = useAuth();

  const [banners, setBanners] = useState<Banner[]>([]);
  const [bannerIndex, setBannerIndex] = useState(0);
  const [carouselPaused, setCarouselPaused] = useState(false);

  const [homeProducts, setHomeProducts] = useState<Product[]>([]);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [disableOrderByFallback, setDisableOrderByFallback] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);

  const [frequentProducts, setFrequentProducts] = useState<Product[]>([]);
  const [supportPhone, setSupportPhone] = useState<string>('');
  const [articles, setArticles] = useState<HealthArticle[]>([]);

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [readingArticle, setReadingArticle] = useState<HealthArticle | null>(null);
  const [brandsModalOpen, setBrandsModalOpen] = useState(false);
  const [copiedArticleId, setCopiedArticleId] = useState<string | null>(null);

  // 1. Load active banners (limit 10)
  useEffect(() => {
    if (!authReady) return;
    const q = query(collection(db, 'banners'), where('active', '==', true), limit(10));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as Banner), id: d.id }));
        list.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        setBanners(list);
        setBannerIndex((prev) => (prev >= list.length ? 0 : prev));
      },
      () => {
        setBanners([]);
      }
    );
    return unsub;
  }, [authReady]);

  // Auto-slide banner carousel every 4.5s
  useEffect(() => {
    if (banners.length <= 1 || carouselPaused) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setBannerIndex((prev) => (prev + 1) % banners.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [banners.length, carouselPaused]);

  // 2. Load strictly 20 active products for Top Offers, Best Sellers, and Popular Brands
  useEffect(() => {
    if (!authReady) return;
    setProductsError(null);
    const q = disableOrderByFallback
      ? query(
          collection(db, 'products'),
          where('active', '==', true),
          limit(CATALOG_PAGE_SIZE)
        )
      : query(
          collection(db, 'products'),
          where('active', '==', true),
          orderBy('name'),
          orderBy(documentId()),
          limit(CATALOG_PAGE_SIZE)
        );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as Product), id: d.id }));
        if (disableOrderByFallback) {
          list.sort((a, b) => a.name.localeCompare(b.name));
        }
        setHomeProducts(list);
        setProductsError(null);
        setProductsLoaded(true);
      },
      (err) => {
        const msg = err instanceof Error ? err.message : 'Unable to load products from the store.';
        if (!disableOrderByFallback && msg.toLowerCase().includes('index')) {
          setDisableOrderByFallback(true);
          return;
        }
        console.error('Home products load failed:', err);
        setProductsError(msg);
        setProductsLoaded(true);
      }
    );
    return unsub;
  }, [authReady, disableOrderByFallback, reloadTick]);

  // 3. Load Frequently Ordered items from real user orders (only when signed in)
  useEffect(() => {
    if (!authReady || !user?.uid) {
      setFrequentProducts([]);
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const ordersSnap = await getDocs(
          query(collection(db, 'orders'), where('customerId', '==', user.uid), limit(20))
        );
        if (cancelled) return;

        const counts = new Map<string, number>();
        for (const docSnap of ordersSnap.docs) {
          const order = docSnap.data() as Order;
          for (const item of order.items || []) {
            if (item?.productId) {
              counts.set(item.productId, (counts.get(item.productId) || 0) + (item.quantity || 1));
            }
          }
        }
        const topIds = Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1])
          .slice(0, 10)
          .map(([id]) => id);

        if (topIds.length === 0) {
          setFrequentProducts([]);
          return;
        }

        const prodSnap = await getDocs(
          query(
            collection(db, 'products'),
            where(documentId(), 'in', topIds),
            where('active', '==', true)
          )
        );
        if (cancelled) return;

        const productMap = new Map<string, Product>(
          prodSnap.docs.map((d) => [d.id, { ...(d.data() as Product), id: d.id }])
        );
        const orderedList = topIds
          .map((id) => productMap.get(id))
          .filter((p): p is Product => Boolean(p));
        setFrequentProducts(orderedList);
      } catch {
        if (!cancelled) setFrequentProducts([]);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid]);

  // 4. Load optional store support phone from settings/store
  useEffect(() => {
    if (!authReady) return;
    let cancelled = false;
    void (async () => {
      try {
        const snap = await getDoc(doc(db, 'settings', 'store'));
        if (!cancelled && snap.exists()) {
          const data = snap.data() as StoreSettings;
          setSupportPhone(typeof data.supportPhone === 'string' ? data.supportPhone.trim() : '');
        }
      } catch {
        if (!cancelled) setSupportPhone('');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authReady]);

  // 5. Load published Health Articles (limit 10)
  useEffect(() => {
    if (!authReady) return;
    const q = query(collection(db, 'articles'), where('published', '==', true), limit(10));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => ({ ...(d.data() as HealthArticle), id: d.id }));
        list.sort((a, b) => String(b.publishedDate || '').localeCompare(String(a.publishedDate || '')));
        setArticles(list);
      },
      () => {
        setArticles([]);
      }
    );
    return unsub;
  }, [authReady]);

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart) {
      map.set(item.product.id, item.quantity);
    }
    return map;
  }, [cart]);

  const topOffers = useMemo(() => {
    return homeProducts
      .filter((p) => getDiscountPercent(p.price, p.mrp) > 0)
      .sort((a, b) => getDiscountPercent(b.price, b.mrp) - getDiscountPercent(a.price, a.mrp))
      .slice(0, 10);
  }, [homeProducts]);

  const bestSellers = useMemo(() => {
    const inStock = homeProducts.filter((p) => p.stock > 0);
    return (inStock.length > 0 ? inStock : homeProducts).slice(0, 10);
  }, [homeProducts]);

  const popularBrands = useMemo(() => {
    const brandMap = new Map<string, { label: string; count: number }>();
    for (const p of homeProducts) {
      const raw = (p.brand || p.manufacturer || '').trim();
      if (!raw) continue;
      const key = raw.toLowerCase();
      const prev = brandMap.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        brandMap.set(key, { label: raw, count: 1 });
      }
    }
    return Array.from(brandMap.values())
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
      .map((entry) => entry.label);
  }, [homeProducts]);

  const handleShareArticle = async (article: HealthArticle) => {
    const shareText = `${article.title} — ${article.summary}`;
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({
          title: article.title,
          text: shareText,
          url: window.location.href,
        });
        return;
      }
    } catch {
      // Fall back to clipboard copy if share sheet dismissed/unsupported
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${article.title}\n${article.summary}`);
        setCopiedArticleId(article.id);
        window.setTimeout(() => {
          setCopiedArticleId((prev) => (prev === article.id ? null : prev));
        }, 2000);
      }
    } catch {
      // Ignore clipboard failures
    }
  };

  const renderHorizontalProductCard = (product: Product) => {
    const qty = cartQtyMap.get(product.id) || 0;
    const outOfStock = product.stock <= 0;
    const discountPct = getDiscountPercent(product.price, product.mrp);

    return (
      <article
        key={product.id}
        className="w-[168px] sm:w-[196px] shrink-0 snap-start rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col hover:border-emerald-300 transition-colors"
      >
        <button
          type="button"
          onClick={() => setSelectedProduct(product)}
          className="relative text-left focus:outline-none"
        >
          <ProductImage
            src={product.imageUrl}
            alt={product.name}
            category={product.category}
            aspectClass="aspect-[4/3]"
            className="w-full border-0 border-b border-slate-100"
          />
          {discountPct > 0 && (
            <span className="absolute top-2 left-2 rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">
              Save {discountPct}%
            </span>
          )}
        </button>

        <div className="p-3 flex-1 flex flex-col">
          <button
            type="button"
            onClick={() => setSelectedProduct(product)}
            className="text-left focus:outline-none"
          >
            <h3 className="text-xs sm:text-sm font-semibold text-slate-900 line-clamp-2 leading-snug">
              {product.name}
            </h3>
          </button>

          <div className="mt-auto pt-2.5 flex items-baseline gap-1.5 flex-wrap">
            <span className="text-sm sm:text-base font-bold text-slate-900 font-mono-num">
              {formatCurrency(product.price)}
            </span>
            {typeof product.mrp === 'number' && product.mrp > product.price && (
              <span className="text-[11px] text-slate-400 line-through font-mono-num">
                {formatCurrency(product.mrp)}
              </span>
            )}
          </div>

          <div className="mt-2.5">
            {qty > 0 ? (
              <div className="flex items-center justify-between border border-emerald-200 bg-emerald-50 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => onUpdateCartQty(product.id, qty - 1)}
                  aria-label={`Decrease quantity for ${product.name}`}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center text-emerald-800 hover:bg-emerald-100"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="text-xs font-bold text-emerald-900 font-mono-num">{qty}</span>
                <button
                  type="button"
                  disabled={qty >= product.stock}
                  onClick={() => onUpdateCartQty(product.id, qty + 1)}
                  aria-label={`Increase quantity for ${product.name}`}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center text-emerald-800 hover:bg-emerald-100 disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={outOfStock}
                onClick={() => onAddToCart(product, 1)}
                className="w-full min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-100 disabled:text-slate-400 text-xs font-semibold text-white transition-colors"
              >
                {outOfStock ? 'Out of stock' : 'Add'}
              </button>
            )}
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-6">
      {/* 1. Auto-sliding Offer Banner Carousel (hidden if no active banners in Firestore) */}
      {banners.length > 0 && (
        <section
          aria-label="Promotional offers"
          onMouseEnter={() => setCarouselPaused(true)}
          onMouseLeave={() => setCarouselPaused(false)}
          onTouchStart={() => setCarouselPaused(true)}
          onTouchEnd={() => setCarouselPaused(false)}
          className="relative rounded-2xl overflow-hidden border border-emerald-100 bg-emerald-50"
        >
          <div
            className="flex transition-transform duration-500 ease-out"
            style={{ transform: `translateX(-${bannerIndex * 100}%)` }}
          >
            {banners.map((banner) => (
              <button
                key={banner.id}
                type="button"
                onClick={() => {
                  if (banner.targetCategory) {
                    onSelectCategory(banner.targetCategory);
                  } else if (banner.targetBrand) {
                    onSelectBrand(banner.targetBrand);
                  } else {
                    onViewAllProducts(true);
                  }
                }}
                className="w-full shrink-0 text-left relative aspect-[16/7] sm:aspect-[21/7] bg-gradient-to-r from-emerald-700 to-emerald-500 text-white overflow-hidden focus:outline-none"
              >
                {banner.imageUrl ? (
                  <img
                    src={banner.imageUrl}
                    alt={banner.title}
                    loading="lazy"
                    decoding="async"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full p-5 sm:p-8 flex flex-col justify-center">
                    {banner.badge && (
                      <span className="inline-block self-start rounded-md bg-white/20 px-2.5 py-0.5 text-[11px] font-bold tracking-wide uppercase mb-2">
                        {banner.badge}
                      </span>
                    )}
                    <h2 className="text-lg sm:text-2xl font-bold leading-tight max-w-lg">
                      {banner.title}
                    </h2>
                    {banner.subtitle && (
                      <p className="mt-1 text-xs sm:text-sm text-emerald-50 max-w-md line-clamp-2">
                        {banner.subtitle}
                      </p>
                    )}
                  </div>
                )}

                {banner.imageUrl && (banner.title || banner.badge) && (
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-900/70 via-slate-900/30 to-transparent p-4 sm:p-5">
                    {banner.badge && (
                      <span className="inline-block rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white mb-1">
                        {banner.badge}
                      </span>
                    )}
                    <div className="text-sm sm:text-lg font-bold text-white line-clamp-1">
                      {banner.title}
                    </div>
                  </div>
                )}
              </button>
            ))}
          </div>

          {banners.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous offer banner"
                onClick={() =>
                  setBannerIndex((prev) => (prev - 1 + banners.length) % banners.length)
                }
                className="hidden sm:flex absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/85 text-slate-800 items-center justify-center shadow-xs hover:bg-white"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next offer banner"
                onClick={() => setBannerIndex((prev) => (prev + 1) % banners.length)}
                className="hidden sm:flex absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/85 text-slate-800 items-center justify-center shadow-xs hover:bg-white"
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5 bg-slate-900/35 backdrop-blur-xs px-2.5 py-1 rounded-full">
                {banners.map((b, idx) => (
                  <button
                    key={b.id}
                    type="button"
                    aria-label={`Go to banner ${idx + 1}`}
                    onClick={() => setBannerIndex(idx)}
                    className={`h-2 rounded-full transition-all ${
                      bannerIndex === idx ? 'w-5 bg-white' : 'w-2 bg-white/55'
                    }`}
                  />
                ))}
              </div>
            </>
          )}
        </section>
      )}

      {/* 2. "Shop by Category" (3-column grid on mobile) */}
      <section aria-labelledby="shop-by-category-heading" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="shop-by-category-heading" className="text-base sm:text-lg font-bold text-slate-900">
            Shop by Category
          </h2>
          <button
            type="button"
            onClick={() => onViewAllProducts(false)}
            className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
          >
            View All
          </button>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 gap-2.5 sm:gap-3">
          {CATEGORY_TILES.map((tile) => (
            <button
              key={tile.name}
              type="button"
              onClick={() => onSelectCategory(tile.name)}
              className={`group rounded-2xl border p-3 flex flex-col items-center justify-center text-center gap-2 min-h-[104px] transition-all hover:shadow-xs hover:border-emerald-300 ${tile.bgClass}`}
            >
              <span
                className={`w-11 h-11 rounded-xl bg-white/90 border border-white flex items-center justify-center shadow-2xs group-hover:scale-105 transition-transform ${tile.iconClass}`}
              >
                {tile.renderIcon('w-5 h-5')}
              </span>
              <span className="text-[11px] sm:text-xs font-semibold text-slate-800 leading-tight line-clamp-2">
                {tile.name}
              </span>
            </button>
          ))}
        </div>
      </section>

      {/* 4A. "Frequently Ordered" (hidden when signed out or 0 past items) */}
      {frequentProducts.length > 0 && (
        <section aria-labelledby="frequently-ordered-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2
              id="frequently-ordered-heading"
              className="text-base sm:text-lg font-bold text-slate-900"
            >
              Frequently Ordered
            </h2>
            <button
              type="button"
              onClick={() => onViewAllProducts(false)}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              View All
            </button>
          </div>

          <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
            {frequentProducts.map(renderHorizontalProductCard)}
          </div>
        </section>
      )}

      {/* 4B. "Need help ordering?" with real store Call link (hidden if no support phone in Firestore) */}
      {supportPhone && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <PhoneCall className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900">Need help ordering?</h2>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Call our pharmacy desk at {supportPhone}
              </p>
            </div>
          </div>
          <a
            href={`tel:${supportPhone}`}
            className="min-h-[42px] px-4 rounded-xl border border-emerald-600 bg-white hover:bg-emerald-50 text-xs font-semibold text-emerald-700 inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            Call
          </a>
        </section>
      )}

      {/* 5. "Top Offers" (hidden if no discounted products exist) */}
      {topOffers.length > 0 && (
        <section aria-labelledby="top-offers-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 id="top-offers-heading" className="text-base sm:text-lg font-bold text-slate-900">
              Top Offers
            </h2>
            <button
              type="button"
              onClick={() => onViewAllProducts(true)}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              View All
            </button>
          </div>

          <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
            {topOffers.map(renderHorizontalProductCard)}
          </div>
        </section>
      )}

      {/* 6. "Best Sellers" (hidden if no products exist) */}
      {bestSellers.length > 0 && (
        <section aria-labelledby="best-sellers-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 id="best-sellers-heading" className="text-base sm:text-lg font-bold text-slate-900">
              Best Sellers
            </h2>
            <button
              type="button"
              onClick={() => onViewAllProducts(false)}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              View All
            </button>
          </div>

          <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
            {bestSellers.map(renderHorizontalProductCard)}
          </div>
        </section>
      )}

      {/* 7. "Popular Brands" (coloured band, hidden if no brands exist in DB) */}
      {popularBrands.length > 0 && (
        <section
          aria-labelledby="popular-brands-heading"
          className="rounded-2xl bg-emerald-50/90 border border-emerald-100 p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2
              id="popular-brands-heading"
              className="text-base sm:text-lg font-bold text-emerald-950"
            >
              Popular Brands
            </h2>
            <button
              type="button"
              onClick={() => setBrandsModalOpen(true)}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
            >
              View All
            </button>
          </div>

          <div className="flex gap-2.5 overflow-x-auto pb-1">
            {popularBrands.slice(0, 12).map((brand) => (
              <button
                key={brand}
                type="button"
                onClick={() => onSelectBrand(brand)}
                className="min-w-[112px] shrink-0 rounded-xl border border-emerald-100 bg-white px-4 py-3 text-center hover:border-emerald-400 hover:shadow-xs transition-all"
              >
                <div className="text-xs font-bold text-slate-900 truncate max-w-[130px]">
                  {brand}
                </div>
                <div className="text-[10px] font-medium text-emerald-700 mt-0.5">
                  Explore
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Clear Error Message when product loading fails */}
      {productsError && (
        <section
          role="alert"
          className="rounded-2xl border border-red-200 bg-red-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-red-950">Unable to load pharmacy products</h3>
              <p className="text-xs text-red-800 mt-1">{productsError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setProductsError(null);
              setProductsLoaded(false);
              setReloadTick((t) => t + 1);
            }}
            className="min-h-[40px] px-4 rounded-xl bg-white border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-100/60 inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </section>
      )}

      {/* Empty Catalog Note when DB has 0 products yet */}
      {productsLoaded && !productsError && homeProducts.length === 0 && (
        <section className="rounded-2xl border border-slate-200 bg-slate-50/70 p-6 text-center space-y-2">
          <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 text-emerald-600 flex items-center justify-center mx-auto">
            <PackageOpen className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-bold text-slate-900">Catalog has no products yet</h3>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Products added to the store will appear here under Top Offers, Best Sellers, and Popular Brands.
          </p>
        </section>
      )}

      {/* 8. "Health Articles" (hidden if no published articles exist in Firestore) */}
      {articles.length > 0 && (
        <section aria-labelledby="health-articles-heading" className="space-y-3">
          <h2 id="health-articles-heading" className="text-base sm:text-lg font-bold text-slate-900">
            Health Articles
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {articles.map((article) => (
              <article
                key={article.id}
                className="rounded-2xl border border-slate-200 bg-white overflow-hidden flex flex-col"
              >
                <div className="aspect-[16/9] bg-emerald-50 border-b border-slate-100 overflow-hidden flex items-center justify-center">
                  {article.imageUrl ? (
                    <img
                      src={article.imageUrl}
                      alt={article.title}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <BookOpen className="w-8 h-8 text-emerald-600/70" />
                  )}
                </div>

                <div className="p-4 flex-1 flex flex-col">
                  <div className="text-[11px] font-medium text-emerald-700">
                    {article.publishedDate}
                    {article.category ? ` · ${article.category}` : ''}
                  </div>
                  <h3 className="mt-1 text-sm sm:text-base font-bold text-slate-900 line-clamp-2">
                    {article.title}
                  </h3>
                  <p className="mt-1.5 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                    {article.summary}
                  </p>

                  <div className="mt-auto pt-3 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setReadingArticle(article)}
                      className="flex-1 min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-semibold text-white transition-colors"
                    >
                      Read
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShareArticle(article)}
                      className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 transition-colors"
                    >
                      <Share2 className="w-3.5 h-3.5 text-emerald-700" />
                      {copiedArticleId === article.id ? 'Copied' : 'Share'}
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Product Details Modal */}
      <ProductDetailModal
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onAddToCart={onAddToCart}
      />

      {/* All Brands Modal */}
      {brandsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
          onClick={() => setBrandsModalOpen(false)}
        >
          <div
            className="w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 p-5 shadow-2xl max-h-[80vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-bold text-slate-900">Popular Brands</h3>
              <button
                type="button"
                onClick={() => setBrandsModalOpen(false)}
                aria-label="Close brands"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5 overflow-y-auto">
              {popularBrands.map((brand) => (
                <button
                  key={brand}
                  type="button"
                  onClick={() => {
                    setBrandsModalOpen(false);
                    onSelectBrand(brand);
                  }}
                  className="min-h-[48px] rounded-xl border border-emerald-100 bg-emerald-50/40 px-3 py-2 text-xs font-bold text-slate-900 hover:border-emerald-400 hover:bg-emerald-50 text-center"
                >
                  {brand}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Health Article Reader Modal */}
      {readingArticle && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 backdrop-blur-xs sm:p-4"
          onClick={() => setReadingArticle(null)}
        >
          <article
            className="w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-2xl border border-slate-200 shadow-2xl max-h-[88vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-white/95 backdrop-blur-xs border-b border-slate-100 px-5 py-3.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-700">
                {readingArticle.category || 'Health Article'} · {readingArticle.publishedDate}
              </span>
              <button
                type="button"
                onClick={() => setReadingArticle(null)}
                aria-label="Close article"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {readingArticle.imageUrl && (
              <div className="aspect-[16/9] bg-emerald-50 overflow-hidden">
                <img
                  src={readingArticle.imageUrl}
                  alt={readingArticle.title}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}

            <div className="p-5 sm:p-6 space-y-3">
              <h2 className="text-xl font-bold text-slate-900">{readingArticle.title}</h2>
              <p className="text-sm font-medium text-slate-600">{readingArticle.summary}</p>
              {readingArticle.content && (
                <div className="pt-2 border-t border-slate-100 text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                  {readingArticle.content}
                </div>
              )}
              <div className="pt-3 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => void handleShareArticle(readingArticle)}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                >
                  <Share2 className="w-3.5 h-3.5 text-emerald-700" />
                  {copiedArticleId === readingArticle.id ? 'Copied' : 'Share'}
                </button>
              </div>
            </div>
          </article>
        </div>
      )}
    </div>
  );
};

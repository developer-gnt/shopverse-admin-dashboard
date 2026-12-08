import { useState } from 'react';
import { Link } from 'react-router';
import { ProductImage } from '../components/ProductImage';
import {
  calculateDiscountPct,
  formatCartCount,
  formatINR,
  formatNumberIN,
} from '../shared/format';

export function UiStressPage() {
  const [cartItemsCount, setCartItemsCount] = useState(104);

  const stressProducts = [
    {
      title:
        'LumenArc Anodized Architectural LED Desk Lamp — स्मार्ट कार्यस्थल लाइट with Ultra-Long Multi-Script Description That Must Clamp Cleanly At Two Lines Without Breaking Grid Card Heights',
      mrpPaise: 799950,
      sellingPaise: 499950,
      imageUrl: '/src/assets/images/product_desk_lamp_1796638116490.jpg',
    },
    {
      title:
        'प्रीमियम नॉइस-कैंसलिंग वायरलेस स्टूडियो हेडफ़ोन — SonicPulse ANC Pro Edition 2026',
      mrpPaise: 1499900,
      sellingPaise: 899900,
      imageUrl: '/src/assets/images/product_headphones_1796638116529.jpg',
    },
  ];

  const longNames = [
    'Vikramaditya Subramanian Narayanan Venkataramanachar',
    'राधिका कृष्णमूर्ति देशपांडे-कुलकर्णी',
  ];

  return (
    <div className="min-h-screen bg-bg-main p-6 text-text-primary">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-border-subtle pb-4">
          <div>
            <h1 className="text-2xl font-semibold">ShopVerse UI Resilience Verification</h1>
            <p className="mt-1 text-sm text-text-secondary">
              Stress test for Indic/English typography, truncation, Indian currency formatting, and badge capping.
            </p>
          </div>
          <Link
            to="/admin"
            className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-bg-main"
          >
            Back to Admin Dashboard
          </Link>
        </div>

        {/* Cart 99+ Cap & Number Formatting */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5">
            <h2 className="text-sm font-semibold">Cart Badge 99+ Cap Test</h2>
            <div className="mt-3 flex items-center gap-3">
              <span className="tabular-nums inline-flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-2 text-xs font-bold text-bg-main">
                {formatCartCount(cartItemsCount)}
              </span>
              <input
                type="number"
                value={cartItemsCount}
                onChange={(e) => setCartItemsCount(Number(e.target.value))}
                className="w-28 rounded-xl border border-border-subtle bg-bg-main px-3 py-1.5 text-xs"
              />
              <button
                type="button"
                onClick={() => setCartItemsCount(145)}
                className="rounded-lg border border-border-subtle bg-bg-card-secondary px-3 py-1.5 text-xs"
              >
                Test 145
              </button>
            </div>
          </div>

          <div className="rounded-2xl border border-border-subtle bg-bg-card p-5">
            <h2 className="text-sm font-semibold">Intl.NumberFormat(&apos;en-IN&apos;) Precision</h2>
            <div className="tabular-nums mt-3 space-y-1 text-xs text-text-secondary">
              <div>Exact integer rupees: {formatINR(14534500)}</div>
              <div>Decimal paise precision: {formatINR(249975, { showDecimals: true })}</div>
              <div>Indian grouping: {formatNumberIN(1245345)}</div>
            </div>
          </div>
        </section>

        {/* 2-Line Product Title Clamp & Mixed Script */}
        <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {stressProducts.map((p) => {
            const discount = calculateDiscountPct(p.mrpPaise, p.sellingPaise);
            return (
              <div
                key={p.title}
                className="flex gap-4 rounded-2xl border border-border-subtle bg-bg-card p-5"
              >
                <ProductImage src={p.imageUrl} alt={p.title} className="h-16 w-16 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <div
                    title={p.title}
                    className="line-clamp-2 text-sm font-semibold text-text-primary"
                  >
                    {p.title}
                  </div>
                  <div className="mt-2 flex items-baseline gap-2">
                    <span className="tabular-nums text-base font-bold text-text-primary">
                      {formatINR(p.sellingPaise, { showDecimals: true })}
                    </span>
                    <span className="tabular-nums text-xs text-text-muted line-through">
                      {formatINR(p.mrpPaise, { showDecimals: true })}
                    </span>
                    <span className="tabular-nums text-xs font-semibold text-primary">
                      {discount}% off
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </section>

        {/* Long Name Truncation */}
        <section className="rounded-2xl border border-border-subtle bg-bg-card p-5">
          <h2 className="text-sm font-semibold">Long Admin / Customer Name Truncation</h2>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {longNames.map((n) => (
              <div
                key={n}
                className="flex items-center justify-between gap-3 rounded-xl border border-border-subtle bg-bg-main px-4 py-3"
              >
                <span className="truncate text-sm font-medium text-text-primary" title={n}>
                  {n}
                </span>
                <span className="shrink-0 text-xs text-primary">Admin</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

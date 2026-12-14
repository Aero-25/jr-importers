import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import type { PublicProductRow } from '@/lib/database.types';
import type { ActivePromotion } from '@/data/promotions';
import { effectivePrice } from '@/data/promotions';
import { ProductCard } from './ProductCard';
import { promoDates } from './Header';
import './christmas-specials.css';

const AUDIO = /headphone|earbud|earphone|airdots|inpods|speaker/i;

/** Who the gift is for, as shoppers think of it, not as the stockroom files it. */
const SHELVES: ReadonlyArray<{
  id: string;
  label: string;
  note: string;
  match: (p: PublicProductRow, price: number) => boolean;
}> = [
  { id: 'all', label: 'All specials', note: 'Everything on Christmas prices', match: () => true },
  {
    id: 'phones',
    label: 'Phones & tablets',
    note: 'The big present',
    match: (p) => p.category === 'Smartphones' || p.category === 'Tablets',
  },
  { id: 'under500', label: 'Gifts under N$500', note: 'Stocking fillers', match: (_p, price) => price < 500 },
  {
    id: 'sound',
    label: 'Watches & sound',
    note: 'For the wrist and the ears',
    match: (p) => p.category === 'Smart Watches' || AUDIO.test(p.name),
  },
  { id: 'car', label: 'For the car', note: 'Dashcams, inflators, chargers', match: (p) => p.category === 'Car Tech' },
  {
    id: 'home',
    label: 'Home & gadgets',
    note: 'Cameras, solar, projectors',
    match: (p) => p.category === 'Cameras' || p.category === 'Smart Home',
  },
];

/** Budget doors into the sale, each a real price ceiling on the deals page. */
const BUDGETS = [
  { max: 300, label: 'Under N$300' },
  { max: 1000, label: 'Under N$1 000' },
  { max: 3000, label: 'Under N$3 000' },
  { max: 10000, label: 'Under N$10 000' },
];

/**
 * The home page's Christmas specials: the sale laid out as a gift guide, by
 * who the present is for, with budget doors into the full list.
 */
export function ChristmasSpecials({ promotion, deals }: { promotion: ActivePromotion; deals: PublicProductRow[] }) {
  const [shelf, setShelf] = useState('all');

  const counts = useMemo(
    () =>
      Object.fromEntries(
        SHELVES.map((s) => [s.id, deals.filter((p) => s.match(p, effectivePrice(p, promotion))).length]),
      ) as Record<string, number>,
    [deals, promotion],
  );
  const current = SHELVES.find((s) => s.id === shelf) ?? SHELVES[0]!;
  const shown = deals
    .filter((p) => current.match(p, effectivePrice(p, promotion)))
    // The biggest saving first: that is what a gift guide should lead with.
    .sort((a, b) => Number(b.price) - effectivePrice(b, promotion) - (Number(a.price) - effectivePrice(a, promotion)));

  return (
    <section id="deals" className="xm-specials coast-deals-section" aria-labelledby="xm-specials-title">
      <div className="coast-container">
        <div className="xm-specials__head">
          <div>
            <p className="xm-specials__eyebrow">
              <span aria-hidden="true">✦</span> {promotion.name} · {promoDates(promotion.startsOn, promotion.endsOn)} · In
              store &amp; online
            </p>
            <h2 id="xm-specials-title">
              Christmas <span>specials.</span>
            </h2>
            <p className="xm-specials__lede">
              Pick who it’s for. Every price here is a Christmas price, at Pelican Mall and on this website, until{' '}
              {new Date(`${promotion.endsOn}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}.
              When it’s gone, it’s gone. Laybuys are at the normal price.
            </p>
          </div>
          <nav className="xm-specials__budgets" aria-label="Shop the specials by budget">
            <p>Shop by budget</p>
            <ul>
              {BUDGETS.map((b) => (
                <li key={b.max}>
                  <Link to={`/shop?deals=1&max=${b.max}`}>
                    {b.label} <ArrowUpRight aria-hidden size={14} />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>

        <div className="xm-specials__shelves" role="tablist" aria-label="Who is it for?">
          {SHELVES.filter((s) => s.id === 'all' || (counts[s.id] ?? 0) > 0).map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={s.id === shelf}
              className="xm-shelf"
              onClick={() => setShelf(s.id)}
            >
              <b>{s.label}</b>
              <small>
                {s.note} · {counts[s.id] ?? 0}
              </small>
            </button>
          ))}
        </div>

        <div className="xm-specials__grid grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4" role="tabpanel">
          {shown.slice(0, 8).map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>

        <div className="xm-specials__foot">
          <Link to="/shop?deals=1" className="xm-specials__all">
            See all {counts.all} Christmas specials <ArrowUpRight aria-hidden size={18} />
          </Link>
          <p>Pay it off on lay-by and collect before Christmas.</p>
        </div>

        <div className="xm-specials__banner">
          <img
            src="/xmas-banner.webp"
            alt="Merry Christmas from all of us at JR Importers. Smart phones, tablets, accessories and repairs."
            width={1800}
            height={675}
            loading="lazy"
          />
        </div>
      </div>
    </section>
  );
}

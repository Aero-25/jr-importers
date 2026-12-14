import { useEffect, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Gift } from 'lucide-react';
import type { PublicProductRow } from '@/lib/database.types';
import type { ActivePromotion } from '@/data/promotions';
import { dealNoteOf, salePriceOf } from '@/data/promotions';
import { money } from '@/lib/format';
import { productPath } from './ProductCard';
import './christmas-hero.css';

/** Walvis Bay is UTC+2 all year, so the window's edges are fixed instants. */
function windowEdge(day: string, end: boolean): number {
  return new Date(`${day}T${end ? '23:59:59' : '00:00:00'}+02:00`).getTime();
}

function useCountdown(startsOn: string, endsOn: string) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const before = now < windowEdge(startsOn, false);
  const left = Math.max(0, (before ? windowEdge(startsOn, false) : windowEdge(endsOn, true)) - now);
  const s = Math.floor(left / 1000);
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  return {
    before,
    label: before ? 'Starts in' : 'Ends in',
    days,
    hours,
    parts: [
      { unit: 'Days', value: days },
      { unit: 'Hrs', value: hours },
      { unit: 'Min', value: Math.floor((s % 3600) / 60) },
      { unit: 'Sec', value: s % 60 },
    ],
  };
}

function dayRange(from: string, to: string): { days: string; month: string } {
  const a = new Date(`${from}T12:00:00`);
  const b = new Date(`${to}T12:00:00`);
  const month = b.toLocaleDateString('en-GB', { month: 'long' });
  return { days: from === to ? `${b.getDate()}` : `${a.getDate()}–${b.getDate()}`, month };
}

const TICKER = ['Christmas Sale', 'JR Importers', 'Walvis Bay', 'In store & online', 'Gifts for everyone', 'While stock lasts'];

/** Fixed, not random: the same snowfall on every render and every visit. */
const SPARKS = Array.from({ length: 22 }, (_, i) => ({
  x: (i * 37) % 100,
  delay: -((i * 1.7) % 9),
  duration: 7 + ((i * 3) % 6),
  size: 2 + (i % 3),
}));

/**
 * The home page hero for the Christmas sale: the Black Friday hero's layout
 * in Christmas red and gold, snow falling, and the JR Android in his Santa
 * hat and boots. A live countdown and the best deal on a tag.
 *
 * Shown from two weeks before the sale as a countdown (`upcoming`), then for
 * the sale itself. Before the window it never shows a sale price.
 */
export function ChristmasHero({
  promotion,
  deals,
  upcoming = false,
}: {
  promotion: ActivePromotion;
  deals: PublicProductRow[];
  upcoming?: boolean;
}) {
  const countdown = useCountdown(promotion.startsOn, promotion.endsOn);
  const { days, month } = dayRange(promotion.startsOn, promotion.endsOn);
  const startDay = new Date(`${promotion.startsOn}T12:00:00`).getDate();

  const offOf = (p: PublicProductRow) => {
    const sale = salePriceOf(p, promotion);
    return sale === null ? 0 : Math.round(((Number(p.price) - sale) / Number(p.price)) * 100);
  };
  // The tag shows the biggest saving in rand, so a handset leads rather
  // than a cheap gadget with a big percentage.
  const savingOf = (p: PublicProductRow) => {
    const sale = salePriceOf(p, promotion);
    return sale === null ? 0 : Number(p.price) - sale;
  };
  const ranked = upcoming ? [] : [...deals.filter((p) => p.image)].sort((a, b) => savingOf(b) - savingOf(a));
  const star = ranked[0] ?? null;
  const maxOff = upcoming ? 0 : deals.reduce((m, p) => Math.max(m, offOf(p)), 0);
  const starSale = star ? salePriceOf(star, promotion) : null;
  const starNote = star ? dealNoteOf(star, promotion) : null;

  return (
    <section className={upcoming ? 'xm-hero xm-hero--soon' : 'xm-hero'} aria-labelledby="coast-hero-title">
      <div className="xm-hero__backdrop" aria-hidden="true">
        <div className="xm-hero__glow" />
        <div className="xm-hero__floor" />
        <div className="xm-hero__sparks">
          {SPARKS.map((spark, i) => (
            <i
              key={i}
              style={
                {
                  '--x': `${spark.x}%`,
                  '--delay': `${spark.delay}s`,
                  '--duration': `${spark.duration}s`,
                  '--size': `${spark.size}px`,
                } as CSSProperties
              }
            />
          ))}
        </div>
        <span className="xm-hero__ghost">25</span>
      </div>

      <div className="coast-container xm-hero__inner">
        <div className="xm-hero__copy">
          <p className="xm-hero__presents">
            <span className="xm-hero__live" />
            <span>
              <strong>JR</strong> Importers presents
            </span>
            {promotion.preview && <em>Preview</em>}
            {upcoming && <em>Coming soon</em>}
          </p>

          <h1 id="coast-hero-title" className="xm-hero__title">
            <span className="xm-hero__black">Christmas</span>
            <span className="xm-hero__friday">Sale</span>
          </h1>

          <div className="xm-hero__when">
            <strong>{days}</strong>
            <span>
              {month}
              <br />
              In store &amp; online
            </span>
          </div>

          <p className="xm-hero__lede">
            {upcoming
              ? `Christmas prices on phones, tablets and gifts start ${startDay} ${month}, at Pelican Mall and on this website. Lay-by it now and have it under the tree.`
              : 'Christmas prices on phones, tablets and gifts, at Pelican Mall and on this website. Buy it in the shop, collect it, or have it delivered anywhere in Namibia. While stock lasts. Laybuys are at the normal price.'}
          </p>

          <div
            className="xm-hero__countdown"
            role="timer"
            aria-label={`${countdown.label} ${countdown.days} days ${countdown.hours} hours`}
          >
            <span className="xm-hero__countdown-label">{countdown.label}</span>
            <ol aria-hidden="true">
              {countdown.parts.map((part) => (
                <li key={part.unit}>
                  <b className="tabular" key={part.value}>
                    {String(part.value).padStart(2, '0')}
                  </b>
                  <small>{part.unit}</small>
                </li>
              ))}
            </ol>
          </div>

          <div className="xm-hero__actions">
            {upcoming ? (
              <Link to="/shop/phones" className="xm-hero__cta">
                Shop phones now <ArrowUpRight aria-hidden size={18} />
              </Link>
            ) : (
              <Link to="/shop?deals=1" className="xm-hero__cta">
                Shop the Christmas sale <ArrowUpRight aria-hidden size={18} />
              </Link>
            )}
            <Link to={upcoming ? '/shop' : '/shop/phones'} className="xm-hero__link">
              {upcoming ? 'Explore the shop' : 'All phones'} <ArrowRight aria-hidden size={16} />
            </Link>
          </div>
        </div>

        <div className="xm-hero__stage">
          <svg className="xm-hero__ring" viewBox="0 0 200 200" aria-hidden="true">
            <defs>
              <path id="xm-ring-path" d="M100,100 m-84,0 a84,84 0 1,1 168,0 a84,84 0 1,1 -168,0" />
            </defs>
            <text>
              <textPath href="#xm-ring-path" textLength="524" lengthAdjust="spacing">
                CHRISTMAS SALE ✦ JR IMPORTERS ✦ {days} {month.toUpperCase()} ✦ WALVIS BAY ✦
              </textPath>
            </text>
          </svg>
          <div className="xm-hero__disc" aria-hidden="true">
            <span className="xm-hero__snowcap" />
          </div>

          {/* The JR Android in his Santa hat and boots. */}
          <div className="xm-hero__android" aria-hidden="true">
            <img src="/xmas-android.webp" alt="" width={450} height={676} fetchPriority="high" className="xm-hero__android-main" />
            <span className="xm-hero__android-floor" />
          </div>

          {star && (
            <Link to={productPath(star)} className="xm-hero__deal" aria-label={`${star.name}, Christmas deal`}>
              <img src={star.image!} alt="" />
              <span>
                <small>{star.name}</small>
                {starSale !== null ? (
                  <>
                    <s>{money(Number(star.price))}</s>
                    <b>{money(starSale)}</b>
                  </>
                ) : (
                  <b>{money(Number(star.price))}</b>
                )}
                {starNote && (
                  <em>
                    <Gift aria-hidden size={11} /> {starNote}
                  </em>
                )}
              </span>
            </Link>
          )}

          <span className="xm-hero__burst" aria-hidden="true">
            {upcoming ? (
              <>
                <small>From</small>
                <b>{startDay}</b>
                <small>{month.slice(0, 3)}</small>
              </>
            ) : maxOff > 0 ? (
              <>
                <small>Up to</small>
                <b>{maxOff}%</b>
                <small>off</small>
              </>
            ) : (
              <>
                <small>Gifts</small>
                <b>+</b>
                <small>Deals</small>
              </>
            )}
          </span>
        </div>
      </div>

      <div className="xm-hero__ticker" aria-hidden="true">
        <div>
          {[0, 1].map((copy) => (
            <p key={copy}>
              {[...TICKER, ...TICKER].map((word, i) => (
                <span key={`${word}-${i}`}>
                  {word}
                  <i>✦</i>
                </span>
              ))}
            </p>
          ))}
        </div>
      </div>
    </section>
  );
}

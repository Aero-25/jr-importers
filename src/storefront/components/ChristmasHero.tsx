import { type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Gift } from 'lucide-react';
import type { PublicProductRow } from '@/lib/database.types';
import type { ActivePromotion } from '@/data/promotions';
import { dealNoteOf, salePriceOf, shopToday } from '@/data/promotions';
import { money } from '@/lib/format';
import { productPath } from './ProductCard';
import './christmas-hero.css';

/** Every day of the sale, as YYYY-MM-DD, first to last. */
function saleDays(from: string, to: string): string[] {
  const days: string[] = [];
  const d = new Date(`${from}T12:00:00Z`);
  const end = new Date(`${to}T12:00:00Z`);
  while (d <= end && days.length < 40) {
    days.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return days;
}

function dayRange(from: string, to: string): { days: string; month: string } {
  const a = new Date(`${from}T12:00:00`);
  const b = new Date(`${to}T12:00:00`);
  const month = b.toLocaleDateString('en-GB', { month: 'long' });
  return { days: from === to ? `${b.getDate()}` : `${a.getDate()}–${b.getDate()}`, month };
}

/** Fixed, not random: the same lights on every render and every visit. */
const LIGHTS = Array.from({ length: 26 }, (_, i) => ({
  x: (i * 41) % 100,
  y: (i * 23) % 92,
  delay: -((i * 1.3) % 7),
  duration: 5 + ((i * 3) % 5),
  size: 2 + (i % 3),
  pink: i % 4 === 0,
}));

/**
 * The home page hero for the Christmas sale: Christmas the way Walvis Bay has
 * it, in summer, on the lagoon. Lagoon green, flamingo pink and sand gold
 * instead of snow. The strip of gift tags along the bottom is the sale
 * itself: one tag per day, today's lit, the days gone by already opened.
 *
 * Shown from two weeks before the sale (`upcoming`) to its last day. Before
 * the window it never shows a sale price.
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
  const { days, month } = dayRange(promotion.startsOn, promotion.endsOn);
  const today = shopToday();
  const calendar = saleDays(promotion.startsOn, promotion.endsOn);
  const left = calendar.filter((d) => d >= today).length;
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

  const countdownLine = upcoming
    ? `Starts ${startDay} ${month}`
    : left <= 1
      ? 'Last day of Christmas prices'
      : `${left} days of Christmas prices left`;

  return (
    <section className={upcoming ? 'xm-hero xm-hero--soon' : 'xm-hero'} aria-labelledby="coast-hero-title">
      <div className="xm-hero__backdrop" aria-hidden="true">
        <div className="xm-hero__lagoon" />
        <div className="xm-hero__lights">
          {LIGHTS.map((light, i) => (
            <i
              key={i}
              className={light.pink ? 'is-pink' : undefined}
              style={
                {
                  '--x': `${light.x}%`,
                  '--y': `${light.y}%`,
                  '--delay': `${light.delay}s`,
                  '--duration': `${light.duration}s`,
                  '--size': `${light.size}px`,
                } as CSSProperties
              }
            />
          ))}
        </div>
        <svg className="xm-hero__waves" viewBox="0 0 1440 120" preserveAspectRatio="none">
          <path d="M0 64 C 180 24, 360 24, 540 64 S 900 104, 1080 64 S 1320 24, 1440 52 L1440 120 L0 120 Z" />
          <path d="M0 84 C 200 54, 380 54, 560 84 S 920 114, 1100 84 S 1330 56, 1440 76 L1440 120 L0 120 Z" />
        </svg>
      </div>

      <div className="coast-container xm-hero__inner">
        <div className="xm-hero__copy">
          <p className="xm-hero__presents">
            <span className="xm-hero__star-dot" />
            <span>
              <strong>JR</strong> Importers · Walvis Bay
            </span>
            {promotion.preview && <em>Preview</em>}
            {upcoming && <em>Coming soon</em>}
          </p>

          <h1 id="coast-hero-title" className="xm-hero__title">
            <span className="xm-hero__word">Christmas</span>
            <span className="xm-hero__coast">on the coast.</span>
          </h1>

          <p className="xm-hero__when">
            <strong>{days}</strong>
            <span>
              {month}
              <br />
              In store &amp; online
            </span>
          </p>

          <p className="xm-hero__lede">
            {upcoming
              ? `Christmas prices on phones, tablets and gifts from ${startDay} ${month}, at Pelican Mall and on this website. Lay-by it now and collect it before Christmas.`
              : 'Christmas prices on phones, tablets and gifts, at Pelican Mall and on this website. Pay it off on lay-by, collect in Walvis Bay, or have it delivered anywhere in Namibia. While stock lasts.'}
          </p>

          <div className="xm-hero__actions">
            {upcoming ? (
              <Link to="/shop/phones" className="xm-hero__cta">
                Shop phones now <ArrowUpRight aria-hidden size={18} />
              </Link>
            ) : (
              <Link to="/shop?deals=1" className="xm-hero__cta">
                Shop Christmas deals <ArrowUpRight aria-hidden size={18} />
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
                CHRISTMAS ON THE COAST ✦ JR IMPORTERS ✦ {days} {month.toUpperCase()} ✦ WALVIS BAY ✦
              </textPath>
            </text>
          </svg>
          <svg className="xm-hero__bigstar" viewBox="0 0 100 100" aria-hidden="true">
            <path d="M50 2 L58 38 L94 26 L66 50 L94 74 L58 62 L50 98 L42 62 L6 74 L34 50 L6 26 L42 38 Z" />
          </svg>

          {star ? (
            <Link to={productPath(star)} className="xm-hero__tag" aria-label={`${star.name}, Christmas deal`}>
              <span className="xm-hero__tag-string" aria-hidden="true" />
              <span className="xm-hero__tag-hole" aria-hidden="true" />
              <img src={star.image!} alt="" />
              <span className="xm-hero__tag-text">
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
          ) : (
            <div className="xm-hero__tag xm-hero__tag--plain" aria-hidden="true">
              <span className="xm-hero__tag-string" />
              <span className="xm-hero__tag-hole" />
              <span className="xm-hero__tag-text">
                <small>To you, from JR</small>
                <b>Merry Christmas</b>
              </span>
            </div>
          )}

          <span className="xm-hero__seal" aria-hidden="true">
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

      {/* One tag per day of the sale, hung on a line like bunting. */}
      <div className="xm-hero__advent">
        <p className="coast-container xm-hero__advent-label">{countdownLine}</p>
        <ol className="xm-hero__bunting" aria-label={`Sale days, ${days} ${month}`}>
          {calendar.map((day, i) => {
            const date = new Date(`${day}T12:00:00`);
            const state = day < today ? 'past' : day === today ? 'today' : 'ahead';
            // A shallow catenary: tags in the middle hang lowest.
            const t = calendar.length > 1 ? i / (calendar.length - 1) : 0.5;
            const sag = 1 - Math.pow(2 * t - 1, 2);
            return (
              <li
                key={day}
                className={`xm-day xm-day--${state}`}
                style={{ '--sag': sag.toFixed(3), '--i': i } as CSSProperties}
                aria-current={state === 'today' ? 'date' : undefined}
              >
                <small>{date.toLocaleDateString('en-GB', { weekday: 'short' })}</small>
                <b>{date.getDate()}</b>
                {day === '2026-12-24' || i === calendar.length - 1 ? <i aria-hidden="true">✦</i> : null}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

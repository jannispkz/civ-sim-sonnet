/** What a state or a town sells, buys and lives by and the money it uses, and the legend of the trade map. */
import { css } from '../atlas/layers.ts';
import { goodColour } from '../atlas/trade.ts';
import { GOODS, STRAIT_NAMES, type Flow, type TradeInfo } from '../shared/goods.ts';
import { formatYear } from '../shared/time.ts';
import { capital, list } from './format.ts';
import type { Session } from './session.ts';
import { MONEY_NAMES, goodName, goodsList, livingLine, purseLines, worth } from './trade.ts';

function Goods({ session, title, flows, origins }: { session: Session; title: string; flows: Flow[]; origins?: TradeInfo['origins'] }) {
  if (!flows.length) return null;
  return (
    <>
      <h4>{title}</h4>
      <ul class="goods">
        {flows.map(([good, value]) => {
          const from = origins?.find(([g]) => g === good);
          return (
            <li key={good}>
              <button class="link" onClick={() => session.showGood(good)} title={`See on the map where ${GOODS[good]} is carried`}>
                <i class="swatch" style={{ background: css(goodColour(good)) }} />
                {goodName(good)}
              </button>
              {from && (
                <span class="minor">
                  from {from[1]}
                  {from[2] >= 20 && `, ${from[2].toLocaleString('en-US')} km away`}
                </span>
              )}
              <span class="goods-worth">{worth(value)}</span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function TradeSection({ session, trade, town = false }: { session: Session; trade: TradeInfo; town?: boolean }) {
  const { money } = trade;
  const living = livingLine(trade, town);
  const partners = (trade.partners ?? []).map((id) => session.polity(id)).filter((p) => p !== undefined);
  const strait = trade.strait && session.shown.trade?.straits.find((s) => s.id === trade.strait);
  const warden = strait && session.polity(strait.holder);
  const traded = trade.sells.length > 0 || trade.buys.length > 0 || trade.passing > 0;
  return (
    <section class="trade" aria-label="Trade and money">
      <h3>Trade and money</h3>
      {living && <p>{living}</p>}
      {strait && (
        <p class="troubles">
          {capital(STRAIT_NAMES[strait.id])} {strait.state === 'shut' ? 'has been shut' : 'is taxed'}
          {warden ? ` by ${warden.name}` : ''}, and {town ? 'the state' : 'it'} lives by what comes through there.
        </p>
      )}
      {!traded && <p class="minor">{town ? 'Nothing from far off is bought or sold here.' : 'It trades nothing abroad worth telling.'}</p>}
      <Goods session={session} title={town ? 'Sells, in a year' : 'Sells abroad, in a year'} flows={trade.sells} />
      <Goods session={session} title={town ? 'Buys, in a year' : 'Buys abroad, in a year'} flows={trade.buys} origins={trade.origins} />
      {trade.passing > 0 && <p class="minor">Goods worth {worth(trade.passing)} a year only pass through.</p>}
      {trade.sold && trade.sold.length > trade.buys.length && <p class="minor">On its market: {goodsList(trade.sold, 24).toLowerCase()}.</p>}
      {trade.mart && <p class="minor">Its goods come by way of the greater market at {trade.mart}.</p>}
      {partners.length > 0 && (
        <p class="minor">
          Trades most with{' '}
          {partners.map((partner, i) => (
            <>
              {i > 0 && (i === partners.length - 1 ? ' and ' : ', ')}
              <button class="link" onClick={() => session.openCard('state', partner.id)}>
                {partner.name}
              </button>
            </>
          ))}
          .
        </p>
      )}
      {money && (
        <>
          <h4>Money</h4>
          <p>
            {MONEY_NAMES[money.kind]}
            {money.since !== undefined && money.kind !== 'barter' && <span class="minor">since {formatYear(money.since)}</span>}
          </p>
          {purseLines(money).map((line) => (
            <p key={line} class="minor">
              {line}
            </p>
          ))}
        </>
      )}
    </section>
  );
}

/** So many goods have a key of their own in the legend; the list holds them all. */
const KEYS = 6;

/** The keys to the trade map: the goods worth most, a list to pick any one, and what is known of the one picked. */
export function TradeKeys({ session }: { session: Session }) {
  const trade = session.shown.trade;
  if (!trade) return <span class="legend-note">This world was begun before trade was told. Let it run on a little.</span>;
  const goods = [...trade.goods].sort((a, b) => b[1] - a[1]);
  if (!goods.length) return <span class="legend-note">Nothing is carried far yet</span>;
  const pick = session.good;
  const value = goods.find(([good]) => good === pick)?.[1] ?? 0;
  const homes = trade.sources.filter((source) => source.good === pick).slice(0, 3);
  return (
    <div class="legend-trade">
      <label class="good-pick">
        <span>Show</span>
        <select value={pick === null ? '' : String(pick)} onChange={(e) => session.setGood(e.currentTarget.value === '' ? null : Number(e.currentTarget.value))}>
          <option value="">All goods</option>
          {pick !== null && value === 0 && <option value={pick}>{goodName(pick)} (none yet)</option>}
          {goods.map(([good, worthOf]) => (
            <option key={good} value={good}>
              {goodName(good)}, {worth(worthOf)} a year
            </option>
          ))}
        </select>
      </label>
      {pick === null ? (
        <div class="legend-keys">
          {goods.slice(0, KEYS).map(([good]) => (
            <button key={good} class="key" onClick={() => session.setGood(good)} title={`Show ${GOODS[good]} alone`}>
              <i class="line" style={{ borderTopColor: css(goodColour(good)), borderTopWidth: '4px' }} />
              {goodName(good)}
            </button>
          ))}
        </div>
      ) : (
        <span class="legend-note">
          {value === 0 ? 'Nobody carries it far in this age.' : homes.length ? `Most of it comes from ${list(homes.map((home) => home.place))}.` : 'It comes from many places.'}
        </span>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import AskAI from "./AskAI.jsx";
import Filters from "./Filters.jsx";
import SignIn from "./SignIn.jsx";
import { Burger, Clock, Fries, Pin, Tomato, Trail } from "./Stickers.jsx";
import { request } from "./api.js";
import { Hours, OrderTypes, Ranking, Trend } from "./charts.jsx";
import { NO_FILTERS, change, compactMoney, count, daysBetween, formatDate, insights, money, parseFilters, toQuery } from "./data.js";
import { Count, Shown, useSeen } from "./motion.js";

const cache = new Map();

// Keeps the previous result while the next one loads, so the page dims instead of jumping.
function useApi(url) {
  const [state, setState] = useState({ data: cache.get(url), url, shown: url });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (cache.has(url)) {
      setState({ data: cache.get(url), url, shown: url });
      return;
    }
    const abort = new AbortController();
    request(url, { signal: abort.signal })
      .then(async (response) => {
        const data = await response.json();
        cache.set(url, data);
        setState({ data, url, shown: url });
      })
      .catch((error) => {
        if (!abort.signal.aborted) setState((old) => ({ ...old, error, url }));
      });
    return () => abort.abort();
  }, [url, attempt]);
  const retry = () => {
    setState((old) => ({ ...old, error: undefined, url: undefined }));
    setAttempt((n) => n + 1);
  };
  return { data: state.data, shown: state.shown, error: state.url === url ? state.error : undefined, loading: state.url !== url || !(state.data || state.error), retry };
}

// Runs an action that needs a session. If there is none, or it has expired, it asks for the password and carries on.
function useSession() {
  const [session, setSession] = useState({ signed_in: false, sign_in_enabled: false, ai_enabled: false });
  const [asking, setAsking] = useState(false);
  const waiting = useRef(null);
  useEffect(() => {
    // Without an answer the extras stay hidden and the public dashboard still works.
    let timer;
    const load = (retries) =>
      request("/api/session").then((r) => r.json()).then(setSession).catch(() => {
        if (retries) timer = setTimeout(load, 2000, retries - 1);
      });
    load(2);
    return () => clearTimeout(timer);
  }, []);

  const ask = (action) => {
    waiting.current = action;
    setAsking(true);
  };
  const run = async (action) => {
    try {
      await action();
    } catch (error) {
      if (error.status !== 401) throw error;
      setSession((old) => ({ ...old, signed_in: false }));
      ask(action);
    }
  };
  return {
    ...session,
    withSession: (action) => (session.signed_in ? run(action) : ask(action)),
    signOut: () =>
      request("/api/session", { method: "DELETE" }).then(
        () => setSession({ ...session, signed_in: false, sign_out_failed: false }),
        () => setSession({ ...session, sign_out_failed: true }),
      ),
    dialog: asking && (
      <SignIn
        onClose={() => setAsking(false)}
        onDone={() => {
          setSession({ ...session, signed_in: true });
          setAsking(false);
          run(waiting.current);
        }}
      />
    ),
  };
}

function ExportButton({ query, withSession }) {
  const [state, setState] = useState("");
  const save = () =>
    withSession(async () => {
      setState("busy");
      try {
        const response = await request(`/api/export.csv${query && `?${query}`}`);
        const link = document.createElement("a");
        link.href = URL.createObjectURL(await response.blob());
        link.download = response.headers.get("content-disposition").match(/filename="(.+?)"/)[1];
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
        setState("");
      } catch (error) {
        setState(error.status === 401 ? "" : "failed");
        if (error.status === 401) throw error;
      }
    });
  return (
    <button type="button" className="button" disabled={state === "busy"} onClick={save}>
      {{ busy: "Exporting…", failed: "Export failed, try again" }[state] ?? "Export CSV"}
    </button>
  );
}

export default function App() {
  const [filters, setFilters] = useState(() => parseFilters(window.location.search));
  const query = toQuery(filters);
  const meta = useApi("/api/filters");
  const sales = useApi(`/api/dashboard${query && `?${query}`}`);

  useEffect(() => {
    window.history.replaceState(null, "", window.location.pathname + (query && `?${query}`) + window.location.hash);
  }, [query]);
  // The section links add history entries, so Back can lead to an address with other filters.
  useEffect(() => {
    const readAddress = () => setFilters(parseFilters(window.location.search));
    window.addEventListener("popstate", readAddress);
    return () => window.removeEventListener("popstate", readAddress);
  }, []);

  const failed = meta.error ? meta : sales.error ? sales : null;
  const { data } = sales;
  const ready = Boolean(data && meta.data);
  // The sections do not exist yet when the browser looks for the one named in the address.
  useEffect(() => {
    if (ready) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, [ready]);
  const session = useSession();
  // The button that was pressed disappears, so the keyboard position moves to the first filter.
  const clear = () => {
    setFilters(NO_FILTERS);
    document.querySelector(".filters select")?.focus();
  };
  // Selecting the only active value again removes the filter.
  const select = (key) => (name) =>
    setFilters({ ...filters, [key]: filters[key].length === 1 && filters[key][0] === name ? [] : [name] });
  return (
    <>
      <header className="top">
        <div className="bar">
          <span className="wordmark">Burger <b>Town</b></span>
          <nav aria-label="Sections">
            <a href="#trends">Trends</a>
            <a href="#outlets">Outlets</a>
            <a href="#menu">Menu</a>
          </nav>
          <div className="actions">
            {session.signed_in && <button type="button" className="quiet" onClick={session.signOut}>{session.sign_out_failed ? "Sign out failed, try again" : "Sign out"}</button>}
            {session.sign_in_enabled && <ExportButton key={query} query={query} withSession={session.withSession} />}
          </div>
        </div>
      </header>
      <section className="hero" aria-label="Introduction">
        <div>
          <h1>
            <span className="sr-only">Burger Town sales: </span>
            <span className="lead">Every order</span> <span className="script">counts</span>
          </h1>
          <p>
            {meta.data
              ? `Sales from ${meta.data.options.outlet.length} outlets, ${formatDate(meta.data.start)} to ${formatDate(meta.data.end)}`
              : "Sales dashboard"}
          </p>
        </div>
        <Tomato />
        <Burger />
      </section>
      {meta.data && <Filters filters={filters} meta={meta.data} onChange={setFilters} onClear={clear} />}
      <main aria-busy={sales.loading}>
        {failed ? (
          <div className="message" role="alert">
            <h2>The sales data could not be loaded</h2>
            <p>{failed.error.message}</p>
            <button type="button" className="button" onClick={failed.retry}>Try again</button>
            {query && <button type="button" className="quiet" onClick={clear}>Clear filters</button>}
          </div>
        ) : !ready ? (
          <div className="message" role="status">
            <Burger className="stacking" />
            <p>Loading sales data…</p>
          </div>
        ) : data.totals.line_items === 0 ? (
          <div className="message" role="status">
            <h2>No sales match these filters</h2>
            <p>Some combinations never happen, such as Dine-In orders paid with SwiggyPay.</p>
            <button type="button" className="button" onClick={clear}>Clear filters</button>
          </div>
        ) : (
          <div className={sales.loading ? "report stale" : "report"}>
            <Shown value={sales.shown}>
            <Report data={data} meta={meta.data} partial={filters.category.length + filters.item.length > 0} onSelect={select}>
              {session.ai_enabled && session.sign_in_enabled && (
                <AskAI key={query} query={query} signedIn={session.signed_in} withSession={session.withSession} />
              )}
            </Report>
            </Shown>
          </div>
        )}
      </main>
      {session.dialog}
    </>
  );
}

function Report({ data, meta, partial, onSelect, children }) {
  const { totals, previous } = data;
  const days = daysBetween(data.start, data.end);
  const perOrder = (t, key) => (t?.orders ? t[key] / t.orders : 0);
  const whole = (n) => count(Math.round(n));
  // Label, value, value one period earlier, how to write it, exact value for the tooltip.
  const tiles = [
    ["Revenue", totals.revenue, previous?.revenue, compactMoney, money(totals.revenue)],
    ["Orders", totals.orders, previous?.orders, whole],
    [partial ? "Selected items per order" : "Average order value", perOrder(totals, "revenue"), perOrder(previous, "revenue"), money],
    ["Units per order", perOrder(totals, "units"), perOrder(previous, "units"), (n) => n.toFixed(2)],
    ["Records (line items)", totals.line_items, null, whole],
  ];
  const found = insights(data);
  return (
    <>
      <section className="tiles" aria-label="Key figures">
        <h2 className="sr-only">Key figures</h2>
        {tiles.map(([label, now, before, format, exact]) => (
          <Tile key={label} label={label} value={now} format={format} exact={exact} delta={change(now, before)} days={days} />
        ))}
      </section>
      {partial && (
        <p className="hint">With a category or item selected, all figures count only those items, not the rest of each order.</p>
      )}
      {(found.length > 0 || children) && (
        <section className="note" aria-label="At a glance">
          <div className="paper">
            <h2>At a <span className="script">glance</span></h2>
            {found.length > 0 && <ul>{found.map((text) => <li key={text}>{text}</li>)}</ul>}
            {children}
          </div>
        </section>
      )}
      <p className="hint">Select an outlet, order type, payment, category or item in its chart to filter by it. Select it again to undo.</p>

      <Heading id="trends" lead="When the" strong="kitchen gets" script="busy" sticker={<Clock />} />
      <div className="charts">
        <Trend daily={data.daily} />
        <Hours data={data.hourly} total={totals.revenue} />
      </div>

      <Heading id="outlets" lead="Where the" strong="orders come" script="from" sticker={<Pin />} />
      <div className="charts thirds">
        <Ranking title="Outlets" note="Revenue by outlet" label="Outlet" data={data.outlets} total={totals.revenue} rowHeight={40} labelWidth={96} onSelect={onSelect("outlet")} />
        <OrderTypes data={data.order_types} total={totals.revenue} allTypes={meta.options.order_type} onSelect={onSelect("order_type")} />
        <Ranking title="Payment" note="Revenue by payment method or channel" label="Payment" data={data.payments} total={totals.revenue} rowHeight={60} labelWidth={120} onSelect={onSelect("payment")} />
      </div>

      <Heading id="menu" lead="What people" strong="are really" script="eating" sticker={<Fries />} />
      <div className="charts">
        <Ranking title="Categories" note="Revenue by menu category" label="Category" data={data.categories} total={totals.revenue} rowHeight={48} onSelect={onSelect("category")} />
        <Ranking
          title="Top items"
          note={data.items.length > 10 ? `Top 10 of ${data.items.length} by revenue. The table lists all.` : "Revenue by item"}
          label="Item"
          data={data.items}
          total={totals.revenue}
          limit={10}
          labelWidth={150}
          onSelect={onSelect("item")}
        />
      </div>
    </>
  );
}

function Heading({ id, lead, strong, script, sticker }) {
  const [ref, seen] = useSeen();
  return (
    <div ref={ref} id={id} className={seen ? "heading seen" : "heading"}>
      <h2>
        <span>{lead}</span> <b>{strong}</b> <span className="script">{script}</span>
      </h2>
      <Trail />
      {sticker}
    </div>
  );
}

const ARROWS = { up: "▲", down: "▼", flat: "■" };
const WORDS = { up: "Up", down: "Down", flat: "Unchanged," };

function Tile({ label, value, format, exact, delta, days }) {
  return (
    <div className="card tile">
      <h3>{label}</h3>
      <strong title={exact}><Count value={value} format={format} /></strong>
      {delta && (
        <p>
          <span>
            <span aria-hidden="true">{ARROWS[delta.direction]}</span>
            <span className="sr-only">{WORDS[delta.direction]}</span> {delta.rounded}%
          </span>{" "}
          vs previous {days === 1 ? "day" : `${days} days`}
        </p>
      )}
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import AskClaude from "./AskClaude.jsx";
import Filters from "./Filters.jsx";
import SignIn from "./SignIn.jsx";
import { request } from "./api.js";
import { Hours, OrderTypes, Ranking, Trend } from "./charts.jsx";
import { NO_FILTERS, change, compactMoney, count, daysBetween, formatDate, insights, money, parseFilters, toQuery } from "./data.js";

const cache = new Map();

// Keeps the previous result while the next one loads, so the page dims instead of jumping.
function useApi(url) {
  const [state, setState] = useState({ data: cache.get(url), url });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (cache.has(url)) {
      setState({ data: cache.get(url), url });
      return;
    }
    const abort = new AbortController();
    request(url, { signal: abort.signal })
      .then(async (response) => {
        const data = await response.json();
        cache.set(url, data);
        setState({ data, url });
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
  return { data: state.data, error: state.url === url ? state.error : undefined, loading: state.url !== url, retry };
}

// Runs an action that needs a session. If there is none, or it has expired, it asks for the password and carries on.
function useSession() {
  const [session, setSession] = useState({ signed_in: false, sign_in_enabled: false, ai_enabled: false });
  const [asking, setAsking] = useState(false);
  const waiting = useRef(null);
  useEffect(() => {
    // Without an answer the extras stay hidden and the public dashboard still works.
    request("/api/session").then((r) => r.json()).then(setSession).catch(() => {});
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
    signOut: async () => {
      await request("/api/session", { method: "DELETE" });
      setSession({ ...session, signed_in: false });
    },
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
    window.history.replaceState(null, "", query ? `?${query}` : window.location.pathname);
  }, [query]);

  const failed = meta.error ? meta : sales.error ? sales : null;
  const { data } = sales;
  const session = useSession();
  // Selecting the only active value again removes the filter.
  const select = (key) => (name) =>
    setFilters({ ...filters, [key]: filters[key].length === 1 && filters[key][0] === name ? [] : [name] });
  return (
    <>
      <header className="top">
        <div>
          <h1>Burger Town sales</h1>
          {meta.data && (
            <p>
              {formatDate(meta.data.start)} to {formatDate(meta.data.end)}, {meta.data.options.outlet.length} outlets
            </p>
          )}
        </div>
        <div className="actions">
          {session.signed_in && <button type="button" className="quiet" onClick={session.signOut}>Sign out</button>}
          {session.sign_in_enabled && <ExportButton query={query} withSession={session.withSession} />}
        </div>
      </header>
      {meta.data && <Filters filters={filters} meta={meta.data} onChange={setFilters} />}
      <main aria-busy={sales.loading}>
        {failed ? (
          <div className="message" role="alert">
            <h2>The sales data could not be loaded</h2>
            <p>{failed.error.message}</p>
            <button type="button" className="button" onClick={failed.retry}>Try again</button>
            {query && <button type="button" className="quiet" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button>}
          </div>
        ) : !data || !meta.data ? (
          <p className="message" role="status">Loading sales data…</p>
        ) : data.totals.line_items === 0 ? (
          <div className="message" role="status">
            <h2>No sales match these filters</h2>
            <p>Some combinations never happen, such as Dine-In orders paid with SwiggyPay.</p>
            <button type="button" className="button" onClick={() => setFilters(NO_FILTERS)}>Clear filters</button>
          </div>
        ) : (
          <div className={sales.loading ? "report stale" : "report"}>
            <Report data={data} meta={meta.data} partial={filters.category.length + filters.item.length > 0} onSelect={select}>
              {session.ai_enabled && session.sign_in_enabled && (
                <AskClaude key={query} query={query} withSession={session.withSession} />
              )}
            </Report>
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
  const tiles = [
    ["Revenue", compactMoney(totals.revenue), totals.revenue, previous?.revenue, money(totals.revenue)],
    ["Orders", count(totals.orders), totals.orders, previous?.orders],
    [partial ? "Selected items per order" : "Average order value", money(perOrder(totals, "revenue")), perOrder(totals, "revenue"), perOrder(previous, "revenue")],
    ["Units per order", perOrder(totals, "units").toFixed(2), perOrder(totals, "units"), perOrder(previous, "units")],
    ["Records (line items)", count(totals.line_items)],
  ];
  const found = insights(data);
  return (
    <>
      <section className="tiles" aria-label="Key figures">
        {tiles.map(([label, shown, now, before, exact]) => (
          <Tile key={label} label={label} value={shown} exact={exact} delta={change(now, before)} days={days} />
        ))}
      </section>
      {partial && (
        <p className="hint">With a category or item selected, all figures count only those items, not the rest of each order.</p>
      )}
      {(found.length > 0 || children) && (
        <section className="card insights" aria-label="At a glance">
          <h2>At a glance</h2>
          {found.length > 0 && <ul>{found.map((text) => <li key={text}>{text}</li>)}</ul>}
          {children}
        </section>
      )}
      <p className="hint">Select any bar or slice below to filter by it. Select it again to undo.</p>
      <div className="charts">
        <Trend daily={data.daily} />
        <Hours data={data.hourly} total={totals.revenue} />
        <Ranking title="Outlets" note="Revenue by outlet" label="Outlet" data={data.outlets} total={totals.revenue} onSelect={onSelect("outlet")} />
        <Ranking title="Categories" note="Revenue by menu category" label="Category" data={data.categories} total={totals.revenue} onSelect={onSelect("category")} />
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
        <div className="stack">
          <OrderTypes data={data.order_types} total={totals.revenue} allTypes={meta.options.order_type} onSelect={onSelect("order_type")} />
          <Ranking title="Payment" note="Revenue by payment method or channel" label="Payment" data={data.payments} total={totals.revenue} onSelect={onSelect("payment")} />
        </div>
      </div>
    </>
  );
}

const ARROWS = { up: "▲", down: "▼", flat: "■" };
const WORDS = { up: "Up", down: "Down", flat: "Unchanged," };

function Tile({ label, value, exact, delta, days }) {
  return (
    <div className="card tile">
      <h2>{label}</h2>
      <strong title={exact}>{value}</strong>
      {delta && (
        <p>
          <span className={delta.direction}>
            <span aria-hidden="true">{ARROWS[delta.direction]}</span>
            <span className="sr-only">{WORDS[delta.direction]}</span> {delta.rounded}%
          </span>{" "}
          vs previous {days === 1 ? "day" : `${days} days`}
        </p>
      )}
    </div>
  );
}

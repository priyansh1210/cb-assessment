import { useEffect, useRef, useState } from "react";
import { request } from "./api.js";

const answers = new Map();

// Mounted with the query as its key, so an answer can never appear beside figures it does not describe.
export default function AskAI({ query, signedIn, withSession }) {
  const [state, setState] = useState({ insights: answers.get(query) });
  const abort = useRef(null);
  useEffect(() => () => abort.current?.abort(), []);

  const ask = () =>
    withSession(async () => {
      abort.current?.abort();
      const { signal } = (abort.current = new AbortController());
      setState({ busy: true });
      try {
        const response = await request(`/api/insights${query && `?${query}`}`, { method: "POST", signal });
        const { insights } = await response.json();
        answers.set(query, insights);
        setState({ insights });
      } catch (error) {
        if (signal.aborted) return;
        if (error.status === 401) {
          setState({});
          throw error;
        }
        setState({ error: error.message });
      }
    });

  return (
    <div className="ai" aria-live="polite">
      {signedIn && state.insights ? (
        <>
          <h3>Suggestions from AI</h3>
          <ol>
            {state.insights.map((insight) => (
              <li key={insight.title}>
                <strong>{insight.title}</strong>
                <p>{insight.detail}</p>
                <p>
                  <em>Next step:</em> {insight.action}
                </p>
              </li>
            ))}
          </ol>
          <p className="hint">Written by AI from the totals on this page. Check the figures before acting on them.</p>
        </>
      ) : (
        <>
          <button type="button" className="button" disabled={state.busy} onClick={ask}>
            {state.busy ? "AI is reading the figures…" : "Ask AI for suggestions"}
          </button>
          {state.error && <p className="error">{state.error}</p>}
        </>
      )}
    </div>
  );
}

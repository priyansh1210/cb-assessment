import { useEffect, useRef, useState } from "react";
import { DIMENSIONS, addDays, toQuery } from "./data.js";

const PRESETS = [7, 30, 90];

export default function Filters({ filters, meta, onChange, onClear }) {
  const start = filters.start || meta.start;
  const end = filters.end || meta.end;
  const set = (change) => onChange({ ...filters, ...change });
  // The full range is stored as "no dates", so the same view always has the same URL and cache entry.
  const setDates = (from, to) => set({ start: from === meta.start ? "" : from, end: to === meta.end ? "" : to });

  const preset =
    start === meta.start && end === meta.end
      ? "all"
      : end === meta.end && PRESETS.find((days) => start === addDays(end, 1 - days));

  return (
    <section className="filters" aria-label="Filters">
      <label>
        <span>Period</span>
        <select
          value={preset || "custom"}
          onChange={(e) =>
            e.target.value === "all"
              ? setDates(meta.start, meta.end)
              : setDates(addDays(meta.end, 1 - Number(e.target.value)), meta.end)
          }
        >
          <option value="all">All dates</option>
          {PRESETS.map((days) => (
            <option key={days} value={days}>
              Last {days} days
            </option>
          ))}
          <option value="custom" disabled hidden>
            Custom
          </option>
        </select>
      </label>
      {/* A date past the other end moves that end, so a later or earlier period can be picked in any order. */}
      <DateField label="From" value={start} min={meta.start} max={meta.end} onCommit={(day) => setDates(day, day > end ? meta.end : end)} />
      <DateField label="To" value={end} min={meta.start} max={meta.end} onCommit={(day) => setDates(day < start ? meta.start : start, day)} />
      {Object.entries(DIMENSIONS).map(([key, label]) => (
        <MultiSelect
          key={key}
          label={label}
          options={meta.options[key]}
          chosen={filters[key]}
          onChange={(values) => set({ [key]: values })}
        />
      ))}
      {toQuery(filters) && (
        <button type="button" className="quiet" onClick={onClear}>
          Clear filters
        </button>
      )}
    </section>
  );
}

// Keeps a draft while a date is being typed and applies it only once it is complete and in range.
function DateField({ label, value, min, max, onCommit }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <label>
      <span>{label}</span>
      <input
        type="date"
        required
        value={draft}
        min={min}
        max={max}
        onChange={(e) => {
          setDraft(e.target.value);
          if (e.target.validity.valid) onCommit(e.target.value);
        }}
        onBlur={() => setDraft(value)}
      />
    </label>
  );
}

function MultiSelect({ label, options, chosen, onChange }) {
  const box = useRef(null);
  const [search, setSearch] = useState("");
  // A link can hold a value that no longer exists. Listing it lets the reader untick it.
  const all = [...options, ...chosen.filter((value) => !options.includes(value))];
  const shown = all.filter((option) => option.toLowerCase().includes(search.trim().toLowerCase()));
  useEffect(() => {
    const close = (e) => {
      const escaped = e.type === "keydown" && e.key === "Escape" && box.current.open;
      if (escaped) box.current.querySelector("summary").focus();
      if (escaped || (e.type === "pointerdown" && !box.current.contains(e.target))) box.current.open = false;
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", close);
    };
  }, []);

  // A menu near the right edge moves left just enough to stay on the screen.
  const keepOnScreen = () => {
    const menu = box.current.querySelector("fieldset");
    const right = box.current.getBoundingClientRect().left + menu.offsetWidth;
    menu.style.left = `${Math.min(0, document.documentElement.clientWidth - 12 - right)}px`;
  };

  const summary = chosen.length === 0 ? "All" : chosen.length === 1 ? chosen[0] : `${chosen.length} selected`;
  return (
    <div className="field">
      <span aria-hidden="true">{label}</span>
      <details ref={box} name="filter" onToggle={keepOnScreen}>
        <summary aria-label={`${label}: ${summary}`}>
          <span>{summary}</span>
        </summary>
        <fieldset>
          <legend className="sr-only">{label}</legend>
          {options.length > 10 && (
            <input
              type="search"
              placeholder={`Search ${options.length} options`}
              aria-label={`Search ${label.toLowerCase()} options`}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
          {shown.length === 0 && <p>Nothing matches “{search}”.</p>}
          {shown.map((option) => (
            <label key={option}>
              <input
                type="checkbox"
                checked={chosen.includes(option)}
                onChange={(e) => onChange(e.target.checked ? [...chosen, option] : chosen.filter((v) => v !== option))}
              />
              {option}
            </label>
          ))}
        </fieldset>
      </details>
    </div>
  );
}

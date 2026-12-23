import { useContext, useState } from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, LabelList, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { axisTicks, compactMoney, count, formatDate, formatHour, formatShortDate, money, percent, trendPoints } from "./data.js";
import { Shown, useSeen } from "./motion.js";

const AXIS = { tick: { fill: "var(--ink-2)", fontSize: 13 }, tickLine: false, axisLine: { stroke: "var(--axis)" } };
const MONEY = "var(--series-1)";
const ORDERS = "var(--orders)";

// Every chart has a table twin, so no value is reachable only by hovering or by colour.
function Card({ title, note, columns, rows, className = "", children }) {
  const [asTable, setAsTable] = useState(false);
  const [ref, seen] = useSeen();
  const shown = useContext(Shown);
  return (
    <section ref={ref} className={`card rise ${seen ? "seen" : ""} ${className}`} aria-label={title}>
      <header>
        <div>
          <h3>{title}</h3>
          <p>{note}</p>
        </div>
        <button type="button" className="quiet" aria-pressed={asTable} onClick={() => setAsTable(!asTable)}>
          {asTable ? "Show chart" : "Show table"}
        </button>
      </header>
      {asTable ? (
        <div className="table" tabIndex={0} role="group" aria-label={`${title}, table`}>
          <table>
            <thead>
              <tr>{columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map(([name, ...values]) => (
                <tr key={name}>
                  <th scope="row">{name}</th>
                  {values.map((v, i) => <td key={columns[i + 1]}>{v}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div key={shown} className="plot">{children}</div>
      )}
    </section>
  );
}

function Tip({ active, payload, title, lines }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  return (
    <div className="tip">
      <span>{title(row)}</span>
      {lines(row).map(([value, label]) => (
        <div key={label}>
          <strong>{value}</strong> {label}
        </div>
      ))}
    </div>
  );
}

export function Trend({ daily }) {
  const { weekly, points } = trendPoints(daily);
  const period = (p) => (p.start === p.end ? formatDate(p.start) : `${formatDate(p.start)} to ${formatDate(p.end)}`);
  const orders = (p) => count(Math.round(p.orders));
  const ticks = axisTicks(Math.max(...points.map((p) => p.revenue)));
  return (
    <Card
      className="trend"
      title="Revenue trend"
      note={weekly ? "Average revenue per day, week by week" : "Revenue per day"}
      columns={weekly ? ["Week", "Revenue per day", "Orders per day"] : ["Day", "Revenue", "Orders"]}
      rows={points.map((p) => [period(p), money(p.revenue), orders(p)])}
    >
      <ResponsiveContainer width="100%" height={260}>
        <AreaChart data={points} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="start" tickFormatter={formatShortDate} interval="equidistantPreserveStart" minTickGap={24} {...AXIS} />
          <YAxis width={64} ticks={ticks} domain={[0, ticks.at(-1)]} tickFormatter={compactMoney} {...AXIS} axisLine={false} />
          <Tooltip
            cursor={{ stroke: "var(--axis)" }}
            content={
              <Tip
                title={period}
                lines={(p) => [
                  [money(p.revenue), weekly ? "revenue per day" : "revenue"],
                  [orders(p), weekly ? "orders per day" : "orders"],
                ]}
              />
            }
          />
          <Area
            dataKey="revenue"
            stroke={MONEY}
            strokeWidth={3}
            fill={MONEY}
            fillOpacity={0.12}
            dot={points.length === 1 && { r: 4, fill: MONEY, fillOpacity: 1 }}
            activeDot={{ r: 5, stroke: "var(--surface)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </Card>
  );
}

const details = (total) => (r) => [
  [money(r.revenue), `revenue (${percent(r.revenue, total)})`],
  [count(r.orders), "orders"],
  [count(r.units), "units"],
];
const table = (label, rows, total) => ({
  columns: [label, "Revenue", "Share", "Orders", "Units"],
  rows: rows.map((r) => [r.name, money(r.revenue), percent(r.revenue, total), count(r.orders), count(r.units)]),
});

export function Ranking({ title, note, label, data, total, limit = data.length, labelWidth = 120, rowHeight = 34, onSelect }) {
  const shown = data.slice(0, limit);
  return (
    <Card title={title} note={note} {...table(label, data, total)}>
      <ResponsiveContainer width="100%" height={shown.length * rowHeight + 8}>
        <BarChart data={shown} layout="vertical" margin={{ top: 0, right: 72, bottom: 0, left: 0 }}>
          <XAxis type="number" hide domain={[0, "dataMax"]} />
          <YAxis type="category" dataKey="name" width={labelWidth} interval={0} {...AXIS} />
          <Tooltip cursor={{ fill: "var(--hover)" }} content={<Tip title={(r) => r.name} lines={details(total)} />} />
          <Bar
            dataKey="revenue"
            fill={MONEY}
            maxBarSize={20}
            radius={[0, 6, 6, 0]}
            isAnimationActive={false}
            cursor="pointer"
            onClick={(bar) => onSelect(bar.payload.name)}
          >
            <LabelList dataKey="revenue" position="right" formatter={compactMoney} fill="var(--ink)" fontSize={13} fontWeight={700} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </Card>
  );
}

export function Hours({ data, total }) {
  const byHour = new Map(data.map((h) => [h.name, h]));
  const [first, last] = [data[0].name, data.at(-1).name];
  // Fill gaps so that quiet hours show as empty instead of closing up.
  const hours = Array.from({ length: last - first + 1 }, (_, i) => byHour.get(first + i) ?? { name: first + i, revenue: 0, orders: 0, units: 0 });
  const ticks = axisTicks(Math.max(...hours.map((h) => h.orders)));
  const span = (h) => `${formatHour(h.name)} to ${formatHour(h.name + 1)}`;
  return (
    <Card
      className="hours"
      title="Orders by hour"
      note="When customers order, across all selected days"
      {...table("Hour", hours.map((h) => ({ ...h, name: span(h) })), total)}
    >
      <ResponsiveContainer width="100%" height={260}>
        <BarChart data={hours} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid vertical={false} stroke="var(--grid)" />
          <XAxis dataKey="name" tickFormatter={formatHour} interval="equidistantPreserveStart" minTickGap={4} {...AXIS} />
          <YAxis width={52} ticks={ticks} domain={[0, ticks.at(-1)]} tickFormatter={count} {...AXIS} axisLine={false} />
          <Tooltip
            cursor={{ fill: "var(--hover)" }}
            content={<Tip title={span} lines={(h) => [[count(h.orders), "orders"], [money(h.revenue), "revenue"]]} />}
          />
          <Bar dataKey="orders" fill={ORDERS} maxBarSize={24} radius={[6, 6, 0, 0]} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </Card>
  );
}

// allTypes fixes each type's colour, so filtering one out never recolours the others.
export function OrderTypes({ data, total, allTypes, onSelect }) {
  // Four colours that colour-blind readers can tell apart. A fifth type would be grey, and still named in the list.
  const colour = (name) => `var(--series-${allTypes.indexOf(name) + 1}, var(--axis))`;
  return (
    <Card title="Order type" note="Share of revenue" {...table("Order type", data, total)}>
      <div className="donut">
        <ResponsiveContainer width="100%" height={160}>
          <PieChart>
            <Pie
              data={data}
              dataKey="revenue"
              nameKey="name"
              innerRadius="62%"
              outerRadius="96%"
              startAngle={90}
              endAngle={-270}
              stroke="var(--surface)"
              strokeWidth={data.length > 1 ? 2 : 0}
              cursor="pointer"
              onClick={(slice) => onSelect(slice.name)}
              isAnimationActive={false}
            >
              {data.map((r) => <Cell key={r.name} fill={colour(r.name)} />)}
            </Pie>
            <Tooltip content={<Tip title={(r) => r.name} lines={details(total)} />} />
          </PieChart>
        </ResponsiveContainer>
        <ul>
          {data.map((r) => (
            <li key={r.name}>
              <i style={{ background: colour(r.name) }} />
              <span>{r.name}</span>
              <strong>{percent(r.revenue, total)}</strong>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

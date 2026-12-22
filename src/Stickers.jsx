// Original drawings in one flat, outlined "sticker" style. All are decoration, so screen readers skip them.
import { useId } from "react";

const svg = { "aria-hidden": true, focusable: false };

// The layers are drawn bottom to top, which is also the order in which they drop into place.
export function Burger({ className = "" }) {
  const layers = [
    <path key="base" fill="#e39a3b" d="M30 160h160c0 20-12 30-30 30H60c-18 0-30-10-30-30z" />,
    <rect key="patty" fill="#6b3420" x="23" y="136" width="174" height="25" rx="12.5" />,
    <path key="cheese" fill="#ffc83d" d="M26 125h168v9h-32l-19 19-19-19H26z" />,
    <rect key="tomato" fill="#e31f2d" x="32" y="110" width="156" height="17" rx="8.5" />,
    <path key="lettuce" fill="#6aa84f" d="M20 100h180c4 8-6 18-15 11-8 9-19 9-26 0-7 9-18 9-25 0-7 9-18 9-25 0-7 9-18 9-25 0-7 9-18 9-25 0-9 9-20 6-24-1-8 3-16-3-15-10z" />,
    <g key="top">
      <path fill="#f0a94a" d="M28 98C28 46 66 20 110 20s82 26 82 78z" />
      <g className="seeds" fill="#ffeccd">
        <ellipse cx="78" cy="54" rx="6" ry="3.6" transform="rotate(-28 78 54)" />
        <ellipse cx="110" cy="42" rx="6" ry="3.6" />
        <ellipse cx="144" cy="56" rx="6" ry="3.6" transform="rotate(28 144 56)" />
        <ellipse cx="96" cy="70" rx="6" ry="3.6" transform="rotate(-10 96 70)" />
        <ellipse cx="128" cy="72" rx="6" ry="3.6" transform="rotate(12 128 72)" />
      </g>
    </g>,
  ];
  return (
    <svg {...svg} className={`sticker burger ${className}`} viewBox="8 8 204 194">
      {layers.map((layer, i) => <g key={layer.key} className="layer" style={{ "--i": i }}>{layer}</g>)}
    </svg>
  );
}

export const Clock = () => (
  <svg {...svg} className="sticker" viewBox="0 0 120 120">
    <circle cx="60" cy="60" r="48" fill="#e31f2d" />
    <circle className="plain" cx="60" cy="60" r="36" fill="#fff9ef" />
    <path className="line" stroke="#265238" d="M60 36v24l17 11" />
    <circle className="plain" cx="60" cy="60" r="5" fill="#265238" />
  </svg>
);

export const Pin = () => (
  <svg {...svg} className="sticker" viewBox="0 0 120 120">
    <path fill="#e31f2d" d="M60 110C40 84 24 68 24 46a36 36 0 0 1 72 0c0 22-16 38-36 64z" />
    <circle className="plain" cx="60" cy="46" r="15" fill="#ffc83d" />
  </svg>
);

export const Fries = () => (
  <svg {...svg} className="sticker" viewBox="0 0 120 120">
    <path fill="#ffc83d" d="M30 58l-6-38 11-2 7 40zM45 56V10h12v46zM61 56l3-42 12 1-3 41zM78 58l10-38 11 3-9 37z" />
    <path fill="#e31f2d" d="M20 50c22 14 58 14 80 0l-9 60H29z" />
    <path className="plain" fill="#ffeccd" d="M60 72l4.500 9.200 10.100 1.500-7.300 7.100 1.700 10-9-4.700-9 4.700 1.700-10-7.300-7.100 10.100-1.500z" />
  </svg>
);

export const Tomato = () => (
  <svg {...svg} className="sticker tomato" viewBox="0 0 120 120">
    <circle cx="60" cy="60" r="50" fill="#e31f2d" />
    <circle className="plain" cx="60" cy="60" r="41" fill="#f4695c" />
    {[0, 90, 180, 270].map((turn) => (
      <g key={turn} transform={`rotate(${turn + 20} 60 60)`}>
        <path className="plain" fill="#e31f2d" d="M65 55V29c0-4 3-6 7-5 10 3 17 10 20 20 1 4-1 7-5 7l-18 7c-3 1-4 0-4-3z" />
        <ellipse className="plain" cx="73" cy="37" rx="2.600" ry="4.200" fill="#ffc83d" transform="rotate(20 73 37)" />
        <ellipse className="plain" cx="81" cy="45" rx="2.600" ry="4.200" fill="#ffc83d" transform="rotate(65 81 45)" />
      </g>
    ))}
  </svg>
);

// A dashed trail. The mask is a solid line that draws itself as the page scrolls, uncovering the dashes.
export function Trail() {
  const id = useId();
  const path = "M4 60C120 4 190 8 250 46s130 44 190 8 110-44 156-14";
  return (
    <svg {...svg} className="trail" viewBox="0 0 600 80" preserveAspectRatio="none">
      <mask id={id} maskUnits="userSpaceOnUse" x="0" y="-10" width="600" height="100">
        <path className="draw" pathLength="1" d={path} />
      </mask>
      <path className="dashes" mask={`url(#${id})`} d={path} />
    </svg>
  );
}

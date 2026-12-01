/**
 * The pebble and the candle, drawn as small emoji-like pictures for the
 * Remember block and the pebble dialog.
 *
 * The two share one design language, so they read as a pair:
 * - the same 24-unit grid, drawn at the same sizes;
 * - light from the top left: a pale highlight on the stone, a pale top on
 *   the candle, both shading darker towards the bottom right;
 * - the same soft shadow on the ground under each;
 * - no outlines, and muted natural colours (grey stone, cream wax), with the
 *   flame as the only warm accent.
 *
 * Each picture defines its own gradients. Their ids come from React's useId,
 * so that two copies on one page never borrow each other's gradients (a copy
 * inside a folded-away part would otherwise leave the others unpainted).
 */

import { useId } from 'react';

/** The shadow both pictures stand on, in the grid's units. */
const SHADOW = { cx: 12, cy: 21.2, rx: 7.6, ry: 1.35, opacity: 0.16 };

/**
 * Makes ids for one picture's gradients, safe inside url(#…).
 *
 * @returns {function(string): string} Turns a name into this picture's id for it.
 */
function useGradientIds() {
  const base = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  return (name) => `${base}-${name}`;
}

/**
 * The soft shadow on the ground under a picture.
 *
 * @returns {JSX.Element} The shadow.
 */
function GroundShadow() {
  return <ellipse cx={SHADOW.cx} cy={SHADOW.cy} rx={SHADOW.rx} ry={SHADOW.ry} fill="#3a352c" opacity={SHADOW.opacity} />;
}

/**
 * A grey, speckled river stone, lit from the top left.
 *
 * @param {object} props
 * @param {number} [props.size] Its width and height in pixels.
 * @returns {JSX.Element} The picture, hidden from screen readers (the text beside it says what it is).
 */
export function PebbleIcon({ size = 20 }) {
  const id = useGradientIds();
  return (
    <svg className="tribute-icon pebble-icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={id('stone')} cx="34%" cy="30%" r="78%">
          <stop offset="0" stopColor="#cfccc5" />
          <stop offset="0.5" stopColor="#a39f97" />
          <stop offset="1" stopColor="#77736b" />
        </radialGradient>
      </defs>
      <GroundShadow />
      {/* An egg-shaped stone, fuller at the right, resting on the ground */}
      <path
        d="M2.9 14.6 C2.6 10.3 6.6 7 12.1 6.8 C17.6 6.6 21.4 9.4 21.3 13.6 C21.2 17.6 17.6 19.9 12.6 20 C7 20.1 3.2 18.3 2.9 14.6 Z"
        fill={`url(#${id('stone')})`}
      />
      {/* Fine grain, lighter and darker, as in a granite pebble */}
      <g fill="#f3efe6" opacity="0.55">
        <circle cx="6.6" cy="12.1" r="0.24" />
        <circle cx="8.2" cy="14.6" r="0.24" />
        <circle cx="10.4" cy="9.1" r="0.24" />
        <circle cx="11.6" cy="12.4" r="0.24" />
        <circle cx="13.2" cy="16.6" r="0.24" />
        <circle cx="14.8" cy="10.2" r="0.24" />
        <circle cx="16.1" cy="13.4" r="0.24" />
        <circle cx="17.9" cy="15.6" r="0.24" />
        <circle cx="19.2" cy="12.1" r="0.24" />
        <circle cx="9.4" cy="17.2" r="0.24" />
        <circle cx="12.8" cy="8.2" r="0.24" />
        <circle cx="5.1" cy="14.9" r="0.24" />
      </g>
      <g fill="#4f4b45" opacity="0.3">
        <circle cx="7.6" cy="10.9" r="0.22" />
        <circle cx="9.8" cy="13.1" r="0.22" />
        <circle cx="12.1" cy="15.1" r="0.22" />
        <circle cx="13.9" cy="12.6" r="0.22" />
        <circle cx="15.4" cy="17.4" r="0.22" />
        <circle cx="17.2" cy="11.2" r="0.22" />
        <circle cx="18.6" cy="14.1" r="0.22" />
        <circle cx="6.2" cy="16.6" r="0.22" />
        <circle cx="10.9" cy="18.4" r="0.22" />
        <circle cx="15.9" cy="8.9" r="0.22" />
        <circle cx="11.2" cy="10.6" r="0.22" />
        <circle cx="20.1" cy="13.9" r="0.22" />
      </g>
      {/* The highlight where the light falls */}
      <ellipse cx="8.6" cy="9.9" rx="3.3" ry="1.3" fill="#ffffff" opacity="0.32" transform="rotate(-14 8.6 9.9)" />
    </svg>
  );
}

/**
 * A cream pillar candle, lit or not, lit from the top left like the pebble.
 *
 * @param {object} props
 * @param {boolean} [props.lit] Whether the flame burns (it flickers gently,
 *   except for visitors who ask for reduced motion).
 * @param {number} [props.size] Its width and height in pixels.
 * @returns {JSX.Element} The picture, hidden from screen readers.
 */
export function CandleIcon({ lit = true, size = 20 }) {
  const id = useGradientIds();
  return (
    <svg className={`tribute-icon candle-icon${lit ? ' is-lit' : ''}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <defs>
        {/* Wax: pale cream at the top, warm tan at the bottom */}
        <linearGradient id={id('wax')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fdf4cc" />
          <stop offset="0.45" stopColor="#eedb9f" />
          <stop offset="1" stopColor="#c9a462" />
        </linearGradient>
        {/* The sides fall into shade, the right more than the left */}
        <linearGradient id={id('sides')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#8a6a32" stopOpacity="0.12" />
          <stop offset="0.3" stopColor="#8a6a32" stopOpacity="0" />
          <stop offset="0.75" stopColor="#8a6a32" stopOpacity="0" />
          <stop offset="1" stopColor="#8a6a32" stopOpacity="0.28" />
        </linearGradient>
        <radialGradient id={id('pool')} cx="50%" cy="45%" r="60%">
          <stop offset="0" stopColor="#c9a462" />
          <stop offset="1" stopColor="#f6e7b4" />
        </radialGradient>
        <linearGradient id={id('flame')} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffe85a" />
          <stop offset="0.6" stopColor="#ffd12e" />
          <stop offset="1" stopColor="#f59a2c" />
        </linearGradient>
        <radialGradient id={id('glow')} cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#ffd76a" stopOpacity="0.55" />
          <stop offset="1" stopColor="#ffd76a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <GroundShadow />
      {/* The wax pillar, with a gently uneven top edge */}
      <path
        d="M7.2 10.4 C7.2 9.6 8.8 9.1 12 9.1 C15.2 9.1 16.8 9.6 16.8 10.4 L16.9 19.6 C16.9 20.5 14.8 21 12 21 C9.2 21 7.1 20.5 7.1 19.6 Z"
        fill={`url(#${id('wax')})`}
      />
      <path
        d="M7.2 10.4 C7.2 9.6 8.8 9.1 12 9.1 C15.2 9.1 16.8 9.6 16.8 10.4 L16.9 19.6 C16.9 20.5 14.8 21 12 21 C9.2 21 7.1 20.5 7.1 19.6 Z"
        fill={`url(#${id('sides')})`}
      />
      {/* The melted pool around the wick */}
      <ellipse cx="12" cy="10.35" rx="3.6" ry="0.75" fill={`url(#${id('pool')})`} />
      {/* The wick */}
      <line x1="12" y1="10.3" x2="12" y2={lit ? 7.7 : 8.4} stroke="#2e2a24" strokeWidth="0.75" strokeLinecap="round" />
      {lit && (
        <g className="candle-flame">
          <circle cx="12" cy="5.4" r="4.4" fill={`url(#${id('glow')})`} />
          <path d="M12 1.2 C13.4 3.4 14.1 5.2 13.6 6.6 C13.2 7.7 12.6 8.1 12 8.1 C11.4 8.1 10.8 7.7 10.4 6.6 C9.9 5.2 10.6 3.4 12 1.2 Z" fill={`url(#${id('flame')})`} />
          {/* The hot, darker heart of the flame, blue at its foot */}
          <ellipse cx="12" cy="7" rx="0.75" ry="1.05" fill="#e2632a" opacity="0.8" />
          <ellipse cx="12" cy="7.75" rx="0.45" ry="0.35" fill="#3b4fd0" opacity="0.7" />
        </g>
      )}
    </svg>
  );
}

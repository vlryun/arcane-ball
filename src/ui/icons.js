// Line spell icons (same motifs as the Figma icon set 21:388–21:395).
const wrap = (body, size = 30) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="#E8E2D3" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

const BODIES = {
  BLAST: '<circle cx="6" cy="12" r="2" fill="#E8E2D3" stroke="none"/><path d="M11 8.5a5 5 0 0 1 0 7"/><path d="M14.5 6a8.5 8.5 0 0 1 0 12"/><path d="M18 3.5a12 12 0 0 1 0 17"/>',
  GRAB: '<circle cx="18" cy="12" r="2.5"/><path d="M3 12h9M8 8l4 4-4 4"/><path d="M3 6.5h4M3 17.5h4"/>',
  REVERSE: '<path d="M4 9h13l-3.5-3.5"/><path d="M20 15H7l3.5 3.5"/>',
  FREEZE: '<path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9"/><path d="M9.5 4.5 12 7l2.5-2.5M9.5 19.5 12 17l2.5 2.5"/>',
  SHIELD: '<path d="M12 3 5 6v5.5c0 4.2 3 7.6 7 9.5 4-1.9 7-5.3 7-9.5V6z"/>',
  BOOST: '<path d="M5 6l6 6-6 6M12 6l6 6-6 6"/>',
  WARP: '<ellipse cx="12" cy="12" rx="8" ry="4"/><ellipse cx="12" cy="12" rx="4" ry="2"/><path d="M12 3v3M12 18v3"/>',
  CURVE: '<path d="M4 19c3-9 8-13 15-13"/><path d="M15 3l4 3-3 4"/>',
};

export const spellIcon = (name, size) => wrap(BODIES[name] ?? '', size);

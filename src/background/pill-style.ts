/** The look of the small notices Screeno puts on a page. Passed in, as page scripts cannot import. */
export const PILL_CSS = `
  .pill{pointer-events:auto;display:flex;align-items:center;gap:12px;max-width:min(92vw,640px);
    padding:10px 10px 10px 14px;border-radius:999px;background:#18181b;color:#fafafa;
    border:1px solid rgba(255,255,255,.14);box-shadow:0 12px 40px rgba(0,0,0,.35);
    font:13px/1.35 system-ui,-apple-system,'Segoe UI',sans-serif;animation:in .22s ease-out}
  @keyframes in{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
  @media (prefers-reduced-motion:reduce){.pill{animation:none}.dot{animation:none!important}}
  .ring{flex:none;width:22px;height:22px}
  .dot{animation:pulse 1.6s ease-in-out infinite;transform-origin:center}
  @keyframes pulse{50%{opacity:.35}}
  .txt{display:flex;flex-direction:column;min-width:0}
  b{font-weight:600}
  .sub{color:#a1a1aa;font-size:12px}
  .problem{color:#fbbf24}
  .voice{all:unset;cursor:pointer;flex:none;padding:6px 11px;border-radius:999px;font-size:12px;
    border:1px solid rgba(255,255,255,.24);white-space:nowrap}
  .voice[aria-pressed=false]{color:#a1a1aa}
  .voice:hover{background:rgba(255,255,255,.12)}
  .voice:focus-visible{outline:2px solid #fff;outline-offset:2px}
  .go{all:unset;cursor:pointer;flex:none;padding:7px 13px;border-radius:999px;background:#fafafa;
    color:#18181b;font-weight:600;font-size:12.5px;white-space:nowrap}
  .go:hover{background:#e4e4e7}
  .go:focus-visible{outline:2px solid #fff;outline-offset:2px}
  .x{all:unset;cursor:pointer;flex:none;width:26px;height:26px;border-radius:50%;
    display:flex;align-items:center;justify-content:center;color:#a1a1aa}
  .x:hover{background:rgba(255,255,255,.12);color:#fff}
  .x:focus-visible{outline:2px solid #fff}
`;

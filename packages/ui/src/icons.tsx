const P: Record<string, string> = {
  grip: 'M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01',
  plus: 'M8 3v10M3 8h10', x: 'M4 4l8 8M12 4l-8 8', undo: 'M6 3L3 6l3 3M3 6h6a4 4 0 010 8H7', redo: 'M10 3l3 3-3 3M13 6H7a4 4 0 000 8h2',
  down: 'M4 6l4 4 4-4', right: 'M6 4l4 4-4 4', list: 'M3 4h.01M3 8h.01M3 12h.01M6 4h7M6 8h7M6 12h7',
  object: 'M6 2.5c-2 0-2 1-2 2.5s0 2.5-1.500 3c1.500.5 1.500 1.500 1.500 3s0 2.500 2 2.500M10 2.500c2 0 2 1 2 2.500s0 2.500 1.500 3c-1.500.5-1.500 1.500-1.500 3s0 2.500-2 2.500',
  value: 'M4 4h8M8 4v8M6.500 12h3', formula: 'M11.500 3.500c-2-1-3 0-3.300 2L7 11.500c-.3 1.700-1.300 2.300-3 1.500M5 7h5.500', fixed: 'M4 5h2v5H4zM10 5h2v5h-2z',
};
export const Icon = ({ n }: { n: string }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width={n === 'grip' ? 2 : 1.5} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
);

module.exports = {
  content: ['./index.html', './desktop/index.html', './reader-app.mjs'],
  theme: { extend: {} },
  plugins: [],
  safelist: [
    'hidden', 'block', 'flex', 'inline-flex', 'grid', 'absolute', 'relative',
    'fixed', 'sticky', 'overflow-hidden', 'overflow-y-auto', 'overflow-auto',
    'items-center', 'items-start', 'items-end', 'justify-center', 'justify-between',
    'flex-col', 'flex-row', 'flex-wrap', 'shrink-0', 'grow',
    'text-left', 'text-right', 'text-center', 'font-bold', 'font-semibold', 'font-medium',
    'italic', 'underline', 'truncate', 'whitespace-nowrap', 'pointer-events-none',
    'pointer-events-auto', 'select-none', 'cursor-pointer', 'rounded', 'rounded-lg',
    'rounded-xl', 'rounded-full', 'border', 'border-0', 'shadow', 'shadow-sm',
    'shadow-md', 'shadow-lg', 'transition', 'transition-all'
  ]
};

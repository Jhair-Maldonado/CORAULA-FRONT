/** Clases compartidas por las pantallas del lector (solo tokens de globals.css, R7). Pensadas para un celular de 375 px. */
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
export const card = 'w-full max-w-md bg-white rounded-2xl border border-line shadow-xs p-5 sm:p-6 flex flex-col gap-5';
export const button = `min-h-12 px-5 py-3 rounded-xl border border-line bg-white text-base font-bold text-ink hover:bg-neutral disabled:opacity-40 disabled:cursor-not-allowed ${focus}`;
export const primaryButton = `min-h-12 px-5 py-3 rounded-xl border border-accent bg-accent text-base font-bold text-white hover:bg-accent/90 disabled:opacity-40 disabled:cursor-not-allowed ${focus}`;
export const input = `w-full min-h-12 rounded-xl border border-line bg-neutral/40 px-4 py-3 text-lg text-ink ${focus}`;
export const label = 'text-sm font-bold text-ink';
export const hint = 'text-sm text-muted';

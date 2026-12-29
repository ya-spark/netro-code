import * as invoice from './invoice.js';

export const report = (invoices) => invoices.map((lines) => invoice.calc(lines));

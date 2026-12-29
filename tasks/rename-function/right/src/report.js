import * as invoice from './invoice.js';

export const report = (invoices) => invoices.map((lines) => invoice.invoiceTotal(lines));

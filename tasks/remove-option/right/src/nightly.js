import { exportRows } from './export.js';

export const nightly = (rows) => exportRows(rows, { header: false });

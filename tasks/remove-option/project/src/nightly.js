import { exportRows } from './export.js';

export const nightly = (rows) => exportRows(rows, { legacy: false, header: false });

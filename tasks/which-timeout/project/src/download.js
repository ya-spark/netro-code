import { config } from './config.js';

export async function download(url) {
  const wait = Number(process.env.DOWNLOAD_TIMEOUT ?? config.download.timeout);
  const answer = await fetch(url, { signal: AbortSignal.timeout(wait) });
  return answer.arrayBuffer();
}

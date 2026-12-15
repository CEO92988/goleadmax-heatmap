/** MapLibre can finish loading even when every tile failed. */
export function mapLoad(onReady: () => void, onFailure: () => void) {
  let tileLoaded = false;
  let settled = false;
  let ready = false;
  let styleReady = false;
  let fatal = false;

  function checkReady() {
    if (!fatal && !ready && settled && tileLoaded) {
      ready = true;
      onReady();
    }
  }

  return {
    styleLoaded() {
      styleReady = true;
    },
    styleError() {
      if (!styleReady && !tileLoaded && !fatal) onFailure();
    },
    source(tile?: { state?: string }) {
      if (fatal || tile?.state !== "loaded") return;
      tileLoaded = true;
      checkReady();
    },
    timeout() {
      if (fatal || ready) return;
      settled = true;
      if (tileLoaded) checkReady();
      else onFailure();
    },
    load() {
      if (fatal) return;
      settled = true;
      checkReady();
    },
    fatal() {
      fatal = true;
      ready = settled = tileLoaded = false;
      onFailure();
    },
    restored() {
      fatal = false;
    },
  };
}

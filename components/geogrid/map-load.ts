/** Source metadata and failed tiles don't prove the basemap is usable. */
export function mapLoad(onReady: () => void, onFailure: () => void) {
  let tileLoaded = false;
  let loaded = false;
  let styleReady = false;
  let fatal = false;
  return {
    styleLoaded() {
      styleReady = true;
    },
    styleError() {
      if (!styleReady && !tileLoaded && !loaded) onFailure();
    },
    source(tile?: { state?: string }) {
      if (tile?.state === "loaded") tileLoaded = true;
    },
    timeout() {
      if (loaded || fatal) return;
      if (tileLoaded) onReady();
      else onFailure();
    },
    load() {
      loaded = true;
      onReady();
    },
    fatal() {
      fatal = true;
      onFailure();
    },
  };
}

import { useCallback, useEffect, useRef, useState } from "react";

import { loadCatalog, type CatalogRow } from "./catalog";
import GalleryView from "./GalleryView";
import LoadingScreen from "./LoadingScreen";
import {
  clearBundleCache,
  pickRandomCluster,
  preloadRuns,
} from "./loadCluster";
import { defaultRuns } from "./manifest";
import { defaultRunIds } from "./paths";
import { resolveStaticUrl } from "./paths";

const MIN_LOAD_MS = 1500;
const FADE_MS = 400;

/** Minimum loading-ring time for "Load another": rand(0.5–0.7 s). */
function reloadMinLoadMs(): number {
  return 500 + Math.random() * 200;
}

type AppState =
  | { phase: "loading" }
  | { phase: "ready"; cluster: string; catalog: CatalogRow[] }
  | { phase: "error"; message: string };

export default function App() {
  const [state, setState] = useState<AppState>({ phase: "loading" });
  const [fading, setFading] = useState(false);
  const cancelledRef = useRef(false);

  const loadCluster = useCallback(
    async (catalog: CatalogRow[], minLoadMs: number, previous?: string) => {
      const t0 = Date.now();

      let cluster = pickRandomCluster(catalog);
      if (previous && catalog.length > 1) {
        while (cluster === previous) {
          cluster = pickRandomCluster(catalog);
        }
      }

      clearBundleCache();
      await preloadRuns(cluster, defaultRunIds());
      if (cancelledRef.current) return;

      const elapsed = Date.now() - t0;
      const wait = Math.max(0, minLoadMs - elapsed);
      await new Promise((r) => setTimeout(r, wait));
      if (cancelledRef.current) return;

      setFading(true);
      await new Promise((r) => setTimeout(r, FADE_MS));
      if (cancelledRef.current) return;

      setState({ phase: "ready", cluster, catalog });
    },
    [],
  );

  useEffect(() => {
    cancelledRef.current = false;

    (async () => {
      try {
        const catalogUrl =
          import.meta.env.VITE_CATALOG_URL?.trim() || "catalog.csv";

        const catalog = await loadCatalog(resolveStaticUrl(catalogUrl));
        if (cancelledRef.current) return;

        await loadCluster(catalog, MIN_LOAD_MS);
      } catch (e) {
        if (!cancelledRef.current) {
          setState({
            phase: "error",
            message: e instanceof Error ? e.message : String(e),
          });
        }
      }
    })();

    return () => {
      cancelledRef.current = true;
    };
  }, [loadCluster]);

  const loadAnother = useCallback(() => {
    if (state.phase !== "ready") return;
    const { catalog, cluster } = state;

    setFading(false);
    setState({ phase: "loading" });

    (async () => {
      try {
        await loadCluster(catalog, reloadMinLoadMs(), cluster);
      } catch (e) {
        if (!cancelledRef.current) {
          setState({
            phase: "error",
            message: e instanceof Error ? e.message : String(e),
          });
        }
      }
    })();
  }, [state, loadCluster]);

  if (state.phase === "error") {
    return (
      <div className="app-error">
        <p>{state.message}</p>
      </div>
    );
  }

  if (state.phase === "loading") {
    return <LoadingScreen visible={!fading} fading={fading} />;
  }

  const catalogRow = state.catalog.find((r) => r.Cluster === state.cluster);
  const runList = defaultRuns();
  const allRunIds = new Set(runList.map((r) => r.id));

  return (
    <GalleryView
      key={state.cluster}
      cluster={state.cluster}
      catalogRow={catalogRow}
      runList={runList}
      initialSelected={allRunIds}
      onLoadAnother={loadAnother}
    />
  );
}

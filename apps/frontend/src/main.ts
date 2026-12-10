import { HardcodedRegionSelector } from '@/adapters/in/region/hardcoded-region-selector';
import { DomStatusView } from '@/adapters/out/dom/dom-status-view';
import { HttpTerrainRepository } from '@/adapters/out/http/http-terrain-repository';
import { ThreeSceneRenderer } from '@/adapters/out/three/three-scene-renderer';
import { RegionViewerService } from '@/application/services/region-viewer-service';
import './style.css';

const byId = (id: string): HTMLElement => {
    const element = document.getElementById(id);
    if (!element) throw new Error(`Missing element #${id}`);
    return element;
};

const service = new RegionViewerService(
    new HttpTerrainRepository(import.meta.env.VITE_API_BASE_URL ?? ''),
    new ThreeSceneRenderer(byId('viewport')),
    new DomStatusView(byId('status'), byId('attribution')),
    { maxGridSize: 512 }
);

void new HardcodedRegionSelector(service).start();

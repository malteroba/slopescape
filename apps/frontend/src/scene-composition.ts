import { DomCompassView } from '@/adapters/out/dom/dom-compass-view';
import { DomFeatureDetailsView } from '@/adapters/out/dom/dom-feature-details-view';
import { LazySceneRenderer } from '@/adapters/out/three/lazy-scene-renderer';
import type { ThreeSceneRenderer } from '@/adapters/out/three/three-scene-renderer';
import type { ViewStore } from '@/application/ports/view-store';
import type { ViewerState } from '@/application/services/viewer-state';
import { FollowProfileUseCase } from '@/application/usecases/follow-profile-use-case';
import { HighlightBusLineUseCase } from '@/application/usecases/highlight-bus-line-use-case';
import { PreviewBusStopUseCase } from '@/application/usecases/preview-bus-stop-use-case';
import { RememberViewUseCase } from '@/application/usecases/remember-view-use-case';
import { SelectBusStopUseCase } from '@/application/usecases/select-bus-stop-use-case';
import { SelectFeatureUseCase } from '@/application/usecases/select-feature-use-case';
import { ShowCompassUseCase } from '@/application/usecases/show-compass-use-case';
import type { QualityProfile } from '@/domain/settings/settings';
import type { RenderingStyle } from '@/domain/style/rendering-style';
import type { VisibleArea } from '@/domain/view/centre-view';
import { byId } from './page-element';

export interface SceneOptions {
    style: RenderingStyle;
    state: ViewerState;
    views: ViewStore;
    quality: () => QualityProfile;
    reducedMotion: () => boolean;
    /** Whether the sky is the dark one (FR-SET-006). */
    darkSky: () => boolean;
    /** The part of the canvas to centre the selected flag in (FR-CAM-009); undefined: the view stays. */
    centreIn: () => VisibleArea | undefined;
}

/** The 3D scene with its compass, and the details panel of what is selected in it. */
export function createScene({ style, state, views, quality, reducedMotion, darkSky, centreIn }: SceneOptions): {
    renderer: LazySceneRenderer<ThreeSceneRenderer>;
    selectFeature: SelectFeatureUseCase;
    featureDetails: DomFeatureDetailsView;
} {
    // Three.js is a chunk of its own, loaded while the page starts and the data loads (NFR-PERF-007)
    const renderer = new LazySceneRenderer(async () => {
        const { ThreeSceneRenderer } = await import('@/adapters/out/three/three-scene-renderer');
        return new ThreeSceneRenderer(byId('viewport'), {
            creaseAngleDegrees: style.terrain.creaseAngleDegrees,
            calmShare: style.terrain.calmShare,
            lightStrength: { shadow: style.terrain.shadowStrength, occlusion: style.terrain.occlusionStrength },
            sunAzimuthDegrees: style.terrain.sunAzimuthDegrees,
            labels: style.labels,
            maxPixelRatio: quality().maxPixelRatio,
            reducedMotion,
            darkSky,
            // the one place that decides when lifts move, e.g. later on desktops only or for the selected lift
            liftsMove: () => style.lifts.vehiclesMove,
            centreIn,
            statsContainer: byId('top-right'),
            // not on the list of ski areas, where nothing is rendered
            showStats: () => state.settings.showStats && state.terrain !== undefined,
        });
    });
    const rememberView = new RememberViewUseCase(state, views);
    renderer.onViewChange((view) => rememberView.execute(view));
    const showCompass = new ShowCompassUseCase(new DomCompassView(byId('compass')));
    renderer.onViewRender((view) => showCompass.execute(view));
    const featureDetails = new DomFeatureDetailsView(byId('feature-details'), () => selectFeature.execute(undefined), {
        onBusLine: (id) => highlightBusLine.execute(id),
        onStopHover: (targetId) => previewBusStop.execute(targetId),
        onStopSelect: (targetId, lineId) => selectBusStop.execute(targetId, lineId),
        onProfileRead: (distanceM) => followProfile.execute(distanceM),
    });
    const selectFeature = new SelectFeatureUseCase({ renderer, details: featureDetails });
    const followProfile = new FollowProfileUseCase(renderer);
    const highlightBusLine = new HighlightBusLineUseCase(renderer);
    const previewBusStop = new PreviewBusStopUseCase(renderer);
    const selectBusStop = new SelectBusStopUseCase({ renderer, details: featureDetails });
    renderer.onFeatureSelect((info, distanceM) => selectFeature.execute(info, distanceM));
    return { renderer, selectFeature, featureDetails };
}

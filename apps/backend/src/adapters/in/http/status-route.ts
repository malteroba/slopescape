import type { FastifyInstance } from 'fastify';
import type { StatusDto } from '@slopescape/contracts';
import type { GetStatusUseCase, Status } from '@/application/usecases/get-status-use-case';

const iso = (epochMs: number): string => new Date(epochMs).toISOString();

export function toStatusDto({ osm }: Status): StatusDto {
    return {
        osm: {
            queued: osm.queued,
            running: osm.running ? { startedAt: iso(osm.running.startedAt), endpoint: osm.running.endpoint ?? null } : null,
            pausedEndpoints: osm.pausedEndpoints.map((paused) => ({ ...paused, until: iso(paused.until) })),
            completed: osm.completed,
            failed: osm.failed,
        },
    };
}

export function registerStatusRoute(app: FastifyInstance, getStatus: GetStatusUseCase): void {
    app.get('/api/v1/status', async (_request, reply): Promise<StatusDto> => {
        void reply.header('Cache-Control', 'no-store');
        return toStatusDto(getStatus.execute());
    });
}

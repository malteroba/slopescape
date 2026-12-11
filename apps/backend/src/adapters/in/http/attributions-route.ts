import type { FastifyInstance } from 'fastify';
import type { AttributionsDto } from '@slopescape/contracts';
import type { GetAttributionsUseCase } from '@/application/usecases/get-attributions-use-case';

export function registerAttributionsRoute(app: FastifyInstance, getAttributions: GetAttributionsUseCase): void {
    app.get('/api/v1/attributions', async (): Promise<AttributionsDto> => getAttributions.execute());
}

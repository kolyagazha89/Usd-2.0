import { Controller, Get, Header, HttpCode, ServiceUnavailableException } from '@nestjs/common';
import { Roles } from '../auth/roles.decorator';
import { Public } from '../auth/public.decorator';
import { PrismaService } from './prisma.service';

@Controller('prisma')
export class PrismaController {
  constructor(private readonly prisma: PrismaService) {}

  private pendingReady: Promise<boolean> | null = null;
  private readinessUntil = 0;

  // Public, intentionally information-free readiness. Share one in-flight
  // SELECT 1 even if it times out; do not make a DB request per waiting user.
  @Public()
  @Get('ready')
  @HttpCode(204)
  @Header('Cache-Control', 'no-store')
  async ready(): Promise<void> {
    if (Date.now() < this.readinessUntil) return;
    if (!this.pendingReady) {
      const probe = Promise.resolve().then(() => this.prisma.$queryRaw`SELECT 1`).then(() => true, () => false);
      this.pendingReady = probe;
      void probe.then(ok => {
        if (this.pendingReady === probe) {
          this.pendingReady = null;
          if (ok) this.readinessUntil = Date.now() + 1000;
        }
      });
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const ok = await Promise.race([
        this.pendingReady,
        new Promise<boolean>(resolve => { timer = setTimeout(() => resolve(false), 2500); }),
      ]);
      if (!ok) throw new ServiceUnavailableException('Сервис временно недоступен');
    } finally { if (timer) clearTimeout(timer); }
  }

  @Roles('ADMIN')
  @Get('health')
  async health() {
    await this.prisma.$queryRaw`SELECT 1`;

    return {
      success: true,
      database: 'connected',
    };
  }
}
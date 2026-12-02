import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrgStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AccrualService } from './accrual.service';

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class AccrualSchedulerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AccrualSchedulerService.name);
  private intervalHandle: NodeJS.Timeout | null = null;

  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
    private readonly accrualService: AccrualService,
  ) {}

  onModuleInit(): void {
    const nodeEnv =
      this.configService.get<string>('NODE_ENV') ?? process.env.NODE_ENV;
    const enabled =
      this.configService.get<boolean>('ACCRUAL_CRON_ENABLED') === true ||
      process.env.ACCRUAL_CRON_ENABLED === 'true';

    if (nodeEnv === 'test' || !enabled) {
      return;
    }

    this.logger.log(
      'ACCRUAL_CRON_ENABLED=true: starting daily monthly-accrual scheduler',
    );
    this.intervalHandle = setInterval(() => {
      void this.runDailyAccrualForAllOrgs();
    }, ONE_DAY_MS);
    this.intervalHandle.unref?.();
  }

  onModuleDestroy(): void {
    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  async runDailyAccrualForAllOrgs(): Promise<void> {
    const orgs = await this.prisma.organization.findMany({
      where: { status: OrgStatus.active },
      select: { id: true },
    });

    for (const org of orgs) {
      try {
        await this.accrualService.runForOrg(org.id);
      } catch (err: any) {
        this.logger.error(
          `Daily accrual failed for org ${org.id}: ${err?.message ?? err}`,
        );
      }
    }
  }
}

import { Module } from '@nestjs/common';
import { BalancesService } from './balances.service';
import { LeaveYearService } from './leave-year.service';
import { AccrualService } from './accrual.service';
import { AccrualSchedulerService } from './accrual-scheduler.service';
import { BalancesController } from './balances.controller';
import { MeBalancesController } from './me-balances.controller';

@Module({
  controllers: [BalancesController, MeBalancesController],
  providers: [
    BalancesService,
    LeaveYearService,
    AccrualService,
    AccrualSchedulerService,
  ],
  exports: [BalancesService, LeaveYearService, AccrualService],
})
export class BalancesModule {}

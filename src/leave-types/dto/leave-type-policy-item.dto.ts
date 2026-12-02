import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  Min,
  ValidateIf,
} from 'class-validator';
import { EmploymentType } from '@prisma/client';

export class LeaveTypePolicyItemDto {
  @IsEnum(EmploymentType, {
    message: 'employmentType must be intern, probation, or permanent',
  })
  employmentType!: EmploymentType;

  @IsBoolean({ message: 'eligible must be a boolean' })
  eligible!: boolean;

  @IsOptional()
  @Transform(({ value }) =>
    value === null || value === undefined || value === '' ? null : Number(value),
  )
  @ValidateIf((_, val) => val !== null && val !== undefined)
  @IsNumber({}, { message: 'daysPerYear must be a number' })
  @Min(0, { message: 'daysPerYear must be at least 0' })
  daysPerYear?: number | null;
}
